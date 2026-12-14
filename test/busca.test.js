// Busca de ativos: sem chave, só o que o Koiward conhece; com a chave da pessoa,
// brapi (B3) e CoinGecko (cripto). A chave vai só para a fonte dela.
import { test } from "node:test";
import assert from "node:assert/strict";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";

// Respostas reais encurtadas (conferidas em 14/12/2026).
const BRAPI = { indexes: [], stocks: [
  { stock: "PETR4", name: "PETROLEO BRASILEIRO S.A. PETROBRAS", close: 39.55, sector: "Energy Minerals", type: "stock" },
  { stock: "PETR3", name: "PETROLEO BRASILEIRO S.A. PETROBRAS", close: 44.59, sector: "Energy Minerals", type: "stock" },
  { stock: "<script>", name: "x" },
] };
const GECKO = { coins: [{ id: "solana", name: "Solana", symbol: "SOL", market_cap_rank: 7 }, { id: "solana-name-service", name: "Solana Name Service", symbol: "SNS", market_cap_rank: 2525 }] };

function coordenador() {
  const pedidos = [];
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => Date.UTC(2026, 11, 14, 22),
    __fetch: async (url, op) => {
      pedidos.push({ url: String(url), cab: op?.headers ?? {} });
      const u = new URL(String(url));
      if (u.hostname === "brapi.dev") return { ok: true, status: 200, json: async () => BRAPI };
      if (u.hostname === "api.coingecko.com") return { ok: true, status: 200, json: async () => GECKO };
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

test("busca sem chave: catálogo e carteira, e diz qual chave amplia", async () => {
  const { pedir, pedidos } = coordenador();
  await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "compra", quantidade: 1, preco: 38, data: "2026-12-10" });
  const r = (await pedir("GET", "/api/busca?q=petr")).json;
  assert.deepEqual(r.resultados.map((x) => x.ativo), ["PETR4"]);
  assert.equal(r.avisos.length, 2);
  assert.equal(pedidos.length, 0); // sem chave, nada sai para fora
  assert.deepEqual((await pedir("GET", "/api/busca?q=btc")).json.resultados.map((x) => [x.ativo, x.mercado]), [["BTC", "Cripto"]]);
  assert.equal((await pedir("GET", "/api/busca?q=a")).status, 400);
  assert.equal((await pedir("GET", "/api/busca?q=" + encodeURIComponent("<b>"))).status, 400);
});

test("busca com as chaves da pessoa: B3 pela brapi, cripto pelo CoinGecko; código estranho é descartado", async () => {
  const { pedir, pedidos } = coordenador();
  await pedir("POST", "/api/fontes", { catalogo: "brapi-cotacao", chave: "brapi-da-ana" });
  await pedir("POST", "/api/fontes", { catalogo: "coingecko-usd", chave: "CG-da-ana" });
  pedidos.length = 0;
  const r = (await pedir("GET", "/api/busca?q=petro")).json;
  assert.deepEqual(r.resultados.filter((x) => x.fonte === "brapi").map((x) => [x.ativo, x.fechamento]), [["PETR4", 39.55], ["PETR3", 44.59]]);
  const b = pedidos.find((p) => p.url.startsWith("https://brapi.dev/"));
  assert.equal(b.url, "https://brapi.dev/api/quote/list?search=petro&limit=10&token=brapi-da-ana");
  const g = pedidos.find((p) => p.url.startsWith("https://api.coingecko.com/"));
  assert.equal(g.cab["x-cg-demo-api-key"], "CG-da-ana");
  assert.ok(!g.url.includes("brapi-da-ana"));
  const sol = (await pedir("GET", "/api/busca?q=solana")).json;
  assert.deepEqual(sol.resultados.filter((x) => x.fonte === "coingecko").map((x) => [x.ativo, x.cotavel]), [["SOL", true], ["SNS", false]]);
  assert.equal(sol.atribuicao, "Powered by CoinGecko");
});
