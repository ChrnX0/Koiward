// Simulador antes de vender: mesma apuração do imposto, com e sem a venda. Contas à mão.
import { test } from "node:test";
import assert from "node:assert/strict";
import { simularVenda, inicioDoProximoMes } from "../src/motor/simular-venda.js";

let id = 0;
const l = (ativo, tipo, quantidade, preco, data, extra = {}) => ({ id: ++id, ativo, tipo, quantidade, preco, taxas: 0, data, moeda: "BRL", ...extra });

test("simular: próximo mês, virada de ano", () => {
  assert.equal(inicioDoProximoMes("2026-12-15"), "2027-01-01");
  assert.equal(inicioDoProximoMes("2026-02-28"), "2026-03-01");
});

test("simular: venda pequena de ação fica isenta", () => {
  const r = simularVenda([l("PETR4", "compra", 1000, 30, "2026-01-05")], { ativo: "PETR4", quantidade: 500, preco: 38, data: "2026-12-15" });
  assert.equal(r.bruto, 19000);
  assert.equal(r.custo, 15000);
  assert.equal(r.ganho, 4000);
  assert.equal(r.impostoMensal, 0);
  assert.equal(r.irrfRetido, 0); // 0,005% de 19 mil = 0,95, abaixo de R$ 1
  assert.equal(r.liquido, 19000);
  assert.equal(r.isencao.dentro, true);
  assert.equal(r.isencao.cabe, 20000);
  assert.equal(r.proximoMes, null);
});

test("simular: venda que passa de R$ 20 mil paga 15% do ganho, e o mês seguinte não mudaria nada", () => {
  const r = simularVenda([l("PETR4", "compra", 1000, 30, "2026-01-05")], { ativo: "PETR4", quantidade: 1000, preco: 38, taxas: 10, data: "2026-12-15" });
  // bruto 38.000, taxas 10, custo 30.000 → ganho 7.990; imposto 1.198,50; IRRF 1,90 (0,005% de 38 mil)
  assert.equal(r.ganho, 7990);
  assert.equal(r.impostoMensal, 1198.5);
  assert.equal(r.irrfRetido, 1.9);
  assert.equal(r.darfAMais, 1196.6);
  assert.equal(r.recebe, 37988.1);
  assert.equal(r.liquido, 38000 - 10 - 1198.5);
  assert.equal(r.isencao.estoura, true);
  assert.equal(r.proximoMes, null); // sozinha, também passaria de 20 mil
  assert.equal(r.vence, "2027-01-29");
});

test("simular: venda que estoura a isenção por causa de outra venda do mês aponta o mês seguinte", () => {
  const ls = [l("PETR4", "compra", 1000, 30, "2026-01-05"), l("VALE3", "compra", 100, 50, "2026-01-05"), l("VALE3", "venda", 100, 60, "2026-12-02")];
  // Antes: vendas 6.000, ganho 1.000, isento. Com PETR4 (500 × 38 = 19.000): vendas 25.000 → paga 15% de 1.000 + 4.000.
  const r = simularVenda(ls, { ativo: "PETR4", quantidade: 500, preco: 38, data: "2026-12-15" });
  assert.equal(r.isencao.antes, 6000);
  assert.equal(r.isencao.estoura, true);
  assert.equal(r.isencao.cabe, 14000);
  assert.equal(r.isencao.quantidadeQueCabe, Math.floor(14000 / 38 * 1e8) / 1e8);
  assert.equal(r.impostoMensal, 750);
  assert.deepEqual(r.proximoMes, { data: "2027-01-01", imposto: 0, economia: 750 });
});

test("simular: venda com prejuízo gera prejuízo para abater depois e não paga", () => {
  const r = simularVenda([l("MGLU3", "compra", 10000, 10, "2026-01-05")], { ativo: "MGLU3", quantidade: 10000, preco: 6, data: "2026-12-15" });
  assert.equal(r.ganho, -40000);
  assert.equal(r.impostoMensal, 3); // só o IRRF de 0,005% sobre os R$ 60 mil, retido mesmo com prejuízo
  assert.equal(r.irrfRetido, 3);
  assert.equal(r.darfAMais, 0);
  assert.equal(r.prejuizoGerado, 40000);
});

test("simular: ganho abate prejuízo acumulado de meses anteriores", () => {
  const ls = [l("MGLU3", "compra", 1000, 10, "2026-01-05"), l("MGLU3", "venda", 1000, 5, "2026-03-10"), l("PETR4", "compra", 1000, 30, "2026-01-05")];
  // Março: vendas 5.000 (isento), prejuízo 5.000. Dezembro: PETR4 1000 × 38 = 38.000, ganho 8.000 − 5.000 = 3.000 → 450.
  const r = simularVenda(ls, { ativo: "PETR4", quantidade: 1000, preco: 38, data: "2026-12-15" });
  assert.equal(r.prejuizoUsado, 5000);
  assert.equal(r.impostoMensal, 450);
});

