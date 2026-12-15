// Números das empresas da B3 a partir de app/fundamentos.json (dados abertos da CVM, ODbL).
// Tudo aqui é conta sobre o que a empresa declarou; o preço vem da cotação que a pessoa já tem.
// Nada aqui diz se é bom ou ruim: o app mostra o número e de onde ele veio.
(function (raiz) {
  "use strict";
  const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
  const mesAno = (iso) => (iso ? MES[+iso.slice(5, 7) - 1] + "/" + iso.slice(0, 4) : "");
  const divide = (a, b) => (a == null || b == null || !isFinite(a) || !isFinite(b) || b <= 0 ? null : a / b);

  /** Units (final 11) juntam várias ações num papel só: conta por ação não vale para elas. */
  const ehUnit = (ticker) => /11$/.test(ticker || "");

  /** Os indicadores de uma empresa. `preco` é opcional (sem ele, sem P/L e P/VP). */
  function indicadores(e, preco, ticker) {
    if (!e) return null;
    const porAcao = e.acoes > 0 && !ehUnit(ticker);
    const divLiq = e.div == null || e.cx == null ? null : e.div - e.cx;
    const lpa = porAcao && e.luc != null ? e.luc / e.acoes : null;
    const vpa = porAcao && e.pl != null ? e.pl / e.acoes : null;
    return {
      margem: divide(e.luc, e.rec),
      margemEbit: divide(e.ebit, e.rec),
      roe: divide(e.luc, e.pl),
      divLiq,
      divLiqPl: divLiq == null ? null : divide(divLiq, e.pl),
      lpa, vpa,
      pl: preco > 0 && lpa > 0 ? preco / lpa : null,
      plNegativo: preco > 0 && lpa != null && lpa <= 0,
      pvp: preco > 0 && vpa > 0 ? preco / vpa : null,
      crescRec: e.cresc ? e.cresc.rec : null,
      crescLuc: e.cresc ? e.cresc.luc : null,
      lucSinal: e.cresc ? e.cresc.lucSinal || null : null,
    };
  }

  /** "12 meses até set/2026" ou "ano até dez/2025". */
  function periodo(e) {
    return (e.tipo === "12m" ? "12 meses até " : e.moeda === "USD" ? "ano fiscal até " : "ano até ") + mesAno(e.fimDre);
  }

  /**
   * Empresa dos EUA a partir de app/fundamentos-eua.json (linhas compactas; os nomes dos campos vêm
   * no próprio arquivo). Devolve o mesmo formato das empresas da B3, em dólar, sem dívida nem caixa.
   */
  function daEua(base, ticker) {
    if (!base || !Array.isArray(base.l)) return null;
    if (!base._idx) {
      base._idx = new Map();
      for (const l of base.l) for (const c of l[1]) base._idx.set(c, l);
    }
    const l = base._idx.get(String(ticker || "").toUpperCase().replace(/\./g, "-"));
    if (!l) return null;
    const o = Object.fromEntries(base.campos.map((k, i) => [k, l[i]]));
    const cik = String(o.cik);
    return {
      n: o.n, c: o.c, s: null, moeda: "USD", tipo: "ano", fimDre: o.fim, ref: o.ref || null,
      rec: o.rec, luc: o.luc, ebit: o.ebit, pl: o.pl, at: o.at, div: null, cx: null, acoes: o.acoes, acoesDiluidas: o.diluida === 1,
      cresc: o.crescRec == null && o.crescLuc == null && !o.lucSinal ? null : { ini: o.ini, fim: o.fim, iniAnt: o.iniAnt, fimAnt: o.fimAnt, rec: o.crescRec, luc: o.crescLuc, lucSinal: o.lucSinal },
      // A lista de relatórios anuais (10-K) da empresa na SEC: o documento exato de cada número
      // não vem nos dados que o script usa, então o link não finge apontar para ele.
      doc: /^\d{1,10}$/.test(cik) ? { tipo: "10-K", url: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=" + cik + "&type=10-K" } : null,
    };
  }
  /** "jan a set/2026 contra jan a set/2025" (ou "ano até dez/2025 contra o ano anterior"). */
  function periodoCresc(c) {
    if (!c || !c.ini || !c.fim) return "";
    const mesmoAno = c.ini.slice(0, 4) === c.fim.slice(0, 4);
    const um = (i, f) => (mesmoAno ? MES[+i.slice(5, 7) - 1] + " a " + mesAno(f) : mesAno(i) + " a " + mesAno(f));
    return um(c.ini, c.fim) + " contra " + (c.iniAnt && c.fimAnt ? um(c.iniAnt, c.fimAnt) : "o mesmo período anterior");
  }

  /** R$ 497,5 bi / R$ 12,3 mi / R$ 950 mil. */
  function grande(v, moeda) {
    if (v == null || !isFinite(v)) return "sem dado";
    const s = v < 0 ? "−" : "", a = Math.abs(v), m = moeda === "USD" ? "US$ " : "R$ ";
    const f = (x, suf) => s + m + x.toLocaleString("pt-BR", { maximumFractionDigits: x >= 100 ? 0 : 1 }) + " " + suf;
    if (a >= 1e12) return f(a / 1e12, "tri");
    if (a >= 1e9) return f(a / 1e9, "bi");
    if (a >= 1e6) return f(a / 1e6, "mi");
    if (a >= 1e3) return f(a / 1e3, "mil");
    return s + m + a.toLocaleString("pt-BR", { maximumFractionDigits: 0 });
  }
  /** 15,3% / −0,02% (perto de zero ganha mais uma casa, para não virar um "-0,0%" sem sentido). */
  const pct = (x, casas = 1) => {
    if (x == null || !isFinite(x)) return "sem dado";
    const v = x * 100, c = Math.abs(v) < 0.1 && v !== 0 ? 2 : casas;
    return (v < 0 ? "−" : "") + Math.abs(v).toLocaleString("pt-BR", { maximumFractionDigits: c, minimumFractionDigits: c }) + "%";
  };
  const pctSinal = (x) => (x == null ? "sem dado" : (x > 0 ? "+" : x < 0 ? "−" : "") + Math.abs(x).toLocaleString("pt-BR", { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + "%");
  /** Texto do crescimento do lucro: %, ou se virou prejuízo / saiu dele. */
  const crescLucroTexto = (c) => (!c ? "sem dado" : c.lucSinal === "prejuizo" ? "virou prejuízo" : c.lucSinal === "lucro" ? "saiu do prejuízo" : c.luc == null ? "sem base" : pctSinal(c.luc));
  const vezes = (x) => (x == null || !isFinite(x) ? "sem dado" : (x < 0 ? "−" : "") + Math.abs(x).toLocaleString("pt-BR", { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + "x");

  /**
   * Filtra a base. `crit`: { roe, margem, crescLuc, divLiqPl (máximo), setor, ordem }.
   * Valores em %, como a pessoa digita (roe: 15 = 15%). Empresa sem o dado não passa num
   * critério que a pessoa ligou: sem número, não dá para dizer que atende.
   */
  function filtrar(base, crit) {
    const out = [];
    const min = (v, lim) => lim == null || lim === "" || (v != null && v * 100 >= +lim);
    for (const [cnpj, e] of Object.entries(base.e || {})) {
      const i = indicadores(e);
      if (crit.setor && e.s !== crit.setor) continue;
      if (!min(i.roe, crit.roe) || !min(i.margem, crit.margem)) continue;
      // Quem saiu do prejuízo cresceu mais que qualquer %: entra; quem virou prejuízo não entra.
      if (!(crit.crescLuc == null || crit.crescLuc === "" || i.lucSinal === "lucro" || (i.crescLuc != null && i.crescLuc >= +crit.crescLuc))) continue;
      if (!(crit.divLiqPl == null || crit.divLiqPl === "" || (i.divLiqPl != null && i.divLiqPl <= +crit.divLiqPl))) continue;
      if (crit.lucroPositivo && !(e.luc > 0)) continue;
      out.push({ cnpj, e, i });
    }
    const chave = { roe: (x) => x.i.roe, margem: (x) => x.i.margem, crescLuc: (x) => (x.i.lucSinal === "lucro" ? Infinity : x.i.crescLuc), divLiqPl: (x) => (x.i.divLiqPl == null ? null : -x.i.divLiqPl), receita: (x) => x.e.rec }[crit.ordem || "receita"];
    out.sort((a, b) => {
      const va = chave(a), vb = chave(b);
      if (va == null && vb == null) return a.e.n.localeCompare(b.e.n, "pt-BR");
      if (va == null) return 1;
      if (vb == null) return -1;
      return vb - va;
    });
    return out;
  }

  /** Setores que aparecem na base, em ordem alfabética. */
  const setores = (base) => [...new Set(Object.values(base.e || {}).map((e) => e.s).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));


  /**
   * Linhas da tabela "lado a lado" do comparador. `entradas`: [{ t, e, preco }] (e pode ser null:
   * cripto, ETF ou fundo, que não têm demonstrativos). Cada linha: { rotulo, valores: [texto] }.
   */
  function linhasComparacao(entradas) {
    const cel = (f) => entradas.map(({ t, e, preco }) => (e ? f(e, indicadores(e, preco, t), t, preco) : "—"));
    const G = (e, v) => grande(v, e.moeda);
    return [
      { rotulo: "Período", valores: cel((e) => (e.tipo === "12m" ? "12 m até " : "ano até ") + mesAno(e.fimDre).replace(/\/20(\d\d)$/, "/$1")) },
      { rotulo: "Receita", valores: cel((e) => G(e, e.rec)) },
      { rotulo: "Lucro", valores: cel((e) => G(e, e.luc)) },
      { rotulo: "Margem líquida", valores: cel((e, i) => pct(i.margem)) },
      { rotulo: "ROE", valores: cel((e, i) => pct(i.roe)) },
      { rotulo: "Dívida líq. / patrimônio", valores: cel((e, i) => (e.fin ? "não se aplica" : e.div == null || i.divLiqPl == null ? "sem dado" : vezes(i.divLiqPl))) },
      { rotulo: "Lucro cresceu", valores: cel((e) => crescLucroTexto(e.cresc)) },
      { rotulo: "P/L", valores: cel((e, i, t, preco) => (ehUnit(t) ? "unit" : i.pl != null ? vezes(i.pl) : i.plNegativo ? "lucro negativo" : preco > 0 ? "sem dado" : "sem cotação")) },
      { rotulo: "P/VP", valores: cel((e, i, t, preco) => (ehUnit(t) ? "unit" : i.pvp != null ? vezes(i.pvp) : preco > 0 ? "sem dado" : "sem cotação")) },
    ];
  }

  const BDR = /^[A-Z]{4}(3[2-5]|39)F?$/; // mesmo padrão de app/dolar.js e src/motor/ir.js
  /** "Emp. Adm. Part. - Energia Elétrica" (holding do setor, como a CVM chama) vira "Energia Elétrica". */
  const setorCurto = (s) => String(s || "").replace(/^Emp\. Adm\. Part\. - /, "").trim();
  /**
   * Onde está o dinheiro, por país e por setor. `linhas`: [{ t, v (em reais), m (mercado) }];
   * `caixa` e `rendaFixa` em reais. Setor das ações da B3 pelo cadastro da CVM; o que não tem
   * setor conhecido fica num grupo que diz isso, para a soma fechar em 100%.
   */
  // Mesma lista de app/dolar.js: ETFs da B3 de índices de fora e de cripto.
  const ETF_FORA = { IVVB11: "eua", SPXI11: "eua", NASD11: "eua", WRLD11: "eua", XINA11: "eua", HASH11: "cripto", QBTC11: "cripto", BITH11: "cripto", QETH11: "cripto", ETHE11: "cripto" };
  function alocacao({ linhas = [], caixa = 0, rendaFixa = 0 }, base, semBase) {
    const pais = new Map(), setor = new Map();
    const somar = (m, nome, v, t) => { const g = m.get(nome) || { nome, valor: 0, ativos: [] }; g.valor += v; if (t) g.ativos.push(t); m.set(nome, g); };
    for (const { t, v, m } of linhas) {
      if (!(v > 0)) continue;
      const tt = String(t || "").replace(/F$/, "");
      if (m === "B3" && BDR.test(t)) { somar(pais, "Exterior, por BDR", v, t); somar(setor, "BDRs (sem setor)", v, t); continue; }
      if (m === "B3" && ETF_FORA[tt] === "eua") { somar(pais, "Exterior, por ETF da B3", v, t); somar(setor, "Fundos, FIIs e ETFs (sem setor)", v, t); continue; }
      if (m === "B3" && ETF_FORA[tt] === "cripto") { somar(pais, "Cripto (sem país)", v, t); somar(setor, "Cripto", v, t); continue; }
      if (m === "B3" && semBase) { somar(pais, "Brasil", v, t); somar(setor, "Ações e fundos da B3 (setor ainda não carregado)", v, t); continue; }
      if (m === "B3") {
        somar(pais, "Brasil", v, t);
        const c = base && base.t ? base.t[tt] : null, e = c ? base.e[c] : null;
        somar(setor, e && e.s ? setorCurto(e.s) : /11$/.test(tt) ? "Fundos, FIIs e ETFs (sem setor)" : "Sem setor na CVM", v, t);
      } else if (m === "EUA") { somar(pais, "Estados Unidos", v, t); somar(setor, "Ações e ETFs dos EUA (sem setor)", v, t); }
      else if (m === "Cripto") { somar(pais, "Cripto (sem país)", v, t); somar(setor, "Cripto", v, t); }
      else { somar(pais, "Moedas", v, t); somar(setor, "Moedas", v, t); }
    }
    const fixo = (caixa > 0 ? caixa : 0) + (rendaFixa > 0 ? rendaFixa : 0);
    if (fixo > 0) { somar(pais, "Brasil", fixo, null); somar(setor, "Caixa e renda fixa", fixo, null); }
    const total = [...pais.values()].reduce((a, g) => a + g.valor, 0);
    const ordem = (m) => [...m.values()].sort((a, b) => b.valor - a.valor);
    return { total, pais: ordem(pais), setor: ordem(setor) };
  }

  const api = { alocacao, setorCurto, linhasComparacao, daEua, crescLucroTexto, indicadores, periodo, periodoCresc, grande, pct, pctSinal, vezes, filtrar, setores, ehUnit, mesAno };
  if (typeof module === "object" && module.exports) module.exports = api;
  else raiz.KoiwardFund = api;
})(typeof window !== "undefined" ? window : globalThis);
