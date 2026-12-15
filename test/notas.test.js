// Razões (notas do ativo): o "Por quê?" de lançar, a revisão de 90 dias e a exportação.
import { test } from "node:test";
import assert from "node:assert/strict";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";

function motor() {
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => Date.UTC(2026, 11, 15, 15), __fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }) };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  return async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
}

test("motor: o porquê do lançamento vira nota do ativo, limpa e com no máximo 280 letras", async () => {
  const pedir = motor();
  await pedir("POST", "/api/lancamentos", { ativo: "WEGE3", tipo: "compra", quantidade: 10, preco: 40, data: "2026-08-01", moeda: "BRL", razao: "  Empresa sem dívida,\n cresce   todo ano " });
  await pedir("POST", "/api/lancamentos", { ativo: "WEGE3", tipo: "compra", quantidade: 1, preco: 41, data: "2026-08-02", moeda: "BRL", razao: "   " });
  await pedir("POST", "/api/lancamentos", { ativo: "ITSA4", tipo: "compra", quantidade: 1, preco: 10, data: "2026-08-03", moeda: "BRL", razao: "x".repeat(400) });
  const n = (await pedir("GET", "/api/notas?ativo=wege3")).json.notas;
  assert.equal(n.length, 1);
  assert.equal(n[0].texto, "Empresa sem dívida, cresce todo ano");
  assert.deepEqual([n[0].data, n[0].anotadaEm, n[0].tipo, n[0].estado, n[0].revista, n[0].origem], ["2026-08-01", "2026-12-15", "compra", "ativa", null, "app"]);
  assert.equal((await pedir("GET", "/api/notas")).json.notas.find((x) => x.ativo === "ITSA4").texto.length, 280);
});

test("motor: anotar, rever (continua valendo ou mudou), apagar e exportar", async () => {
  const pedir = motor();
  assert.equal((await pedir("POST", "/api/notas", { ativo: "TAEE11", texto: "" })).status, 400);
  assert.equal((await pedir("POST", "/api/notas", { ativo: "TAEE 11", texto: "x" })).status, 400);
  assert.equal((await pedir("POST", "/api/notas", { ativo: "TAEE11", texto: "x".repeat(281) })).status, 400);
  const { id } = (await pedir("POST", "/api/notas", { ativo: "taee11", texto: "Receita corrigida pela inflação" })).json;
  assert.ok(id > 0);
  assert.equal((await pedir("PATCH", "/api/notas/" + id, { estado: "talvez" })).status, 400);
  assert.equal((await pedir("PATCH", "/api/notas/999", { estado: "ativa" })).status, 404);
  assert.equal((await pedir("PATCH", "/api/notas/" + id, { estado: "ativa" })).status, 200);
  let n = (await pedir("GET", "/api/notas?ativo=TAEE11")).json.notas[0];
  assert.deepEqual([n.estado, n.revista, n.data], ["ativa", "2026-12-15", "2026-12-15"]);
  await pedir("PATCH", "/api/notas/" + id, { estado: "mudou" });
  n = (await pedir("GET", "/api/notas?ativo=TAEE11")).json.notas[0];
  assert.equal(n.estado, "mudou");
  assert.equal((await pedir("GET", "/api/exportar")).json.notas.length, 1);
  assert.equal((await pedir("DELETE", "/api/notas/" + id)).status, 200);
  assert.equal((await pedir("GET", "/api/notas")).json.notas.length, 0);
});

test("motor: apagar o lançamento leva a razão escrita junto; corrigir atualiza tipo e data", async () => {
  const pedir = motor();
  const a = (await pedir("POST", "/api/lancamentos", { ativo: "BBAS3", tipo: "compra", quantidade: 10, preco: 20, data: "2026-08-01", moeda: "BRL", razao: "banco barato" })).json;
  const b = (await pedir("POST", "/api/lancamentos", { ativo: "BBAS3", tipo: "compra", quantidade: 5, preco: 21, data: "2026-08-02", moeda: "BRL", razao: "mais um pouco" })).json;
  assert.equal((await pedir("PATCH", "/api/lancamentos/" + b.id, { data: "2026-08-05" })).status, 200);
  assert.equal((await pedir("GET", "/api/notas?ativo=BBAS3")).json.notas.find((n) => n.texto === "mais um pouco").data, "2026-08-05");
  assert.equal((await pedir("DELETE", "/api/lancamentos/" + a.id)).status, 200);
  assert.deepEqual((await pedir("GET", "/api/notas?ativo=BBAS3")).json.notas.map((n) => n.texto), ["mais um pouco"]);
});

test("motor: banco antigo sem as colunas novas de notas é migrado coluna a coluna", async () => {
  const sql = criarSqlDeTeste();
  sql.exec("CREATE TABLE notas (id INTEGER PRIMARY KEY, ativo TEXT NOT NULL, texto TEXT NOT NULL, data TEXT, origem TEXT NOT NULL, criado_em INTEGER NOT NULL, estado TEXT NOT NULL DEFAULT 'ativa')");
  sql.exec("INSERT INTO notas (ativo, texto, data, origem, criado_em) VALUES ('WEGE3', 'balanço saiu', '2026-01-02', 'mcp:Assistente X', 0)");
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => Date.UTC(2026, 11, 15, 15), __fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }) };
  const co = new Coordenador({ storage: { sql, setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  const r = await co.fetch(new Request("https://interno/api/notas", { headers: { "x-koiward-uid": "ana" } }));
  const n = (await r.json()).notas[0];
  assert.deepEqual([n.origem, n.tipo, n.revista, n.estado], ["app conectado", null, null, "ativa"]);
});
