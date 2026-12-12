// Ferramentas da conversa: funções determinísticas sobre os dados do sistema.
// A IA (qualquer uma) só pode chamar estas funções; ela nunca calcula nada.
// (docs/arquitetura.md, seção 13)
//
// Cada número que uma ferramenta devolve é anotado num "caderno" com um id
// curto (n1, n2...), a fonte e a hora. A IA cita o id ([n1]); a tela troca o
// id pela fonte e a hora. O conferidor (conferir.js) só aceita números que
// estão no caderno.

export class Caderno {
  constructor() {
    this.numeros = new Map(); // id -> { valor, unidade, fonte, ts, ref, descricao }
    this.proximo = 1;
  }
  anotar({ valor, unidade = "", fonte, ts = null, ref = null, descricao }) {
    if (!Number.isFinite(valor)) throw new Error("só números finitos entram no caderno");
    const id = `n${this.proximo++}`;
    this.numeros.set(id, { id, valor, unidade, fonte, ts, ref, descricao });
    return id;
  }
  /** Números que podem aparecer na resposta (inclui os que a pessoa escreveu na pergunta). */
  permitidos() {
    return [...this.numeros.values()];
  }
}

/**
 * Definição das ferramentas (o mesmo formato serve para a API da Anthropic,
 * para o formato compatível com o da OpenAI e para o servidor MCP).
 */
