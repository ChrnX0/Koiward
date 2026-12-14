// Metas com simulação de aportes no CDI: conta conferida à mão.
import { test } from "node:test";
import assert from "node:assert/strict";
import { simular, acumulada, mesesAte } from "../src/motor/metas.js";

test("acumulada: CDI diário e IPCA mensal viram taxa de 12 meses", () => {
  assert.equal(Math.round(acumulada({ a: 1, b: 1 }) * 1e6) / 1e6, 0.0201);
  assert.equal(acumulada({}), 0);
});

test("mesesAte: conta os meses até o prazo", () => {
  assert.equal(mesesAte("2026-12-14", "2027-12"), 12);
  assert.equal(mesesAte("2026-12-14", "2026-12"), 0);
});

test("simular: sem juros, é soma; com 12% ao ano, bate com a fórmula de valor futuro", () => {
  const s0 = simular({ atual: 1000, aporte: 100, alvo: 3000, meses: 12, taxaAnual: 0 });
  assert.equal(s0.valorNoPrazo, 2200);
  assert.equal(s0.aporteNecessario, 166.67);
  assert.equal(s0.mesesParaChegar, 20);
  assert.equal(s0.chega, false);
  const i = 1.12 ** (1 / 12) - 1;
  const s = simular({ atual: 10000, aporte: 1000, alvo: 30000, meses: 12, taxaAnual: 0.12, inflacaoAnual: 0.05 });
  assert.equal(s.valorNoPrazo, Math.round((10000 * 1.12 + 1000 * (1.12 - 1) / i) * 100) / 100);
  assert.equal(s.emDinheiroDeHoje, Math.round((s.valorNoPrazo / 1.05) * 100) / 100);
  // O aporte necessário leva exatamente ao alvo.
  const comNecessario = simular({ atual: 10000, aporte: s.aporteNecessario, alvo: 30000, meses: 12, taxaAnual: 0.12 });
  assert.ok(Math.abs(comNecessario.valorNoPrazo - 30000) < 0.05);
});

test("simular: já chegou, prazo vencido e nunca chega", () => {
  assert.equal(simular({ atual: 5000, aporte: 0, alvo: 1000, meses: 6, taxaAnual: 0.1 }).mesesParaChegar, 0);
  assert.equal(simular({ atual: 0, aporte: 0, alvo: 1000, meses: 0, taxaAnual: 0.1 }).aporteNecessario, null);
  assert.equal(simular({ atual: 0, aporte: 0, alvo: 1000, meses: 12, taxaAnual: 0.1 }).mesesParaChegar, null);
});

import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";
import { Compartilhado } from "../src/worker/compartilhado.js";

test("motor: metas com o CDI e o IPCA de 12 meses do cofre e o valor da carteira da última foto", async () => {
  const agora = Date.UTC(2026, 11, 14, 22);
  // CDI de 0,05% em cada dia útil de um ano e IPCA de 0,4% em cada mês.
  const cdi = [], ipca = [];
  for (let t = agora - 365 * 86400000; t <= agora; t += 86400000) { const d = new Date(t); if (d.getUTCDay() % 6) cdi.push([d.toISOString().slice(0, 10), 0.05]); }
  for (let m = 0; m < 12; m++) ipca.push([new Date(Date.UTC(2025, 11 + m, 1)).toISOString().slice(0, 10), 0.4]);
  const SERIES = { SGS366_CDI366: cdi, PRECOS12_IPCAG12: ipca, GM366_ERV366: [["2026-12-11", 5.74]] };
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => agora,
    __fetch: async (url) => {
      const cod = /SERCODIGO='([^']+)'/.exec(String(url))?.[1];
      const value = (SERIES[cod] ?? []).map(([d, v]) => ({ VALDATA: d + "T00:00:00-03:00", VALVALOR: v }));
      return { ok: true, status: 200, text: async () => JSON.stringify({ value }) };
    } };
  const cofre = new Compartilhado({ storage: { sql: criarSqlDeTeste() } }, env);
  env.COMPARTILHADO = { idFromName: (n) => n, get: () => cofre };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  const pedir = async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
  assert.deepEqual((await pedir("GET", "/api/metas")).json, { metas: [], taxas: null });
  await pedir("POST", "/api/historico", { valor: 50000, investido: 45000 });
  assert.equal((await pedir("POST", "/api/metas", { nome: "Aposentadoria", alvo: 1000000, prazo: "2046-12", aporte: 2000 })).status, 200);
  assert.equal((await pedir("POST", "/api/metas", { nome: "Viagem", alvo: 20000, prazo: "2026-12", aporte: 1000 })).status, 400); // prazo já é este mês
  assert.equal((await pedir("POST", "/api/metas", { nome: "Viagem", alvo: 20000, prazo: "12/2027", aporte: 1000 })).status, 400);
  assert.equal((await pedir("POST", "/api/metas", { nome: "Carro", alvo: 80000, prazo: "2028-06", aporte: 1500, inicial: 10000 })).status, 200);
  const r = (await pedir("GET", "/api/metas")).json;
  assert.equal(r.metas.length, 2);
  const [carro, apos] = r.metas;
  assert.equal(carro.atual, 10000); // valor inicial dado na meta
  assert.equal(apos.atual, 50000); // última foto da carteira
  assert.equal(apos.meses, 240);
  assert.ok(r.taxas.cdi12m > 13 && r.taxas.cdi12m < 14); // 0,05% × ~261 dias úteis ≈ 13,9% a.a.
  assert.equal(r.taxas.ipca12m, Math.round((1.004 ** 12 - 1) * 1e4) / 1e2);
  assert.ok(apos.simulacao.valorNoPrazo > apos.simulacao.emDinheiroDeHoje);
  assert.equal((await pedir("DELETE", `/api/metas/${carro.id}`)).status, 200);
  assert.equal((await pedir("GET", "/api/metas")).json.metas.length, 1);
});
