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
  /**
   * Setor de uma empresa dos EUA pelo código SIC da SEC, com os mesmos nomes do cadastro da CVM
   * quando há um equivalente (assim "Bancos" junta B3 e EUA na divisão por setor).
   */
  const FAIXAS_SIC = [
    [100, 999, "Agricultura"], [1000, 1299, "Extração Mineral"], [1300, 1399, "Petróleo e Gás"], [1400, 1499, "Extração Mineral"],
    [1500, 1799, "Construção Civil, Mat. Constr. e Decoração"], [2080, 2086, "Bebidas e Fumo"], [2100, 2199, "Bebidas e Fumo"], [2000, 2099, "Alimentos"],
    [2200, 2399, "Têxtil e Vestuário"], [2400, 2599, "Madeira e Móveis"], [2600, 2699, "Papel e Celulose"], [2700, 2799, "Mídia e Editoras"],
    [2830, 2836, "Farmacêutico e Higiene"], [2840, 2844, "Farmacêutico e Higiene"], [2800, 2899, "Químicos"], [2900, 2999, "Petróleo e Gás"],
    [3000, 3099, "Petroquímicos e Borracha"], [3100, 3199, "Têxtil e Vestuário"], [3200, 3299, "Construção Civil, Mat. Constr. e Decoração"],
    [3300, 3399, "Metalurgia e Siderurgia"], [3570, 3579, "Tecnologia"], [3660, 3679, "Tecnologia"], [3600, 3699, "Eletroeletrônicos"],
    [3840, 3851, "Equipamentos Médicos"], [3900, 3999, "Brinquedos e Lazer"], [3400, 3899, "Máquinas, Equipamentos, Veículos e Peças"],
    [4000, 4799, "Serviços Transporte e Logística"], [4800, 4899, "Telecomunicações"], [4900, 4919, "Energia Elétrica"], [4930, 4939, "Energia Elétrica"],
    [4991, 4991, "Energia Elétrica"], [4920, 4999, "Saneamento, Serv. Água e Gás"], [5000, 5999, "Comércio (Atacado e Varejo)"], [6020, 6029, "Bancos"], [6000, 6299, "Intermediação Financeira"],
    [6300, 6411, "Seguradoras e Corretoras"], [6500, 6553, "Imóveis"], [6798, 6798, "Imóveis"], [6770, 6770, "SPACs (empresas de aquisição)"],
    [6700, 6799, "Holdings e fundos"], [7000, 7099, "Hospedagem e Turismo"], [7370, 7379, "Tecnologia"], [7800, 7999, "Entretenimento"],
    [7200, 7699, "Serviços"], [8000, 8099, "Serviços Médicos"], [8200, 8299, "Educação"], [8700, 8799, "Serviços"],
  ];
  function setorSic(sic) {
    const n = Number(sic);
    if (!Number.isInteger(n) || n <= 0) return null;
    for (const [de, ate, nome] of FAIXAS_SIC) if (n >= de && n <= ate) return nome;
    return "Outros";
  }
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
      n: o.n, c: o.c, s: setorSic(o.sic), moeda: "USD", tipo: "ano", fimDre: o.fim, ref: o.ref || null,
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
  function alocacao({ linhas = [], caixa = 0, rendaFixa = 0, bens = 0 }, base, semBase, eua) {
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
      } else if (m === "EUA") {
        somar(pais, "Estados Unidos", v, t);
        // Base antiga, sem o código SIC: não dá para dizer quem é ETF; fica num grupo que diz isso.
        const comSic = eua && eua.l && Array.isArray(eua.campos) && eua.campos.includes("sic");
        const e = comSic ? daEua(eua, t) : null;
        somar(setor, e && e.s ? e.s : comSic ? "Sem setor na SEC (ETFs e outros)" : "Ações e ETFs dos EUA (setor ainda não carregado)", v, t);
      }
      else if (m === "Cripto") { somar(pais, "Cripto (sem país)", v, t); somar(setor, "Cripto", v, t); }
      else { somar(pais, "Moedas", v, t); somar(setor, "Moedas", v, t); }
    }
    const fixo = (caixa > 0 ? caixa : 0) + (rendaFixa > 0 ? rendaFixa : 0);
    if (fixo > 0) { somar(pais, "Brasil", fixo, null); somar(setor, "Caixa e renda fixa", fixo, null); }
    // Imóvel, conta, previdência e outros bens informados à mão; o país não é perguntado, então fica à parte.
    if (bens > 0) { somar(pais, "Bens fora da bolsa (sem país)", bens, null); somar(setor, "Bens fora da bolsa", bens, null); }
    const total = [...pais.values()].reduce((a, g) => a + g.valor, 0);
    const ordem = (m) => [...m.values()].sort((a, b) => b.valor - a.valor);
    return { total, pais: ordem(pais), setor: ordem(setor) };
  }

  // ---------- próximo resultado (prazos da Resolução CVM 80) ----------
  // ITR: até 45 dias depois do fim do trimestre. DFP: até 3 meses depois do fim do ano social.
  // É o prazo-limite da regra, não a data marcada pela empresa (que costuma entregar antes).
  const DIA = 86400000;
  const fimDoMes = (a, m) => new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10); // m de 1 a 12
  const somaDias = (iso, n) => new Date(Date.parse(iso) + n * DIA).toISOString().slice(0, 10);
  function somaMeses(iso, n) {
    const a = +iso.slice(0, 4), m = +iso.slice(5, 7), d = +iso.slice(8, 10);
    const alvo = new Date(Date.UTC(a, m - 1 + n, 1));
    const ultimo = +fimDoMes(alvo.getUTCFullYear(), alvo.getUTCMonth() + 1).slice(8, 10);
    // Prazo em meses vence no dia de mesmo número (31/12 + 3 meses = 31/03; 28/02 + 3 = 28/05);
    // se o mês não tem esse dia, fica o último dia do mês (conservador: nunca depois do prazo).
    return new Date(Date.UTC(alvo.getUTCFullYear(), alvo.getUTCMonth(), Math.min(d, ultimo))).toISOString().slice(0, 10);
  }
  /** Mês (1 a 12) em que fecha o ano social da empresa. Sem pista, dezembro (a grande maioria). */
  function mesFimAno(e) {
    if (e.tipo === "ano" && e.fimDre) return +e.fimDre.slice(5, 7);
    const ini = e.cresc && e.cresc.ini;
    if (ini) return ((+ini.slice(5, 7) + 10) % 12) + 1;
    return 12;
  }
  /**
   * O próximo demonstrativo que a empresa deve à CVM, com o prazo-limite.
   * `gerado` é o dia em que a base foi montada: o que venceu antes dele e não está na base ficou para trás.
   * estado: "previsto" (prazo ainda não chegou), "talvez" (venceu depois de a base ser montada:
   * pode já ter saído) ou "pendente" (venceu antes de a base ser montada e não estava nela).
   * Quando o primeiro prazo já passou, `seguinte` traz o próximo que ainda vai vencer (para o calendário,
   * que não deve perder a empresa só porque a base envelheceu).
   */
  function proximoResultado(e, hoje, gerado) {
    if (!e || !e.ref || !/^\d{4}-\d{2}-\d{2}$/.test(e.ref)) return null;
    const fimAno = mesFimAno(e);
    const depois = (ref) => {
      const alvo = somaMeses(ref.slice(0, 7) + "-01", 3);
      const periodo = fimDoMes(+alvo.slice(0, 4), +alvo.slice(5, 7));
      const tipo = +periodo.slice(5, 7) === fimAno ? "DFP" : "ITR";
      return { periodo, tipo, prazo: tipo === "DFP" ? somaMeses(periodo, 3) : somaDias(periodo, 45) };
    };
    const primeiro = depois(e.ref);
    // Um dia de folga: a entrega do último dia pode não ter entrado na base montada naquele dia.
    const estado = gerado && somaDias(primeiro.prazo, 1) < gerado ? "pendente" : primeiro.prazo < hoje ? "talvez" : "previsto";
    const r = { ...primeiro, estado };
    if (estado !== "previsto") {
      let p = primeiro;
      for (let i = 0; i < 8 && p.prazo < hoje; i++) p = depois(p.periodo);
      if (p.prazo >= hoje) r.seguinte = { ...p, estado: "previsto" };
    }
    return r;
  }
  /** "resultado do trimestre até set/2026" ou "balanço do ano até dez/2026". */
  const nomeResultado = (r) => (r.tipo === "DFP" ? "balanço do ano até " : "resultado do trimestre até ") + mesAno(r.periodo);

  /**
   * Eventos de calendário com o prazo do próximo resultado das empresas da B3 que a pessoa tem.
   * Só o que ainda vai vencer dentro da janela [hoje, ate]; empresa repetida (ON e PN) vira um evento só.
   */
  function eventosResultado(base, tickers, hoje, ate) {
    if (!base || !base.e || !base.t) return [];
    const por = new Map();
    for (const t of tickers) {
      const cnpj = base.t[t];
      const e = cnpj && base.e[cnpj];
      if (!e) continue;
      if (!por.has(cnpj)) por.set(cnpj, { e, cnpj, codigos: [] });
      if (!por.get(cnpj).codigos.includes(t)) por.get(cnpj).codigos.push(t);
    }
    const ev = [];
    for (const { e, cnpj, codigos } of por.values()) {
      const p = proximoResultado(e, hoje, base.gerado);
      const r = p && (p.estado === "previsto" ? p : p.seguinte);
      if (!r || r.prazo > ate) continue;
      ev.push({
        data: r.prazo, tipo: "resultado", valor: null, ativo: codigos[0],
        titulo: "Prazo do resultado: " + codigos.join(", "),
        detalhe: e.n + ": último dia que a CVM dá para o " + nomeResultado(r) + ". A empresa pode entregar antes.",
        chave: "resultado-" + cnpj.replace(/\D/g, "") + "-" + r.periodo,
      });
    }
    return ev.sort((a, b) => a.data.localeCompare(b.data) || a.titulo.localeCompare(b.titulo));
  }

  /** Junta os eventos do motor com os de resultado, na mesma ordem que o motor usa (atrasados primeiro). */
  function juntarEventos(motor, extra) {
    return [...(motor || []), ...(extra || [])].sort((a, b) => (!!a.atrasado === !!b.atrasado ? a.data.localeCompare(b.data) : a.atrasado ? -1 : 1));
  }

  /**
   * Põe os eventos de resultado no .ics do motor, antes do END:VCALENDAR, no mesmo formato do motor
   * (data inteira, aviso às 9h, linhas dobradas em 75 octetos, UID estável).
   */
  function icsComResultados(ics, eventos, agora, sufixo) {
    if (!ics || !eventos || !eventos.length || ics.indexOf("END:VCALENDAR") < 0) return ics;
    const quando = agora || new Date();
    const carimbo = quando.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
    const sequencia = Math.floor(quando.getTime() / 60000) - 29000000;
    const esc = (s) => String(s).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r\n|\r|\n/g, "\\n");
    const enc = new TextEncoder();
    const dobrar = (linha) => {
      if (enc.encode(linha).length <= 75) return linha;
      const partes = []; let atual = "", tam = 0;
      for (const ch of linha) {
        const n = enc.encode(ch).length;
        if (tam + n > (partes.length ? 74 : 75)) { partes.push(atual); atual = ""; tam = 0; }
        atual += ch; tam += n;
      }
      partes.push(atual);
      return partes.join("\r\n ");
    };
    const linhas = [];
    for (const e of eventos) {
      const d = e.data.replace(/-/g, "");
      const fim = somaDias(e.data, 1).replace(/-/g, "");
      linhas.push("BEGIN:VEVENT", "UID:" + e.chave + (sufixo ? "-" + sufixo : "") + "@koiward.com", "DTSTAMP:" + carimbo, "SEQUENCE:" + sequencia,
        "DTSTART;VALUE=DATE:" + d, "DTEND;VALUE=DATE:" + fim,
        "SUMMARY:" + esc(e.titulo), "DESCRIPTION:" + esc(e.detalhe), "TRANSP:TRANSPARENT",
        "BEGIN:VALARM", "ACTION:DISPLAY", "TRIGGER:PT9H", "DESCRIPTION:" + esc(e.titulo), "END:VALARM", "END:VEVENT");
    }
    const i = ics.lastIndexOf("END:VCALENDAR");
    return ics.slice(0, i) + linhas.map(dobrar).join("\r\n") + "\r\n" + ics.slice(i);
  }

  const api = { setorSic, proximoResultado, nomeResultado, eventosResultado, juntarEventos, icsComResultados, alocacao, setorCurto, linhasComparacao, daEua, crescLucroTexto, indicadores, periodo, periodoCresc, grande, pct, pctSinal, vezes, filtrar, setores, ehUnit, mesAno };
  if (typeof module === "object" && module.exports) module.exports = api;
  else raiz.KoiwardFund = api;
})(typeof window !== "undefined" ? window : globalThis);
