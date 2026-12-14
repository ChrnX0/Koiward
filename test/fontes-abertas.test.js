// Fontes abertas do catálogo (CoinPaprika e Banco Central): servem a todo mundo
// sem chave, só para os ativos da lista delas, e o "modo pago" desliga as que
// só valem para app sem fins comerciais.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSign } from "node:crypto";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { validarFicha, executarFicha, mesmoDominio } from "../src/motor/adaptadores.js";
import { Roteador } from "../src/motor/roteador.js";
import { CATALOGO, mercadoDoAtivo } from "../src/worker/catalogo.js";
import { criarWorker, Coordenador } from "../src/worker/koiward.js";
import { chaveDoCertificado } from "../src/worker/auth.js";

const paprika = CATALOGO.get("coinpaprika-brl");
const bcb = CATALOGO.get("bcb-cambio");
const agora = Date.UTC(2026, 11, 14, 20, 30);

// Respostas reais, encurtadas (chamadas de 14/12/2026).
const RESPOSTAS = {
  "api.coinpaprika.com": { id: "btc-bitcoin", symbol: "BTC", last_updated: "2026-12-14T20:29:05Z",
    quotes: { BRL: { price: 268864.2181977744 }, USD: { price: 46505.84174071197 } } },
  "api.bcb.gov.br": [{ data: "14/12/2026", valor: "5.7686" }],
};
const pedidos = [];
const fetchFalso = async (url) => {
  pedidos.push(String(url));
  const corpo = RESPOSTAS[new URL(url).hostname];
  return { ok: !!corpo, status: corpo ? 200 : 404, type: "basic", json: async () => corpo };
};

test("todas as fichas do catálogo passam na conferência", () => {
  for (const f of CATALOGO.values()) assert.deepEqual(validarFicha(f), [], f.id);
});

test("CoinPaprika: pede com o código dela e recusa ativo fora da lista", async () => {
  pedidos.length = 0;
  const d = await executarFicha(paprika, "btc", { fetch: fetchFalso, agora });
  assert.equal(pedidos[0], "https://api.coinpaprika.com/v1/tickers/btc-bitcoin?quotes=BRL");
  assert.deepEqual(d, { preco: 268864.2181977744, tsBolsa: Date.parse("2026-12-14T20:29:05Z"), moeda: "BRL" });
  await assert.rejects(executarFicha(paprika, "PETR4", { fetch: fetchFalso, agora }), /não cobre/);
  await assert.rejects(executarFicha(paprika, "toString", { fetch: fetchFalso, agora }), /não cobre/);
});

test("Banco Central: lê a data dd/mm/aaaa como meia-noite de Brasília", async () => {
  const d = await executarFicha(bcb, "USDBRL", { fetch: fetchFalso, agora });
  assert.equal(d.preco, 5.7686);
  assert.equal(d.moeda, "BRL");
  assert.equal(d.tsBolsa, Date.UTC(2026, 11, 14, 3)); // 00:00 em Brasília = 03:00 UTC
});

test("ficha com formato de hora, mercado ou lista de ativos errados é recusada", () => {
  assert.match(validarFicha({ ...bcb, resposta: { ...bcb.resposta, formatoHora: "mm/dd" } }).join(), /formatoHora/);
  assert.match(validarFicha({ ...bcb, mercados: ["Lua"] }).join(), /mercados/);
  assert.match(validarFicha({ ...bcb, ativos: { usdbrl: "1" } }).join(), /ativos/);
  assert.match(validarFicha({ ...bcb, ativos: {} }).join(), /ativos/);
  assert.match(validarFicha({ ...bcb, licenca: { ...bcb.licenca, comercial: "sim" } }).join(), /comercial/);
});

test("portal de dados abertos vale como documentação do mesmo domínio", () => {
  assert.equal(mesmoDominio("dadosabertos.bcb.gov.br", "api.bcb.gov.br"), true);
  assert.equal(mesmoDominio("dadosabertos.bcb.gov.br", "api.outro.gov.br"), false);
});

test("bolsa de cada código", () => {
  assert.equal(mercadoDoAtivo("BTC"), "Cripto");
  assert.equal(mercadoDoAtivo("eth-usd"), "Cripto");
  assert.equal(mercadoDoAtivo("USDBRL"), "Cambio");
  assert.equal(mercadoDoAtivo("PETR4"), "B3");
  assert.equal(mercadoDoAtivo("HGLG11"), "B3");
  assert.equal(mercadoDoAtivo("AAPL"), "EUA");
});

