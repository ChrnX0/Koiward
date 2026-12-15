// Aporte que aproxima a carteira dos alvos da própria pessoa, só com compras.
// A conta é por classe (nunca por ativo): ela diz quanto pôr em cada classe, não o que comprar.
//
// Como divide: enche primeiro a classe que está mais longe do alvo, em pontos percentuais,
// até ela empatar com a segunda; aí as duas sobem juntas, e assim por diante. É a divisão que
// deixa a maior distância do alvo, depois do aporte, a menor possível sem vender nada.
// Em conta: cada classe k fica com max(v_k, g_k − μ), em que g_k = alvo_k × (total + aporte)
// e μ é o mesmo para todas (a "linha d'água").
(function (raiz) {
  "use strict";

  /**
   * @param {{atual: Object<string, number>, alvos: Object<string, number>, aporte: number}} e
   *   atual: valor de hoje por classe, em reais (negativos contam como 0)
   *   alvos: alvo por classe, em % (somando 100)
   *   aporte: reais a dividir
   * @returns {{classes: Array, total: number, depois: number, maiorAntes: number, maiorDepois: number,
   *   paraZerar: number|null, inalcancaveis: string[], sobra: number}|{erro: string}}
   */
  function dividir({ atual, alvos, aporte }) {
    const nomes = [...new Set([...Object.keys(alvos || {}), ...Object.keys(atual || {})])];
    const somaAlvos = nomes.reduce((s, k) => s + Math.max(0, Number(alvos?.[k]) || 0), 0);
    if (!(somaAlvos > 0)) return { erro: "sem-alvos" };
    const bruto0 = Number(aporte);
    const A = Number.isFinite(bruto0) ? Math.max(0, Math.round(bruto0 * 100) / 100) : 0;
    const c = nomes.map((k) => ({
      classe: k,
      hoje: Math.max(0, Number(atual?.[k]) || 0),
      alvo: Math.max(0, Number(alvos?.[k]) || 0) / somaAlvos, // fração, normalizada
    }));
    const T = c.reduce((s, x) => s + x.hoje, 0), T2 = T + A;

    // Falta de cada classe para o alvo no total novo; acha a linha d'água μ.
    for (const x of c) x.falta = x.alvo * T2 - x.hoje;
    const ordem = c.filter((x) => x.falta > 0).sort((a, b) => b.falta - a.falta);
    let mu = 0;
    if (A > 0 && ordem.length) {
      // Com as n primeiras subindo juntas: Σ(falta_i − μ) = A  →  μ = (Σfalta_i − A)/n.
      let soma = 0;
      for (let n = 1; n <= ordem.length; n++) {
        soma += ordem[n - 1].falta;
        mu = (soma - A) / n;
        const proxima = n < ordem.length ? ordem[n].falta : 0;
        if (mu >= proxima) break;
      }
      mu = Math.max(0, mu);
    }
    const bruto = c.map((x) => (A > 0 ? Math.max(0, x.falta - mu) : 0));

    // Centavos inteiros, somando exatamente o aporte (maior resto primeiro).
    const somaBruta = bruto.reduce((s, v) => s + v, 0);
    const alvoCent = Math.round((somaBruta > 0 ? Math.min(A, somaBruta) : 0) * 100);
    const cent = bruto.map((v) => Math.floor(v * 100 + 1e-6));
    let resto = alvoCent - cent.reduce((s, v) => s + v, 0);
    const porResto = bruto.map((v, i) => [v * 100 - cent[i], i]).filter(([, i]) => bruto[i] > 0).sort((a, b) => b[0] - a[0]);
    for (let j = 0; resto > 0 && porResto.length; j = (j + 1) % porResto.length, resto--) cent[porResto[j][1]]++;

    const pp = (v, tot) => (tot > 0 ? (v / tot) * 100 : 0);
    const classes = c.map((x, i) => {
      const aqui = cent[i] / 100, fica = x.hoje + aqui;
      return {
        classe: x.classe,
        hoje: x.hoje,
        aporte: aqui,
        alvoPct: x.alvo * 100,
        pctHoje: pp(x.hoje, T),
        pctDepois: pp(fica, T2),
      };
    });
    const distAntes = (x) => (T > 0 ? Math.abs(x.pctHoje - x.alvoPct) : x.alvoPct);
    const distDepois = (x) => (T2 > 0 ? Math.abs(x.pctDepois - x.alvoPct) : x.alvoPct);
    const maiorAntes = classes.reduce((m, x) => Math.max(m, distAntes(x)), 0);
    const maiorDepois = classes.reduce((m, x) => Math.max(m, distDepois(x)), 0);

    // Aporte mínimo para todas chegarem ao alvo só comprando.
    // Classe com alvo 0 e valor > 0 nunca chega a 0% comprando: fica de fora da conta.
    const inalcancaveis = c.filter((x) => x.alvo === 0 && x.hoje > 0).map((x) => x.classe);
    let paraZerar = null;
    if (!inalcancaveis.length) {
      const nivel = c.filter((x) => x.alvo > 0).reduce((m, x) => Math.max(m, x.hoje / x.alvo), 0);
      paraZerar = Math.max(0, Math.ceil((nivel - T) * 100 - 1e-6) / 100);
    }
    return {
      classes,
      total: T,
      depois: T2,
      maiorAntes,
      maiorDepois,
      paraZerar,
      inalcancaveis,
      sobra: Math.round((A - cent.reduce((s, v) => s + v, 0) / 100) * 100) / 100,
    };
  }

  const api = { dividir };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  raiz.KoiwardAporte = api;
})(typeof window !== "undefined" ? window : globalThis);
