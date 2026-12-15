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

test("importar devolve os ids e desfazer apaga só eles, refazendo as posições", async () => {
  const pedir = coordenador();
  await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "compra", quantidade: 10, preco: 30, data: "2025-01-05", moeda: "BRL" });
  const r = await pedir("POST", "/api/lancamentos/lote", { origem: "b3", lancamentos: [
    { ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 32, data: "2026-02-01" },
    { ativo: "VALE3", tipo: "compra", quantidade: 50, preco: 60, data: "2026-03-01" }] });
  assert.equal(r.status, 200);
  assert.equal(r.json.ids.length, 2);
  const d = await pedir("POST", "/api/lancamentos/desfazer-lote", { ids: r.json.ids });
  assert.equal(d.status, 200);
  assert.deepEqual([d.json.apagados, d.json.ativos.sort()], [2, ["PETR4", "VALE3"]]);
  const pos = (await pedir("GET", "/api/posicoes")).json.posicoes.map((p) => [p.ativo, p.quantidade]);
  assert.deepEqual(pos, [["PETR4", 10]]);
});

test("desfazer recusa quando uma venda feita depois depende das compras importadas, sem apagar nada", async () => {
  const pedir = coordenador();
  const r = await pedir("POST", "/api/lancamentos/lote", { origem: "b3", lancamentos: [{ ativo: "ITUB4", tipo: "compra", quantidade: 100, preco: 30, data: "2026-02-01" }] });
  await pedir("POST", "/api/lancamentos", { ativo: "ITUB4", tipo: "venda", quantidade: 40, preco: 35, data: "2026-06-01", moeda: "BRL" });
  const d = await pedir("POST", "/api/lancamentos/desfazer-lote", { ids: r.json.ids });
  assert.equal(d.status, 409);
  assert.equal((await pedir("GET", "/api/lancamentos?ativo=ITUB4")).json.lancamentos.length, 2);
  assert.equal((await pedir("POST", "/api/lancamentos/desfazer-lote", { ids: [] })).status, 400);
  assert.equal((await pedir("POST", "/api/lancamentos/desfazer-lote", { ids: ["1"] })).status, 400);
});

test("desfazer a importação por corretora apaga as carteiras que ela criou, se ficaram vazias", async () => {
  const pedir = coordenador();
  const r = await pedir("POST", "/api/lancamentos/lote", { origem: "b3", porInstituicao: true, lancamentos: [
    { ativo: "PETR4", tipo: "compra", quantidade: 10, preco: 30, data: "2026-02-01", instituicao: "XP INVESTIMENTOS" },
    { ativo: "VALE3", tipo: "compra", quantidade: 5, preco: 60, data: "2026-02-02", instituicao: "BTG PACTUAL" }] });
  assert.equal(r.json.carteirasNovas.length, 2);
  // uma operação a mais na carteira da XP faz ela ficar
  await pedir("POST", "/api/lancamentos", { ativo: "ITUB4", tipo: "compra", quantidade: 1, preco: 30, data: "2026-03-01", moeda: "BRL", carteira: r.json.carteirasNovas[0] });
  const d = await pedir("POST", "/api/lancamentos/desfazer-lote", { ids: r.json.ids, carteiras: r.json.carteirasNovas });
  assert.deepEqual(d.json.carteiras, [r.json.carteirasNovas[1]]);
  const ids = (await pedir("GET", "/api/carteiras")).json.carteiras.map((c) => c.id);
  assert.ok(ids.includes(r.json.carteirasNovas[0]) && !ids.includes(r.json.carteirasNovas[1]));
});
