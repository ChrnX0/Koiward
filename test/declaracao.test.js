// Rascunho da declaração anual: custo em 31/12, fichas dos proventos e renda fixa.
import { test } from "node:test";
import assert from "node:assert/strict";
import { bensEDireitos, rendimentos, codigoBem, rendaFixaNaDeclaracao } from "../src/motor/declaracao.js";

test("codigoBem: ações 03/01, FII 07/03, Bitcoin 08/01, stablecoin 08/03, ETF sem código", () => {
  assert.deepEqual([codigoBem("acao", "PETR4").grupo, codigoBem("acao", "PETR4").codigo], ["03", "01"]);
  assert.equal(codigoBem("fii", "HGLG11").codigo, "03");
  assert.equal(codigoBem("cripto", "BTC-USD").codigo, "01");
  assert.equal(codigoBem("cripto", "USDT").codigo, "03");
  assert.equal(codigoBem("cripto", "ETH").codigo, "02");
  assert.equal(codigoBem("etf", "BOVA11"), null);
});

test("bensEDireitos: custo médio com taxas, venda parcial, 31/12 anterior e atual, dólar do dia", () => {
  const l = [
    { id: 1, ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 30, taxas: 10, data: "2025-03-01", moeda: "BRL" },
    { id: 2, ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 40, taxas: 10, data: "2026-02-01", moeda: "BRL" },
    { id: 3, ativo: "PETR4", tipo: "venda", quantidade: 50, preco: 45, taxas: 5, data: "2026-06-01", moeda: "BRL" },
    { id: 4, ativo: "BTC-USD", tipo: "compra", quantidade: 0.5, preco: 60000, taxas: 0, data: "2026-05-04", moeda: "USD" },
    { id: 5, ativo: "VALE3", tipo: "compra", quantidade: 10, preco: 60, taxas: 0, data: "2025-01-02", moeda: "BRL" },
    { id: 6, ativo: "VALE3", tipo: "venda", quantidade: 10, preco: 70, taxas: 0, data: "2025-06-02", moeda: "BRL" },
    { id: 7, ativo: "ITUB4", tipo: "compra", quantidade: 10, preco: 30, taxas: 0, data: "2027-01-05", moeda: "BRL" },
  ];
  const r = bensEDireitos(l, { ano: 2026, ptax: (d) => (d === "2026-05-04" ? 5 : null), instituicoes: { PETR4: "XP" } });
  const petr = r.bens.find((b) => b.ativo === "PETR4");
  assert.equal(petr.situacaoAnterior, 3010);
  const custo = (3010 + 4010) * (150 / 200);
  assert.equal(petr.situacaoAtual, Math.round(custo * 100) / 100);
  assert.equal(petr.quantidade, 150);
  assert.match(petr.discriminacao, /150 ações PETR4, custo médio de R\$ 35,10 .*Custódia: XP/);
  const btc = r.bens.find((b) => b.ativo === "BTC");
  assert.equal(btc.situacaoAtual, 150000);
  assert.equal(btc.situacaoAnterior, 0);
  assert.equal(btc.grupo, "08");
  assert.ok(!r.bens.some((b) => b.ativo === "VALE3")); // vendida antes de 31/12/2025
  assert.ok(!r.bens.some((b) => b.ativo === "ITUB4")); // comprada depois
  assert.equal(r.bens[0].grupo, "03"); // ordenado por grupo
});

test("rendimentos: dividendo em 09, JCP em 10, FII em 99, só do ano", () => {
  const p = [
    { ativo: "PETR4", tipo: "dividendo", data: "2026-03-10", valor: 100, moeda: "BRL" },
    { ativo: "PETR4", tipo: "jcp", data: "2026-04-10", valor: 85, moeda: "BRL" },
    { ativo: "HGLG11", tipo: "rendimento", data: "2026-05-10", valor: 50, moeda: "BRL" },
    { ativo: "PETR4", tipo: "dividendo", data: "2025-03-10", valor: 999, moeda: "BRL" },
  ];
  const r = rendimentos(p, { ano: 2026, classes: { HGLG11: "fii" } });
  const cod = Object.fromEntries(r.rendimentos.map((x) => [x.codigo, x.total]));
  assert.deepEqual(cod, { "09": 100, "10": 85, "99": 50 });
  assert.ok(r.avisos.some((a) => a.includes("JCP")));
});

test("rendaFixaNaDeclaracao: grupo 04 com código pelo imposto; vencido some; prévia vai até hoje", () => {
  const cdi = {};
  for (let t = Date.UTC(2025, 0, 1); t < Date.UTC(2027, 0, 1); t += 86400000) { const d = new Date(t); if (d.getUTCDay() % 6) cdi[d.toISOString().slice(0, 10)] = 0.05; }
  const ts = [
    { nome: "CDB", tipo: "cdb", emissor: "Banco X", indexador: "cdi", taxa: 100, aplicado: 1000, data: "2025-06-02", vencimento: null, isento: false },
    { nome: "LCI", tipo: "lci", emissor: "Banco X", indexador: "cdi", taxa: 90, aplicado: 1000, data: "2026-02-02", vencimento: null, isento: true },
    { nome: "CDB curto", tipo: "cdb", emissor: "Y", indexador: "pre", taxa: 12, aplicado: 1000, data: "2025-01-02", vencimento: "2025-07-01", isento: false },
  ];
  const r = rendaFixaNaDeclaracao(ts, { cdi }, 2026);
  assert.equal(r.length, 2);
  assert.equal(r[0].codigo, "02"); assert.equal(r[1].codigo, "03");
  assert.ok(r[0].situacaoAnterior > 1000 && r[0].situacaoAtual > r[0].situacaoAnterior);
  assert.equal(r[1].situacaoAnterior, 0);
  const previa = rendaFixaNaDeclaracao(ts, { cdi }, 2026, "2026-06-01");
  assert.ok(previa[0].situacaoAtual < r[0].situacaoAtual);
});

