// Login OAuth do MCP de ponta a ponta: a IA se registra, pede autorização,
// a pessoa aprova na tela do app, a IA troca o código por token e usa o /mcp.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSign, createHash, randomBytes } from "node:crypto";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { criarWorker, Coordenador } from "../src/worker/koiward.js";
import { chaveDoCertificado } from "../src/worker/auth.js";
import { assinar, abrir, enderecoDeVoltaValido } from "../src/worker/oauth.js";

const dir = new URL("./apoio/chave-de-teste/", import.meta.url);
const PRIVADA = readFileSync(new URL("chave-privada-de-teste.pem", dir), "utf8");
const CERT = readFileSync(new URL("certificado-de-teste.pem", dir), "utf8");
const PROJETO = "koiward-teste";
const BASE = "https://api.koiward.exemplo";
const VOLTA = "https://ia.exemplo/callback";
let agora = Date.UTC(2026, 11, 14, 21, 0);

function tokenApp(sub = "ana") {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const s = Math.floor(agora / 1000);
  const corpo = `${b64({ alg: "RS256", kid: "k1", typ: "JWT" })}.${b64({
    aud: PROJETO, iss: `https://securetoken.google.com/${PROJETO}`, sub, iat: s - 10, auth_time: s - 10, exp: s + 3600 })}`;
  return `${corpo}.${createSign("RSA-SHA256").update(corpo).sign(PRIVADA).toString("base64url")}`;
}

// Documento de cliente (CIMD) servido por um fetch falso.
const DOCS = {
  "https://cliente.exemplo/oauth/cliente.json": { client_id: "https://cliente.exemplo/oauth/cliente.json", client_name: "IA do Documento", redirect_uris: [VOLTA] },
  "https://engano.exemplo/cliente.json": { client_id: "https://outro.exemplo/cliente.json", client_name: "Engano", redirect_uris: [VOLTA] },
};
const fetchFalso = async (url) => {
  const d = DOCS[String(url)];
  return { ok: !!d, status: d ? 200 : 404, text: async () => JSON.stringify(d) };
};

function ambiente() {
  const objetos = new Map();
  const env = {
    FIREBASE_PROJECT_ID: PROJETO, SEGREDO_COFRE: "s".repeat(40), APP_URL: "https://app.exemplo",
    ORIGENS_APP: "https://app.exemplo", __relogio: () => agora, __fetch: fetchFalso,
    COORDENADOR: {
      idFromName: (n) => n,
      get: (n) => {
        if (!objetos.has(n)) objetos.set(n, new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env));
        return objetos.get(n);
      },
    },
  };
  const worker = criarWorker({ obterChaves: async () => new Map([["k1", await chaveDoCertificado(CERT)]]) });
  const pedir = async (caminho, { metodo = "GET", corpo, form, auth, cabecalhos = {} } = {}) => {
    const h = { ...cabecalhos };
    if (auth) h.authorization = `Bearer ${auth}`;
    let body;
    if (corpo !== undefined) { h["content-type"] = "application/json"; body = JSON.stringify(corpo); }
    if (form) { h["content-type"] = "application/x-www-form-urlencoded"; body = new URLSearchParams(form).toString(); }
    const r = await worker.fetch(new Request(`${BASE}${caminho}`, { method: metodo, headers: h, body, redirect: "manual" }), env);
    const texto = await r.text();
    let json = null;
    try { json = JSON.parse(texto); } catch {}
    return { status: r.status, headers: r.headers, json, texto };
  };
  return { env, pedir };
}

function pkce() {
  const verificador = randomBytes(32).toString("base64url");
  return { verificador, desafio: createHash("sha256").update(verificador).digest("base64url") };
}