test("roteador: lista de ativos, mercado e modo pago", () => {
  const semMercado = { id: "sem-mercado", tipos: ["cotacao"], atrasoDeclaradoMs: 0, licenca: { redistribuir: true, escopo: "app" } };
  const fontes = [paprika, bcb, semMercado];
  const ids = (r, pedido) => r.candidatas({ tipo: "cotacao", agora, ...pedido }).map((c) => c.fonte.id).sort();
  const gratis = new Roteador(fontes, { aleatorio: () => 1 });
  assert.deepEqual(ids(gratis, { ativo: "BTC", mercado: "Cripto" }), ["coinpaprika-brl", "sem-mercado"]);
  assert.deepEqual(ids(gratis, { ativo: "PETR4", mercado: "B3" }), ["sem-mercado"]);
  assert.deepEqual(ids(gratis, { ativo: "USDBRL", mercado: "Cambio" }), ["bcb-cambio", "sem-mercado"]);
  const pago = new Roteador(fontes, { aleatorio: () => 1, modoPago: true });
  assert.deepEqual(ids(pago, { ativo: "BTC", mercado: "Cripto" }), ["sem-mercado"]); // CoinPaprika Free sai do ar
  assert.deepEqual(ids(pago, { ativo: "USDBRL", mercado: "Cambio" }), ["bcb-cambio", "sem-mercado"]); // ODbL continua
});

// --- ponta a ponta: pessoa sem fonte nenhuma já vê cripto e dólar ---------------

const dir = new URL("./apoio/chave-de-teste/", import.meta.url);
const PRIVADA = readFileSync(new URL("chave-privada-de-teste.pem", dir), "utf8");
const CERT = readFileSync(new URL("certificado-de-teste.pem", dir), "utf8");
const PROJETO = "koiward-teste";

function token() {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const s = Math.floor(agora / 1000);
  const corpo = `${b64({ alg: "RS256", kid: "k1", typ: "JWT" })}.${b64({
    aud: PROJETO, iss: `https://securetoken.google.com/${PROJETO}`, sub: "bia", iat: s - 10, auth_time: s - 10, exp: s + 3600 })}`;
  return `${corpo}.${createSign("RSA-SHA256").update(corpo).sign(PRIVADA).toString("base64url")}`;
}

function ambiente(extra = {}) {
  const objetos = new Map();
  const env = {
    FIREBASE_PROJECT_ID: PROJETO, SEGREDO_COFRE: "c".repeat(40), __relogio: () => agora, __fetch: fetchFalso, ...extra,
    COORDENADOR: {
      idFromName: (n) => n,
      get: (n) => {
        if (!objetos.has(n)) objetos.set(n, new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env));
        return objetos.get(n);
      },
    },
  };
  const worker = criarWorker({ obterChaves: async () => new Map([["k1", await chaveDoCertificado(CERT)]]) });
  return async (caminho) => {
    const r = await worker.fetch(new Request(`https://koiward.exemplo${caminho}`, { headers: { authorization: `Bearer ${token()}` } }), env);
    return r.json();
  };
}

test("sem chave nenhuma: BTC vem da CoinPaprika com o crédito; dólar vem do Banco Central", async () => {
  const chamar = ambiente();
  const btc = await chamar("/api/cotacao/btc");
  assert.equal(btc.mostrar.preco, 268864.2181977744);
  assert.equal(btc.mostrar.fonte, "coinpaprika-brl");
  assert.equal(btc.atribuicao, "Powered by Coinpaprika");
  const usd = await chamar("/api/cotacao/USDBRL");
  assert.equal(usd.mostrar.preco, 5.7686);
  assert.equal(usd.atribuicao, "Fonte: Banco Central do Brasil (ODbL)");
  pedidos.length = 0;
  await chamar("/api/cotacao/PETR4"); // sem chave da pessoa, ninguém cobre: não chama fonte de cripto
  assert.equal(pedidos.length, 0);
});

test("modo pago: a CoinPaprika Free sai do ar; o Banco Central continua", async () => {
  const chamar = ambiente({ MODO_PAGO: "1" });
  assert.equal((await chamar("/api/cotacao/BTC")).mostrar, null);
  assert.equal((await chamar("/api/cotacao/USDBRL")).mostrar.preco, 5.7686);
});
