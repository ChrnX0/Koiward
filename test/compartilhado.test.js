// Cofre compartilhado (dólar do Ipeadata para o app inteiro) e cripto pela
// chave CoinGecko da própria pessoa: o que o motor faz quando o Banco Central
// e a CoinPaprika recusam pedidos vindos da Cloudflare.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSign } from "node:crypto";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { validarFicha } from "../src/motor/adaptadores.js";
import { CATALOGO } from "../src/worker/catalogo.js";
import { Compartilhado, lerDolar, URL_DOLAR } from "../src/worker/compartilhado.js";
import { criarWorker, Coordenador } from "../src/worker/koiward.js";
import { chaveDoCertificado } from "../src/worker/auth.js";

const HORA = 3600_000;
const agora = Date.UTC(2026, 11, 14, 22, 0);
// Resposta real do Ipeadata, encurtada (série GM366_ERV366, 14/12/2026): o último dia útil é 11/12.
const IPEA = { value: [
  { SERCODIGO: "GM366_ERV366", VALDATA: "1985-01-02T00:00:00-02:00", VALVALOR: 1.15781818181818e-9 },
  { SERCODIGO: "GM366_ERV366", VALDATA: "2026-12-10T00:00:00-03:00", VALVALOR: 5.7344 },
  { SERCODIGO: "GM366_ERV366", VALDATA: "2026-12-11T00:00:00-03:00", VALVALOR: 5.7407 },
  { SERCODIGO: "GM366_ERV366", VALDATA: "2026-12-12T00:00:00-03:00", VALVALOR: null },
] };
// CoinGecko /coins/markets (formato conferido em 14/12/2026).
const GECKO = [{ id: "bitcoin", symbol: "btc", current_price: 46388, last_updated: "2026-12-14T21:58:52.000Z" }];

test("fichas novas do catálogo passam na conferência", () => {
  for (const id of ["ipea-cambio", "coingecko-usd", "coingecko-brl"]) assert.deepEqual(validarFicha(CATALOGO.get(id)), [], id);
  assert.equal(CATALOGO.get("coingecko-usd").licenca.escopo, "usuario"); // só com a chave da pessoa
  assert.equal(CATALOGO.get("coingecko-usd").licenca.comercial, false); // Demo não dá direito comercial
});

test("lerDolar: último valor válido, pulando os nulos; recusa número fora da faixa ou velho", () => {
  assert.deepEqual(lerDolar(IPEA, agora), { preco: 5.7407, hora: Date.parse("2026-12-11T00:00:00-03:00"), data: "2026-12-11", fonte: "ipea-cambio" });
  assert.throws(() => lerDolar({ value: [{ VALDATA: "2026-12-11T00:00:00-03:00", VALVALOR: 574.07 }] }, agora), /fora da faixa/);
  assert.throws(() => lerDolar({ value: [{ VALDATA: "2026-11-01T00:00:00-03:00", VALVALOR: 5.6 }] }, agora), /fora da faixa/);
  assert.throws(() => lerDolar({ erro: "x" }, agora), /sem a lista/);
});

function cofre({ relogio, fetch }) {
  return new Compartilhado({ storage: { sql: criarSqlDeTeste() } }, { __relogio: relogio, __fetch: fetch });
}

test("cofre compartilhado: uma busca a cada 12 horas; se a fonte cair, fica o último valor bom", async () => {
  let t = agora, pedidos = 0, falhar = false;
  const c = cofre({
    relogio: () => t,
    fetch: async (url, opcoes) => { pedidos++; assert.equal(url, URL_DOLAR); assert.equal(opcoes.redirect, "manual"); return falhar ? { ok: false, status: 503 } : { ok: true, text: async () => JSON.stringify(IPEA) }; },
  });
  const ler = async () => (await (await c.fetch(new Request("https://compartilhado/dolar"))).json());
  assert.equal((await ler()).preco, 5.7407);
  await Promise.all([ler(), ler()]);
  assert.equal(pedidos, 1); // dentro das 12 horas, nada de buscar de novo
  t += 13 * HORA; falhar = true;
  assert.equal((await ler()).preco, 5.7407); // falhou: devolve o guardado
  assert.equal(pedidos, 2);
});

test("cofre compartilhado sem nada guardado e fonte fora do ar: responde erro, não inventa", async () => {
  const c = cofre({ relogio: () => agora, fetch: async () => ({ ok: false, status: 403 }) });
  const r = await c.fetch(new Request("https://compartilhado/dolar"));
  assert.equal(r.status, 502);
});

// --- ponta a ponta pelo Worker ----------------------------------------------------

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

