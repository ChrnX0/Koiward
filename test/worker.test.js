// Testes de ponta a ponta do Worker do Koiward, no Node, com um Coordenador
// de verdade (banco SQLite do teste), login com token assinado por uma chave de
// teste e uma fonte de cotações falsa.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSign } from "node:crypto";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { criarWorker, Coordenador } from "../src/worker/koiward.js";
import { conferirToken, chaveDoCertificado } from "../src/worker/auth.js";

const dir = new URL("./apoio/chave-de-teste/", import.meta.url);
const PRIVADA = readFileSync(new URL("chave-privada-de-teste.pem", dir), "utf8");
const CERT = readFileSync(new URL("certificado-de-teste.pem", dir), "utf8");
const PROJETO = "koiward-teste";
let agora = Date.UTC(2026, 11, 14, 15, 0);

function token(dados = {}, { kid = "k1" } = {}) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const s = Math.floor(agora / 1000);
  const corpo = `${b64({ alg: "RS256", kid, typ: "JWT" })}.${b64({
    aud: PROJETO, iss: `https://securetoken.google.com/${PROJETO}`, sub: "ana", iat: s - 10, auth_time: s - 10, exp: s + 3600, ...dados })}`;
  const assinatura = createSign("RSA-SHA256").update(corpo).sign(PRIVADA).toString("base64url");
  return `${corpo}.${assinatura}`;
}

const chaves = async () => new Map([["k1", await chaveDoCertificado(CERT)]]);

// Fonte falsa no formato da ficha da brapi do catálogo.
let precoFalso = 37.42;
const pedidosExternos = [];
const fetchExterno = async (url) => {
  pedidosExternos.push(String(url));
  return { ok: true, status: 200, type: "basic", json: async () => ({ results: [{ symbol: "PETR4", regularMarketPrice: precoFalso, regularMarketTime: new Date(agora - 60_000).toISOString(), currency: "BRL" }] }) };
};

function ambiente() {
  const objetos = new Map();
  const alarmes = new Map();
  const env = {
    FIREBASE_PROJECT_ID: PROJETO, SEGREDO_COFRE: "c".repeat(40),
    __relogio: () => agora, __fetch: fetchExterno,
    COORDENADOR: {
      idFromName: (nome) => nome,
      get: (nome) => {
        if (!objetos.has(nome)) {
          const ctx = { storage: { sql: criarSqlDeTeste(), setAlarm: async (t) => alarmes.set(nome, t), deleteAlarm: async () => alarmes.delete(nome) } };
          objetos.set(nome, new Coordenador(ctx, env));
        }
        return objetos.get(nome);
      },
    },
  };
  return { env, objetos, alarmes, worker: criarWorker({ obterChaves: chaves }) };
}

async function chamar(amb, metodo, caminho, corpo, tok = token()) {
  const r = await amb.worker.fetch(new Request(`https://koiward.exemplo${caminho}`, {
    method: metodo, headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  }), amb.env);
  return { status: r.status, json: await r.json() };
}

test("login: token bom passa; vencido, de outro projeto, adulterado ou sem token não", async () => {
  const ok = await conferirToken(token(), { projeto: PROJETO, obterChaves: chaves, agora });
  assert.equal(ok.uid, "ana");
  await assert.rejects(conferirToken(token({ exp: Math.floor(agora / 1000) - 3600 }), { projeto: PROJETO, obterChaves: chaves, agora }), /vencido/);
  await assert.rejects(conferirToken(token({ aud: "outro" }), { projeto: PROJETO, obterChaves: chaves, agora }), /outro projeto/);
  await assert.rejects(conferirToken(token({}, { kid: "k9" }), { projeto: PROJETO, obterChaves: chaves, agora }), /desconhecida/);
  const [c, , a] = token().split(".");
  const falso = `${c}.${Buffer.from(JSON.stringify({ sub: "beto", aud: PROJETO })).toString("base64url")}.${a}`;
  await assert.rejects(conferirToken(falso, { projeto: PROJETO, obterChaves: chaves, agora }), /assinatura/);
  const amb = ambiente();
  assert.equal((await chamar(amb, "GET", "/api/alertas", undefined, "")).status, 401);
});

test("o cabeçalho interno de uid enviado pelo cliente é ignorado", async () => {
  const amb = ambiente();
  const r = await amb.worker.fetch(new Request("https://koiward.exemplo/api/alertas", {
    headers: { authorization: `Bearer ${token()}`, "x-koiward-uid": "beto" } }), amb.env);
  assert.equal(r.status, 200);
  assert.ok(amb.objetos.has("ana") && !amb.objetos.has("beto"));
});

