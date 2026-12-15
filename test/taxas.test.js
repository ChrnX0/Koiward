// Raio-X de taxas: contas à mão.
import { test } from "node:test";
import assert from "node:assert/strict";
import { taxasPagas, custodiaTesouro, projecao, umAnoAntes } from "../src/motor/taxas.js";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";

const l = (ativo, data, quantidade, preco, taxas, moeda = "BRL") => ({ ativo, tipo: "compra", data, quantidade, preco, taxas, moeda });

test("taxas: por ano, últimos 12 meses, dólar pela PTAX e % do valor negociado", () => {
  const r = taxasPagas([
    l("PETR4", "2025-03-10", 100, 30, 4.9), l("PETR4", "2026-02-10", 100, 35, 4.9),
    l("AAPL", "2026-06-01", 10, 100, 1, "USD"), l("VALE3", "2026-12-01", 10, 60, 0), l("XPTO", "2027-01-01", 1, 1, 9),
  ], () => 5, "2026-12-15");
  assert.equal(r.porAno.length, 2);
  assert.deepEqual([r.porAno[0].ano, r.porAno[0].taxas, r.porAno[0].volume, r.porAno[0].operacoes], ["2026", 9.9, 9100, 3]);
  assert.equal(r.ultimos12.taxas, 9.9);
  assert.ok(Math.abs(r.ultimos12.pct - 9.9 / 9100 * 100) < 1e-9);
  assert.equal(r.operacoes, 4); // a de 2027 ainda não aconteceu
  assert.equal(r.operacoesComTaxa, 3);
  const s = taxasPagas([l("AAPL", "2026-06-01", 10, 100, 1, "USD")], () => null, "2026-12-15");
  assert.deepEqual(s.semDolar, ["AAPL"]);
  assert.equal(s.operacoes, 0); // sem dólar, fora da conta
  // Sem dólar e sem taxa: fica fora sem aviso.
  assert.deepEqual(taxasPagas([l("AAPL", "2026-06-01", 10, 100, 0, "USD")], () => null, "2026-12-15").semDolar, []);
});

test("taxas: 12 meses é a mesma data um ano antes", () => {
  assert.equal(umAnoAntes("2026-12-15"), "2025-12-15");
  assert.equal(umAnoAntes("2028-02-29"), "2027-02-28");
  const r = taxasPagas([l("A", "2025-12-15", 1, 10, 1), l("B", "2025-12-16", 1, 10, 2)], () => 5, "2026-12-15");
  assert.equal(r.ultimos12.taxas, 2);
});

test("taxas: Renda+ e Educa+ ficam fora da custódia", () => {
  assert.equal(custodiaTesouro([{ tipo: "tesouro-renda", bruto: 30000, venceu: false }, { tipo: "tesouro-educa", bruto: 30000, venceu: false }]).anual, 0);
});

test("taxas: custódia do Tesouro com a isenção do Selic até R$ 10 mil", () => {
  const r = custodiaTesouro([
    { tipo: "tesouro-selic", bruto: 15000, venceu: false }, { tipo: "tesouro-ipca", bruto: 20000, venceu: false },
    { tipo: "tesouro-pre", bruto: 5000, venceu: true }, { tipo: "cdb", bruto: 50000, venceu: false },
  ]);
  assert.equal(r.valor, 35000);
  assert.equal(r.base, 25000);
  assert.equal(r.anual, 50);
});

test("taxas: projeção de 10 anos, por ano e em % ao ano", () => {
  const p = projecao({ porAno: 100, percentuais: [{ nome: "VOO", valor: 10000, pct: 0.5 }], r: 0.1, anos: 10 });
  assert.equal(p.deAnual, Math.round(100 * ((1.1 ** 10 - 1) / 0.1) * 100) / 100); // 1593,74
  assert.equal(p.porPct[0].custo, Math.round((10000 * 1.1 ** 10 - 10000 * (1.1 * 0.995) ** 10) * 100) / 100);
  assert.equal(projecao({ porAno: 100, r: 0, anos: 10 }).deAnual, 1000);
});

test("motor: /api/taxas junta lançamentos, taxa anual declarada com o valor do aparelho; recusa taxa absurda", async () => {
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => Date.UTC(2026, 11, 15, 15), __fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }) };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  const pedir = async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
  await pedir("POST", "/api/lancamentos", { ativo: "IVVB11", tipo: "compra", quantidade: 10, preco: 300, taxas: 5, data: "2026-05-05", moeda: "BRL" });
  assert.equal((await pedir("POST", "/api/taxas/anual", { ativo: "ivvb11", pct: 0.23 })).status, 200);
  assert.equal((await pedir("POST", "/api/taxas/anual", { ativo: "IVVB11", pct: 50 })).status, 400);
  assert.equal((await pedir("POST", "/api/taxas/anual", { ativo: "IVVB11", pct: "0.2" })).status, 400);
  assert.equal((await pedir("GET", "/api/taxas?valores=IVVB11:")).json.anuais[0].valor, null);
  const r = (await pedir("GET", "/api/taxas?valores=IVVB11:3200,lixo")).json;
  assert.equal(r.pagas.ultimos12.taxas, 5);
  assert.deepEqual(r.anuais, [{ ativo: "IVVB11", pct: 0.23, valor: 3200 }]);
  assert.equal(r.projecao.porPct[0].nome, "IVVB11");
  assert.ok(r.avisos.some((a) => /Sem o CDI/.test(a)));
  assert.equal((await pedir("POST", "/api/taxas/anual", { ativo: "IVVB11", pct: 0 })).status, 200);
  assert.equal((await pedir("GET", "/api/taxas")).json.anuais.length, 0);
});
