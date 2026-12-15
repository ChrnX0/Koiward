import { test } from "node:test";
import assert from "node:assert/strict";
import { Coordenador } from "../src/worker/koiward.js";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";

function coordenador() {
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => Date.UTC(2026, 11, 15, 15), __fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }) };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  return async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
}

test("desdobramento: lançamentos antes da data passam à quantidade nova, custo igual; desfazer volta", async () => {
  const pedir = coordenador();
  await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 30, data: "2026-01-05", moeda: "BRL" });
  await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "venda", quantidade: 50, preco: 40, data: "2026-03-01", moeda: "BRL" });
  await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "compra", quantidade: 10, preco: 20, data: "2026-07-01", moeda: "BRL" });
  const r = await pedir("POST", "/api/lancamentos/desdobramento", { ativo: "petr4", de: 1, para: 2, data: "2026-06-01" });
  assert.equal(r.status, 200);
  assert.equal(r.json.ajustados, 2);
  const ls = (await pedir("GET", "/api/lancamentos?ativo=PETR4")).json.lancamentos.map((l) => [l.tipo, l.quantidade, l.preco]);
  assert.deepEqual(ls, [["compra", 200, 15], ["venda", 100, 20], ["compra", 10, 20]]);
  assert.equal(r.json.quantidade, 110);
  const volta = await pedir("POST", "/api/lancamentos/desdobramento", { ativo: "PETR4", de: 2, para: 1, data: "2026-06-01" });
  assert.equal(volta.status, 200);
  assert.deepEqual((await pedir("GET", "/api/lancamentos?ativo=PETR4")).json.lancamentos.map((l) => [l.quantidade, l.preco]), [[100, 30], [50, 40], [10, 20]]);
});

test("desdobramento recusa o que não dá", async () => {
  const pedir = coordenador();
  await pedir("POST", "/api/lancamentos", { ativo: "ITUB4", tipo: "compra", quantidade: 10, preco: 30, data: "2026-05-05", moeda: "BRL" });
  assert.equal((await pedir("POST", "/api/lancamentos/desdobramento", { ativo: "ITUB4", de: 1, para: 1, data: "2026-06-01" })).status, 400);
  assert.equal((await pedir("POST", "/api/lancamentos/desdobramento", { ativo: "ITUB4", de: 1.5, para: 2, data: "2026-06-01" })).status, 400);
  assert.equal((await pedir("POST", "/api/lancamentos/desdobramento", { ativo: "ITUB4", de: 1, para: 2, data: "2026-01-01" })).status, 400); // nada antes
  assert.equal((await pedir("POST", "/api/lancamentos/desdobramento", { ativo: "ITUB4", de: 1, para: 2, data: "06/01/2026" })).status, 400);
});
