// Números das empresas pelos dados abertos da CVM: as contas do script que monta a base
// (scripts/fundamentos-lib.mjs) e as do app (app/fundamentos.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import vm from "node:vm";
import { periodoDre, numerosDre, numerosBalanco, dozeMeses, acoesCorrigidas, crescLucro, pctCresc, csv } from "../scripts/fundamentos-lib.mjs";

const raiz = new URL("../", import.meta.url);
const cx = { TextEncoder }; cx.globalThis = cx;
vm.runInNewContext(readFileSync(new URL("app/fundamentos.js", raiz), "utf8"), cx);
const K = cx.KoiwardFund;

// Linha de DRE como vem do CSV da CVM (valores em milhares).
const dre = (ordem, ini, fim, conta, desc, v) => ({ ORDEM_EXERC: ordem, DT_INI_EXERC: ini, DT_FIM_EXERC: fim, CD_CONTA: conta, DS_CONTA: desc, VL_CONTA: String(v), ESCALA_MOEDA: "MIL" });
const bal = (conta, desc, v, ordem = "ÚLTIMO") => ({ ORDEM_EXERC: ordem, CD_CONTA: conta, DS_CONTA: desc, VL_CONTA: String(v), ESCALA_MOEDA: "MIL" });

test("no ITR, o período da DRE é o acumulado do ano (não o trimestre), para o ano atual e o anterior", () => {
  const ls = [
    dre("ÚLTIMO", "2026-07-01", "2026-09-30", "3.01", "Receita de Venda de Bens e/ou Serviços", 100),
    dre("ÚLTIMO", "2026-01-01", "2026-09-30", "3.01", "Receita de Venda de Bens e/ou Serviços", 300),
    dre("PENÚLTIMO", "2025-01-01", "2025-09-30", "3.01", "Receita de Venda de Bens e/ou Serviços", 250),
    dre("PENÚLTIMO", "2025-07-01", "2025-09-30", "3.01", "Receita de Venda de Bens e/ou Serviços", 90),
  ];
  const u = periodoDre(ls, "U"), p = periodoDre(ls, "P");
  assert.equal(u.ini, "2026-01-01"); assert.equal(u.fim, "2026-09-30");
  assert.equal(numerosDre(u).receita, 300000);
  assert.equal(numerosDre(p).receita, 250000);
});

test("lucro: o dos donos da controladora; sem ele, o do período; sem a linha do período, continuadas + descontinuadas", () => {
  const base = (extras) => numerosDre(periodoDre([dre("ÚLTIMO", "2025-01-01", "2025-12-31", "3.01", "Receita de Venda", 1000), ...extras], "U"));
  assert.equal(base([
    dre("ÚLTIMO", "2025-01-01", "2025-12-31", "3.11", "Lucro/Prejuízo Consolidado do Período", 120),
    dre("ÚLTIMO", "2025-01-01", "2025-12-31", "3.11.01", "Atribuído a Sócios da Empresa Controladora", 100),
  ]).lucro, 100000);
  assert.equal(base([dre("ÚLTIMO", "2025-01-01", "2025-12-31", "3.11", "Lucro/Prejuízo do Período", 80)]).lucro, 80000);
  // Banco: a linha do período é a 3.09, e a da controladora a 3.09.01.
  assert.equal(base([
    dre("ÚLTIMO", "2025-01-01", "2025-12-31", "3.07", "Resultado Líquido das Operações Continuadas", 45849),
    dre("ÚLTIMO", "2025-01-01", "2025-12-31", "3.09", "Lucro/Prejuízo Consolidado do Período", 45849),
    dre("ÚLTIMO", "2025-01-01", "2025-12-31", "3.09.01", "Atribuído a Sócios da Empresa Controladora", 44857),
  ]).lucro, 44857000);
  // A Taesa no 3º tri de 2026 deixou a parte da controladora em zero, com o total preenchido.
  assert.equal(base([
    dre("ÚLTIMO", "2025-01-01", "2025-12-31", "3.11", "Lucro/Prejuízo Consolidado do Período", 1281517),
    dre("ÚLTIMO", "2025-01-01", "2025-12-31", "3.11.01", "Atribuído a Sócios da Empresa Controladora", 0),
  ]).lucro, 1281517000);
  // Sem a linha do período: a 3.10 (descontinuadas, zero) não pode virar o lucro.
  assert.equal(base([
    dre("ÚLTIMO", "2025-01-01", "2025-12-31", "3.09", "Resultado Líquido das Operações Continuadas", 1281517),
    dre("ÚLTIMO", "2025-01-01", "2025-12-31", "3.10", "Resultado Líquido de Operações Descontinuadas", 0),
  ]).lucro, 1281517000);
});

