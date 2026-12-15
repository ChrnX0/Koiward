// Gráfico de preço de um ativo: fechamentos pela chave da própria pessoa (brapi para B3, CoinGecko para cripto).
import { test } from "node:test";
import assert from "node:assert/strict";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";

// Formatos conferidos em chamadas reais pelo Dell em 15/12/2026 (PETR4 3mo/1d na brapi; bitcoin 90 dias no CoinGecko).
const BRAPI = { results: [{ symbol: "PETR4", historicalDataPrice: [
  { date: 1789527600, close: 48.65, adjustedClose: 47.254 },
  { date: 1789614000, close: 48.1, adjustedClose: 46.72 },
  { date: 1797217200, close: 39.55, adjustedClose: 39.55 },
  { date: "x", close: 1 }, { date: 1797303600, close: 0 },
] }] };
const GECKO = { prices: [[1789603200000, 392346, 1], [1797292800000, 263789, 1], [1797298470000, 262934, 1], [null, 5]] };

function coordenador(resposta = {}) {
  const pedidos = [];
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => Date.UTC(2026, 11, 15, 12),
    __fetch: async (url, op) => {
      pedidos.push({ url: String(url), cab: op?.headers ?? {} });
      const u = new URL(String(url));
      const st = resposta[u.hostname] ?? 200;
      if (u.hostname === "brapi.dev") return { ok: st === 200, status: st, json: async () => BRAPI };
      if (u.hostname === "api.coingecko.com") return { ok: st === 200, status: st, json: async () => GECKO };
      return { ok: false, status: 404, json: async () => ({}) };
    } };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  const pedir = async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
  return { pedir, pedidos };
}

test("sem chave, nada sai e o app sabe qual chave falta; ativo sem fonte também", async () => {
  const { pedir, pedidos } = coordenador();
  const r = (await pedir("GET", "/api/precos?ativo=PETR4&periodo=3m")).json;
  assert.equal(r.semChave, true); assert.equal(r.fonte, "brapi"); assert.deepEqual(r.pontos, []);
  assert.equal((await pedir("GET", "/api/precos?ativo=BTC&periodo=3m")).json.fonte, "coingecko");
  assert.equal((await pedir("GET", "/api/precos?ativo=AAPL&periodo=3m")).json.semFonte, true);
  assert.equal(pedidos.length, 0);
  assert.equal((await pedir("GET", "/api/precos?ativo=PETR4&periodo=2d")).status, 400);
  assert.equal((await pedir("GET", "/api/precos?ativo=" + encodeURIComponent("<x>"))).status, 400);
});

test("B3 pela brapi: fechamento sem ajuste, um ponto por dia no horário de Brasília, guardado por 6 horas", async () => {
  const { pedir, pedidos } = coordenador();
  await pedir("POST", "/api/fontes", { catalogo: "brapi-cotacao", chave: "brapi-da-ana" });
  pedidos.length = 0;
  const r = (await pedir("GET", "/api/precos?ativo=PETR4F&periodo=3m")).json;
  assert.equal(pedidos[0].url, "https://brapi.dev/api/quote/PETR4?range=3mo&interval=1d&token=brapi-da-ana");
  assert.deepEqual(r.pontos, [["2026-09-16", 48.65], ["2026-09-17", 48.1], ["2026-12-14", 39.55]]);
  assert.equal(r.moeda, "BRL");
  await pedir("GET", "/api/precos?ativo=PETR4&periodo=3m");
  assert.equal(pedidos.length, 1); // da memória
});

test("janela acima do plano: avisa e não pergunta de novo por 24 horas", async () => {
  const { pedir, pedidos } = coordenador({ "brapi.dev": 403 });
  await pedir("POST", "/api/fontes", { catalogo: "brapi-cotacao", chave: "brapi-da-ana" });
  pedidos.length = 0;
  assert.equal((await pedir("GET", "/api/precos?ativo=VALE3&periodo=1a")).json.foraDoPlano, true);
  assert.equal((await pedir("GET", "/api/precos?ativo=VALE3&periodo=1a")).json.foraDoPlano, true);
  assert.equal(pedidos.length, 1);
});

test("chave recusada e limite atingido viram erro explicado, sem guardar", async () => {
  const { pedir } = coordenador({ "brapi.dev": 401 });
  await pedir("POST", "/api/fontes", { catalogo: "brapi-cotacao", chave: "errada" });
  const r = await pedir("GET", "/api/precos?ativo=VALE3&periodo=3m");
  assert.equal(r.status, 502); assert.match(r.json.erro, /recusou a sua chave/); assert.ok(!r.json.erro.includes("errada"));
  const l = coordenador({ "brapi.dev": 429 });
  await l.pedir("POST", "/api/fontes", { catalogo: "brapi-cotacao", chave: "k" });
  assert.equal((await l.pedir("GET", "/api/precos?ativo=VALE3&periodo=3m")).status, 429);
});

test("cripto pelo CoinGecko: chave no cabeçalho, moeda pedida, último ponto do dia vale, 5 anos nem é perguntado", async () => {
  const { pedir, pedidos } = coordenador();
  await pedir("POST", "/api/fontes", { catalogo: "coingecko-usd", chave: "CG-da-ana" });
  pedidos.length = 0;
  const r = (await pedir("GET", "/api/precos?ativo=BTC&periodo=3m&moeda=BRL")).json;
  assert.equal(pedidos[0].url, "https://api.coingecko.com/api/v3/coins/bitcoin/market_chart?vs_currency=brl&days=90&interval=daily");
  assert.equal(pedidos[0].cab["x-cg-demo-api-key"], "CG-da-ana");
  assert.deepEqual(r.pontos, [["2026-09-16", 392346], ["2026-12-14", 262934]]); // o ponto "agora" (22h34 de Brasília) substitui o da meia-noite UTC do mesmo dia
  assert.equal(r.atribuicao, "Powered by CoinGecko");
  assert.equal((await pedir("GET", "/api/precos?ativo=BTC&periodo=5a")).json.foraDoPlano, true);
  assert.equal(pedidos.length, 1);
});

test("fonte que não responde vira erro sem a chave; chave nova apaga o \"fora do plano\" guardado", async () => {
  const pedidos = [];
  let modo = "trava";
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => Date.UTC(2026, 11, 15, 12),
    __fetch: async (url) => {
      pedidos.push(String(url));
      if (modo === "trava") throw new Error("fetch failed: " + url);
      return { ok: false, status: 403, json: async () => ({}) };
    } };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  const pedir = async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
  await pedir("POST", "/api/fontes", { catalogo: "brapi-cotacao", chave: "segredo-da-ana" });
  const r = await pedir("GET", "/api/precos?ativo=VALE3&periodo=3m");
  assert.equal(r.status, 502); assert.match(r.json.erro, /não respondeu/); assert.ok(!JSON.stringify(r.json).includes("segredo-da-ana"));
  modo = "plano";
  assert.equal((await pedir("GET", "/api/precos?ativo=VALE3&periodo=1a")).json.foraDoPlano, true);
  await pedir("POST", "/api/fontes", { catalogo: "brapi-cotacao", chave: "chave-do-plano-pago" });
  const antes = pedidos.length;
  await pedir("GET", "/api/precos?ativo=VALE3&periodo=1a");
  assert.equal(pedidos.length, antes + 1); // perguntou de novo com a chave nova
});
