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
  assert.equal(new Date(alarme).toISOString(), "2026-12-27T13:00:00.000Z"); // DARF de nov vence 30/12 (31/12 não é dia útil)
  // Chega atrasado (dia 28 de manhã): o de 3 dias não sai; o do dia sai no dia.
  agora = Date.UTC(2026, 11, 28, 7); await co.alarm();
  assert.equal((await pedir("GET", "/api/avisos")).json.avisos.length, 0);
  agora = Date.UTC(2026, 11, 30, 13, 5); await co.alarm();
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

import { acrescimos } from "../src/motor/darf.js";

test("acréscimos do DARF vencido: multa de 0,33% ao dia até 20% e juros pela soma da Selic mais 1% no mês do pagamento", () => {
  // Selic de 2026 como o Ipeadata (série BM12_TJOVER12) mostrava em 15/12/2026.
  const selic = { "2026-08": 1.09, "2026-09": 1.08, "2026-10": 1.07, "2026-11": 0.97, "2026-12": 0.46 };
  // Venceu 31/07, paga 15/12: 137 dias (multa no teto) e Selic de agosto a novembro (4,21%) mais 1%.
  assert.deepEqual(acrescimos({ valor: 1000, vence: "2026-07-31", pagamento: "2026-12-15", selic }),
    { dias: 137, multaPct: 20, multa: 200, jurosPct: 5.21, juros: 52.1, total: 1252.1, faltam: [] });
  // Exemplo da Receita: vence 14/11, paga 30/11 no mesmo mês: só multa (16 dias × 0,33% = 5,28%), sem juros.
  assert.deepEqual(acrescimos({ valor: 500, vence: "2026-11-14", pagamento: "2026-11-30", selic }),
    { dias: 16, multaPct: 5.28, multa: 26.4, jurosPct: 0, juros: 0, total: 526.4, faltam: [] });
  // Paga no mês seguinte ao vencimento: nenhum mês de Selic, só o 1% do mês do pagamento.
  const r = acrescimos({ valor: 1234.56, vence: "2026-11-30", pagamento: "2026-12-10", selic });
  assert.deepEqual([r.dias, r.multaPct, r.multa, r.jurosPct, r.juros, r.total], [10, 3.3, 40.74, 1, 12.35, 1287.65]);
  // A Selic do mês ainda parcial (não fechado) não entra: os juros esperam.
  const s = acrescimos({ valor: 1000, vence: "2026-07-31", pagamento: "2027-01-05", selic, fechado: (m) => m < "2026-12" });
  assert.deepEqual([s.multa, s.juros, s.total, s.faltam], [200, null, null, ["2026-12"]]);
  // Em dia (ou antes): nada a acrescentar.
  assert.deepEqual(acrescimos({ valor: 100, vence: "2026-12-30", pagamento: "2026-12-15", selic }).total, 100);
});

test("motor: DARF vencido em /api/ir traz multa e juros se pagar hoje, com a Selic do cofre; sem o cofre, avisa e não inventa", async () => {
  let selicOk = true;
  const COMPARTILHADO = { idFromName: () => "x", get: () => ({ fetch: async (req) => {
    assert.equal(new URL(req.url).pathname, "/selic");
    return selicOk ? Response.json({ mensal: { "2026-11": 0.97, "2026-12": 0.46 }, buscado: Date.UTC(2027, 0, 3, 12), fonte: "Ipeadata" }) : Response.json({ erro: "fora do ar" }, { status: 502 });
  } }) };
  const env = { SEGREDO_COFRE: "c".repeat(40), COMPARTILHADO, __relogio: () => Date.UTC(2027, 0, 10, 15), __fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }) };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  const pedir = async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
  for (const l of L.slice(0, 2)) await pedir("POST", "/api/lancamentos", l);
  const ir = (await pedir("GET", "/api/ir")).json;
  const d = ir.darfs[0];
  assert.equal(d.vencido, true); // venceu em 30/11/2026; hoje é 10/01/2027
  const h = d.seForPagoHoje;
  assert.equal(h.pagamento, "2027-01-10");
  assert.equal(h.dias, 41);
  assert.equal(h.multaPct, 13.53);
  assert.equal(h.jurosPct, 1.46); // Selic de dezembro (fechada: buscada em 03/01) + 1% de janeiro
  assert.equal(h.total, Math.round((d.valor + h.multa + h.juros) * 100) / 100);
  assert.equal(ir.avisoSelic, undefined);
  selicOk = false;
  const sem = (await pedir("GET", "/api/ir")).json;
  assert.equal(sem.darfs[0].seForPagoHoje.juros, null);
  assert.match(sem.avisoSelic, /Sem a Selic agora/);
});
