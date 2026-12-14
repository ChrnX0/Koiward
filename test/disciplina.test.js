// "Eu disciplinado": os mesmos aportes divididos pelos alvos por classe.
import { test } from "node:test";
import assert from "node:assert/strict";
import { disciplinado, precoEmDegraus, indiceDoCdi } from "../src/motor/rentabilidade.js";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";
import { Compartilhado } from "../src/worker/compartilhado.js";

test("disciplinado: aporte dividido pelos alvos, cada parte segue o seu índice", () => {
  const fluxos = new Map([["2026-01-01", 1000]]);
  const precos = { acoes: precoEmDegraus({ "2026-01-01": 100, "2026-06-01": 120 }), caixa: () => 1, eua: precoEmDegraus({ "2026-01-01": 5, "2026-06-01": 4 }) };
  const r = disciplinado(fluxos, { acoes: 50, caixa: 25, eua: 25 }, precos, "2026-07-01");
  // 500 em ações (+20%) = 600; 250 no caixa = 250; 250 em dólar (−20%) = 200.
  assert.equal(r.valor, 1050);
  assert.deepEqual(r.usadas, ["acoes", "caixa", "eua"]);
  assert.deepEqual(r.faltam, []);
});

test("disciplinado: classe sem índice fica de fora e os pesos são refeitos; venda tira na proporção", () => {
  const fluxos = new Map([["2026-01-01", 1000], ["2026-03-01", -500]]);
  const r = disciplinado(fluxos, { acoes: 40, caixa: 60 }, { caixa: () => 1 }, "2026-04-01");
  assert.deepEqual(r.faltam, ["acoes"]);
  assert.equal(r.valor, 500);
  assert.equal(disciplinado(new Map(), { caixa: 1 }, { caixa: () => 1 }, "2026-04-01").valor, null);
});

test("CDI como índice: o dia rende para o dia seguinte", () => {
  const p = indiceDoCdi({ "2026-12-01": 1 });
  assert.equal(p("2026-12-01"), 1);
  assert.equal(p("2026-12-02"), 1.01);
});

function ambiente({ comChave }) {
  const agora = Date.UTC(2026, 11, 14, 22);
  const pedidos = [];
  const SERIES = { SGS366_CDI366: [["2026-06-01", 0.05]], PRECOS12_IPCAG12: [["2026-11-01", 0.36]], GM366_ERV366: [["2026-06-01", 5], ["2026-12-11", 5.5]] };
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => agora,
    __fetch: async (url) => {
      const u = String(url);
      pedidos.push(u);
      if (u.startsWith("https://brapi.dev/api/quote/%5EBVSP")) {
        const range = /range=([^&]+)/.exec(u)[1];
        if (range === "1y" || range === "5y") {
          const historicalDataPrice = [["2026-06-01", 120000], ["2026-12-01", 150000]].map(([d, v]) => ({ date: Date.parse(d + "T03:00:00Z") / 1000, close: v, adjustedClose: v }));
          return { ok: true, status: 200, json: async () => ({ results: [{ symbol: "^BVSP", historicalDataPrice }] }) };
        }
        return { ok: false, status: 400, json: async () => ({ error: true }) };
      }
      const cod = /SERCODIGO='([^']+)'/.exec(u)?.[1];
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
  return { pedir, pedidos, comChave };
}

test("motor: com a chave da brapi, ações seguem o Ibovespa da pessoa (guardado 24 h); sem chave, falta o índice", async () => {
  const a = ambiente({ comChave: true });
  await a.pedir("POST", "/api/fontes", { catalogo: "brapi-cotacao", chave: "brapi-da-ana" });
  await a.pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 10, data: "2026-06-01" });
  const r = (await a.pedir("GET", "/api/disciplina?alvos=acoes:50,eua:50,cripto:0,caixa:0")).json;
  // 500 em ações: 120 mil -> 150 mil (+25%) = 625; 500 em dólar: 5 -> 5,5 (+10%) = 550.
  assert.equal(r.valor, 1175);
  assert.deepEqual(r.usadas, ["acoes", "eua"]);
  assert.equal(r.ibovespa.desde, "2026-06-01");
  const brapi = a.pedidos.filter((u) => u.includes("%5EBVSP"));
  assert.equal(brapi.length, 1); // 1y já cobre desde junho
  assert.ok(brapi[0].includes("token=brapi-da-ana"));
  await a.pedir("GET", "/api/disciplina?alvos=acoes:50,eua:50");
  assert.equal(a.pedidos.filter((u) => u.includes("%5EBVSP")).length, 1); // guardado: não gasta a cota de novo
  assert.ok(!a.pedidos.some((u) => u.includes("IBVSP"))); // nada do Ibovespa do Ipeadata

  const b = ambiente({ comChave: false });
  await b.pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 10, data: "2026-06-01" });
  const s = (await b.pedir("GET", "/api/disciplina?alvos=acoes:50,eua:25,caixa:25")).json;
  assert.deepEqual(s.faltam, ["acoes"]);
  assert.ok(s.avisos.some((x) => /chave da brapi/.test(x)));
  assert.equal(s.valor, Math.round((500 * 1.1 + 500 * 1.0005) * 100) / 100); // pesos refeitos: metade dólar, metade CDI
  assert.equal((await b.pedir("GET", "/api/disciplina?alvos=nada:1")).status, 400);
});
