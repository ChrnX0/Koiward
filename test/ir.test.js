// Imposto de renda estimado a partir dos lançamentos (src/motor/ir.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { apurarIR, classeProvavel, vencimentoDarf } from "../src/motor/ir.js";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador, Compartilhado } from "../src/worker/koiward.js";

let id = 1;
const l = (ativo, tipo, quantidade, preco, data, extra = {}) => ({ id: id++, ativo, tipo, quantidade, preco, data, taxas: 0, moeda: "BRL", ...extra });
const mes = (r, m) => r.meses.find((x) => x.mes === m);

test("classe pelo código e vencimento do DARF (último dia útil do mês seguinte)", () => {
  assert.equal(classeProvavel("PETR4", "BRL"), "acao");
  assert.equal(classeProvavel("AAPL34", "BRL"), "bdr");
  assert.equal(classeProvavel("HGLG11", "BRL"), "?");
  assert.equal(classeProvavel("BTC", "USD"), "cripto");
  assert.equal(classeProvavel("AAPL", "USD"), "exterior");
  assert.equal(vencimentoDarf("2026-11"), "2026-12-30"); // Agenda Tributária: 31/12 não é dia útil
  assert.equal(vencimentoDarf("2024-02"), "2024-03-28"); // 29/03/2024 foi Sexta-feira da Paixão (Agenda Tributária)
  assert.equal(vencimentoDarf("2018-04"), "2018-05-30"); // 31/05/2018 foi Corpus Christi (Agenda Tributária)
  assert.equal(vencimentoDarf("2028-01"), "2028-02-25"); // 28 e 29/02/2028 são segunda e terça de Carnaval
  assert.equal(vencimentoDarf("2027-01"), "2027-02-26"); // 28/02/2027 é domingo
});

test("ações: vendas até R$ 20 mil no mês são isentas; acima, 15% menos o IR na fonte", () => {
  const isento = apurarIR([l("PETR4", "compra", 1000, 13, "2026-10-01"), l("PETR4", "venda", 1000, 15, "2026-10-20")]);
  assert.deepEqual(mes(isento, "2026-10").acoes, { vendas: 15000, isento: true });
  assert.equal(mes(isento, "2026-10").imposto, 0);

  const pago = apurarIR([l("VALE3", "compra", 1000, 27, "2026-11-03"), l("VALE3", "venda", 1000, 30, "2026-11-20")]);
  const m = mes(pago, "2026-11");
  assert.equal(m.comum.base, 3000);
  assert.equal(m.imposto, 450);
  assert.equal(m.irrf, 1.5); // 0,005% de 30.000
  assert.deepEqual(m.darf6015, { valor: 448.5, acumulaParaOProximo: 0, vence: "2026-12-30" });
});

test("prejuízo: mês isento também guarda prejuízo; compensa no mês seguinte e não vence", () => {
  const r = apurarIR([
    l("ITUB4", "compra", 1000, 30, "2026-08-01"), l("ITUB4", "venda", 300, 28, "2026-08-10"), // venda de 8.400 (isenta), prejuízo 600
    l("ITUB4", "venda", 700, 36, "2026-09-10"), // venda de 25.200, ganho 4.200
  ]);
  assert.equal(mes(r, "2026-08").acoes.isento, true);
  assert.equal(mes(r, "2026-09").comum.prejuizoUsado, 600);
  assert.equal(mes(r, "2026-09").comum.base, 3600);
  assert.equal(mes(r, "2026-09").imposto, 540);
  assert.equal(r.prejuizos.comum, 0);
});

test("taxas entram no custo e saem da venda (preço médio ponderado)", () => {
  const r = apurarIR([l("WEGE3", "compra", 1000, 40, "2026-07-01", { taxas: 10 }), l("WEGE3", "venda", 1000, 45, "2026-07-30", { taxas: 10 })]);
  assert.equal(mes(r, "2026-07").comum.ganho, 4980);
});

test("day trade: 20%, sem isenção, com 1% na fonte; prejuízo comum não compensa day trade", () => {
  const r = apurarIR([
    l("BBAS3", "compra", 100, 20, "2026-05-02"), l("BBAS3", "venda", 100, 18, "2026-05-10"), // prejuízo comum de 200
    l("PETR4", "compra", 100, 10, "2026-06-05"), l("PETR4", "venda", 100, 11, "2026-06-05"), // day trade de 100
  ]);
  const m = mes(r, "2026-06");
  assert.equal(m.daytrade.ganho, 100);
  assert.equal(m.daytrade.prejuizoUsado, 0);
  assert.equal(m.imposto, 20);
  assert.equal(m.irrf, 1);
  assert.equal(r.prejuizos.comum, 200);
  assert.ok(r.avisos.some((a) => /mesma corretora/.test(a)));
});