test("receita zero (holding de participações) vira sem dado, e o LPA declarado sai sem a escala da DRE", () => {
  const n = numerosDre(periodoDre([
    dre("ÚLTIMO", "2025-01-01", "2025-12-31", "3.01", "Receitas de Venda", 0),
    dre("ÚLTIMO", "2025-01-01", "2025-12-31", "3.11", "Lucro do Período", 9000),
    dre("ÚLTIMO", "2025-01-01", "2025-12-31", "3.99.01.01", "ON", 4.73),
  ], "U"));
  assert.equal(n.receita, null);
  assert.equal(n.lpaOn, 4.73);
});

test("balanço: patrimônio sem os minoritários, dívida = empréstimos de curto e longo prazo, caixa com aplicações", () => {
  const b = numerosBalanco(
    [bal("1", "Ativo Total", 1000), bal("1.01", "Ativo Circulante", 300), bal("1.01.01", "Caixa e Equivalentes de Caixa", 50), bal("1.01.02", "Aplicações Financeiras", 20), bal("1", "Ativo Total", 900, "PENÚLTIMO")],
    [bal("2", "Passivo Total", 1000), bal("2.01", "Passivo Circulante", 200), bal("2.01.04", "Empréstimos e Financiamentos", 60), bal("2.02", "Passivo Não Circulante", 300), bal("2.02.01", "Empréstimos e Financiamentos", 140),
      bal("2.03", "Patrimônio Líquido Consolidado", 500), bal("2.03.09", "Participação dos Acionistas Não Controladores", 40)]);
  assert.deepEqual(b, { ativo: 1000000, pl: 460000, divida: 200000, caixa: 70000, financeira: false });
});

test("banco (sem passivo circulante no plano de contas): sem dívida nem caixa", () => {
  const b = numerosBalanco([bal("1", "Ativo Total", 9000)], [bal("2", "Passivo Total", 9000), bal("2.01", "Passivos Financeiros ao Valor Justo", 100), bal("2.07", "Patrimônio Líquido Consolidado", 700)]);
  assert.equal(b.financeira, true);
  assert.equal(b.divida, null);
  assert.equal(b.pl, 700000);
});

test("12 meses = ano fechado + acumulado deste ano − mesmo acumulado do ano passado", () => {
  const anual = { ini: "2025-01-01", fim: "2025-12-31", receita: 1000, lucro: 100, ebit: 150 };
  const r = dozeMeses(anual, { ini: "2026-01-01", fim: "2026-09-30", receita: 800, lucro: 90, ebit: 120 }, { ini: "2025-01-01", fim: "2025-09-30", receita: 700, lucro: 70, ebit: 100 });
  assert.deepEqual(r, { ini: null, fim: "2026-09-30", receita: 1100, lucro: 120, ebit: 170, tipo: "12m" });
  // Exercício que não fecha com o acumulado (empresa mudou o fim do ano): fica o ano fechado.
  assert.equal(dozeMeses(anual, { ini: "2026-03-01", fim: "2026-08-31", receita: 1 }, { ini: "2025-03-01", fim: "2025-08-31", receita: 1 }).tipo, "ano");
  assert.equal(dozeMeses(anual, null, null).tipo, "ano");
});

