// Exposição real ao dólar: quanto do patrimônio sobe e desce junto com o dólar.
// Conta feita no aparelho, com os valores em reais que a Carteira já mostra.
(function (raiz) {
  "use strict";
  const BDR = /^[A-Z]{4}(3[2-5]|39)F?$/; // mesmo padrão de src/motor/ir.js
  const ESTAVEL = new Set(["USDT", "USDC", "DAI", "PYUSD", "FDUSD", "TUSD", "USDE"]);
  // ETFs da B3 que seguem ativos de fora: andam com o dólar. Mesma lista de /estresse.js.
  // Lista feita à mão; ETF que não está aqui conta como bolsa no Brasil.
  const ETF_FORA = { IVVB11: "eua", SPXI11: "eua", NASD11: "eua", WRLD11: "eua", XINA11: "eua", HASH11: "cripto", QBTC11: "cripto", BITH11: "cripto", QETH11: "cripto", ETHE11: "cripto" };

  /**
   * @param {{linhas: Array<{t: string, v: number, m: string}>, caixa?: number, rendaFixa?: number}} e
   *   linhas: posições em reais (v) com o mercado do app (m: "B3", "EUA", "Cripto"...) e a moeda da cotação (moeda)
   */
  function exposicao({ linhas = [], caixa = 0, rendaFixa = 0 }) {
    const grupos = { eua: [], bdr: [], etf: [], cripto: [], estavel: [] };
    let total = Math.max(0, Number(caixa) || 0) + Math.max(0, Number(rendaFixa) || 0);
    for (const x of linhas) {
      const v = Number(x.v);
      if (!(v > 0)) continue; // vendida a descoberto ou sem preço: fora da conta
      total += v;
      const t = String(x.t).toUpperCase().replace(/-USD$/, "");
      if (ESTAVEL.has(t)) grupos.estavel.push({ t, v });
      else if (x.m === "Cripto") grupos.cripto.push({ t, v });
      else if (/^(USD|EUR)BRL$/.test(t)) { if (t.startsWith("USD")) grupos.estavel.push({ t, v }); }
      else if (x.m === "B3" && BDR.test(t)) grupos.bdr.push({ t, v });
      else if (x.m === "B3" && ETF_FORA[t]) (ETF_FORA[t] === "cripto" ? grupos.cripto : grupos.etf).push({ t, v });
      // Fora da B3, ou cotado em dólar (ETF americano lançado em reais, por exemplo).
      else if (x.m === "EUA" || x.moeda === "USD") grupos.eua.push({ t, v });
    }
    const NOMES = { eua: "Ações, ETFs e outros cotados em dólar", bdr: "BDRs na B3", etf: "ETFs da B3 de índices de fora", cripto: "Cripto cotada em dólar, inclusive ETFs da B3", estavel: "Dólar e stablecoins" };
    const partes = Object.entries(grupos).filter(([, l]) => l.length).map(([k, l]) => ({
      grupo: k, nome: NOMES[k],
      valor: Math.round(l.reduce((s, x) => s + x.v, 0) * 100) / 100,
      ativos: l.sort((a, b) => b.v - a.v).map((x) => x.t),
    })).sort((a, b) => b.valor - a.valor);
    const dolar = Math.round(partes.reduce((s, p) => s + p.valor, 0) * 100) / 100;
    return {
      total: Math.round(total * 100) / 100,
      dolar,
      pct: total > 0 ? (dolar / total) * 100 : 0,
      partes,
      // Se o dólar subir 10% e nada mais mudar, quanto o patrimônio muda em reais.
      dezPorCento: Math.round(dolar * 0.1 * 100) / 100,
    };
  }

  const api = { exposicao };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  raiz.KoiwardDolar = api;
})(typeof window !== "undefined" ? window : globalThis);