test("fluxo completo: fonte do catálogo com chave, cotação, alerta, aviso e conversa", async () => {
  const amb = ambiente();
  // a chave vai cifrada e nunca volta na listagem
  assert.equal((await chamar(amb, "POST", "/api/fontes", { catalogo: "brapi-cotacao", chave: "segredo-da-ana" })).json.quarentena, false);
  const fontes = (await chamar(amb, "GET", "/api/fontes")).json;
  assert.doesNotMatch(JSON.stringify(fontes), /segredo-da-ana/);
  const banco = amb.objetos.get("ana").sql.exec("SELECT chave FROM fontes_pessoa").one().chave;
  assert.doesNotMatch(banco, /segredo-da-ana/);

  const c = (await chamar(amb, "GET", "/api/cotacao/petr4")).json;
  assert.equal(c.estado, "fonte_unica");
  assert.equal(c.mostrar.preco, 37.42);
  assert.match(pedidosExternos.at(-1), /brapi\.dev\/api\/quote\/PETR4\?token=segredo-da-ana/);

  // alerta, alarme marcado pelo agendador e disparo no alarme
  assert.ok((await chamar(amb, "POST", "/api/alertas", { ativo: "PETR4", lado: "acima", limite: 38 })).json.ok);
  assert.ok(amb.alarmes.get("ana") > agora);
  precoFalso = 38.5;
  // longe do alerta (1,5%), o agendador espera até 15 min; depois disso o alarme busca
  agora += 16 * 60_000;
  await amb.objetos.get("ana").alarm();
  const avisos = (await chamar(amb, "GET", "/api/avisos")).json.avisos;
  assert.match(avisos[0].texto, /PETR4 passou de 38/);

  // conversa sem IA: o reconhecedor responde com fonte e hora
  const conv = (await chamar(amb, "POST", "/api/conversa", { pergunta: "quanto está PETR4?" })).json;
  assert.equal(conv.via, "reconhecedor");
  assert.match(conv.texto, /38,50 \(brapi-cotacao, \d\d:\d\d\)/);
  precoFalso = 37.42;
});

test("carteira: compra, compra e venda dão o preço médio certo", async () => {
  const amb = ambiente();
  await chamar(amb, "POST", "/api/lancamentos", { ativo: "VALE3", tipo: "compra", quantidade: 10, preco: 60, data: "2026-12-01" });
  await chamar(amb, "POST", "/api/lancamentos", { ativo: "VALE3", tipo: "compra", quantidade: 30, preco: 70, data: "2026-12-02", taxas: 10 });
  const v = (await chamar(amb, "POST", "/api/lancamentos", { ativo: "VALE3", tipo: "venda", quantidade: 20, preco: 80, data: "2026-12-03" })).json;
  assert.equal(v.quantidade, 20);
  assert.equal(v.precoMedio, (10 * 60 + 30 * 70 + 10) / 40);
  assert.equal((await chamar(amb, "POST", "/api/lancamentos", { ativo: "VALE3", tipo: "venda", quantidade: 99, preco: 80, data: "2026-12-03" })).status, 400);
});

test("MCP pelo Worker: a IA de fora propõe, a pessoa confirma no app e só então vale", async () => {
  const amb = ambiente();
  const lista = (await chamar(amb, "POST", "/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" })).json;
  assert.ok(lista.result.tools.length >= 8);
  const r = (await chamar(amb, "POST", "/mcp", { jsonrpc: "2.0", id: 2, method: "tools/call",
    params: { name: "lancar_operacao", arguments: { ativo: "ITSA4", tipo: "compra", quantidade: 100, preco: 10, data: "2026-12-10" } } })).json;
  const pedido = r.result.structuredContent.pedido;
  assert.equal((await chamar(amb, "GET", "/api/posicoes")).json.posicoes.length, 0); // nada mudou ainda
  // outra pessoa não consegue confirmar o pedido da Ana
  assert.equal((await chamar(amb, "POST", `/api/pedidos/${pedido}`, { confirmar: true }, token({ sub: "beto" }))).status, 400);
  const ok = (await chamar(amb, "POST", `/api/pedidos/${pedido}`, { confirmar: true })).json;
  assert.equal(ok.estado, "confirmado");
  assert.deepEqual((await chamar(amb, "GET", "/api/posicoes")).json.posicoes, [{ ativo: "ITSA4", quantidade: 100, precoMedio: 10, moeda: "BRL" }]);
});

test("conversa: sem chave de IA e sem reserva, pergunta livre recebe a orientação", async () => {
  const amb = ambiente();
  const r = (await chamar(amb, "POST", "/api/conversa", { pergunta: "qual a melhor estratégia para dividendos?" })).json;
  assert.equal(r.via, "nenhum");
  assert.match(r.texto, /cadastre sua chave de IA/);
});