test("simular: FII não tem isenção e paga 20%", () => {
  const r = simularVenda([l("HGLG11", "compra", 10, 150, "2026-01-05")], { ativo: "HGLG11", quantidade: 10, preco: 170, data: "2026-12-15" }, { classes: { HGLG11: "fii" } });
  assert.equal(r.ganho, 200);
  assert.equal(r.impostoMensal, 40);
  assert.equal(r.isencao, null);
});

test("simular: compra e venda no mesmo dia é day trade (20%)", () => {
  const r = simularVenda([l("PETR4", "compra", 100, 30, "2026-12-15")], { ativo: "PETR4", quantidade: 100, preco: 31, data: "2026-12-15" });
  assert.equal(r.daytrade, true);
  assert.equal(r.ganho, 100);
  assert.equal(r.impostoMensal, 20);
  assert.equal(r.isencao, null);
});

test("simular: cripto em dólar converte pela PTAX e tem isenção de R$ 35 mil", () => {
  const ls = [l("BTC", "compra", 1, 20000, "2026-01-05", { moeda: "USD" })];
  const ptax = () => 5;
  const r = simularVenda(ls, { ativo: "BTC", quantidade: 0.5, preco: 30000, data: "2026-12-15" }, { ptax });
  // 0,5 × 30.000 × 5 = 75.000 vendidos; custo 0,5 × 20.000 × 5 = 50.000; ganho 25.000 → 15% = 3.750
  assert.equal(r.bruto, 75000);
  assert.equal(r.ganho, 25000);
  assert.equal(r.impostoMensal, 3750);
  assert.equal(r.isencao.limite, 35000);
  const r2 = simularVenda(ls, { ativo: "BTC", quantidade: 0.1, preco: 30000, data: "2026-12-15" }, { ptax });
  assert.equal(r2.impostoMensal, 0);
  assert.equal(r2.isencao.dentro, true);
});

test("simular: ação americana entra no imposto anual de 15%", () => {
  const ls = [l("AAPL", "compra", 10, 100, "2026-01-05", { moeda: "USD" })];
  const r = simularVenda(ls, { ativo: "AAPL", quantidade: 10, preco: 150, data: "2026-12-15" }, { ptax: () => 5 });
  assert.equal(r.ganho, 2500);
  assert.equal(r.impostoMensal, 0);
  assert.equal(r.impostoAnual, 375);
  assert.equal(r.liquido, 7500 - 375);
});

test("simular: recusa venda maior que a posição, sem dólar, e classe desconhecida", () => {
  const ls = [l("PETR4", "compra", 10, 30, "2026-01-05"), l("AAPL", "compra", 1, 100, "2026-01-05", { moeda: "USD" }), l("XPTO11", "compra", 1, 100, "2026-01-05")];
  assert.match(simularVenda(ls, { ativo: "PETR4", quantidade: 11, preco: 30, data: "2026-12-15" }).erro, /Você tem 10 PETR4/);
  assert.match(simularVenda(ls, { ativo: "AAPL", quantidade: 1, preco: 100, data: "2026-12-15" }).erro, /dólar/);
  assert.match(simularVenda(ls, { ativo: "XPTO11", quantidade: 1, preco: 100, data: "2026-12-15" }).erro, /classe/);
  assert.match(simularVenda(ls, { ativo: "PETR4", quantidade: 0, preco: 30, data: "2026-12-15" }).erro, /maiores que zero/);
});

import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";

test("motor: /api/simular-venda usa os lançamentos guardados, não grava nada e recusa o que não dá", async () => {
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => Date.UTC(2026, 11, 15, 15), __fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }) };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  const pedir = async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
  await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "compra", quantidade: 1000, preco: 30, data: "2026-01-05", moeda: "BRL" });
  const r = await pedir("POST", "/api/simular-venda", { ativo: "petr4", quantidade: 1000, preco: 38 });
  assert.equal(r.status, 200);
  assert.equal(r.json.data, "2026-12-15");
  assert.equal(r.json.impostoMensal, 1200);
  assert.equal((await pedir("GET", "/api/lancamentos")).json.lancamentos.length, 1); // nada gravado
  // a folha Lançar manda a data da venda: ontem conta em ontem; data futura vira hoje
  assert.equal((await pedir("POST", "/api/simular-venda", { ativo: "PETR4", quantidade: 1000, preco: 38, data: "2026-11-30" })).json.data, "2026-11-30");
  assert.equal((await pedir("POST", "/api/simular-venda", { ativo: "PETR4", quantidade: 1000, preco: 38, data: "2027-01-10" })).json.data, "2026-12-15");
  assert.equal((await pedir("POST", "/api/simular-venda", { ativo: "PETR4", quantidade: 2000, preco: 38 })).status, 400);
  assert.equal((await pedir("POST", "/api/simular-venda", { ativo: "<x>", quantidade: 1, preco: 38 })).status, 400);
});

