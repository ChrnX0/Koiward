// Mercado: junta as peças do motor numa linha de montagem para um grupo de
// ativos. É o que vai rodar dentro do Durable Object (docs/arquitetura.md, seção 2).
//
//   busca (roteador) → registro de origem → Kalman → consenso → alertas
//
// Importante: numa busca que traz 2 fontes, as duas são registradas ANTES do
// consenso e dos alertas. Assim um alerta nunca dispara com o preço de uma
// fonte que a outra, na mesma busca, desmentiria.

import { RegistroOrigem } from "./origem.js";
import { AlertasSQL } from "./alertas.js";
import { Roteador, licencaPermite } from "./roteador.js";
import { EstadoDosAtivos, aplicarNaSaude } from "./consenso.js";
import { FiltroKalman } from "./kalman.js";
import { Quarentena } from "./adaptadores.js";

export class Mercado {
  /**
   * @param sql     o banco do Durable Object
   * @param fontes  fontes do roteador (com `quarentena: true` as novas)
   * @param dono    "app" no Mercado compartilhado; o uid no Coordenador de uma pessoa
   */
  constructor(sql, { fontes = [], dono = "app", aleatorio, modoPago = false, opcoesKalman = {}, quarentena = {} } = {}) {
    this.dono = dono;
    this.origem = new RegistroOrigem(sql);
    this.alertas = new AlertasSQL(sql);
    this.estado = new EstadoDosAtivos(sql);
    this.roteador = new Roteador([], { aleatorio, modoPago });
    this.quarentena = new Quarentena({ ...quarentena, sql });
    this.opcoesKalman = opcoesKalman;
    this.kalman = new Map(); // ativo -> FiltroKalman
    this.ultimas = new Map(); // ativo -> Map(fonte -> última observação)
    this.passos = new Map(); // ativo -> passo mínimo de preço
    for (const f of fontes) this.adicionarFonte(f);
  }

  /** Fonte nova (ficha proposta pela IA, fonte MCP...): com `quarentena: true`, entra em quarentena. */
  adicionarFonte(fonte) {
    this.roteador.adicionarFonte(fonte);
    if (fonte.quarentena) this.quarentena.entrar(fonte.id);
  }

  filtro(ativo) {
    if (!this.kalman.has(ativo)) this.kalman.set(ativo, new FiltroKalman(this.opcoesKalman));
    return this.kalman.get(ativo);
  }

  /** Busca um ativo em até 2 fontes, registra as respostas e decide uma vez só. */
  async buscar(ativo, { tipo = "cotacao", mercado, uid, executar, relogio = Date.now }) {
    const { respostas, tentativas } = await this.roteador.buscarVarias(
      { tipo, mercado, ativo, uid, compartilhado: this.dono === "app" },
      (fonte) => executar(fonte, ativo), relogio, 2);
    if (!respostas.length) return { resultado: null, tentativas };
    const refs = respostas.map(({ dado, fonte }) => this.registrar({
      ativo, fonte: fonte.id, preco: dado.preco, moeda: dado.moeda, tsBolsa: dado.tsBolsa,
      tsChegada: relogio(), atrasoDeclaradoMs: fonte.atrasoDeclaradoMs ?? 0, licenca: fonte.licenca,
    }).ref);
    return { resultado: { ...this.decidir(ativo, relogio()), refs }, tentativas };
  }

  /** Uma cotação só (ex.: chegou por fora da busca). */
  receber(obs) {
    const { ref, usoKalman } = this.registrar(obs);
    return { ...this.decidir(obs.ativo, obs.tsChegada), ref, usoKalman };
  }

  /** Registra a observação: origem, Kalman e última de cada fonte. Não decide nada. */
  registrar(obs) {
    // Trava de licença: no Mercado compartilhado só entra dado que pode ser
    // mostrado a todos; num Coordenador, só o do app ou o da própria pessoa.
    const permitido = this.dono === "app"
      ? licencaPermite({ licenca: obs.licenca }, { compartilhado: true })
      : licencaPermite({ licenca: obs.licenca }, { uid: this.dono });
    if (!permitido) throw new Error(`licença não permite este dado aqui (fonte ${obs.fonte})`);

    const dono = obs.licenca?.escopo === "usuario" ? obs.licenca.dono : "app";
    const ref = this.origem.registrar({ ...obs, dono });
    const usoKalman = this.filtro(obs.ativo).medir({ fonte: obs.fonte, preco: obs.preco, tsBolsa: obs.tsBolsa });
    const porFonte = this.ultimas.get(obs.ativo) ?? new Map();
    porFonte.set(obs.fonte, { ...obs, ref });
    this.ultimas.set(obs.ativo, porFonte);
    return { ref, usoKalman };
  }

  /** Consenso, quarentena, saúde e alertas, com tudo o que já foi registrado. */
  decidir(ativo, agora) {
    const k = this.filtro(ativo);
    const porFonte = this.ultimas.get(ativo) ?? new Map();
    const resultado = this.estado.atualizar(ativo, [...porFonte.values()], {
      agora, passo: this.passos.get(ativo) ?? 0.01, volPorSeg: k.volPorSeg,
    });

    // Quarentena: só conta acerto quando concordou com alguém já liberado.
    if (resultado.estado === "confirmado") {
      const liberadas = resultado.concordantes.filter((f) => !this.quarentena.emQuarentena(f));
      for (const f of resultado.concordantes) {
        if (liberadas.some((l) => l !== f)) this.quarentena.registrar(f, true);
      }
      for (const d of resultado.discordantes) this.quarentena.registrar(d.fonte, false);
    }
    if (resultado.estado === "em_duvida") {
      for (const d of resultado.divergencia) this.quarentena.registrar(d.fonte, false);
    }
    aplicarNaSaude(this.roteador, resultado);

    // Um preço que só fontes em quarentena sustentam não dispara alerta.
    const firme = ["confirmado", "fonte_unica"].includes(resultado.estado);
    const apoio = firme ? resultado.concordantes.filter((f) => !this.quarentena.emQuarentena(f)) : [];
    const soQuarentena = firme && apoio.length === 0;

    let disparados = [];
    if (firme && !soQuarentena) {
      disparados = this.alertas.avaliar(ativo, resultado.mostrar.preco, { estado: resultado.estado });
    } else if (resultado.estado === "em_duvida") {
      // Só os alertas que aceitam dúvida podem disparar, com o preço mais novo em disputa.
      const emDisputa = new Set(resultado.divergencia.map((d) => d.fonte));
      const maisNovo = [...porFonte.values()].filter((o) => emDisputa.has(o.fonte)).sort((a, b) => b.tsBolsa - a.tsBolsa)[0];
      if (maisNovo) disparados = this.alertas.avaliar(ativo, maisNovo.preco, { estado: "em_duvida" });
    }
    return { ...resultado, quarentena: soQuarentena, faixa: k.faixa(agora), disparados };
  }
}