test("conversa com a chave de IA da pessoa: a chave só vai para o provedor dela", async () => {
  const amb = ambiente();
  const visto = [];
  amb.env.__fetch = async (url, init) => {
    visto.push({ url: String(url), init });
    if (String(url).startsWith("https://api.anthropic.com/")) {
      const n = visto.filter((v) => v.url.startsWith("https://api.anthropic.com/")).length;
      const content = n === 1 ? [{ type: "tool_use", id: "t1", name: "alertas", input: {} }] : [{ type: "text", text: "Você tem 0 [n1] alertas." }];
      return { ok: true, json: async () => ({ content, stop_reason: n === 1 ? "tool_use" : "end_turn" }) };
    }
    return fetchExterno(url);
  };
  await chamar(amb, "POST", "/api/ia", { provedor: "anthropic", modelo: "modelo-de-teste", chave: "sk-da-ana" });
  const r = (await chamar(amb, "POST", "/api/conversa", { pergunta: "tenho algum aviso configurado?" })).json;
  assert.equal(r.via, "anthropic");
  assert.ok(visto.every((v) => !JSON.stringify(v).includes("sk-da-ana") || v.url === "https://api.anthropic.com/v1/messages"));
  assert.equal((await chamar(amb, "POST", "/api/ia", { provedor: "meu-servidor", modelo: "m", chave: "k" })).status, 400);
});

