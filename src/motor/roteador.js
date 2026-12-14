// Roteador de fontes: decide de qual fonte buscar cada dado, mede a saúde de
// cada uma e tira da fila quem está falhando (docs/arquitetura.md, seções 3 e 5).
//
// Uma fonte é descrita assim:
// {
//   id: "brapi",
//   tipos: ["cotacao"], mercados: ["B3"],
//   atrasoDeclaradoMs: 1_800_000,        // 30 min de atraso
//   licenca: { redistribuir: false, escopo: "usuario", dono: "uid-ana" },
//   cota: { porDia: 47 },                // chamadas por dia (opcional)
// }

const SEG = 1000;
const MIN = 60 * SEG;

export const PADROES = {
  alfa: 0.2, // peso da medida nova nas médias móveis (0,2 = 20%)
  falhasParaAbrir: 3, // falhas seguidas que tiram a fonte da fila
  esperaInicialMs: 30 * SEG, // primeira pausa depois de abrir o disjuntor
  esperaMaximaMs: 30 * MIN, // a pausa dobra a cada queda, até aqui
  exploracao: 0.05, // 5% das vezes testa a segunda melhor fonte
  meiaVidaErroMs: 10 * MIN, // um erro antigo pesa metade a cada 10 min sem chamadas
};

/** Saúde de uma fonte: médias móveis, disjuntor e cota do dia. */
export class Saude {
  constructor(opcoes = {}) {
    this.o = { ...PADROES, ...opcoes };
    this.latenciaMs = null; // média móvel exponencial
    this.taxaErro = 0; // média móvel exponencial (0 a 1)
    this.concordou = 0; // vezes que concordou com as outras fontes (etapa 2)
    this.discordou = 0;
    this.falhasSeguidas = 0;
    this.estado = "fechado"; // fechado = funcionando; aberto = fora; meio = em teste
    this.abertoAte = 0;
    this.esperaMs = this.o.esperaInicialMs;
    this.usosHoje = 0;
    this.dia = null;
    this.ultimoRegistro = null;
  }

  /**
   * Taxa de erro "esquecendo" o passado: uma fonte que errou e saiu do
   * primeiro lugar quase não é chamada de novo, então a média dela não se
   * atualiza. Sem esquecer, ela ficaria de castigo para sempre.
   */
  taxaErroAgora(agora) {
    if (this.ultimoRegistro === null) return this.taxaErro;
    const passado = Math.max(0, agora - this.ultimoRegistro);
    return this.taxaErro * 0.5 ** (passado / this.o.meiaVidaErroMs);
  }

  /** Disjuntor: a fonte pode ser usada agora? Passada a pausa, vira "meio" (uma chamada de teste). */
  disponivel(agora) {
    if (this.estado === "aberto" && agora >= this.abertoAte) this.estado = "meio";
    return this.estado !== "aberto";
  }

  registrar({ ok, latenciaMs, agora }) {
    const a = this.o.alfa;
    this.contarUso(agora);
    this.taxaErro = (1 - a) * this.taxaErroAgora(agora) + a * (ok ? 0 : 1);
    this.ultimoRegistro = agora;
    if (ok && Number.isFinite(latenciaMs)) {
      this.latenciaMs = this.latenciaMs === null ? latenciaMs : (1 - a) * this.latenciaMs + a * latenciaMs;
    }
    if (ok) {
      this.falhasSeguidas = 0;
      if (this.estado === "meio") {
        this.estado = "fechado";
        this.esperaMs = this.o.esperaInicialMs; // voltou: zera a pausa
      }
      return;
    }
    this.falhasSeguidas++;
    // No teste ("meio"), uma falha já reabre, com pausa dobrada.
    if (this.estado === "meio") {
      this.esperaMs = Math.min(this.esperaMs * 2, this.o.esperaMaximaMs);
      this.abrir(agora);
    } else if (this.falhasSeguidas >= this.o.falhasParaAbrir && this.estado === "fechado") {
      this.abrir(agora);
    }
  }