test("ações: composição do capital em milhares é corrigida pelo LPA que a empresa declarou", () => {
  // Vale: 4.072.366 no arquivo, mas lucro / LPA dá uns 4,07 bilhões.
  assert.equal(acoesCorrigidas(4072366, { lucro: 31e9, lpaOn: 7.61 }, 195e9), 4072366000);
  // Petrobras já vem em unidades.
  assert.equal(acoesCorrigidas(12888732761, { lucro: 36.6e9, lpaOn: 2.84 }, 505e9), 12888732761);
  // Sem LPA: patrimônio por ação absurdo indica milhares.
  assert.equal(acoesCorrigidas(15416487, null, 90.9e9), 15416487000);
  assert.equal(acoesCorrigidas(0, null, 1), null);
});

test("crescimento do lucro: % só com lucro nos dois períodos; senão diz o que aconteceu", () => {
  assert.deepEqual(crescLucro(132, 100), { pct: 32, sinal: null });
  assert.deepEqual(crescLucro(-5, 100), { pct: null, sinal: "prejuizo" });
  assert.deepEqual(crescLucro(5, -100), { pct: null, sinal: "lucro" });
  assert.equal(pctCresc(1, 0), null);
  assert.equal(K.crescLucroTexto({ lucSinal: "prejuizo" }), "virou prejuízo");
  assert.equal(K.crescLucroTexto({ luc: 32 }), "+32,0%");
});

test("CSV da CVM: Windows-1252 e filtro antes de montar a linha", () => {
  const buf = Buffer.from("CD_CONTA;DS_CONTA\n3.01;Receita de Venda de Bens e/ou Servi\xe7os\n9.99;fora\n", "latin1");
  const ls = csv(buf, (r) => r.CD_CONTA.startsWith("3"));
  assert.equal(ls.length, 1);
  assert.equal(ls[0].DS_CONTA, "Receita de Venda de Bens e/ou Serviços");
});

const empresa = { n: "Exemplo SA", c: ["EXMP3", "EXMP4"], s: "Energia Elétrica", tipo: "12m", fimDre: "2026-09-30", ref: "2026-09-30", rec: 1000e6, luc: 150e6, ebit: 250e6, pl: 1000e6, at: 3000e6, div: 800e6, cx: 300e6, acoes: 100e6, cresc: { ini: "2026-01-01", fim: "2026-09-30", iniAnt: "2025-01-01", fimAnt: "2025-09-30", rec: 10, luc: 20 } };

test("indicadores: margem, ROE, dívida líquida, por ação, P/L e P/VP com a cotação da tela", () => {
  const i = K.indicadores(empresa, 30, "EXMP3");
  assert.equal(i.margem, 0.15);
  assert.equal(i.roe, 0.15);
  assert.equal(i.divLiq, 500e6);
  assert.equal(i.divLiqPl, 0.5);
  assert.equal(i.lpa, 1.5);
  assert.equal(i.vpa, 10);
  assert.equal(i.pl, 20);
  assert.equal(i.pvp, 3);
  // Unit: nada por papel.
  const u = K.indicadores(empresa, 90, "EXMP11");
  assert.equal(u.lpa, null); assert.equal(u.pl, null);
  // Prejuízo: P/L não existe, e o app diz por quê.
  const p = K.indicadores({ ...empresa, luc: -10e6 }, 30, "EXMP3");
  assert.equal(p.pl, null); assert.equal(p.plNegativo, true);
  // Patrimônio negativo: ROE e dívida/patrimônio sem dado (dividir por negativo engana).
  const n = K.indicadores({ ...empresa, pl: -5e6 }, 30, "EXMP3");
  assert.equal(n.roe, null); assert.equal(n.divLiqPl, null); assert.equal(n.pvp, null);
});

