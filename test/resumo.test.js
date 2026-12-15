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
  await m.pedir("POST", "/api/lancamentos", { ativo: "VALE3", tipo: "compra", quantidade: 10, preco: 99, taxas: 10, data: "2026-12-10", moeda: "BRL" });
  m.relogio(Date.UTC(2026, 11, 15, 15)); // 15/12
  await m.pedir("POST", "/api/historico", { valor: 11500, investido: 10000 }); // aportou 1.000 (990 + 10 de taxas); mercado +500
  const r = (await m.pedir("GET", "/api/resumo?periodo=semana")).json;
  assert.equal(r.de, "2026-12-08"); assert.equal(r.ate, "2026-12-15");
  assert.equal(r.aportes, 1000); assert.equal(r.mercado, 500);
  assert.ok(Math.abs(r.pct - 500 / (10000 + 1000 * 5 / 7) * 100) < 0.01, "pct " + r.pct); // Dietz: o aporte ficou 5 de 7 dias
  assert.equal(r.comecoDepois, false);
  assert.equal(r.aviso.frequencia, "desligado");
});

test("vender no lucro não vira queda de mercado; a venda conta pelo que rendeu", async () => {
  const m = motor(Date.UTC(2026, 11, 8, 15));
  await m.pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 10, data: "2026-11-02", moeda: "BRL" });
  await m.pedir("POST", "/api/historico", { valor: 1500, investido: 1000 }); // 100 a R$ 15
  await m.pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "venda", quantidade: 100, preco: 15, data: "2026-12-10", moeda: "BRL" });
  m.relogio(Date.UTC(2026, 11, 15, 15));
  await m.pedir("POST", "/api/historico", { valor: 0.01, investido: 0 }); // vendeu tudo pelo preço do dia
  const r = (await m.pedir("GET", "/api/resumo?periodo=semana")).json;
  assert.equal(r.aportes, -1500); // saíram R$ 1.500, não R$ 1.000
  assert.equal(r.mercado, 0.01); // nada de "−R$ 500"
  assert.equal(r.operacoes, 1);
});

test("foto antiga demais não vira o começo dos 7 dias", async () => {
  const m = motor(Date.UTC(2026, 9, 1, 15)); // 01/10
  await m.pedir("POST", "/api/historico", { valor: 100, investido: 100 });
  m.relogio(Date.UTC(2026, 11, 14, 15));
  await m.pedir("POST", "/api/historico", { valor: 200, investido: 100 });
  m.relogio(Date.UTC(2026, 11, 15, 15));
  await m.pedir("POST", "/api/historico", { valor: 210, investido: 100 });
  const r = (await m.pedir("GET", "/api/resumo?periodo=semana")).json;
  assert.equal(r.de, "2026-12-14"); assert.equal(r.comecoDepois, true); assert.equal(r.mercado, 10);
});

test("aporte grande no período não infla a %", async () => {
  const m = motor(Date.UTC(2026, 11, 8, 15));
  await m.pedir("POST", "/api/historico", { valor: 1000, investido: 1000 });
  await m.pedir("POST", "/api/lancamentos", { ativo: "ITUB4", tipo: "compra", quantidade: 1000, preco: 100, data: "2026-12-09", moeda: "BRL" });
  m.relogio(Date.UTC(2026, 11, 15, 15));
  await m.pedir("POST", "/api/historico", { valor: 106000, investido: 101000 }); // 5% sobre tudo
  const r = (await m.pedir("GET", "/api/resumo?periodo=semana")).json;
  assert.equal(r.aportes, 100000); assert.equal(r.mercado, 5000);
  assert.ok(r.pct > 4 && r.pct < 6.5, "pct " + r.pct); // não "+500%"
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
