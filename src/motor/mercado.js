// Mercado: junta as peças do motor numa linha de montagem para um grupo de
// ativos. É o que vai rodar dentro do Durable Object (docs/arquitetura.md, seção 2).
//
//   busca (roteador) → registro de origem → Kalman → consenso → alertas
//
// Cada cotação recebida passa por todas as etapas, nesta ordem.

import { RegistroOrigem } from "./origem.js";
import { AlertasSQL } from "./alertas.js";
import { Roteador } from "./roteador.js";
import { EstadoDosAtivos, aplicarNaSaude } from "./consenso.js";
import { FiltroKalman } from "./kalman.js";
import { Quarentena } from "./adaptadores.js";

export class Mercado {
  /**
   * @param sql     o banco do Durable Object
   * @param fontes  fontes do roteador
   * @param dono    "app" no Mercado compartilhado; o uid no Coordenador de uma pessoa
   */
  constructor(sql, { fontes = [], dono = "app", aleatorio, opcoesKalman = {}, quarentena = {} } = {}) {
    this.dono = dono;
    this.origem = new RegistroOrigem(sql);
    this.alertas = new AlertasSQL(sql);
    this.estado = new EstadoDosAtivos(sql);
    this.roteador = new Roteador(fontes, { aleatorio });
    this.quarentena = new Quarentena(quarentena);
    this.opcoesKalman = opcoesKalman;
    this.kalman = new Map(); // ativo -> FiltroKalman
    this.ultimas = new Map(); // ativo -> Map(fonte -> última observação)
    this.passos = new Map(); // ativo -> passo mínimo de preço
  }

  filtro(ativo) {
    if (!this.kalman.has(ativo)) this.kalman.set(ativo, new FiltroKalman(this.opcoesKalman));
    return this.kalman.get(ativo);
  }

  /** Busca um ativo em até 2 fontes e processa as respostas. */
  async buscar(ativo, { tipo = "cotacao", mercado, uid, executar, relogio = Date.now }) {
    const { respostas, tentativas } = await this.roteador.buscarVarias(
      { tipo, mercado, uid, compartilhado: this.dono === "app" },
      (fonte) => executar(fonte, ativo), relogio, 2);
    let resultado = null;
    const disparados = [];
    for (const { dado, fonte } of respostas) {
      resultado = this.receber({
        ativo, fonte: fonte.id, preco: dado.preco, moeda: dado.moeda, tsBolsa: dado.tsBolsa,
        tsChegada: relogio(), atrasoDeclaradoMs: fonte.atrasoDeclaradoMs ?? 0, licenca: fonte.licenca,
      });
      disparados.push(...resultado.disparados);
    }
    // Os alertas de todas as respostas desta busca (não só da última).
    if (resultado) resultado = { ...resultado, disparados };
    return { resultado, tentativas };
  }

  /** Processa uma cotação recebida. Devolve o estado, a faixa e os alertas disparados. */
  receber(obs) {
    const agora = obs.tsChegada;
    const dono = obs.licenca?.escopo === "usuario" ? obs.licenca.dono : this.dono;
    const ref = this.origem.registrar({ ...obs, dono });

    const k = this.filtro(obs.ativo);
    const usoKalman = k.medir({ fonte: obs.fonte, preco: obs.preco, tsBolsa: obs.tsBolsa });

    const porFonte = this.ultimas.get(obs.ativo) ?? new Map();
    porFonte.set(obs.fonte, { ...obs, ref });
    this.ultimas.set(obs.ativo, porFonte);

    const resultado = this.estado.atualizar(obs.ativo, [...porFonte.values()], {
      agora, passo: this.passos.get(obs.ativo) ?? 0.01, volPorSeg: k.volPorSeg,
    });

    // Quarentena: só conta acerto quando concordou com alguém já liberado.
    if (resultado.estado === "confirmado") {
      const liberadas = resultado.concordantes.filter((f) => !this.quarentena.emQuarentena(f));
      for (const f of resultado.concordantes) {
        if (liberadas.some((l) => l !== f)) this.quarentena.registrar(f, true);
      }
      for (const d of resultado.discordantes) this.quarentena.registrar(d.fonte, false);
    }
    aplicarNaSaude(this.roteador, resultado);

    // Um preço que só fontes em quarentena sustentam não dispara alerta.
    const apoio = resultado.estado === "fonte_unica" ? resultado.concordantes
      : resultado.estado === "confirmado" ? resultado.concordantes : [];
    const soQuarentena = apoio.length > 0 && apoio.every((f) => this.quarentena.emQuarentena(f));

    let disparados = [];
    if (["confirmado", "fonte_unica"].includes(resultado.estado) && !soQuarentena) {
      disparados = this.alertas.avaliar(obs.ativo, resultado.mostrar.preco, { estado: resultado.estado });
    }
    return { ...resultado, ref, usoKalman, quarentena: soQuarentena, faixa: k.faixa(agora), disparados };
  }
}