import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";
import { Compartilhado } from "../src/worker/compartilhado.js";

test("motor: /api/declaracao junta lançamentos, proventos e renda fixa do ano", async () => {
  const agora = Date.UTC(2026, 11, 14, 22);
  const cdiS = [];
  for (let t = Date.UTC(2026, 0, 1); t <= agora; t += 86400000) { const d = new Date(t); if (d.getUTCDay() % 6) cdiS.push([d.toISOString().slice(0, 10), 0.05]); }
  const SERIES = { SGS366_CDI366: cdiS, PRECOS12_IPCAG12: [], GM366_ERV366: [["2026-05-04", 5]] };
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
  assert.equal((await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 30, data: "2026-02-02", moeda: "BRL" })).status, 200);
  assert.equal((await pedir("POST", "/api/proventos", { ativo: "PETR4", tipo: "dividendo", data: "2026-03-10", valor: 120, moeda: "BRL" })).status, 200);
  assert.equal((await pedir("POST", "/api/renda-fixa", { tipo: "cdb", emissor: "Banco X", taxa: 100, aplicado: 1000, data: "2026-03-02" })).status, 200);
  const r = await pedir("GET", "/api/declaracao?ano=2026");
  assert.equal(r.status, 200);
  assert.equal(r.json.ano, 2026); assert.equal(r.json.declaracaoDe, 2027); assert.equal(r.json.previa, true);
  assert.equal(r.json.bens[0].situacaoAtual, 3000);
  assert.equal(r.json.rendimentos[0].codigo, "09");
  assert.equal(r.json.rendaFixa[0].codigo, "02");
  assert.equal((await pedir("GET", "/api/declaracao?ano=2030")).status, 400);
  assert.equal((await pedir("GET", "/api/declaracao")).json.ano, 2026); // dezembro: o ano corrente
});

test("correções da revisão: LTN que vence em 01/01, day trade fora do custo, venda sem dólar, BDR tributável", () => {
  const cdi = {};
  for (let t = Date.UTC(2023, 0, 1); t < Date.UTC(2027, 0, 1); t += 86400000) { const d = new Date(t); if (d.getUTCDay() % 6) cdi[d.toISOString().slice(0, 10)] = 0.05; }
  const ltn = [{ nome: "LTN", tipo: "tesouro-pre", indexador: "pre", taxa: 10, aplicado: 1000, data: "2023-03-01", vencimento: "2026-01-01", isento: false }];
  const r25 = rendaFixaNaDeclaracao(ltn, { cdi }, 2025);
  assert.ok(r25[0].situacaoAtual > 1000);
  const r26 = rendaFixaNaDeclaracao(ltn, { cdi }, 2026);
  assert.equal(r26[0].situacaoAtual, 0); assert.ok(r26[0].situacaoAnterior > 1000);
  for (const ordem of [[2, 3], [3, 2]]) {
    const base = [{ id: 1, ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 10, taxas: 0, data: "2024-05-02", moeda: "BRL" }];
    const dt = { 2: { id: 2, ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 20, taxas: 0, data: "2025-03-10", moeda: "BRL" },
      3: { id: 3, ativo: "PETR4", tipo: "venda", quantidade: 100, preco: 21, taxas: 0, data: "2025-03-10", moeda: "BRL" } };
    const b = bensEDireitos([...base, dt[ordem[0]], dt[ordem[1]]].map((l, i) => ({ ...l, id: i })), { ano: 2025 }).bens[0];
    assert.equal(b.situacaoAtual, 1000);
  }
  const btc = bensEDireitos([
    { id: 1, ativo: "BTC-USD", tipo: "compra", quantidade: 1, preco: 60000, taxas: 0, data: "2024-05-02", moeda: "USD" },
    { id: 2, ativo: "BTC-USD", tipo: "venda", quantidade: 1, preco: 90000, taxas: 0, data: "2025-03-10", moeda: "USD" },
  ], { ano: 2025, ptax: (d) => (d === "2024-05-02" ? 5 : null) }).bens[0];
  assert.equal(btc.situacaoAtual, 0); assert.equal(btc.situacaoAnterior, 300000);
  const rb = rendimentos([{ ativo: "AAPL34", tipo: "dividendo", data: "2026-03-10", valor: 10, moeda: "BRL" }], { ano: 2026 });
  assert.equal(rb.rendimentos[0].codigo, null);
  const r11 = rendimentos([{ ativo: "BOVA11", tipo: "rendimento", data: "2026-03-10", valor: 10, moeda: "BRL" }], { ano: 2026 });
  assert.equal(r11.rendimentos[0].codigo, null);
});
