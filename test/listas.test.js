// Listas de acompanhamento guardadas no motor: aparecem em todo aparelho da pessoa.
import { test } from "node:test";
import assert from "node:assert/strict";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";

const versao = async (pedir) => (await pedir("GET", "/api/listas")).json.versao;

function coordenador() {
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => Date.UTC(2026, 11, 15, 12), __fetch: async () => ({ ok: false, status: 404, json: async () => ({}) }) };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  return async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
}

test("começa sem listas; guarda e devolve na mesma ordem, sem repetidos", async () => {
  const pedir = coordenador();
  assert.deepEqual((await pedir("GET", "/api/listas")).json, { listas: [], versao: 0 });
  const r = await pedir("PUT", "/api/listas", { base: await versao(pedir), listas: [
    { id: "fav", nome: "Favoritas", cor: "var(--sig)", itens: ["petr4", "BTC", "PETR4"] },
    { id: "l-divid1", nome: "  Dividendos\u0007 <b> ", cor: "red", itens: ["TAEE11"] },
  ] });
  assert.equal(r.status, 200);
  assert.deepEqual((await pedir("GET", "/api/listas")).json.listas, [
    { id: "fav", nome: "Favoritas", cor: "var(--sig)", itens: ["PETR4", "BTC"] },
    { id: "l-divid1", nome: "Dividendos b", cor: "var(--c2)", itens: ["TAEE11"] },
  ]);
});

test("trocar tudo apaga a lista que saiu", async () => {
  const pedir = coordenador();
  await pedir("PUT", "/api/listas", { base: await versao(pedir), listas: [{ id: "fav", nome: "Favoritas", itens: [] }, { id: "l-abcd", nome: "X", itens: ["VALE3"] }] });
  await pedir("PUT", "/api/listas", { base: await versao(pedir), listas: [{ id: "fav", nome: "Favoritas", itens: ["VALE3"] }] });
  assert.deepEqual((await pedir("GET", "/api/listas")).json.listas.map((l) => l.id), ["fav"]);
});

test("recusa id inventado, nome vazio, código estranho e listas demais", async () => {
  const pedir = coordenador();
  assert.equal((await pedir("PUT", "/api/listas", { base: await versao(pedir), listas: [{ id: "../x", nome: "a", itens: [] }] })).status, 400);
  assert.equal((await pedir("PUT", "/api/listas", { base: await versao(pedir), listas: [{ id: "fav", nome: "  ", itens: [] }] })).status, 400);
  assert.equal((await pedir("PUT", "/api/listas", { base: await versao(pedir), listas: [{ id: "fav", nome: "a", itens: [] }, { id: "fav", nome: "b", itens: [] }] })).status, 400);
  assert.equal((await pedir("PUT", "/api/listas", { base: await versao(pedir), listas: Array.from({ length: 21 }, (_, i) => ({ id: "l-" + String(i).padStart(4, "0"), nome: "a", itens: [] })) })).status, 400);
  assert.deepEqual((await pedir("GET", "/api/listas")).json.listas, []); // nada pela metade
});

test("listas saem na exportação", async () => {
  const pedir = coordenador();
  await pedir("PUT", "/api/listas", { base: await versao(pedir), listas: [{ id: "fav", nome: "Favoritas", itens: ["WEGE3"] }] });
  assert.deepEqual((await pedir("GET", "/api/exportar")).json.listas, [{ id: "fav", nome: "Favoritas", cor: "var(--c2)", itens: ["WEGE3"] }]);
});

test("código estranho sai só ele; a lista fica", async () => {
  const pedir = coordenador();
  await pedir("PUT", "/api/listas", { base: 0, listas: [{ id: "fav", nome: "a", itens: ["<script>", "BRK.B", "petr4"] }] });
  assert.deepEqual((await pedir("GET", "/api/listas")).json.listas[0].itens, ["BRK.B", "PETR4"]);
});

test("outro aparelho mudou antes: 409 e nada é trocado; sem versão: 400", async () => {
  const pedir = coordenador();
  assert.equal((await pedir("PUT", "/api/listas", { base: 0, listas: [{ id: "fav", nome: "a", itens: ["VALE3"] }] })).json.versao, 1);
  const velho = await pedir("PUT", "/api/listas", { base: 0, listas: [] });
  assert.equal(velho.status, 409);
  assert.equal((await pedir("PUT", "/api/listas", { listas: [] })).status, 400);
  assert.deepEqual((await pedir("GET", "/api/listas")).json, { listas: [{ id: "fav", nome: "a", cor: "var(--c2)", itens: ["VALE3"] }], versao: 1 });
});