/** Faz o caminho todo até ter o código. Devolve { code, client_id, verificador }. */
async function ateOCodigo(amb, { clientId, estado = "xyz" } = {}) {
  if (!clientId) clientId = (await amb.pedir("/oauth/registrar", { metodo: "POST", corpo: { client_name: "Claude", redirect_uris: [VOLTA] } })).json.client_id;
  const { verificador, desafio } = pkce();
  const q = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: VOLTA, code_challenge: desafio,
    code_challenge_method: "S256", state: estado, resource: `${BASE}/mcp`, scope: "koiward" });
  const ida = await amb.pedir(`/oauth/autorizar?${q}`);
  assert.equal(ida.status, 302);
  const telaDoApp = new URL(ida.headers.get("location"));
  assert.equal(telaDoApp.origin + telaDoApp.pathname, "https://app.exemplo/autorizar");
  const pedido = new URLSearchParams(telaDoApp.hash.slice(1)).get("pedido");
  const ok = await amb.pedir("/oauth/aprovar", { metodo: "POST", corpo: { pedido, aprovar: true }, auth: tokenApp() });
  assert.equal(ok.status, 200, ok.texto);
  const volta = new URL(ok.json.redirecionar);
  assert.equal(volta.origin + volta.pathname, VOLTA);
  assert.equal(volta.searchParams.get("state"), estado);
  assert.equal(volta.searchParams.get("iss"), BASE);
  return { code: volta.searchParams.get("code"), clientId, verificador };
}

const trocar = (amb, { code, clientId, verificador }) => amb.pedir("/oauth/token", { metodo: "POST",
  form: { grant_type: "authorization_code", code, client_id: clientId, redirect_uri: VOLTA, code_verifier: verificador, resource: `${BASE}/mcp` } });
const mcp = (amb, tok, metodo = "tools/list", params) => amb.pedir("/mcp", { metodo: "POST", auth: tok, corpo: { jsonrpc: "2.0", id: 1, method: metodo, params } });

test("metadados: o /mcp aponta para o servidor de login, com PKCE S256 e os dois jeitos de cliente", async () => {
  const amb = ambiente();
  const rec = (await amb.pedir("/.well-known/oauth-protected-resource")).json;
  assert.deepEqual(rec.authorization_servers, [BASE]);
  assert.equal(rec.resource, `${BASE}/mcp`);
  const srv = (await amb.pedir("/.well-known/oauth-authorization-server")).json;
  assert.deepEqual(srv.code_challenge_methods_supported, ["S256"]);
  assert.equal(srv.client_id_metadata_document_supported, true);
  assert.equal(srv.registration_endpoint, `${BASE}/oauth/registrar`);
  const sem = await mcp(amb, undefined);
  assert.equal(sem.status, 401);
  assert.match(sem.headers.get("www-authenticate"), /resource_metadata="https:\/\/api\.koiward\.exemplo\/\.well-known\/oauth-protected-resource"/);
});

test("caminho completo: registrar, autorizar, aprovar, trocar e usar o /mcp com o nome da IA", async () => {
  const amb = ambiente();
  const c = await ateOCodigo(amb);
  const t = await trocar(amb, c);
  assert.equal(t.status, 200, t.texto);
  assert.equal(t.headers.get("cache-control"), "no-store");
  assert.equal(t.json.token_type, "Bearer");
  const lista = await mcp(amb, t.json.access_token);
  assert.ok(lista.json.result.tools.length >= 8);
  const r = await mcp(amb, t.json.access_token, "tools/call", { name: "criar_alerta", arguments: { ativo: "PETR4", lado: "acima", limite: 40 } });
  assert.ok(r.json.result.structuredContent.pedido);
  const pedidos = (await amb.pedir("/api/pedidos", { auth: tokenApp() })).json.pedidos;
  assert.equal(pedidos[0].origem, "Claude"); // a pessoa vê qual IA pediu
  const concessoes = (await amb.pedir("/api/concessoes", { auth: tokenApp() })).json.concessoes;
  assert.equal(concessoes.length, 1);
  assert.equal(concessoes[0].nome, "Claude");
});

test("PKCE errado, outro cliente ou outro endereço de volta não trocam o código", async () => {
  const amb = ambiente();
  const c = await ateOCodigo(amb);
  assert.equal((await trocar(amb, { ...c, verificador: pkce().verificador })).json.error, "invalid_grant");
  const outro = (await amb.pedir("/oauth/registrar", { metodo: "POST", corpo: { client_name: "Outra", redirect_uris: [VOLTA] } })).json.client_id;
  assert.equal((await trocar(amb, { ...c, clientId: outro })).json.error, "invalid_grant");
  const vencido = await ateOCodigo(amb);
  agora += 2 * 60_000; // o código vale 1 minuto
  assert.equal((await trocar(amb, vencido)).json.error, "invalid_grant");
});

