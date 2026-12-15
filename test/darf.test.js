// DARF a pagar, isenção do mês e lembretes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pendentes, isencaoDoMes, lembretes } from "../src/motor/darf.js";
import { apurarIR } from "../src/motor/ir.js";

const L = [
  { id: 1, ativo: "PETR4", tipo: "compra", quantidade: 1000, preco: 30, taxas: 0, data: "2026-09-01", moeda: "BRL" },
  { id: 2, ativo: "PETR4", tipo: "venda", quantidade: 1000, preco: 40, taxas: 0, data: "2026-10-15", moeda: "BRL" },
  { id: 3, ativo: "VALE3", tipo: "compra", quantidade: 100, preco: 60, taxas: 0, data: "2026-11-03", moeda: "BRL" },
  { id: 4, ativo: "VALE3", tipo: "venda", quantidade: 100, preco: 70, taxas: 0, data: "2026-12-02", moeda: "BRL" },
];

test("pendentes: DARF de outubro (40 mil vendidos) vence no último dia útil de novembro; pago sai da lista", () => {
  const ap = apurarIR(L);
  const p = pendentes(ap, new Set(), "2026-12-15");
  assert.equal(p.length, 1);
  assert.equal(p[0].mes, "2026-10"); assert.equal(p[0].codigo, "6015");
  assert.equal(p[0].vence, "2026-11-30");
  assert.equal(p[0].vencido, true);
  assert.ok(Math.abs(p[0].valor - (10000 * 0.15 - 40000 * 0.00005)) < 0.01);
  assert.equal(pendentes(ap, new Set(["2026-10|6015"]), "2026-12-15").length, 0);
});

test("isencaoDoMes: vendas de dezembro contra R$ 20 mil", () => {
  const i = isencaoDoMes(apurarIR(L), "2026-12-15");
  assert.equal(i.acoes.vendido, 7000); assert.equal(i.acoes.limite, 20000);
  assert.equal(i.cripto.vendido, 0);
});

test("lembretes: 3 dias antes e no dia, às 10h de Brasília", () => {
  const [a, b] = lembretes([{ mes: "2026-11", codigo: "6015", valor: 1495.05, vence: "2026-12-31" }]);
  assert.equal(new Date(a.quando).toISOString(), "2026-12-28T13:00:00.000Z");
  assert.equal(new Date(b.quando).toISOString(), "2026-12-31T13:00:00.000Z");
  assert.equal(b.titulo, "DARF 6015 de R$ 1.495,05 vence hoje");
});

import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";

test("motor: /api/ir traz os DARFs a pagar; lembrete dispara no alarme; marcar como pago tira tudo", async () => {
  let agora = Date.UTC(2026, 10, 20, 12); // 20/11/2026
  let alarme = null;
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => agora, __fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }) };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async (t) => { alarme = t; }, deleteAlarm: async () => { alarme = null; } } }, env);
  const pedir = async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
  for (const l of L.slice(0, 2)) await pedir("POST", "/api/lancamentos", l);
  const ir = (await pedir("GET", "/api/ir")).json;
  assert.equal(ir.darfs.length, 1);
  assert.equal(ir.darfs[0].vencido, false);
  assert.equal(ir.isencaoDoMes.mes, "2026-11");
  assert.equal(new Date(alarme).toISOString(), "2026-11-27T13:00:00.000Z"); // 3 dias antes de 30/11, 10h
  agora = alarme; await co.alarm();
  let avisos = (await pedir("GET", "/api/avisos")).json.avisos;
  assert.equal(avisos.length, 1); assert.match(avisos[0].texto, /vence em 3 dias/);
  assert.equal(new Date(alarme).toISOString(), "2026-11-30T13:00:00.000Z");
  assert.equal((await pedir("POST", "/api/darf/pago", { mes: "2026-10", codigo: "6015" })).status, 200);
  assert.equal(alarme, null); // nada mais a lembrar
  assert.equal((await pedir("GET", "/api/ir")).json.darfs.length, 0);
  assert.equal((await pedir("POST", "/api/darf/pago", { mes: "10/2026", codigo: "6015" })).status, 400);
  agora = Date.UTC(2026, 10, 30, 14); await co.alarm();
  avisos = (await pedir("GET", "/api/avisos")).json.avisos;
  assert.equal(avisos.length, 1); // o do dia não saiu
});
