// Resumo da semana e do mês: pelas fotos diárias da carteira; aviso no celular sem valores.
import { test } from "node:test";
import assert from "node:assert/strict";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";

function motor(agoraInicial) {
  let agora = agoraInicial, alarme = null;
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => agora, __fetch: async () => ({ ok: false, status: 500, text: async () => "" }) };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async (t) => { alarme = t; }, deleteAlarm: async () => { alarme = null; } } }, env);
  const pedir = async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
  return { co, pedir, relogio: (t) => { agora = t; }, alarme: () => alarme };
}

test("semana: começo e fim pelas fotos; aportes separados da variação de mercado", async () => {
  const m = motor(Date.UTC(2026, 11, 8, 15)); // 08/12 12h Brasília
  await m.pedir("POST", "/api/historico", { valor: 10000, investido: 9000 });
  m.relogio(Date.UTC(2026, 11, 15, 15)); // 15/12
  await m.pedir("POST", "/api/historico", { valor: 11500, investido: 10000 }); // aportou 1.000; mercado +500
  const r = (await m.pedir("GET", "/api/resumo?periodo=semana")).json;
  assert.equal(r.de, "2026-12-08"); assert.equal(r.ate, "2026-12-15");
  assert.equal(r.aportes, 1000); assert.equal(r.mercado, 500); assert.equal(r.pct, 5);
  assert.equal(r.comecoDepois, false);
  assert.equal(r.aviso.frequencia, "desligado");
});

test("sem duas fotos não inventa número", async () => {
  const m = motor(Date.UTC(2026, 11, 15, 15));
  await m.pedir("POST", "/api/historico", { valor: 100, investido: 100 });
  const r = (await m.pedir("GET", "/api/resumo?periodo=mes")).json;
  assert.equal(r.semFotos, true); assert.equal(r.periodo, "mes"); assert.equal(r.dias, 30);
});

test("aviso semanal: próxima segunda 8h de Brasília, sem valores no texto, e marca a seguinte", async () => {
  const m = motor(Date.UTC(2026, 11, 15, 15)); // terça 15/12 12h
  const r = (await m.pedir("POST", "/api/resumo/aviso", { frequencia: "semanal" })).json;
  assert.equal(new Date(r.proximo).toISOString(), "2026-12-21T11:00:00.000Z"); // segunda 21/12 8h em Brasília
  assert.equal(m.alarme(), r.proximo);
  m.relogio(r.proximo + 60e3);
  await m.co.alarm();
  const avisos = (await m.pedir("GET", "/api/avisos")).json;
  const textos = JSON.stringify(avisos);
  assert.match(textos, /resumo da semana está pronto/);
  assert.doesNotMatch(textos, /R\$/);
  assert.equal(new Date(m.co.estadoAvisoResumo().proximo).toISOString(), "2026-12-28T11:00:00.000Z");
});

test("aviso mensal: dia 1 às 8h; desligar tira; frequência estranha é recusada", async () => {
  const m = motor(Date.UTC(2026, 11, 15, 15));
  const r = (await m.pedir("POST", "/api/resumo/aviso", { frequencia: "mensal" })).json;
  assert.equal(new Date(r.proximo).toISOString(), "2027-01-01T11:00:00.000Z");
  assert.equal((await m.pedir("POST", "/api/resumo/aviso", { frequencia: "desligado" })).json.proximo, null);
  assert.equal(m.alarme(), null);
  assert.equal((await m.pedir("POST", "/api/resumo/aviso", { frequencia: "diario" })).status, 400);
});

test("aviso atrasado mais de 12 horas não é mandado, mas a próxima data anda", async () => {
  const m = motor(Date.UTC(2026, 11, 15, 15));
  const r = (await m.pedir("POST", "/api/resumo/aviso", { frequencia: "semanal" })).json;
  m.relogio(r.proximo + 13 * 3600e3);
  await m.co.alarm();
  assert.doesNotMatch(JSON.stringify((await m.pedir("GET", "/api/avisos")).json), /resumo/);
  assert.ok(m.co.estadoAvisoResumo().proximo > r.proximo);
});