export const DEFINICOES = [
  {
    name: "cotacao",
    description: "Último preço confirmado de um ativo, com o estado (confirmado, fonte_unica, em_duvida, velho), a fonte, a hora e a faixa de confiança.",
    input_schema: { type: "object", properties: { ativo: { type: "string", description: "Código do ativo, ex.: PETR4, AAPL, BTC-USD" } }, required: ["ativo"], additionalProperties: false },
  },
  {
    name: "carteira",
    description: "Posições da pessoa com valor atual, preço médio e resultado em dinheiro e em porcentagem, já calculados.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "alertas",
    description: "Alertas de preço da pessoa e se cada um está armado ou já disparou.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "origem_do_numero",
    description: "De onde veio um número já mostrado: fonte, hora da bolsa, hora de chegada, atraso e correções.",
    input_schema: { type: "object", properties: { id: { type: "string", description: "id do número, ex.: n3" } }, required: ["id"], additionalProperties: false },
  },
  {
    name: "estado_das_fontes",
    description: "Saúde de cada fonte de dados: nota, disjuntor e acerto no consenso.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
];

/**
 * Cria as ferramentas sobre uma "base" de dados. A base é quem conhece o
 * Mercado e o Coordenador da pessoa; aqui só formatamos e anotamos.
 *
 * base.cotacao(ativo)  → resultado do consenso + faixa  (ver consenso.js)
 * base.posicoes()      → [{ ativo, quantidade, precoMedio, moeda }]
 * base.alertas()       → [{ id, ativo, lado, limite, armado }]
 * base.origem(ref)     → evento do registro de origem
 * base.fontes()        → [{ id, nota, estado, acerto }]
 */
export function criarFerramentas(base, caderno = new Caderno()) {
  const anotarCotacao = (ativo, r) => {
    const m = r?.mostrar;
    if (!m) return { ativo, estado: r?.estado ?? "sem_dados", preco: null };
    const id = caderno.anotar({ valor: m.preco, unidade: m.moeda, fonte: m.fonte, ts: m.tsBolsa, ref: m.ref, descricao: `preço de ${ativo}` });
    const saida = { ativo, estado: r.estado, preco: m.preco, moeda: m.moeda, id };
    if (r.faixa) {
      saida.faixa = {
        min: r.faixa.min, max: r.faixa.max, nivel: r.faixa.nivel,
        id_min: caderno.anotar({ valor: r.faixa.min, unidade: m.moeda, fonte: "estimativa", ts: r.faixa.t, descricao: `mínimo da faixa de ${ativo}` }),
        id_max: caderno.anotar({ valor: r.faixa.max, unidade: m.moeda, fonte: "estimativa", ts: r.faixa.t, descricao: `máximo da faixa de ${ativo}` }),
      };
    }
    return saida;
  };

  const funcoes = {
    cotacao: async ({ ativo }) => {
      if (typeof ativo !== "string" || !/^[A-Za-z0-9.\-^=_]{1,24}$/.test(ativo)) throw new Error("código de ativo inválido");
      return anotarCotacao(ativo.toUpperCase(), await base.cotacao(ativo.toUpperCase()));
    },

    carteira: async () => {
      const posicoes = await base.posicoes();
      const linhas = [];
      const totais = new Map(); // moeda -> { valor, custo }
      for (const p of posicoes) {
        const r = await base.cotacao(p.ativo);
        const c = anotarCotacao(p.ativo, r);
        if (c.preco === null) { linhas.push({ ativo: p.ativo, quantidade: p.quantidade, estado: c.estado }); continue; }
        const valor = p.quantidade * c.preco;
        const custo = p.quantidade * p.precoMedio;
        const resultado = valor - custo;
        const pct = custo ? (resultado / custo) * 100 : 0;
        const fonte = `cálculo sobre ${c.id}`;
        linhas.push({
          ativo: p.ativo, quantidade: p.quantidade, estado: c.estado, preco: c.preco, id_preco: c.id,
          valor, id_valor: caderno.anotar({ valor, unidade: p.moeda, fonte, ts: r.mostrar.tsBolsa, descricao: `valor de ${p.ativo}` }),
          resultado, id_resultado: caderno.anotar({ valor: resultado, unidade: p.moeda, fonte, ts: r.mostrar.tsBolsa, descricao: `resultado de ${p.ativo}` }),
          resultado_pct: pct, id_resultado_pct: caderno.anotar({ valor: pct, unidade: "%", fonte, ts: r.mostrar.tsBolsa, descricao: `resultado % de ${p.ativo}` }),
          quantidade_id: caderno.anotar({ valor: p.quantidade, unidade: "un", fonte: "carteira", descricao: `quantidade de ${p.ativo}` }),
        });
        const t = totais.get(p.moeda) ?? { valor: 0, custo: 0 };
        t.valor += valor; t.custo += custo;
        totais.set(p.moeda, t);
      }
      // Totais por moeda (somar real com dólar sem câmbio seria errado).
      const porMoeda = [...totais].map(([moeda, t]) => ({
        moeda, valor: t.valor, id_valor: caderno.anotar({ valor: t.valor, unidade: moeda, fonte: "cálculo da carteira", descricao: `total em ${moeda}` }),
        resultado: t.valor - t.custo, id_resultado: caderno.anotar({ valor: t.valor - t.custo, unidade: moeda, fonte: "cálculo da carteira", descricao: `resultado em ${moeda}` }),
        resultado_pct: t.custo ? ((t.valor - t.custo) / t.custo) * 100 : 0,
        id_resultado_pct: caderno.anotar({ valor: t.custo ? ((t.valor - t.custo) / t.custo) * 100 : 0, unidade: "%", fonte: "cálculo da carteira", descricao: `resultado % em ${moeda}` }),
      }));
      return { posicoes: linhas, totais: porMoeda, quantidade_de_posicoes: posicoes.length,
        id_quantidade: caderno.anotar({ valor: posicoes.length, unidade: "un", fonte: "carteira", descricao: "número de posições" }) };
    },

    alertas: async () => {
      const lista = await base.alertas();
      return {
        alertas: lista.map((a) => ({ ...a, id_limite: caderno.anotar({ valor: a.limite, fonte: "alerta da pessoa", descricao: `limite do alerta ${a.id}` }) })),
        id_quantidade: caderno.anotar({ valor: lista.length, unidade: "un", fonte: "alertas", descricao: "número de alertas" }),
      };
    },

    origem_do_numero: async ({ id }) => {
      const n = caderno.numeros.get(id);
      if (!n) throw new Error(`número ${id} não existe nesta conversa`);
      if (!n.ref) return { id, descricao: n.descricao, fonte: n.fonte, observacao: "número calculado pelo Tickwell a partir de outros números" };
      const e = await base.origem(n.ref);
      return { id, fonte: e.fonte, ts_bolsa: e.tsBolsa, ts_chegada: e.tsChegada, atraso_declarado_ms: e.atrasoDeclaradoMs, correcoes: e.correcoes ?? [], invalido: !!e.invalido };
    },

    estado_das_fontes: async () => ({ fontes: await base.fontes() }),
  };

  return {
    caderno,
    definicoes: DEFINICOES,
    async chamar(nome, args = {}) {
      const f = funcoes[nome];
      if (!f) throw new Error(`ferramenta desconhecida: ${nome}`);
      return f(args ?? {});
    },
  };
}
