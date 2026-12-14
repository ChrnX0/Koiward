// Histórico da carteira e comparação dos mesmos aportes com CDI, IPCA e dólar.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSign } from "node:crypto";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { fluxosDosLancamentos, ptaxDe, comparar, twr } from "../src/motor/rentabilidade.js";
import { Compartilhado } from "../src/worker/compartilhado.js";
import { criarWorker, Coordenador } from "../src/worker/koiward.js";
import { chaveDoCertificado } from "../src/worker/auth.js";

test("fluxos: compra entra com as taxas, venda sai sem elas, dólar vira real pela PTAX do dia", () => {
  const ptax = ptaxDe({ "2026-12-02": 5 });
  const { fluxos, avisos } = fluxosDosLancamentos([
    { ativo: "PETR4", tipo: "compra", quantidade: 10, preco: 30, taxas: 1, data: "2026-12-01", moeda: "BRL" },
    { ativo: "BTC", tipo: "compra", quantidade: 0.1, preco: 40000, taxas: 0, data: "2026-12-02", moeda: "USD" },
    { ativo: "PETR4", tipo: "venda", quantidade: 5, preco: 40, taxas: 1, data: "2026-12-03", moeda: "BRL" },
    { ativo: "ETH", tipo: "compra", quantidade: 1, preco: 3000, taxas: 0, data: "2025-01-20", moeda: "USD" },
  ], ptax);
  assert.deepEqual([...fluxos], [["2026-12-01", 301], ["2026-12-02", 20000], ["2026-12-03", -199]]);
  assert.equal(avisos.length, 1); // ETH sem dólar do dia: fora, com aviso
  assert.equal(ptax("2026-12-05"), 5); // fim de semana: o dólar do último dia útil
  assert.equal(ptax("2026-12-20"), null); // mais de uma semana sem dólar: não inventa
});

test("comparar: mesmo dinheiro no CDI, no IPCA (espalhado pelo mês) e em dólar", () => {
  const fluxos = new Map([["2026-12-01", 1000]]);
  const indices = {
    cdi: { "2026-12-01": 0.05, "2026-12-02": 0.05 },
    ipca: { "2026-12-01": 0.31 },
    dolar: { "2026-12-01": 5, "2026-12-03": 5.5 },
  };
  const { pontos, ultimoIpca, ultimoCdi } = comparar(fluxos, indices, "2026-12-03");
  assert.equal(pontos.length, 3);
  const fim = pontos.at(-1);
  assert.equal(fim.investido, 1000);
  assert.equal(fim.cdi, 1001); // 1000 × 1,0005² = 1001,00
  assert.equal(fim.ipca, Math.round(1000 * 1.0031 ** (3 / 31) * 100) / 100);
  assert.equal(fim.dolar, 1100); // 200 dólares × 5,50
  assert.equal(pontos[1].dolar, 1000); // dia sem PTAX usa a do dia útil anterior
  assert.equal(ultimoIpca, "2026-12");
  assert.equal(ultimoCdi, "2026-12-02");
  assert.deepEqual(comparar(new Map(), indices, "2026-12-03").pontos, []);
});

test("comparar: venda tira dinheiro das comparações; série longa vira no máximo ~400 pontos", () => {
  const f = new Map([["2026-01-01", 1000], ["2026-06-01", -400]]);
  const { pontos } = comparar(f, { cdi: {}, ipca: {}, dolar: {} }, "2026-12-14");
  assert.equal(pontos.at(-1).investido, 600);
  assert.equal(pontos.at(-1).cdi, 600);
  assert.equal(pontos.at(-1).dolar, null); // sem dólar nenhum, nada de inventar
  const longo = comparar(new Map([["2016-01-01", 1]]), { cdi: {}, ipca: {}, dolar: {} }, "2026-12-14").pontos;
  assert.ok(longo.length <= 401);
  assert.equal(longo.at(-1).data, "2026-12-14");
  assert.equal(longo[0].data, "2016-01-01");
});

test("TWR: dinheiro que entra não conta como lucro", () => {
  const r = twr([{ data: "2026-12-01", valor: 1000 }, { data: "2026-12-03", valor: 2200 }, { data: "2026-12-02", valor: 1100 }],
    new Map([["2026-12-03", 1000]]));
  assert.deepEqual(r.map((x) => x.data), ["2026-12-01", "2026-12-02", "2026-12-03"]);
  assert.equal(r[1].indice, 1.1);
  assert.equal(r[2].indice, Math.round(1.1 * (2200 / 2100) * 1e8) / 1e8); // ganhou 4,76% no último dia, não 100%
  assert.deepEqual(twr([], new Map()), []);
});

// ---------- de ponta a ponta: app manda a foto do dia, motor responde com a comparação ----------
const PROJETO = "koiward-teste";
const dir = new URL("./apoio/chave-de-teste/", import.meta.url);
const CHAVE = readFileSync(new URL("chave-privada-de-teste.pem", dir), "utf8");
const CERT = readFileSync(new URL("certificado-de-teste.pem", dir), "utf8");
let agora = Date.UTC(2026, 11, 15, 2, 0); // 23h de 14/12 em Brasília
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function token() {
  const s = Math.floor(agora / 1000);
  const c = b64({ alg: "RS256", kid: "k1", typ: "JWT" }) + "." + b64({ iss: `https://securetoken.google.com/${PROJETO}`, aud: PROJETO, sub: "ana", iat: s - 10, exp: s + 3600, auth_time: s - 10 });
  return c + "." + createSign("RSA-SHA256").update(c).sign(CHAVE).toString("base64url");
}
const SERIES = {
  SGS366_CDI366: [["2026-12-10", 0.050788], ["2026-12-11", 0.050788], ["2026-12-14", 0.050788]],
  PRECOS12_IPCAG12: [["2026-11-01", 0.36]],
  GM366_ERV366: [["2026-12-10", 5.7344], ["2026-12-11", 5.7407]],
};

