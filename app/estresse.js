// Teste de estresse: "e se o mercado cair?". A pessoa escolhe a queda (ou alta) de cada parte e
// do dólar, e a conta diz o que acontece com a carteira dela. Não usa preço de mercado nenhum:
// é a carteira de hoje com choques hipotéticos, por isso não depende de dado licenciado.
// Mesma divisão do quadro do dólar (/dolar.js).
(function (raiz) {
  "use strict";
  const BDR = /^[A-Z]{4}(3[2-5]|39)F?$/;
  const ESTAVEL = new Set(["USDT", "USDC", "DAI", "PYUSD", "FDUSD", "TUSD", "USDE"]);
  const NOMES = { br: "Bolsa no Brasil", eua: "Bolsa lá fora (inclui BDRs e ETFs de fora)", cripto: "Cripto", dolar: "Dólar e stablecoins", fixo: "Renda fixa e caixa", outros: "Outros (sem mudança)" };
  const MIN = -100, MAX = 500;
  // ETFs da B3 que seguem ativos de fora: andam com a bolsa americana (ou a cripto) e com o dólar,
  // não com a bolsa brasileira. Lista feita à mão; ETF que não está aqui conta como bolsa no Brasil.
  const ETF_FORA = { IVVB11: "eua", SPXI11: "eua", NASD11: "eua", WRLD11: "eua", XINA11: "eua", HASH11: "cripto", QBTC11: "cripto", BITH11: "cripto", QETH11: "cripto", ETHE11: "cripto" };


  // Cenários prontos, todos hipotéticos (números redondos, não repetem nenhuma crise de verdade).
  const PRONTOS = [
    { id: "tudo10", nome: "Tudo cai 10%", choques: { br: -10, eua: -10, cripto: -10, dolar: 0 } },
    { id: "brasil", nome: "Crise no Brasil", choques: { br: -30, eua: 0, cripto: 0, dolar: 20 } },
    { id: "fora", nome: "Crise lá fora", choques: { br: -20, eua: -25, cripto: -40, dolar: 10 } },
  ];

  function grupoDe(x) {
    const t = String(x.t).toUpperCase().replace(/-USD$/, "");
    if (t === "EURBRL") return null; // euro: fica como está (antes de olhar o mercado, que pode vir errado de uma lista)
    if (ESTAVEL.has(t) || t === "USDBRL") return "dolar";
    if (x.m === "B3" && ETF_FORA[t]) return ETF_FORA[t];
    if (x.m === "Cripto") return "cripto";
    if (x.m === "B3" && BDR.test(t)) return "eua";
    if (x.m === "EUA" || x.moeda === "USD") return "eua";
    if (x.m === "B3") return "br";
    return null; // outros mercados (euro, por exemplo): fica como está, com aviso
  }

  /**
   * @param e.linhas  posições em reais: [{ t, v, m, moeda }]
   * @param e.choques em %: { br, eua, cripto, dolar }; eua e cripto são em dólar, e o dólar multiplica por cima
   */
  function cenario({ linhas = [], caixa = 0, rendaFixa = 0, choques = {} }) {
    const ch = (k) => { const v = Number(choques[k]); return Number.isFinite(v) ? Math.max(MIN, Math.min(MAX, v)) / 100 : 0; };
    const limitados = Object.keys(choques).filter((k) => Number.isFinite(Number(choques[k])) && (Number(choques[k]) < MIN || Number(choques[k]) > MAX));
    const fator = { br: 1 + ch("br"), eua: (1 + ch("eua")) * (1 + ch("dolar")), cripto: (1 + ch("cripto")) * (1 + ch("dolar")), dolar: 1 + ch("dolar") };
    const grupos = {}, ativos = [], fora = [];
    const somar = (g, antes, depois) => { grupos[g] = grupos[g] || { grupo: g, nome: NOMES[g], antes: 0, depois: 0 }; grupos[g].antes += antes; grupos[g].depois += depois; };
    for (const x of linhas) {
      const v = Number(x.v);
      if (!Number.isFinite(v) || v === 0) continue; // negativo é posição vendida: o mesmo choque, com sinal trocado no resultado
      const g = grupoDe(x);
      if (!g) { fora.push(String(x.t)); somar("outros", v, v); continue; }
      const depois = v * fator[g];
      somar(g, v, depois);
      ativos.push({ t: String(x.t), grupo: g, antes: v, depois, diferenca: depois - v });
    }
    const fixo = Math.max(0, Number(caixa) || 0) + Math.max(0, Number(rendaFixa) || 0);
    if (fixo > 0) somar("fixo", fixo, fixo);
    const c2 = (v) => Math.round(v * 100) / 100;
    const lista = ["br", "eua", "cripto", "dolar", "fixo", "outros"].filter((k) => grupos[k]).map((k) => ({
      ...grupos[k], antes: c2(grupos[k].antes), depois: c2(grupos[k].depois), diferenca: c2(grupos[k].depois - grupos[k].antes) }));
    const antes = c2(lista.reduce((s, g) => s + g.antes, 0)), depois = c2(lista.reduce((s, g) => s + g.depois, 0));
    return {
      antes, depois, diferenca: c2(depois - antes), pct: antes > 0 ? ((depois - antes) / antes) * 100 : 0,
      grupos: lista,
      // Os três ativos que mais pesam no resultado (em reais), para a pessoa saber onde está o risco.
      maiores: ativos.sort((a, b) => Math.abs(b.diferenca) - Math.abs(a.diferenca)).slice(0, 3).filter((a) => Math.abs(a.diferenca) >= 0.005)
        .map((a) => ({ ...a, antes: c2(a.antes), depois: c2(a.depois), diferenca: c2(a.diferenca) })),
      fora,
      limitados,
    };
  }

  const api = { cenario, PRONTOS, grupoDe, MIN, MAX };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  raiz.KoiwardEstresse = api;
})(typeof window !== "undefined" ? window : globalThis);