  abrir(agora) {
    this.estado = "aberto";
    this.abertoAte = agora + this.esperaMs;
  }

  contarUso(agora) {
    const dia = Math.floor(agora / (24 * 60 * MIN));
    if (dia !== this.dia) { this.dia = dia; this.usosHoje = 0; }
    this.usosHoje++;
  }

  usosNoDia(agora) {
    return Math.floor(agora / (24 * 60 * MIN)) === this.dia ? this.usosHoje : 0;
  }

  /** Chance de concordar com as outras fontes (média de uma Beta(1+c, 1+d)). */
  acerto() {
    return (1 + this.concordou) / (2 + this.concordou + this.discordou);
  }

  paraJSON() {
    const { o, ...resto } = this;
    return resto;
  }

  static deJSON(dados, opcoes) {
    return Object.assign(new Saude(opcoes), dados);
  }
}

/**
 * Nota de 0 a 1. Cada parte é uma fração; o produto cai se qualquer parte cair.
 * - erro: (1 - taxa de erro)², para uma fonte instável cair rápido
 * - latência: 1 em 0 ms, ~0,61 em 1 s, ~0,37 em 2 s
 * - atraso declarado: 1 ao vivo, ~0,14 com 30 min (quanto mais velho, pior)
 * - acerto no consenso (etapa 2)
 * - cota: some quando acaba; cai abaixo de 10% restante
 */
export function nota(fonte, saude, agora) {
  if (!saude.disponivel(agora)) return 0;
  const erro = (1 - saude.taxaErroAgora(agora)) ** 2;
  const latencia = saude.latenciaMs === null ? 0.8 : Math.exp(-saude.latenciaMs / 2000);
  const atraso = Math.exp(-(fonte.atrasoDeclaradoMs ?? 0) / (15 * MIN));
  let cota = 1;
  if (fonte.cota?.porDia) {
    const resta = 1 - saude.usosNoDia(agora) / fonte.cota.porDia;
    if (resta <= 0) return 0;
    if (resta < 0.1) cota = 0.2;
  }
  return erro * (0.5 + 0.5 * latencia) * (0.3 + 0.7 * atraso) * saude.acerto() * cota;
}

/**
 * Regra de licença (seção 3 do documento):
 * - no Mercado compartilhado só entram fontes do app que permitem redistribuir;
 * - para uma pessoa: fontes do app que permitem redistribuir + as fontes dela;
 * - fonte do app que proíbe redistribuir não serve a ninguém;
 * - no modo pago, fonte com "comercial": false (grátis só para app sem fins
 *   comerciais) sai do ar sozinha.
 */
export function licencaPermite(fonte, { uid, compartilhado = false, modoPago = false }) {
  const l = fonte.licenca ?? {};
  if (modoPago && l.comercial === false) return false;
  if (l.escopo === "app") return l.redistribuir === true;
  if (l.escopo === "usuario") return !compartilhado && !!uid && l.dono === uid;
  return false; // sem licença declarada, não usa
}

export class Roteador {
  /**
   * @param fontes  lista de fontes (formato no topo do arquivo)
   * @param opcoes.aleatorio  função que dá um número entre 0 e 1 (nos testes, fixa)
   */
  constructor(fontes = [], { aleatorio = Math.random, ...opcoes } = {}) {
    this.fontes = new Map();
    this.saudes = new Map();
    this.aleatorio = aleatorio;
    this.opcoes = opcoes;
    for (const f of fontes) this.adicionarFonte(f);
  }

  adicionarFonte(f) {
    if (!f.id) throw new Error("fonte sem id");
    this.fontes.set(f.id, f);
    if (!this.saudes.has(f.id)) this.saudes.set(f.id, new Saude(this.opcoes));
  }

  saude(id) {
    return this.saudes.get(id);
  }