test("revisão: lançamento com data futura não some com o imposto de hoje", () => {
  const ls = [l("PETR4", "compra", 1000, 30, "2026-01-05"), l("PETR4", "venda", 1000, 40, "2027-02-10")];
  const r = simularVenda(ls, { ativo: "PETR4", quantidade: 1000, preco: 38, data: "2026-12-15" });
  assert.equal(r.impostoMensal, 1200);
});

test("revisão: falta o dólar de uma compra antiga vira erro, não ganho zero", () => {
  const ls = [l("AAPL", "compra", 10, 100, "2026-01-05", { moeda: "USD" })];
  const r = simularVenda(ls, { ativo: "AAPL", quantidade: 10, preco: 150, data: "2026-12-15" }, { ptax: (d) => (d === "2026-12-15" ? 5 : null) });
  assert.match(r.erro, /Falta o dólar/);
});

test("revisão: day trade parcial separa a parte comum, que segue na isenção", () => {
  const ls = [l("PETR4", "compra", 900, 30, "2026-01-05"), l("PETR4", "compra", 100, 30, "2026-12-15")];
  const r = simularVenda(ls, { ativo: "PETR4", quantidade: 500, preco: 31, data: "2026-12-15" });
  assert.equal(r.daytradeQtd, 100);
  assert.equal(r.isencao.depois, 400 * 31);
  assert.equal(r.isencao.dentro, true);
  assert.equal(r.impostoMensal, 20); // 20% de 100 de ganho no day trade; a parte comum é isenta
  assert.equal(r.proximoMes, null);
});

test("revisão: day trade já fechado hoje não marca a venda de ações antigas", () => {
  const ls = [l("PETR4", "compra", 1000, 30, "2026-01-05"), l("PETR4", "compra", 100, 30, "2026-12-15"), l("PETR4", "venda", 100, 31, "2026-12-15")];
  const r = simularVenda(ls, { ativo: "PETR4", quantidade: 100, preco: 30, data: "2026-12-15" });
  assert.equal(r.daytrade, false);
});

test("revisão: venda no prejuízo acima do limite não 'estoura' a isenção", () => {
  const r = simularVenda([l("MGLU3", "compra", 10000, 10, "2026-01-05")], { ativo: "MGLU3", quantidade: 10000, preco: 6, data: "2026-12-15" });
  assert.equal(r.isencao.estoura, false);
});

test("revisão: IRRF é o desta venda, não o do mês", () => {
  const ls = [l("PETR4", "compra", 1000, 30, "2026-01-05"), l("VALE3", "compra", 1000, 10, "2026-01-05"), l("VALE3", "venda", 1000, 15, "2026-12-02")];
  const r = simularVenda(ls, { ativo: "PETR4", quantidade: 250, preco: 40, data: "2026-12-15" });
  assert.equal(r.irrfRetido, 0); // 0,005% de 10 mil = 0,50: dispensado
});

test("revisão: DARF abaixo de R$ 10 fica acumulado; avisos da unit aparecem; entradas absurdas são recusadas", () => {
  const r = simularVenda([l("PETR4", "compra", 1000, 30, "2026-01-05")], { ativo: "PETR4", quantidade: 700, preco: 30.031, data: "2026-12-15" });
  assert.equal(r.darfDoMes.depois, 0);
  assert.ok(r.darfDoMes.acumulaDepois > 0);
  const u = simularVenda([l("TAEE11", "compra", 100, 30, "2026-01-05")], { ativo: "TAEE11", quantidade: 100, preco: 35, data: "2026-12-15" }, { classes: { TAEE11: "unit" } });
  assert.ok(u.avisos.some((a) => /unit/.test(a)));
  const base = [l("PETR4", "compra", 10, 30, "2026-01-05")];
  for (const v of [{ preco: Infinity }, { preco: 1e308 }, { taxas: Infinity }, { taxas: -5 }, { taxas: 1000 }]) {
    assert.ok(simularVenda(base, { ativo: "PETR4", quantidade: 10, preco: 30, data: "2026-12-15", ...v }).erro, JSON.stringify(v));
  }
});