test("código usado duas vezes: a segunda falha e o acesso dado pela primeira cai", async () => {
  const amb = ambiente();
  const c = await ateOCodigo(amb);
  const t = await trocar(amb, c);
  assert.equal(t.status, 200);
  assert.equal((await trocar(amb, c)).json.error, "invalid_grant");
  assert.equal((await mcp(amb, t.json.access_token)).status, 401);
});

test("renovação gira: o token novo vale, o antigo reusado derruba o acesso", async () => {
  const amb = ambiente();
  const t1 = (await trocar(amb, await ateOCodigo(amb))).json;
  const t2 = await amb.pedir("/oauth/token", { metodo: "POST", form: { grant_type: "refresh_token", refresh_token: t1.refresh_token } });
  assert.equal(t2.status, 200, t2.texto);
  assert.equal((await mcp(amb, t2.json.access_token)).status, 200);
  const reuso = await amb.pedir("/oauth/token", { metodo: "POST", form: { grant_type: "refresh_token", refresh_token: t1.refresh_token } });
  assert.equal(reuso.json.error, "invalid_grant");
  assert.equal((await mcp(amb, t2.json.access_token)).status, 401);
});

test("a pessoa revoga no app e a IA perde o acesso na hora", async () => {
  const amb = ambiente();
  const t = (await trocar(amb, await ateOCodigo(amb))).json;
  const [cc] = (await amb.pedir("/api/concessoes", { auth: tokenApp() })).json.concessoes;
  assert.equal((await amb.pedir(`/api/concessoes/${cc.id}`, { metodo: "DELETE", auth: tokenApp() })).status, 200);
  const r = await mcp(amb, t.access_token);
  assert.equal(r.status, 401);
  assert.match(r.headers.get("www-authenticate"), /resource_metadata=/);
});

test("pedidos ruins: sem PKCE volta com erro; endereço de volta estranho nem volta", async () => {
  const amb = ambiente();
  const cid = (await amb.pedir("/oauth/registrar", { metodo: "POST", corpo: { client_name: "X", redirect_uris: [VOLTA] } })).json.client_id;
  const semPkce = await amb.pedir(`/oauth/autorizar?${new URLSearchParams({ response_type: "code", client_id: cid, redirect_uri: VOLTA, state: "s" })}`);
  assert.equal(semPkce.status, 302);
  assert.equal(new URL(semPkce.headers.get("location")).searchParams.get("error"), "invalid_request");
  const estranho = await amb.pedir(`/oauth/autorizar?${new URLSearchParams({ response_type: "code", client_id: cid, redirect_uri: "https://atacante.exemplo/cb", code_challenge: pkce().desafio, code_challenge_method: "S256" })}`);
  assert.equal(estranho.status, 400);
  assert.equal(estranho.headers.get("location"), null);
  const outroRecurso = await amb.pedir(`/oauth/autorizar?${new URLSearchParams({ response_type: "code", client_id: cid, redirect_uri: VOLTA, code_challenge: pkce().desafio, code_challenge_method: "S256", resource: "https://outro.exemplo/mcp" })}`);
  assert.equal(new URL(outroRecurso.headers.get("location")).searchParams.get("error"), "invalid_target");
  assert.equal((await amb.pedir("/oauth/registrar", { metodo: "POST", corpo: { redirect_uris: ["http://atacante.exemplo/cb"] } })).status, 400);
  assert.equal((await amb.pedir("/oauth/registrar", { metodo: "POST", corpo: { redirect_uris: [VOLTA], token_endpoint_auth_method: "client_secret_basic" } })).status, 400);
});