function ambiente() {
  const pedidos = [];
  const env = {
    FIREBASE_PROJECT_ID: PROJETO, SEGREDO_COFRE: "c".repeat(40), __relogio: () => agora,
    __fetch: async (url) => {
      pedidos.push(String(url));
      const cod = /SERCODIGO='([^']+)'/.exec(String(url))?.[1];
      if (!SERIES[cod]) return { ok: false, status: 404, text: async () => "" };
      const value = SERIES[cod].map(([d, v]) => ({ SERCODIGO: cod, VALDATA: d + "T00:00:00-03:00", VALVALOR: v }));
      return { ok: true, status: 200, text: async () => JSON.stringify({ value }) };
    },
  };
  const objetos = new Map();
  env.COORDENADOR = { idFromName: (n) => n, get: (n) => {
    if (!objetos.has(n)) objetos.set(n, new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env));
    return objetos.get(n);
  } };
  const compartilhado = new Compartilhado({ storage: { sql: criarSqlDeTeste() } }, env);
  env.COMPARTILHADO = { idFromName: (n) => n, get: () => compartilhado };
  const worker = criarWorker({ obterChaves: async () => new Map([["k1", await chaveDoCertificado(CERT)]]) });
  const chamar = async (metodo, caminho, corpo) => {
    const r = await worker.fetch(new Request(`https://koiward.exemplo${caminho}`, {
      method: metodo, headers: { authorization: `Bearer ${token()}`, "content-type": "application/json" },
      body: corpo ? JSON.stringify(corpo) : undefined }), env);
    return { status: r.status, json: await r.json() };
  };
  return { chamar, pedidos };
}

test("histórico: uma foto por dia (no fuso de Brasília), a última do dia vale; comparação com os índices do cofre", async () => {
  const { chamar, pedidos } = ambiente();
  await chamar("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 38, data: "2026-12-10", moeda: "BRL" });
  assert.equal((await chamar("POST", "/api/historico", { valor: 3900, investido: 3800 })).json.data, "2026-12-14");
  await chamar("POST", "/api/historico", { valor: 4000, investido: 3800 });
  assert.equal((await chamar("POST", "/api/historico", { valor: -1, investido: 0 })).status, 400);
  assert.equal((await chamar("POST", "/api/historico", { valor: "abc", investido: 0 })).status, 400);
  const h = (await chamar("GET", "/api/historico")).json;
  assert.deepEqual(h.fotos, [{ data: "2026-12-14", valor: 4000, investido: 3800 }]);
  assert.equal(h.twr.length, 1);
  const fim = h.comparacao.pontos.at(-1);
  assert.equal(fim.data, "2026-12-14");
  assert.equal(fim.investido, 3800);
  assert.equal(fim.cdi, Math.round(3800 * 1.00050788 ** 3 * 100) / 100); // 10, 11 e 14/12
  assert.equal(fim.ipca, 3800); // IPCA de dezembro ainda não saiu: não corrige
  assert.equal(fim.dolar, Math.round((3800 / 5.7344) * 5.7407 * 100) / 100);
  assert.equal(h.comparacao.ultimoIpca, "2026-11");
  assert.match(h.fonte, /Ipeadata/);
  // Pedido seguinte dentro de 12 horas não vai ao Ipeadata de novo.
  const antes = pedidos.length;
  await chamar("GET", "/api/historico");
  assert.equal(pedidos.length, antes);
  // Dia seguinte em Brasília: nova foto, a anterior fica.
  agora += 24 * 3600_000;
  await chamar("POST", "/api/historico", { valor: 4100, investido: 3800 });
  assert.equal((await chamar("GET", "/api/historico")).json.fotos.length, 2);
});

test("períodos: hoje, mês, ano e desde o início, com TWR e ganho em reais", async () => {
  const { periodos } = await import("../src/motor/rentabilidade.js");
  const fotos = [
    { data: "2025-12-30", valor: 1000 },
    { data: "2026-11-28", valor: 1200 },
    { data: "2026-12-13", valor: 2300 },
    { data: "2026-12-14", valor: 2400 },
  ];
  const fluxos = new Map([["2025-12-30", 1000], ["2026-12-10", 1000]]);
  const p = periodos(fotos, fluxos, "2026-12-14");
  assert.equal(p.hoje.desde, "2026-12-13");
  assert.equal(p.hoje.ganho, 100);
  assert.equal(p.hoje.retorno, 4.35); // 2400 / 2300
  assert.equal(p.mes.desde, "2026-11-28");
  assert.equal(p.mes.ganho, 200); // 2400 − 1200 − 1000 que entrou
  assert.equal(p.mes.retorno, Math.round((2300 / 2200 * 2400 / 2300 - 1) * 1e4) / 1e2);
  assert.equal(p.ano.desde, "2025-12-30");
  assert.equal(p.ano.parcial, false);
  assert.equal(p.inicio.ganho, 400);
  assert.equal(periodos(fotos, fluxos, "2026-12-15").hoje, null); // sem foto de hoje
  assert.deepEqual(periodos(fotos.slice(0, 1), fluxos, "2026-12-14"), { hoje: null, mes: null, ano: null, inicio: null });
});