test("DARF abaixo de R$ 10 soma no mês seguinte", () => {
  const r = apurarIR([
    l("ABEV3", "compra", 2000, 12.5, "2026-03-02"), l("ABEV3", "venda", 2000, 12.53, "2026-03-20"), // venda 25.060, ganho 60
    l("ABEV3", "compra", 2000, 12.5, "2026-04-02"), l("ABEV3", "venda", 2000, 12.53, "2026-04-21"),
  ]);
  // 60 × 15% = 9,00; menos 1,253 de IR na fonte (0,005% de 25.060) = 7,747: fica para abril.
  assert.deepEqual(mes(r, "2026-03").darf6015, { valor: 0, acumulaParaOProximo: 7.75, vence: "2026-04-30" });
  assert.equal(mes(r, "2026-04").darf6015.valor, 15.49); // 7,747 + 7,747
});

test("final 11 sem classe fica de fora com aviso; como FII paga 20% e não tem isenção; ETF também não tem", () => {
  const ops = [l("HGLG11", "compra", 100, 150, "2026-02-01"), l("HGLG11", "venda", 100, 160, "2026-02-20")];
  const sem = apurarIR(ops);
  assert.deepEqual(sem.semClasse, ["HGLG11"]);
  assert.ok(sem.avisos.some((a) => /HGLG11/.test(a)));
  const fii = apurarIR(ops, { classes: { HGLG11: "fii" } });
  assert.equal(mes(fii, "2026-02").fii.base, 1000);
  assert.equal(mes(fii, "2026-02").imposto, 200);
  const etf = apurarIR([l("BOVA11", "compra", 100, 120, "2026-02-01"), l("BOVA11", "venda", 100, 130, "2026-02-20")], { classes: { BOVA11: "etf" } });
  assert.equal(mes(etf, "2026-02").acoes.isento, false); // venda de 13.000, mas ETF não tem a isenção
  assert.equal(mes(etf, "2026-02").imposto, 150);
});

test("cripto em dólar: converte pela PTAX do dia; acima de R$ 35 mil de vendas no mês, 15% e DARF 4600", () => {
  const ptax = (d) => ({ "2026-06-01": 5, "2026-06-20": 5.5 })[d] ?? null;
  const r = apurarIR([
    l("BTC", "compra", 1, 40000, "2026-06-01", { moeda: "USD" }),
    l("BTC", "venda", 1, 46000, "2026-06-20", { moeda: "USD" }),
  ], { ptax });
  const c = mes(r, "2026-06").cripto;
  assert.equal(c.vendas, 253000);
  assert.equal(c.ganho, 53000);
  assert.equal(c.isento, false);
  assert.equal(c.imposto, 7950);
  assert.deepEqual(c.darf4600, { valor: 7950, vence: "2026-07-31" });
  const semDolar = apurarIR([l("BTC", "compra", 1, 40000, "2026-06-01", { moeda: "USD" })], { ptax: () => null });
  assert.ok(semDolar.avisos.some((a) => /Sem o dólar/.test(a)));
});

test("ponta a ponta: /api/ir usa a PTAX do cofre compartilhado para a cripto e aceita a classe dita pela pessoa", async () => {
  const agora = Date.UTC(2026, 11, 14, 22, 0);
  const IPEA = { value: [
    { VALDATA: "2026-06-01T00:00:00-03:00", VALVALOR: 5 },
    { VALDATA: "2026-06-19T00:00:00-03:00", VALVALOR: 5.5 }, // sexta; a venda é no sábado
    { VALDATA: "2026-12-11T00:00:00-03:00", VALVALOR: 5.7407 },
  ] };
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => agora,
    __fetch: async () => ({ ok: true, status: 200, type: "basic", text: async () => JSON.stringify(IPEA) }) };
  const compartilhado = new Compartilhado({ storage: { sql: criarSqlDeTeste() } }, env);
  env.COMPARTILHADO = { idFromName: (n) => n, get: () => compartilhado };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  const pedir = async (metodo, caminho, corpo) => (await co.fetch(new Request(`https://interno${caminho}`, {
    method: metodo, headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined,
  }))).json();
  await pedir("POST", "/api/lancamentos", { ativo: "BTC", tipo: "compra", quantidade: 1, preco: 40000, data: "2026-06-01", moeda: "USD" });
  await pedir("POST", "/api/lancamentos", { ativo: "BTC", tipo: "venda", quantidade: 1, preco: 46000, data: "2026-06-20", moeda: "USD" });
  await pedir("POST", "/api/lancamentos", { ativo: "HGLG11", tipo: "compra", quantidade: 100, preco: 150, data: "2026-06-02" });
  await pedir("POST", "/api/lancamentos", { ativo: "HGLG11", tipo: "venda", quantidade: 100, preco: 160, data: "2026-06-25" });
  let ir = await pedir("GET", "/api/ir");
  assert.equal(mes(ir, "2026-06").cripto.ganho, 53000);
  assert.deepEqual(ir.semClasse, ["HGLG11"]);
  assert.match(ir.aviso, /Estimativa/);
  assert.equal((await pedir("POST", "/api/ir/classe", { ativo: "HGLG11", classe: "fundo" })).erro.includes("classe deve ser"), true);
  await pedir("POST", "/api/ir/classe", { ativo: "hglg11", classe: "fii" });
  ir = await pedir("GET", "/api/ir");
  assert.deepEqual(ir.semClasse, []);
  assert.equal(mes(ir, "2026-06").fii.base, 1000);
});
