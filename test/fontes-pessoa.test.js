// Fontes da pessoa: testar a chave com o ativo de teste e tirar a fonte (a chave some junto).
import { test } from "node:test";
import assert from "node:assert/strict";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";

// Formato da brapi /api/quote (campos usados pela ficha brapi-cotacao).
const COTACAO = { results: [{ symbol: "PETR4", regularMarketPrice: 39.55, regularMarketTime: "2026-12-14T20:07:00.000Z", currency: "BRL" }] };

function coordenador({ resposta = () => ({ ok: true, status: 200, json: async () => COTACAO }) } = {}) {
  const pedidos = [];
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => Date.UTC(2026, 11, 14, 22),
    __fetch: async (url) => { pedidos.push(String(url)); return resposta(String(url)); } };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  const pedir = async (metodo, caminho, corpo, cab = {}) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json", ...cab }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
  return { pedir, pedidos };
}

test("testar a chave da brapi: uma consulta ao ativo de teste, com a chave dela", async () => {
  const { pedir, pedidos } = coordenador();
  await pedir("POST", "/api/fontes", { catalogo: "brapi-cotacao", chave: "brapi-da-ana" });
  const r = (await pedir("POST", "/api/fontes/testar", { id: "brapi-cotacao" })).json;
  assert.deepEqual(r, { ok: true, ativo: "PETR4", preco: 39.55, moeda: "BRL", hora: "2026-12-14T20:07:00.000Z" });
  assert.deepEqual(pedidos, ["https://brapi.dev/api/quote/PETR4?token=brapi-da-ana"]);
});

test("chave recusada: diz o motivo sem devolver a chave", async () => {
  const { pedir } = coordenador({ resposta: () => ({ ok: false, status: 401, json: async () => ({ message: "token brapi-da-ana inválido" }) }) });
  await pedir("POST", "/api/fontes", { catalogo: "brapi-cotacao", chave: "brapi-da-ana" });
  const r = (await pedir("POST", "/api/fontes/testar", { id: "brapi-cotacao" })).json;
  assert.equal(r.ok, false);
  assert.equal(r.erro, "HTTP 401");
  assert.ok(!JSON.stringify(r).includes("brapi-da-ana"));
});

test("testar fonte que não está ligada dá 404", async () => {
  const { pedir } = coordenador();
  assert.equal((await pedir("POST", "/api/fontes/testar", { id: "brapi-cotacao" })).status, 404);
});

test("tirar a fonte apaga a chave e some da lista; a cotação deixa de usar a fonte", async () => {
  const { pedir, pedidos } = coordenador();
  await pedir("POST", "/api/fontes", { catalogo: "brapi-cotacao", chave: "brapi-da-ana" });
  assert.deepEqual((await pedir("GET", "/api/fontes")).json.fontes.map((f) => [f.id, f.temChave]), [["brapi-cotacao", true]]);
  const r = (await pedir("DELETE", "/api/fontes/brapi-cotacao")).json;
  assert.deepEqual(r, { ok: true, existia: true });
  assert.deepEqual((await pedir("GET", "/api/fontes")).json.fontes, []);
  pedidos.length = 0;
  await pedir("GET", "/api/cotacao/PETR4");
  assert.ok(!pedidos.some((u) => u.includes("brapi-da-ana")));
  assert.deepEqual((await pedir("DELETE", "/api/fontes/brapi-cotacao")).json, { ok: true, existia: false });
});

test("pela conexão de IA (MCP) não se testa nem se tira fonte", async () => {
  const { pedir } = coordenador();
  await pedir("POST", "/api/fontes", { catalogo: "brapi-cotacao", chave: "brapi-da-ana" });
  const { gid } = (await pedir("POST", "/interno/concessao", { cliente: "cli-1", nome: "Claude" })).json;
  const cab = { "x-koiward-concessao": gid };
  assert.equal((await pedir("POST", "/api/fontes/testar", { id: "brapi-cotacao" }, cab)).status, 403);
  assert.equal((await pedir("DELETE", "/api/fontes/brapi-cotacao", null, cab)).status, 403);
  assert.deepEqual((await pedir("GET", "/api/fontes")).json.fontes.map((f) => f.id), ["brapi-cotacao"]);
});

test("um teste por fonte a cada 20 s, para não gastar a cota da pessoa", async () => {
  const { pedir, pedidos } = coordenador();
  await pedir("POST", "/api/fontes", { catalogo: "brapi-cotacao", chave: "brapi-da-ana" });
  assert.equal((await pedir("POST", "/api/fontes/testar", { id: "brapi-cotacao" })).json.ok, true);
  const r = (await pedir("POST", "/api/fontes/testar", { id: "brapi-cotacao" })).json;
  assert.equal(r.ok, false);
  assert.equal(r.erro, "espere");
  assert.equal(pedidos.length, 1);
});

test("pela conexão de IA (MCP) não se troca nem se tira a chave de IA", async () => {
  const { pedir } = coordenador();
  await pedir("POST", "/api/ia", { provedor: "gemini", modelo: "m-1", chave: "AIza-da-ana" });
  const { gid } = (await pedir("POST", "/interno/concessao", { cliente: "cli-1", nome: "Claude" })).json;
  const cab = { "x-koiward-concessao": gid };
  assert.equal((await pedir("POST", "/api/ia", { provedor: "openai", modelo: "m-2", chave: "sk-outra" }, cab)).status, 403);
  assert.equal((await pedir("DELETE", "/api/ia", null, cab)).status, 403);
  assert.deepEqual((await pedir("GET", "/api/ia")).json.ia, { provedor: "gemini", modelo: "m-1" });
});