// Como na Cloudflare em 14/12/2026: Banco Central 403, CoinPaprika 402; Ipeadata e CoinGecko respondem.
function ambiente() {
  const pedidos = [];
  const fetchFalso = async (url, opcoes = {}) => {
    const u = new URL(url);
    pedidos.push({ host: u.hostname, url: String(url), cabecalhos: opcoes.headers ?? {} });
    if (u.hostname === "www.ipeadata.gov.br") return { ok: true, status: 200, text: async () => JSON.stringify(IPEA) };
    if (u.hostname === "api.coingecko.com") return { ok: true, status: 200, type: "basic", json: async () => GECKO };
    return { ok: false, status: u.hostname === "api.coinpaprika.com" ? 402 : 403, type: "basic", json: async () => ({}) };
  };
  const objetos = new Map();
  const env = {
    FIREBASE_PROJECT_ID: PROJETO, SEGREDO_COFRE: "c".repeat(40), __relogio: () => agora, __fetch: fetchFalso,
    COORDENADOR: { idFromName: (n) => n, get: (n) => {
      if (!objetos.has(n)) objetos.set(n, new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env));
      return objetos.get(n);
    } },
  };
  const compartilhado = new Compartilhado({ storage: { sql: criarSqlDeTeste() } }, env);
  env.COMPARTILHADO = { idFromName: (n) => n, get: () => compartilhado };
  const worker = criarWorker({ obterChaves: async () => new Map([["k1", await chaveDoCertificado(CERT)]]) });
  const chamar = async (metodo, caminho, corpo) => {
    const r = await worker.fetch(new Request(`https://koiward.exemplo${caminho}`, {
      method: metodo, headers: { authorization: `Bearer ${token()}`, "content-type": "application/json" },
      body: corpo ? JSON.stringify(corpo) : undefined }), env);
    return r.json();
  };
  return { chamar, pedidos };
}

test("dólar: Banco Central recusa, o motor usa o Ipeadata do cofre compartilhado e diz a fonte", async () => {
  const { chamar } = ambiente();
  const usd = await chamar("GET", "/api/cotacao/USDBRL");
  assert.equal(usd.mostrar.preco, 5.7407);
  assert.equal(usd.mostrar.fonte, "ipea-cambio");
  assert.equal(usd.mostrar.tsBolsa, Date.parse("2026-12-11T00:00:00-03:00")); // o app mostra que é de um dia útil antes
  assert.equal(usd.atribuicao, "Fonte: Ipeadata (dados do Banco Central)");
});

test("ficha da pessoa não consegue usar o cofre compartilhado", async () => {
  const { chamar, pedidos } = ambiente();
  const ficha = { ...CATALOGO.get("ipea-cambio"), id: "minha-fonte", compartilhado: "dolar" };
  assert.ok((await chamar("POST", "/api/fontes", { ficha })).ok);
  pedidos.length = 0;
  await chamar("GET", "/api/cotacao/USDBRL");
  // A ficha dela vai à rede de verdade (e falha aqui); o valor vem só da ficha do catálogo.
  assert.ok(pedidos.some((p) => p.host === "www.ipeadata.gov.br" && p.url.includes("GM366_ERV366")));
});

test("cripto sem chave: CoinPaprika recusa e não há preço; com a chave CoinGecko da pessoa, há", async () => {
  const { chamar, pedidos } = ambiente();
  assert.equal((await chamar("GET", "/api/cotacao/BTC-USD")).mostrar, null);
  assert.ok((await chamar("POST", "/api/fontes", { catalogo: "coingecko-usd", chave: "CG-chave-da-bia" })).ok);
  pedidos.length = 0;
  const btc = await chamar("GET", "/api/cotacao/BTC-USD");
  assert.equal(btc.mostrar.preco, 46388);
  assert.equal(btc.mostrar.fonte, "coingecko-usd");
  assert.equal(btc.atribuicao, "Powered by CoinGecko");
  const g = pedidos.find((p) => p.host === "api.coingecko.com");
  assert.equal(g.url, "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=bitcoin");
  assert.equal(g.cabecalhos["x-cg-demo-api-key"], "CG-chave-da-bia");
  const fontes = await chamar("GET", "/api/fontes");
  assert.deepEqual(fontes.fontes.map((f) => [f.id, f.temChave]), [["coingecko-usd", true]]); // a chave nunca volta
});

test("cofre compartilhado: redirecionamento do Ipeadata é erro, não é seguido", async () => {
  const c = cofre({ relogio: () => agora, fetch: async () => ({ ok: false, status: 301, type: "basic" }) });
  const r = await c.fetch(new Request("https://compartilhado/dolar"));
  assert.equal(r.status, 502);
  assert.match((await r.json()).erro, /redirecionou/);
});

test("cofre compartilhado: /selic guarda a Selic do mês (BM12_TJOVER12) e diz quando buscou", async () => {
  const c = cofre({
    relogio: () => agora,
    fetch: async (url) => {
      assert.equal(url, "https://www.ipeadata.gov.br/api/odata4/ValoresSerie(SERCODIGO='BM12_TJOVER12')");
      return { ok: true, text: async () => JSON.stringify({ value: [
        { VALDATA: "2014-12-01T00:00:00-02:00", VALVALOR: 0.96 }, // antes de 2015: fica de fora
        { VALDATA: "2026-10-01T00:00:00-03:00", VALVALOR: 1.07 },
        { VALDATA: "2026-11-01T00:00:00-03:00", VALVALOR: 0.97 },
        { VALDATA: "2026-12-01T00:00:00-03:00", VALVALOR: 97 }, // fora da faixa: não entra
      ] }) };
    },
  });
  const j = await (await c.fetch(new Request("https://compartilhado/selic"))).json();
  assert.deepEqual(j.mensal, { "2026-10": 1.07, "2026-11": 0.97 });
  assert.equal(j.buscado, agora);
  assert.match(j.fonte, /BM12_TJOVER12/);
});
