// Agenda de proventos: eventos da brapi (formato real de 15/12/2026) contra os lançamentos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { eventosDaBrapi, quantidadeEm, agenda, retencaoJcp } from "../src/motor/agenda-proventos.js";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";
import { Compartilhado } from "../src/worker/compartilhado.js";

const BRAPI = { symbol: "PETR4", dividendsData: { cashDividends: [
  { paymentDate: "2027-03-22T03:00:00.000Z", rate: 0.5, label: "JCP", lastDatePrior: "2026-12-21T03:00:00.000Z" },
  { paymentDate: "2027-03-22T03:00:00.000Z", rate: 0.3, label: "DIVIDENDO", lastDatePrior: "2026-12-21T03:00:00.000Z" },
  { paymentDate: "2026-08-20T03:00:00.000Z", rate: 1, label: "DIVIDENDO", lastDatePrior: "2026-06-01T03:00:00.000Z" },
  { paymentDate: "2026-02-20T03:00:00.000Z", rate: 2, label: "DIVIDENDO", lastDatePrior: "2026-01-02T03:00:00.000Z" },
  { paymentDate: "2025-08-20T03:00:00.000Z", rate: 9, label: "DIVIDENDO", lastDatePrior: "2025-06-01T03:00:00.000Z" },
  { paymentDate: "lixo", rate: -1, label: "X", lastDatePrior: null },
] } };
const L = [
  { ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 30, data: "2026-03-01" },
  { ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 35, data: "2026-07-01" },
];

test("eventosDaBrapi: datas em horário de Brasília, rótulos e lixo descartado", () => {
  const e = eventosDaBrapi(BRAPI);
  assert.equal(e.length, 5);
  assert.deepEqual(e[0], { tipo: "jcp", valorPorUnidade: 0.5, dataCom: "2026-12-21", pagamento: "2027-03-22" });
  assert.deepEqual(eventosDaBrapi({}), []);
});

test("quantidadeEm e retenção do JCP", () => {
  assert.equal(quantidadeEm(L, "2026-06-01"), 100);
  assert.equal(quantidadeEm(L, "2026-02-28"), 0);
  assert.equal(retencaoJcp("2027-03-22"), 0.175); assert.equal(retencaoJcp("2025-05-01"), 0.15);
});

test("agenda: próximos com a quantidade da data-com, faltando só o que tinha direito e não lançou, 12 meses com a posição de hoje", () => {
  const a = agenda({ ativo: "PETR4", eventos: eventosDaBrapi(BRAPI), lancamentos: L, lancados: [], custo: 6500, hoje: "2026-12-15" });
  assert.equal(a.proximos.length, 2);
  const jcp = a.proximos.find((x) => x.tipo === "jcp");
  assert.equal(jcp.quantidade, 200); assert.equal(jcp.bruto, 100); assert.equal(jcp.liquido, 82.5); assert.equal(jcp.seMantiverAteADataCom, true);
  // Pago em 20/08 com data-com 01/06: tinha 100. O de fevereiro (data-com 02/01) é de antes da primeira compra.
  assert.equal(a.faltando.length, 1);
  assert.equal(a.faltando[0].bruto, 100);
  // Últimos 12 meses: 1 + 2 por ação, com 200 ações hoje = 600; sobre o custo de 6.500 = 9,23%.
  assert.deepEqual(a.doze, { valor: 600, sobreCusto: 9.23 });
  const ja = agenda({ ativo: "PETR4", eventos: eventosDaBrapi(BRAPI), lancamentos: L, lancados: [{ ativo: "PETR4", tipo: "dividendo", data: "2026-08-20" }], custo: 6500, hoje: "2026-12-15" });
  assert.equal(ja.faltando.length, 0);
});

test("motor: /api/proventos/agenda usa a chave da pessoa, guarda por um dia e não busca sem chave", async () => {
  const agora = Date.UTC(2026, 11, 15, 12);
  const pedidos = [];
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => agora,
    __fetch: async (url) => {
      const u = String(url); pedidos.push(u);
      if (u.startsWith("https://brapi.dev/api/quote/PETR4?dividends=true")) return { ok: true, status: 200, json: async () => ({ results: [BRAPI] }) };
      return { ok: true, status: 200, text: async () => JSON.stringify({ value: [] }), json: async () => ({}) };
    } };
  const cofre = new Compartilhado({ storage: { sql: criarSqlDeTeste() } }, env);
  env.COMPARTILHADO = { idFromName: (n) => n, get: () => cofre };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  const pedir = async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
  for (const l of L) assert.equal((await pedir("POST", "/api/lancamentos", { ...l, moeda: "BRL" })).status, 200);
  const sem = (await pedir("GET", "/api/proventos/agenda")).json;
  assert.equal(sem.semChave, true);
  assert.ok(!pedidos.some((u) => u.includes("dividends=true")));
  await pedir("POST", "/api/fontes", { catalogo: "brapi-cotacao", chave: "brapi-da-ana" });
  const r = (await pedir("GET", "/api/proventos/agenda")).json;
  assert.equal(r.proximos.length, 2); assert.equal(r.faltando.length, 1); assert.equal(r.doze[0].valor, 600);
  assert.ok(pedidos.find((u) => u.includes("dividends=true")).includes("token=brapi-da-ana"));
  await pedir("GET", "/api/proventos/agenda");
  assert.equal(pedidos.filter((u) => u.includes("dividends=true")).length, 1); // guardado por um dia
});

