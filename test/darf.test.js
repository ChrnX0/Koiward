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
  const p = pendentes(ap, new Map(), "2026-12-15");
  assert.equal(p.length, 1);
  assert.equal(p[0].mes, "2026-10"); assert.equal(p[0].codigo, "6015");
  assert.equal(p[0].vence, "2026-11-30");
  assert.equal(p[0].vencido, true);
  assert.ok(Math.abs(p[0].valor - (10000 * 0.15 - 40000 * 0.00005)) < 0.01);
  assert.equal(pendentes(ap, new Map([["2026-10|6015", p[0].valor]]), "2026-12-15").length, 0);
  // Pago a menos (a apuração subiu depois): a diferença volta.
  const dif = pendentes(ap, new Map([["2026-10|6015", 1000]]), "2026-12-15");
  assert.equal(dif[0].diferenca, true); assert.ok(Math.abs(dif[0].valor - (p[0].valor - 1000)) < 0.01);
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

test("correções da revisão: lembrete de 3 dias não sai atrasado; lançamento novo cria o lembrete; apagar a venda cancela; não repete", async () => {
  let agora = Date.UTC(2026, 10, 2, 12); // 02/11/2026
  let alarme = null;
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => agora, __fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }) };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async (t) => { alarme = t; }, deleteAlarm: async () => { alarme = null; } } }, env);
  const pedir = async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
  await pedir("POST", "/api/lancamentos", { ...L[0], data: "2026-09-01" });
  assert.equal(alarme, null);
  const venda = await pedir("POST", "/api/lancamentos", { ...L[1], data: "2026-11-02" }); // sem abrir o quadro do imposto
  assert.equal(new Date(alarme).toISOString(), "2026-12-28T13:00:00.000Z"); // DARF de nov vence 31/12
  // Chega atrasado (dia 29 de manhã): o de 3 dias não sai; o do dia sai no dia.
  agora = Date.UTC(2026, 11, 29, 7); await co.alarm();
  assert.equal((await pedir("GET", "/api/avisos")).json.avisos.length, 0);
  agora = Date.UTC(2026, 11, 31, 13, 5); await co.alarm();
  let av = (await pedir("GET", "/api/avisos")).json.avisos;
  assert.equal(av.length, 1); assert.match(av[0].texto, /vence hoje/);
  // Some e volta: não repete.
  const lanc = (await pedir("GET", "/api/lancamentos")).json.lancamentos;
  const id = lanc.find((l) => l.tipo === "venda").id;
  await pedir("DELETE", `/api/lancamentos/${id}`);
  await pedir("POST", "/api/lancamentos", { ...L[1], data: "2026-11-02" });
  await co.alarm();
  assert.equal((await pedir("GET", "/api/avisos")).json.avisos.length, 1);
  assert.ok(venda.status === 200);
});

test("correção da revisão: apagar a venda antes do lembrete cancela o aviso", async () => {
  let agora = Date.UTC(2026, 10, 2, 12);
  let alarme = null;
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => agora, __fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }) };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async (t) => { alarme = t; }, deleteAlarm: async () => { alarme = null; } } }, env);
  const pedir = async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
  await pedir("POST", "/api/lancamentos", { ...L[0], data: "2026-09-01" });
  await pedir("POST", "/api/lancamentos", { ...L[1], data: "2026-11-02" });
  const id = (await pedir("GET", "/api/lancamentos")).json.lancamentos.find((l) => l.tipo === "venda").id;
  await pedir("DELETE", `/api/lancamentos/${id}`);
  assert.equal(alarme, null);
  agora = Date.UTC(2026, 11, 28, 13, 5); await co.alarm();
  assert.equal((await pedir("GET", "/api/avisos")).json.avisos.length, 0);
});