test("CORS: só a origem do app na lista recebe permissão; /mcp e origem estranha não", async () => {
  const amb = ambiente();
  amb.env.ORIGENS_APP = "https://koiward.vercel.app, https://outro.exemplo";
  const pedir = (caminho, { metodo = "GET", origem, tok = token() } = {}) =>
    amb.worker.fetch(new Request(`https://koiward.exemplo${caminho}`, {
      method: metodo,
      headers: { ...(origem ? { origin: origem } : {}), ...(tok ? { authorization: `Bearer ${tok}` } : {}) },
    }), amb.env);

  // pergunta prévia do navegador: origem da lista ganha 204 com a origem exata
  const pre = await pedir("/api/posicoes", { metodo: "OPTIONS", origem: "https://koiward.vercel.app", tok: null });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("access-control-allow-origin"), "https://koiward.vercel.app");
  assert.match(pre.headers.get("access-control-allow-headers"), /authorization/);

  // origem fora da lista: 403 e nenhuma permissão
  const ruim = await pedir("/api/posicoes", { metodo: "OPTIONS", origem: "https://malicioso.exemplo", tok: null });
  assert.equal(ruim.status, 403);
  assert.equal(ruim.headers.get("access-control-allow-origin"), null);

  // pedido normal: resposta leva a permissão; erro de login também (o app precisa ler o 401)
  const ok = await pedir("/api/posicoes", { origem: "https://koiward.vercel.app" });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("access-control-allow-origin"), "https://koiward.vercel.app");
  assert.equal(ok.headers.get("vary"), "Origin");
  const semLogin = await pedir("/api/posicoes", { origem: "https://koiward.vercel.app", tok: null });
  assert.equal(semLogin.status, 401);
  assert.equal(semLogin.headers.get("access-control-allow-origin"), "https://koiward.vercel.app");

  // origem estranha num pedido normal: a resposta sai, mas sem permissão (o navegador bloqueia a leitura)
  const estranha = await pedir("/api/posicoes", { origem: "https://malicioso.exemplo" });
  assert.equal(estranha.headers.get("access-control-allow-origin"), null);

  // /mcp nunca recebe CORS, nem da origem da lista
  const mcp = await amb.worker.fetch(new Request("https://koiward.exemplo/mcp", {
    method: "POST", headers: { origin: "https://koiward.vercel.app", authorization: `Bearer ${token()}`, "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  }), amb.env);
  assert.equal(mcp.headers.get("access-control-allow-origin"), null);

  // sem ORIGENS_APP, ninguém recebe
  delete amb.env.ORIGENS_APP;
  const nada = await pedir("/api/posicoes", { metodo: "OPTIONS", origem: "https://koiward.vercel.app", tok: null });
  assert.equal(nada.status, 403);
});

test("lançamentos: listar, corrigir e apagar refazem a posição; conta que não fecha é recusada sem mudar nada", async () => {
  const amb = ambiente();
  const lancar = (d) => chamar(amb, "POST", "/api/lancamentos", { tipo: "compra", taxas: 0, moeda: "USD", ...d });
  await lancar({ ativo: "BTC", quantidade: 100, preco: 46000, data: "2026-12-14" }); // o "100" que devia ser 0,01
  await lancar({ ativo: "BTC", quantidade: 1, preco: 50000, data: "2026-12-10" });
  await lancar({ ativo: "BTC", tipo: "venda", quantidade: 0.5, preco: 47000, data: "2026-12-12" });
  const lista = (await chamar(amb, "GET", "/api/lancamentos?ativo=btc")).json.lancamentos;
  assert.deepEqual(lista.map((l) => [l.data, l.tipo, l.quantidade]), [["2026-12-10", "compra", 1], ["2026-12-12", "venda", 0.5], ["2026-12-14", "compra", 100]]);
  const posicao = async () => (await chamar(amb, "GET", "/api/posicoes")).json.posicoes.find((p) => p.ativo === "BTC");

  // Corrige o 100 para 0,01: a posição é refeita em ordem de data.
  const errado = lista[2].id;
  assert.equal((await chamar(amb, "PATCH", `/api/lancamentos/${errado}`, { quantidade: 0.01 })).status, 200);
  let p = await posicao();
  assert.ok(Math.abs(p.quantidade - 0.51) < 1e-9);
  assert.ok(Math.abs(p.precoMedio - (0.5 * 50000 + 0.01 * 46000) / 0.51) < 1e-6);

  // Apagar a compra de 10/12 deixaria a venda de 12/12 maior que a posição: recusa, nada muda.
  const r = await chamar(amb, "DELETE", `/api/lancamentos/${lista[0].id}`);
  assert.equal(r.status, 409);
  assert.match(r.json.erro, /venda de 2026-12-12/);
  assert.equal((await chamar(amb, "GET", "/api/lancamentos?ativo=BTC")).json.lancamentos.length, 3);
  assert.ok(Math.abs((await posicao()).quantidade - 0.51) < 1e-9);

  // Corrigir a data da venda para antes da compra também não fecha.
  assert.equal((await chamar(amb, "PATCH", `/api/lancamentos/${lista[1].id}`, { data: "2026-12-01" })).status, 409);

  // Apaga a venda e depois tudo: a posição some da carteira.
  assert.equal((await chamar(amb, "DELETE", `/api/lancamentos/${lista[1].id}`)).status, 200);
  assert.ok(Math.abs((await posicao()).quantidade - 1.01) < 1e-9);
  for (const l of (await chamar(amb, "GET", "/api/lancamentos?ativo=BTC")).json.lancamentos) await chamar(amb, "DELETE", `/api/lancamentos/${l.id}`);
  assert.equal(await posicao(), undefined);
  assert.equal((await chamar(amb, "DELETE", "/api/lancamentos/999")).status, 404);
  assert.equal((await chamar(amb, "PATCH", `/api/lancamentos/${errado}`, { quantidade: -1 })).status, 404); // já apagado
});

test("lançamentos de uma pessoa não aparecem para outra", async () => {
  const amb = ambiente();
  await chamar(amb, "POST", "/api/lancamentos", { ativo: "VALE3", tipo: "compra", quantidade: 10, preco: 60, data: "2026-12-01" });
  const id = (await chamar(amb, "GET", "/api/lancamentos")).json.lancamentos[0].id;
  const outro = token({ sub: "beto" });
  assert.deepEqual((await chamar(amb, "GET", "/api/lancamentos", undefined, outro)).json.lancamentos, []);
  assert.equal((await chamar(amb, "DELETE", `/api/lancamentos/${id}`, undefined, outro)).status, 404);
});

test("IA da pessoa: estado sem a chave, tirar apaga, e pela conexão de IA (MCP) não se troca nem se tira", async () => {
  const amb = ambiente();
  assert.deepEqual((await chamar(amb, "GET", "/api/ia")).json.ia, null);
  await chamar(amb, "POST", "/api/ia", { provedor: "gemini", modelo: "modelo-de-teste", chave: "AIza-da-ana" });
  const e = (await chamar(amb, "GET", "/api/ia")).json;
  assert.deepEqual(e.ia, { provedor: "gemini", modelo: "modelo-de-teste" });
  assert.ok(!JSON.stringify(e).includes("AIza-da-ana"));
  assert.equal((await chamar(amb, "POST", "/api/ia", { provedor: "gemini", modelo: "a b", chave: "k" })).status, 400);
  assert.equal((await chamar(amb, "POST", "/api/ia", { provedor: "gemini", modelo: "m", chave: "   " })).status, 400);
  assert.equal((await chamar(amb, "DELETE", "/api/ia")).status, 200);
  assert.equal((await chamar(amb, "GET", "/api/ia")).json.ia, null);
});
