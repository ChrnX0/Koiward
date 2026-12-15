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