test("dizer não não pede login e volta com access_denied; dizer sim sem login dá 401", async () => {
  const amb = ambiente();
  const cid = (await amb.pedir("/oauth/registrar", { metodo: "POST", corpo: { client_name: "X", redirect_uris: [VOLTA] } })).json.client_id;
  const ida = await amb.pedir(`/oauth/autorizar?${new URLSearchParams({ response_type: "code", client_id: cid, redirect_uri: VOLTA, code_challenge: pkce().desafio, code_challenge_method: "S256", state: "q" })}`);
  const pedido = new URLSearchParams(new URL(ida.headers.get("location")).hash.slice(1)).get("pedido");
  const nao = await amb.pedir("/oauth/aprovar", { metodo: "POST", corpo: { pedido, aprovar: false } });
  assert.equal(new URL(nao.json.redirecionar).searchParams.get("error"), "access_denied");
  assert.equal((await amb.pedir("/oauth/aprovar", { metodo: "POST", corpo: { pedido, aprovar: true } })).status, 401);
  // pedido alterado (outro endereço de volta) não passa na assinatura
  const [t, meio, sig] = pedido.split(".");
  const dados = JSON.parse(Buffer.from(meio, "base64url").toString());
  const falso = `${t}.${Buffer.from(JSON.stringify({ ...dados, ru: "https://atacante.exemplo/cb" })).toString("base64url")}.${sig}`;
  assert.equal((await amb.pedir("/oauth/aprovar", { metodo: "POST", corpo: { pedido: falso, aprovar: false } })).status, 400);
});

test("cliente por documento (CIMD): o documento precisa ter o mesmo client_id do endereço", async () => {
  const amb = ambiente();
  const c = await ateOCodigo(amb, { clientId: "https://cliente.exemplo/oauth/cliente.json" });
  const t = await trocar(amb, c);
  assert.equal(t.status, 200, t.texto);
  const [cc] = (await amb.pedir("/api/concessoes", { auth: tokenApp() })).json.concessoes;
  assert.equal(cc.nome, "IA do Documento");
  const engano = await amb.pedir(`/oauth/autorizar?${new URLSearchParams({ response_type: "code", client_id: "https://engano.exemplo/cliente.json", redirect_uri: VOLTA, code_challenge: pkce().desafio, code_challenge_method: "S256" })}`);
  assert.equal(engano.status, 400);
});

test("token de acesso: não serve na /api, nem com assinatura ou recurso trocados", async () => {
  const amb = ambiente();
  const t = (await trocar(amb, await ateOCodigo(amb))).json;
  assert.equal((await amb.pedir("/api/posicoes", { auth: t.access_token })).status, 401);
  const segredo = "s".repeat(40);
  const d = await abrir("kwa", t.access_token, segredo, agora);
  const outroRecurso = await assinar("kwa", { ...d, aud: "https://outro.exemplo/mcp" }, segredo);
  assert.equal((await mcp(amb, outroRecurso)).status, 401);
  const outroSegredo = await assinar("kwa", d, "x".repeat(40));
  assert.equal((await mcp(amb, outroSegredo)).status, 401);
  const codigoComoAcesso = (await ateOCodigo(amb)).code;
  assert.equal((await mcp(amb, codigoComoAcesso)).status, 401);
});

test("cabeçalho interno vindo de fora é descartado", async () => {
  const amb = ambiente();
  const r = await amb.pedir("/api/posicoes", { auth: tokenApp(), cabecalhos: { "x-koiward-concessao": "cc-inventada" } });
  assert.equal(r.status, 200);
});

test("endereço de volta: https, ou http só no próprio computador", () => {
  assert.equal(enderecoDeVoltaValido("https://claude.ai/api/mcp/auth_callback"), true);
  assert.equal(enderecoDeVoltaValido("http://localhost:6274/oauth/callback"), true);
  assert.equal(enderecoDeVoltaValido("http://127.0.0.1:33418/"), true);
  assert.equal(enderecoDeVoltaValido("http://atacante.exemplo/cb"), false);
  assert.equal(enderecoDeVoltaValido("https://ia.exemplo/cb#x"), false);
  assert.equal(enderecoDeVoltaValido("javascript:alert(1)"), false);
});