test("textos: valores grandes, períodos e %", () => {
  assert.equal(K.grande(497549e6), "R$ 498 bi");
  assert.equal(K.grande(12.34e6), "R$ 12,3 mi");
  assert.equal(K.grande(-6.8e6), "−R$ 6,8 mi");
  assert.equal(K.grande(null), "sem dado");
  assert.equal(K.periodo(empresa), "12 meses até set/2026");
  assert.equal(K.periodoCresc(empresa.cresc), "jan a set/2026 contra jan a set/2025");
  assert.equal(K.periodoCresc({ ini: "2025-03-01", fim: "2026-02-28", iniAnt: "2024-03-01", fimAnt: "2025-02-28" }), "mar/2025 a fev/2026 contra mar/2024 a fev/2025");
  assert.equal(K.pct(0.1534), "15,3%");
  assert.equal(K.pctSinal(-33.3), "−33,3%");
  assert.equal(K.pct(-0.000178), "−0,02%");
});

test("filtro: critérios em %, empresa sem o dado não passa, ordem escolhida", () => {
  const base = { e: {
    a: { ...empresa, n: "Alfa", rec: 500e6, luc: 100e6, pl: 400e6 }, // ROE 25%, margem 20%
    b: { ...empresa, n: "Beta", rec: 2000e6, luc: 100e6, pl: 1000e6, s: "Bancos", div: null, cx: null, fin: 1 }, // ROE 10%, margem 5%
    c: { ...empresa, n: "Gama", rec: 800e6, luc: -10e6, cresc: null }, // prejuízo
  } };
  assert.deepEqual(K.filtrar(base, { ordem: "receita" }).map((x) => x.e.n).join(",").split(","), ["Beta", "Gama", "Alfa"]);
  assert.deepEqual(K.filtrar(base, { roe: "15", ordem: "roe" }).map((x) => x.e.n).join(",").split(","), ["Alfa"]);
  assert.deepEqual(K.filtrar(base, { lucroPositivo: true, ordem: "margem" }).map((x) => x.e.n).join(",").split(","), ["Alfa", "Beta"]);
  assert.deepEqual(K.filtrar(base, { divLiqPl: "2" }).map((x) => x.e.n).join(",").split(",").sort(), ["Alfa", "Gama"]); // banco sem dívida não passa
  assert.deepEqual(K.filtrar(base, { crescLuc: "10" }).map((x) => x.e.n).join(",").split(",").sort(), ["Alfa", "Beta"]);
  assert.deepEqual(K.filtrar(base, { setor: "Bancos" }).map((x) => x.e.n).join(",").split(","), ["Beta"]);
  assert.deepEqual([...K.setores(base)], ["Bancos", "Energia Elétrica"]);
  // Saiu do prejuízo: passa em qualquer "cresceu ao menos" e vem primeiro na ordem de crescimento.
  base.e.d = { ...empresa, n: "Delta", cresc: { luc: null, lucSinal: "lucro" } };
  assert.deepEqual(K.filtrar(base, { crescLuc: "500", ordem: "crescLuc" }).map((x) => x.e.n).join(",").split(","), ["Delta"]);
  assert.equal(K.filtrar(base, { ordem: "crescLuc" })[0].e.n, "Delta");
  base.e.d.cresc = { luc: null, lucSinal: "prejuizo" };
  assert.equal(K.filtrar(base, { crescLuc: "-100" }).some((x) => x.e.n === "Delta"), false);
});