  /** Fontes que servem para este pedido, da melhor para a pior, com a nota de cada uma. */
  candidatas({ tipo, mercado, ativo, uid, compartilhado = false, agora }) {
    const lista = [];
    for (const f of this.fontes.values()) {
      if (tipo && !f.tipos?.includes(tipo)) continue;
      // Ficha sem lista de mercados serve a qualquer um; com lista, só aos dela.
      if (mercado && f.mercados?.length && !f.mercados.includes(mercado)) continue;
      // Ficha com lista de ativos só serve para o que está nela.
      if (ativo && f.ativos && !Object.hasOwn(f.ativos, String(ativo).toUpperCase())) continue;
      if (!licencaPermite(f, { uid, compartilhado, modoPago: !!this.opcoes.modoPago })) continue;
      const n = nota(f, this.saudes.get(f.id), agora);
      if (n > 0) lista.push({ fonte: f, nota: n });
    }
    lista.sort((a, b) => b.nota - a.nota || a.fonte.id.localeCompare(b.fonte.id));
    // Exploração: às vezes testa a segunda, para a nota dela não ficar velha.
    if (lista.length > 1 && this.aleatorio() < (this.opcoes.exploracao ?? PADROES.exploracao)) {
      [lista[0], lista[1]] = [lista[1], lista[0]];
      lista[0].explorando = true;
    }
    return lista;
  }

  /**
   * Busca na melhor fonte; se falhar, tenta a próxima.
   * `executar(fonte)` é quem chama a fonte de verdade e devolve o dado (ou lança erro).
   * `relogio()` dá a hora atual (nos testes, um relógio falso).
   */
  async buscar(pedido, executar, relogio = Date.now) {
    const tentativas = [];
    for (const { fonte } of this.candidatas({ ...pedido, agora: relogio() })) {
      const inicio = relogio();
      try {
        const dado = await executar(fonte);
        const fim = relogio();
        this.saudes.get(fonte.id).registrar({ ok: true, latenciaMs: fim - inicio, agora: fim });
        tentativas.push({ fonte: fonte.id, ok: true });
        return { dado, fonte, tentativas };
      } catch (erro) {
        this.saudes.get(fonte.id).registrar({ ok: false, agora: relogio() });
        tentativas.push({ fonte: fonte.id, ok: false, erro: String(erro?.message ?? erro) });
      }
    }
    const e = new Error("nenhuma fonte respondeu");
    e.tentativas = tentativas;
    throw e;
  }

  /**
   * Como `buscar`, mas junta respostas de até `quantas` fontes (para o consenso
   * ter com o que comparar). Para quando tiver `quantas` respostas boas.
   */
  async buscarVarias(pedido, executar, relogio = Date.now, quantas = 2) {
    const respostas = [];
    const tentativas = [];
    for (const { fonte } of this.candidatas({ ...pedido, agora: relogio() })) {
      if (respostas.length >= quantas) break;
      const inicio = relogio();
      try {
        const dado = await executar(fonte);
        const fim = relogio();
        this.saudes.get(fonte.id).registrar({ ok: true, latenciaMs: fim - inicio, agora: fim });
        respostas.push({ dado, fonte });
        tentativas.push({ fonte: fonte.id, ok: true });
      } catch (erro) {
        this.saudes.get(fonte.id).registrar({ ok: false, agora: relogio() });
        tentativas.push({ fonte: fonte.id, ok: false, erro: String(erro?.message ?? erro) });
      }
    }
    return { respostas, tentativas };
  }

  /** Para guardar no banco do Durable Object e recuperar depois. */
  saudesParaJSON() {
    return Object.fromEntries([...this.saudes].map(([id, s]) => [id, s.paraJSON()]));
  }

  carregarSaudes(dados) {
    for (const [id, d] of Object.entries(dados ?? {})) this.saudes.set(id, Saude.deJSON(d, this.opcoes));
  }
}
