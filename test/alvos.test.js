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

test("alvos: conta começa sem alvos; guardar e ler de volta, por classe e por ativo", async () => {
  const pedir = coordenador();
  assert.deepEqual((await pedir("GET", "/api/alvos")).json, { classes: null, ativos: {} });
  const r = await pedir("PUT", "/api/alvos", { classes: { "Ações BR": 50, EUA: 30, Cripto: 10, Caixa: 10 }, ativos: { petr4: { alvo: 10, tol: 2 }, VOO: { alvo: 20.5 } } });
  assert.equal(r.status, 200);
  const l = (await pedir("GET", "/api/alvos")).json;
  assert.deepEqual(l.classes, { "Ações BR": 50, EUA: 30, Cripto: 10, Caixa: 10 });
  assert.deepEqual(l.ativos, { PETR4: { alvo: 10, tol: 2 }, VOO: { alvo: 20.5, tol: 0 } });
  // trocar substitui tudo (o ativo que saiu some)
  await pedir("PUT", "/api/alvos", { classes: { "Ações BR": 100, EUA: 0, Cripto: 0, Caixa: 0 }, ativos: { VOO: { alvo: 5, tol: 1 } } });
  assert.deepEqual((await pedir("GET", "/api/alvos")).json.ativos, { VOO: { alvo: 5, tol: 1 } });
  // desfazer para "sem alvos de classe" volta ao começo
  await pedir("PUT", "/api/alvos", { classes: null, ativos: {} });
  assert.deepEqual((await pedir("GET", "/api/alvos")).json, { classes: null, ativos: {} });
});

test("alvos recusam o que não fecha, sem mudar nada", async () => {
  const pedir = coordenador();
  await pedir("PUT", "/api/alvos", { classes: { "Ações BR": 40, EUA: 40, Cripto: 10, Caixa: 10 } });
  const ruins = [
    { classes: { "Ações BR": 40, EUA: 40, Cripto: 10, Caixa: 5 } }, // soma 95
    { classes: { "Ações BR": 110, EUA: -10 } },
    { classes: { Ouro: 100 } },
    { classes: { "Ações BR": 100 }, ativos: { PETR4: { alvo: 0 } } },
    { classes: { "Ações BR": 100 }, ativos: { PETR4: { alvo: 10, tol: 60 } } },
    { classes: { "Ações BR": 100 }, ativos: { PETR4: { alvo: 60 }, VALE3: { alvo: 50 } } }, // 110% por ativo
    { classes: { "Ações BR": 100 }, ativos: { "<script>": { alvo: 10 } } },
    { classes: [100] },
  ];
  for (const c of ruins) assert.equal((await pedir("PUT", "/api/alvos", c)).status, 400, JSON.stringify(c));
  assert.deepEqual((await pedir("GET", "/api/alvos")).json.classes, { "Ações BR": 40, EUA: 40, Cripto: 10, Caixa: 10 });
});

test("alvos: o mesmo código em caixa diferente é recusado antes de apagar o que havia", async () => {
  const pedir = coordenador();
  await pedir("PUT", "/api/alvos", { classes: { "Ações BR": 100 }, ativos: { VALE3: { alvo: 10 } } });
  assert.equal((await pedir("PUT", "/api/alvos", { classes: { "Ações BR": 100 }, ativos: { petr4: { alvo: 5 }, PETR4: { alvo: 6 } } })).status, 400);
  assert.deepEqual((await pedir("GET", "/api/alvos")).json.ativos, { VALE3: { alvo: 10, tol: 0 } });
});