test("correções da revisão: evento repetido, lançado com outra data ou como juros, 'outro' fora dos 12 meses", () => {
  const ev = eventosDaBrapi({ dividendsData: { cashDividends: [
    { paymentDate: "2026-08-20T03:00:00.000Z", rate: 1, label: "JCP", lastDatePrior: "2026-06-01T03:00:00.000Z" },
    { paymentDate: "2026-08-20T03:00:00.000Z", rate: 1, label: "JCP", lastDatePrior: "2026-06-01T03:00:00.000Z" },
    { paymentDate: "2026-09-20T03:00:00.000Z", rate: 5, label: "AMORTIZACAO", lastDatePrior: "2026-09-01T03:00:00.000Z" },
  ] } });
  assert.equal(ev.length, 2);
  const base = { ativo: "PETR4", eventos: ev, lancamentos: L, custo: 6500, hoje: "2026-12-15" };
  assert.equal(agenda({ ...base, lancados: [] }).faltando.length, 2);
  const a = agenda({ ...base, lancados: [{ tipo: "juros", data: "2026-08-21" }] });
  assert.equal(a.faltando.length, 1);
  assert.equal(a.faltando[0].tipo, "outro");
  assert.equal(a.doze.valor, 200); // só o JCP, com 200 ações hoje
});

test("motor: chave recusada para no primeiro ativo e não insiste por 6 horas; resposta sem proventos não vira cache", async () => {
  let agora = Date.UTC(2026, 11, 15, 12);
  const pedidos = [];
  let modo = "401";
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => agora,
    __fetch: async (url) => {
      const u = String(url); pedidos.push(u);
      if (u.includes("dividends=true")) {
        if (modo === "401") return { ok: false, status: 401, json: async () => ({}) };
        return { ok: true, status: 200, json: async () => ({ error: true, message: "limite" }) };
      }
      return { ok: true, status: 200, text: async () => JSON.stringify({ value: [] }), json: async () => ({}) };
    } };
  const cofre = new Compartilhado({ storage: { sql: criarSqlDeTeste() } }, env);
  env.COMPARTILHADO = { idFromName: (n) => n, get: () => cofre };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  const pedir = async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
  for (const a of ["PETR4", "VALE3", "ITUB4"]) await pedir("POST", "/api/lancamentos", { ativo: a, tipo: "compra", quantidade: 10, preco: 30, data: "2026-03-01", moeda: "BRL" });
  await pedir("POST", "/api/fontes", { catalogo: "brapi-cotacao", chave: "brapi-da-ana" });
  const conta = () => pedidos.filter((u) => u.includes("dividends=true")).length;
  const r1 = (await pedir("GET", "/api/proventos/agenda")).json;
  assert.equal(conta(), 1);
  assert.equal(r1.avisos.length, 1);
  await pedir("GET", "/api/proventos/agenda");
  assert.equal(conta(), 1);
  agora += 7 * 3600000; modo = "lixo";
  const r3 = (await pedir("GET", "/api/proventos/agenda")).json;
  assert.equal(conta(), 2); // para no primeiro: o plano pode não incluir proventos
  assert.ok(r3.avisos.length === 1 && r3.avisos[0].includes("sem os proventos"));
  await pedir("GET", "/api/proventos/agenda");
  assert.equal(conta(), 2); // e não insiste por 6 horas
  assert.ok(!JSON.stringify(r3).includes("brapi-da-ana"));
});

test("revisão do calendário: agenda e calendário juntos buscam cada ativo uma vez; ativo com erro espera 6 horas", async () => {
  let agora = Date.UTC(2026, 11, 15, 12);
  const pedidos = [];
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => agora,
    __fetch: async (url) => {
      const u = String(url); pedidos.push(u);
      if (u.startsWith("https://brapi.dev/api/quote/PETR4?dividends=true")) return { ok: true, status: 200, json: async () => ({ results: [BRAPI] }) };
      if (u.includes("dividends=true")) return { ok: false, status: 404, json: async () => ({}) };
      return { ok: true, status: 200, text: async () => JSON.stringify({ value: [] }), json: async () => ({}) };
    } };
  const cofre = new Compartilhado({ storage: { sql: criarSqlDeTeste() } }, env);
  env.COMPARTILHADO = { idFromName: (n) => n, get: () => cofre };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  const pedir = async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
  for (const l of L) await pedir("POST", "/api/lancamentos", { ...l, moeda: "BRL" });
  await pedir("POST", "/api/lancamentos", { ativo: "OIBR3", tipo: "compra", quantidade: 10, preco: 1, data: "2026-01-05", moeda: "BRL" });
  await pedir("POST", "/api/fontes", { catalogo: "brapi-cotacao", chave: "brapi-da-ana" });
  const div = () => pedidos.filter((u) => u.includes("dividends=true"));
  const antes = div().length;
  await Promise.all([pedir("GET", "/api/proventos/agenda"), pedir("GET", "/api/calendario")]);
  assert.equal(div().length - antes, 2); // PETR4 e OIBR3, uma vez cada
  agora += 60 * 60 * 1000;
  await pedir("GET", "/api/calendario");
  assert.equal(div().length - antes, 2); // OIBR3 falhou há 1 hora: não busca de novo
  agora += 6 * 60 * 60 * 1000;
  await pedir("GET", "/api/calendario");
  assert.equal(div().length - antes, 3); // passou das 6 horas: tenta OIBR3 de novo (PETR4 segue no cache do dia)
});