test("a base publicada no app tem atribuição ODbL e o formato que o app lê", { skip: !existsSync(new URL("app/fundamentos.json", raiz)) }, () => {
  const b = JSON.parse(readFileSync(new URL("app/fundamentos.json", raiz), "utf8"));
  assert.match(b.licenca, /Open Database License/);
  assert.ok(b.fontes.some((f) => /CVM/.test(f)));
  for (const [t, cnpj] of Object.entries(b.t)) assert.ok(b.e[cnpj] && b.e[cnpj].c.includes(t), t);
  for (const e of Object.values(b.e)) if (e.doc) assert.match(e.doc.url, /^https:\/\/www\.rad\.cvm\.gov\.br\//);
  const f = JSON.parse(readFileSync(new URL("app/fatos.json", raiz), "utf8"));
  assert.match(f.licenca, /Open Database License/);
  for (const lista of Object.values(f.f)) for (const [d, a, u] of lista) {
    assert.match(d, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(a.length > 0 && a.length <= 200);
    assert.match(u, /^https:\/\/www\.rad\.cvm\.gov\.br\//);
  }
});

test("EUA: linha compacta da SEC vira o mesmo formato da B3, em dólar, com link para os relatórios anuais na SEC", () => {
  const base = { campos: ["n", "c", "ini", "fim", "rec", "luc", "ebit", "pl", "at", "acoes", "crescRec", "crescLuc", "lucSinal", "iniAnt", "fimAnt", "cik", "ref", "diluida"],
    l: [["Apple Inc.", ["AAPL"], "2024-09-29", "2025-09-27", 416161e6, 112010e6, 133050e6, 73733e6, 359e9, 15004697000, 6.4, 19.5, null, "2023-10-01", "2024-09-28", 320193, "2025-09-27", 1],
      ["Berkshire Hathaway", ["BRK-B", "BRK-A"], "2025-01-01", "2025-12-31", 1, 1, null, 1, 1, null, null, null, null, null, null, 1067983, "2025-12-31", null]] };
  const e = K.daEua(base, "AAPL");
  assert.equal(e.moeda, "USD");
  assert.equal(e.div, null);
  assert.equal(e.acoesDiluidas, true);
  assert.equal(e.doc.url, "https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=320193&type=10-K");
  assert.equal(K.periodo(e), "ano fiscal até set/2025");
  assert.equal(K.grande(e.rec, "USD"), "US$ 416 bi");
  const i = K.indicadores(e, 250, "AAPL");
  assert.ok(Math.abs(i.lpa - 7.465) < 0.01);
  assert.ok(Math.abs(i.pl - 250 / 7.465) < 0.1);
  assert.equal(K.daEua(base, "MSFT"), null);
  // Código digitado com ponto acha a classe certa.
  assert.equal(K.daEua(base, "brk.b").n, "Berkshire Hathaway");
});

test("comparador: linhas lado a lado, com traço para quem não tem demonstrativos e unit sem P/L", () => {
  const l = K.linhasComparacao([{ t: "EXMP3", e: empresa, preco: 30 }, { t: "BTC", e: null }, { t: "EXMP11", e: empresa, preco: 90 }]);
  const linha = (r) => [...l.find((x) => x.rotulo === r).valores];
  assert.deepEqual(linha("Período"), ["12 m até set/26", "—", "12 m até set/26"]);
  assert.deepEqual(linha("P/L"), ["20,0x", "—", "unit"]);
  assert.deepEqual(linha("ROE"), ["15,0%", "—", "15,0%"]);
  assert.deepEqual(linha("Dívida líq. / patrimônio"), ["0,5x", "—", "0,5x"]);
});

test("alocação por setor e país: setor da CVM, BDR como exterior, o resto diz que não tem setor, soma fecha", () => {
  const base = { t: { PETR4: "1", TAEE11: "2" }, e: { 1: { s: "Petróleo e Gás" }, 2: { s: "Emp. Adm. Part. - Energia Elétrica" } } };
  const r = K.alocacao({ linhas: [
    { t: "PETR4", v: 500, m: "B3" }, { t: "TAEE11", v: 200, m: "B3" }, { t: "HGLG11", v: 100, m: "B3" }, { t: "AAPL34", v: 50, m: "B3" },
    { t: "AAPL", v: 300, m: "EUA" }, { t: "BTC", v: 150, m: "Cripto" }, { t: "ZERO3", v: 0, m: "B3" },
  ], caixa: 100, rendaFixa: 100 }, base);
  assert.equal(r.total, 1500);
  const s = Object.fromEntries(Array.from(r.setor, (g) => [g.nome, g.valor]));
  assert.deepEqual(s, { "Petróleo e Gás": 500, "Energia Elétrica": 200, "Fundos, FIIs e ETFs (sem setor)": 100, "BDRs (sem setor)": 50, "Ações e ETFs dos EUA (setor ainda não carregado)": 300, Cripto: 150, "Caixa e renda fixa": 200 });
  const p = Object.fromEntries(Array.from(r.pais, (g) => [g.nome, g.valor]));
  assert.deepEqual(p, { Brasil: 1000, "Exterior, por BDR": 50, "Estados Unidos": 300, "Cripto (sem país)": 150 });
  assert.equal(r.pais[0].nome, "Brasil");
  // Sem a base da CVM ainda: tudo da B3 fica sem setor, mas a conta fecha.
  const sem = K.alocacao({ linhas: [{ t: "PETR4", v: 10, m: "B3" }] }, null);
  assert.equal(sem.setor[0].nome, "Sem setor na CVM");
});

test("revisão: banco sem dívida/patrimônio no comparador, 'sem dado' com cotação, ETF de fora como exterior, base ausente sem citar a CVM", () => {
  const l = K.linhasComparacao([{ t: "EXMP3", e: { ...empresa, fin: 1, div: null, cx: null }, preco: 30 }, { t: "EXMP4", e: { ...empresa, pl: -5e6 }, preco: 30 }]);
  const linha = (r) => [...l.find((x) => x.rotulo === r).valores];
  assert.equal(linha("Dívida líq. / patrimônio")[0], "não se aplica");
  assert.equal(linha("P/VP")[1], "sem dado");
  const r = K.alocacao({ linhas: [{ t: "IVVB11", v: 10, m: "B3" }, { t: "HASH11", v: 5, m: "B3" }, { t: "PETR4", v: 20, m: "B3" }] }, null, true);
  const p = Object.fromEntries(Array.from(r.pais, (g) => [g.nome, g.valor]));
  assert.deepEqual(p, { "Exterior, por ETF da B3": 10, "Cripto (sem país)": 5, Brasil: 20 });
  assert.equal(r.setor.some((g) => /CVM/.test(g.nome)), false);
});

test("próximo resultado: ITR em 45 dias, DFP em 3 meses, ano social fora de dezembro", () => {
  const base = { ref: "2026-09-30", tipo: "12m", fimDre: "2026-09-30", cresc: { ini: "2026-01-01" } };
  assert.deepEqual({ ...K.proximoResultado(base, "2026-12-15", "2026-12-15") }, { periodo: "2026-12-31", tipo: "DFP", prazo: "2027-03-31", estado: "previsto" });
  const tri = { ref: "2026-06-30", tipo: "12m", cresc: { ini: "2026-01-01" } };
  assert.deepEqual({ ...K.proximoResultado(tri, "2026-08-01", "2026-08-01") }, { periodo: "2026-09-30", tipo: "ITR", prazo: "2026-11-14", estado: "previsto" });
  // Ano social de abril a março: dezembro é trimestre, março é o fim do ano.
  const abril = { ref: "2026-09-30", tipo: "12m", cresc: { ini: "2026-04-01" } };
  assert.equal(K.proximoResultado(abril, "2026-12-15", "2026-12-15").tipo, "ITR");
  const abril2 = { ref: "2026-12-31", tipo: "12m", cresc: { ini: "2026-04-01" } };
  assert.deepEqual({ ...K.proximoResultado(abril2, "2027-01-10", "2027-01-10") }, { periodo: "2027-03-31", tipo: "DFP", prazo: "2027-06-30", estado: "previsto" });
  // Ano que fecha em fevereiro: o trimestre de agosto vence em novembro.
  const marco = { ref: "2026-08-31", tipo: "12m", cresc: { ini: "2026-03-01" } };
  assert.deepEqual({ ...K.proximoResultado(marco, "2026-12-15", "2026-12-15") }, { periodo: "2026-11-30", tipo: "ITR", prazo: "2027-01-14", estado: "previsto" });
});

test("próximo resultado: pendente se venceu antes da base, talvez se venceu depois", () => {
  const atrasada = { ref: "2026-06-30", tipo: "12m", cresc: { ini: "2026-01-01" } };
  assert.equal(K.proximoResultado(atrasada, "2026-12-15", "2026-12-15").estado, "pendente");
  // Prazo 14/11; base montada em 10/11 e hoje 20/11: pode já ter saído.
  assert.equal(K.proximoResultado(atrasada, "2026-11-20", "2026-11-10").estado, "talvez");
  // Entrega no último dia pode não ter entrado na base montada no dia seguinte: não acusa.
  assert.equal(K.proximoResultado(atrasada, "2026-11-15", "2026-11-15").estado, "talvez");
  assert.equal(K.proximoResultado({ ref: "x" }, "2026-12-15", "2026-12-15"), null);
});

test("eventos de resultado: um por empresa, só os que vencem na janela, .ics no formato do motor", () => {
  const base = { gerado: "2026-12-15", t: { PETR3: "33.000.167/0001-01", PETR4: "33.000.167/0001-01", GFSA3: "1" },
    e: { "33.000.167/0001-01": { n: "PETROBRAS", ref: "2026-09-30", tipo: "12m", cresc: { ini: "2026-01-01" } },
      "1": { n: "GAFISA", ref: "2026-03-31", tipo: "12m", cresc: { ini: "2026-01-01" } } } };
  const todos = K.eventosResultado(base, ["PETR4", "PETR3", "GFSA3", "XPTO3"], "2026-12-15", "2027-04-13");
  // A Gafisa está com o ITR de junho pendente, mas o prazo seguinte (DFP de 2026) ainda entra.
  assert.deepEqual(todos.map((e) => e.titulo).join(" | "), "Prazo do resultado: GFSA3 | Prazo do resultado: PETR4, PETR3");
  const ev = todos.filter((e) => /PETR/.test(e.titulo));
  assert.equal(ev[0].titulo, "Prazo do resultado: PETR4, PETR3");
  assert.equal(ev[0].data, "2027-03-31");
  assert.equal(ev[0].chave, "resultado-33000167000101-2026-12-31");
  assert.equal(K.eventosResultado(base, ["PETR4"], "2026-12-15", "2027-03-30").length, 0);
  const junto = K.juntarEventos([{ data: "2026-12-01", atrasado: true }, { data: "2027-04-01" }], ev);
  assert.deepEqual(junto.map((e) => e.data).join(","), "2026-12-01,2027-03-31,2027-04-01");
  const ics = K.icsComResultados("BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n", ev, new Date("2026-12-15T12:00:00Z"));
  assert.match(ics, /BEGIN:VEVENT\r\nUID:resultado-33000167000101-2026-12-31@koiward\.com\r\n/);
  assert.match(ics, /SUMMARY:Prazo do resultado: PETR4\\, PETR3\r\n/);
  assert.match(ics, /END:VEVENT\r\nEND:VCALENDAR\r\n$/);
  for (const l of ics.split("\r\n")) assert.ok(new TextEncoder().encode(l).length <= 75, l);
  assert.equal(K.icsComResultados("X", [], new Date()), "X");
});

test("próximo resultado: base velha não tira a empresa do calendário; ano em fevereiro vence no dia 28", () => {
  const petro = { ref: "2026-09-30", tipo: "12m", cresc: { ini: "2026-01-01" } };
  const r = K.proximoResultado(petro, "2027-04-05", "2026-12-15");
  assert.equal(r.estado, "talvez");
  assert.deepEqual({ ...r.seguinte }, { periodo: "2027-03-31", tipo: "ITR", prazo: "2027-05-15", estado: "previsto" });
  const base = { gerado: "2026-12-15", t: { PETR4: "1" }, e: { "1": { n: "PETROBRAS", ...petro } } };
  const ev = K.eventosResultado(base, ["PETR4"], "2027-04-05", "2027-08-02");
  assert.equal(ev.length, 1);
  assert.equal(ev[0].data, "2027-05-15");
  const fev = { ref: "2026-11-30", tipo: "12m", cresc: { ini: "2026-03-01" } };
  assert.deepEqual({ ...K.proximoResultado(fev, "2026-12-20", "2026-12-20") }, { periodo: "2027-02-28", tipo: "DFP", prazo: "2027-05-28", estado: "previsto" });
  const ics = K.icsComResultados("BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n", ev, new Date("2027-04-05T12:00:00Z"), "a1b2c3d4");
  assert.match(ics, /UID:resultado-1-2027-03-31-a1b2c3d4@koiward\.com\r\n/);
});

test("alocação: bens fora da bolsa entram como grupo próprio, sem país", () => {
  const r = K.alocacao({ linhas: [{ t: "BTC", v: 100, m: "Cripto" }], caixa: 0, rendaFixa: 0, bens: 300 }, null, false);
  assert.equal(r.total, 400);
  assert.equal(r.setor[0].nome, "Bens fora da bolsa");
  assert.equal(r.pais[0].nome, "Bens fora da bolsa (sem país)");
});

test("setor dos EUA pelo SIC da SEC, com os nomes da CVM quando há equivalente", () => {
  assert.equal(K.setorSic(3571), "Tecnologia");
  assert.equal(K.setorSic(7372), "Tecnologia");
  assert.equal(K.setorSic(3674), "Tecnologia");
  assert.equal(K.setorSic(6021), "Bancos");
  assert.equal(K.setorSic(2834), "Farmacêutico e Higiene");
  assert.equal(K.setorSic(2911), "Petróleo e Gás");
  assert.equal(K.setorSic(3711), "Máquinas, Equipamentos, Veículos e Peças");
  assert.equal(K.setorSic(4911), "Energia Elétrica");
  assert.equal(K.setorSic(6798), "Imóveis");
  assert.equal(K.setorSic(9995), "Outros");
  assert.equal(K.setorSic(null), null);
  const eua = { campos: ["n", "c", "sic"], l: [["Apple", ["AAPL"], 3571], ["JPMorgan", ["JPM"], 6021]] };
  assert.equal(K.daEua(eua, "AAPL").s, "Tecnologia");
  const r = K.alocacao({ linhas: [{ t: "AAPL", v: 100, m: "EUA" }, { t: "JPM", v: 50, m: "EUA" }, { t: "VOO", v: 30, m: "EUA" }] }, null, false, eua);
  assert.deepEqual(r.setor.map((g) => g.nome).join("|"), "Tecnologia|Bancos|Sem setor na SEC (ETFs e outros)");
});

test("setor dos EUA: base antiga sem SIC não chama ação de ETF; bebidas 2086 e geração 4991", () => {
  const antiga = { campos: ["n", "c"], l: [["Apple", ["AAPL"]]] };
  const r = K.alocacao({ linhas: [{ t: "AAPL", v: 100, m: "EUA" }] }, null, false, antiga);
  assert.equal(r.setor[0].nome, "Ações e ETFs dos EUA (setor ainda não carregado)");
  assert.equal(K.setorSic(2086), "Bebidas e Fumo");
  assert.equal(K.setorSic(4991), "Energia Elétrica");
  assert.equal(K.setorSic(7510), "Serviços");
});
