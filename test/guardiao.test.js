// Modo guardião de ponta a ponta: convite, aceite, liberação, leitura só do retrato, encerramento.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSign } from "node:crypto";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { criarWorker, Coordenador } from "../src/worker/koiward.js";
import { Compartilhado } from "../src/worker/compartilhado.js";
import { chaveDoCertificado } from "../src/worker/auth.js";
import { novoCodigo, normalizarCodigo } from "../src/worker/guardiao.js";

const dir = new URL("./apoio/chave-de-teste/", import.meta.url);
const PRIVADA = readFileSync(new URL("chave-privada-de-teste.pem", dir), "utf8");
const CERT = readFileSync(new URL("certificado-de-teste.pem", dir), "utf8");
const PROJETO = "koiward-teste";
let agora = Date.UTC(2026, 11, 15, 15, 0);

function token(sub, email, verificado = true) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const s = Math.floor(agora / 1000);
  const corpo = `${b64({ alg: "RS256", kid: "k1", typ: "JWT" })}.${b64({
    aud: PROJETO, iss: `https://securetoken.google.com/${PROJETO}`, sub, email, email_verified: verificado, iat: s - 10, auth_time: s - 10, exp: s + 3600 })}`;
  return `${corpo}.${createSign("RSA-SHA256").update(corpo).sign(PRIVADA).toString("base64url")}`;
}

function ambiente() {
  const objetos = new Map();
  const env = {
    FIREBASE_PROJECT_ID: PROJETO, SEGREDO_COFRE: "c".repeat(40), __relogio: () => agora,
    __fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }),
    COORDENADOR: { idFromName: (n) => n, get: (n) => {
      if (!objetos.has(n)) objetos.set(n, new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env));
      return objetos.get(n);
    } },
  };
  const comp = new Compartilhado({ storage: { sql: criarSqlDeTeste() } }, env);
  env.COMPARTILHADO = { idFromName: (n) => n, get: () => comp };
  const worker = criarWorker({ obterChaves: async () => new Map([["k1", await chaveDoCertificado(CERT)]]) });
  const como = (sub, email, verificado) => async (metodo, caminho, corpo) => {
    const r = await worker.fetch(new Request(`https://koiward.exemplo${caminho}`, { method: metodo,
      headers: { authorization: `Bearer ${token(sub, email, verificado)}`, "content-type": "application/json" }, body: corpo === undefined ? undefined : JSON.stringify(corpo) }), env);
    return { status: r.status, json: await r.json() };
  };
  return { ana: como("ana", "ana@exemplo.com"), bia: como("bia", "bia@exemplo.com"), caio: como("caio", "caio@exemplo.com"),
    dani: como("dani", "ana.filha@exemplo.com", false), objetos };
}

test("guardião: código no formato certo, sem letras ambíguas, e normalização", () => {
  for (let i = 0; i < 50; i++) assert.match(novoCodigo(), /^KG-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
  assert.equal(normalizarCodigo(" kg abcd efgh jkmn "), "KG-ABCD-EFGH-JKMN");
  assert.equal(normalizarCodigo("KG-ABCD-EFGH-JKM0"), null); // 0 não existe no alfabeto
  assert.equal(normalizarCodigo("KG-ABCD-EFGH"), null);
});

test("guardião: convidar, aceitar, só ler depois de liberado, e o retrato não leva o que é privado", async () => {
  const { ana, bia, caio } = ambiente();
  await ana("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 30, data: "2026-11-02", moeda: "BRL", razao: "segredo da Ana" });
  await ana("POST", "/api/renda-fixa", { tipo: "cdb", emissor: "Banco X", indexador: "cdi", taxa: 110, aplicado: 5000, data: "2026-01-02", vencimento: "2028-01-02" });
  assert.equal((await ana("POST", "/api/guardiao/convite", {})).status, 400); // sem nome
  const { codigo } = (await ana("POST", "/api/guardiao/convite", { nome: "Ana Souza" })).json;
  assert.match(codigo, /^KG-/);
  // A própria dona não aceita o próprio convite.
  assert.equal((await ana("POST", "/api/guardiao/aceitar", { codigo })).status, 400);
  assert.equal((await bia("POST", "/api/guardiao/aceitar", { codigo: "KG-AAAA-AAAA-AAAA" })).status, 404);
  const aceito = await bia("POST", "/api/guardiao/aceitar", { codigo: codigo.toLowerCase(), nome: "Bia (filha)" });
  assert.equal(aceito.status, 200);
  assert.equal(aceito.json.nomeDono, "Ana Souza");
  // O código serve uma vez só.
  assert.equal((await caio("POST", "/api/guardiao/aceitar", { codigo })).status, 404);
  // Antes de liberar: Bia não vê nada; Ana vê quem aceitou.
  let vejo = (await bia("GET", "/api/guardiao/acompanho")).json.carteiras;
  assert.deepEqual([vejo.length, vejo[0].estado, vejo[0].posicoes], [1, "aguardando", undefined]);
  const g = (await ana("GET", "/api/guardiao")).json.guardioes[0];
  assert.deepEqual([g.estado, g.nome, g.email], ["aceito", "Bia (filha)", "bia@exemplo.com"]);
  // Liberou: Bia lê o retrato.
  assert.equal((await ana("POST", `/api/guardiao/${g.id}/liberar`)).status, 200);
  vejo = (await bia("GET", "/api/guardiao/acompanho")).json.carteiras[0];
  assert.equal(vejo.estado, "liberado");
  assert.deepEqual(vejo.posicoes, [{ ativo: "PETR4", quantidade: 100 }]);
  assert.deepEqual(vejo.rendaFixa, [{ tipo: "CDB", vencimento: "2028-01-02" }]);
  const texto = JSON.stringify(vejo);
  for (const proibido of ["segredo da Ana", "precoMedio", "\"preco\"", "lancamentos", "ana@exemplo.com", "\"dono\"", "aplicado", "Banco X"]) assert.ok(!texto.includes(proibido), proibido);
  assert.ok((await ana("GET", "/api/guardiao")).json.guardioes[0].ultimoAcesso > 0);
  // Bia não consegue mudar nada na carteira da Ana: as rotas dela vão para o próprio cofre.
  await bia("POST", "/api/lancamentos", { ativo: "VALE3", tipo: "compra", quantidade: 1, preco: 1, data: "2026-12-01", moeda: "BRL" });
  assert.deepEqual((await ana("GET", "/api/lancamentos")).json.lancamentos.map((l) => l.ativo), ["PETR4"]);
  // Ana encerra: Bia deixa de ler na hora.
  assert.equal((await ana("DELETE", `/api/guardiao/${g.id}`)).status, 200);
  vejo = (await bia("GET", "/api/guardiao/acompanho")).json.carteiras[0];
  assert.deepEqual([vejo.estado, vejo.posicoes], ["encerrado", undefined]);
});

test("guardião: convite vence em 48 h, quem acompanha pode sair, limites e tentativas", async () => {
  const { ana, bia, caio } = ambiente();
  const { codigo } = (await ana("POST", "/api/guardiao/convite", { nome: "Ana" })).json;
  agora += 49 * 3600000;
  assert.equal((await bia("POST", "/api/guardiao/aceitar", { codigo })).status, 404);
  assert.equal((await ana("GET", "/api/guardiao")).json.guardioes[0].estado, "expirou");
  // Novo convite; Bia aceita e depois sai.
  const c2 = (await ana("POST", "/api/guardiao/convite", { nome: "Ana" })).json.codigo;
  await bia("POST", "/api/guardiao/aceitar", { codigo: c2 });
  const id = (await bia("GET", "/api/guardiao/acompanho")).json.carteiras[0].id;
  assert.equal((await bia("DELETE", `/api/guardiao/acompanho/${id}`)).status, 200);
  assert.equal((await bia("GET", "/api/guardiao/acompanho")).json.carteiras.length, 0);
  assert.equal((await ana("GET", "/api/guardiao")).json.guardioes.find((g) => g.nome).estado, "encerrado");
  // Até 3 ativos por carteira.
  for (let i = 0; i < 3; i++) assert.equal((await ana("POST", "/api/guardiao/convite", { nome: "Ana" })).status, 200);
  assert.equal((await ana("POST", "/api/guardiao/convite", { nome: "Ana" })).status, 400);
  // 10 códigos por hora por pessoa (formato errado conta); apagar a conta não zera a contagem.
  for (let i = 0; i < 9; i++) await caio("POST", "/api/guardiao/aceitar", { codigo: i % 2 ? "lixo" : "KG-AAAA-AAAA-AAAA" });
  assert.equal((await caio("POST", "/api/guardiao/aceitar", { codigo: "KG-AAAA-AAAA-AAAA" })).status, 404); // 10ª ainda vale
  assert.equal((await caio("DELETE", "/api/conta", { confirmar: "APAGAR" })).status, 200);
  assert.equal((await caio("POST", "/api/guardiao/aceitar", { codigo: "KG-AAAA-AAAA-AAAA" })).status, 429);
});

test("guardião: apagar a conta da dona encerra a leitura sem recriar o cofre dela", async () => {
  const { ana, bia, objetos } = ambiente();
  const { codigo } = (await ana("POST", "/api/guardiao/convite", { nome: "Ana" })).json;
  await bia("POST", "/api/guardiao/aceitar", { codigo });
  const g = (await ana("GET", "/api/guardiao")).json.guardioes[0];
  await ana("POST", `/api/guardiao/${g.id}/liberar`);
  assert.equal((await ana("DELETE", "/api/conta", { confirmar: "APAGAR" })).status, 200);
  assert.equal((await bia("GET", "/api/guardiao/acompanho")).json.carteiras.length, 0);
  assert.equal(objetos.get("ana").uid, null);
});

test("guardião: quem acompanha apaga a própria conta e a dona vê o acesso encerrado", async () => {
  const { ana, bia } = ambiente();
  const { codigo } = (await ana("POST", "/api/guardiao/convite", { nome: "Ana" })).json;
  await bia("POST", "/api/guardiao/aceitar", { codigo });
  assert.equal((await bia("DELETE", "/api/conta", { confirmar: "APAGAR" })).status, 200);
  const g = (await ana("GET", "/api/guardiao")).json.guardioes[0];
  assert.deepEqual([g.estado, g.encerradoPor, g.nome, g.email], ["encerrado", "guardiao", "Conta apagada", null]);
});

test("guardião: e-mail não confirmado pelo Google não aparece para a dona; aceito sem liberar vence em 7 dias", async () => {
  const { ana, dani } = ambiente();
  const { codigo } = (await ana("POST", "/api/guardiao/convite", { nome: "Ana" })).json;
  assert.equal((await dani("POST", "/api/guardiao/aceitar", { codigo, nome: "Filha" })).status, 200);
  let g = (await ana("GET", "/api/guardiao")).json.guardioes[0];
  assert.deepEqual([g.estado, g.email], ["aceito", null]);
  agora += 8 * 24 * 3600000;
  g = (await ana("GET", "/api/guardiao")).json.guardioes[0];
  assert.deepEqual([g.estado, g.encerradoPor], ["encerrado", "prazo"]);
  assert.equal((await dani("GET", "/api/guardiao/acompanho")).json.carteiras[0].estado, "encerrado");
});

test("guardião: a dona apaga a conta e a carteira sai da lista de quem acompanhava", async () => {
  const { ana, bia } = ambiente();
  const { codigo } = (await ana("POST", "/api/guardiao/convite", { nome: "Ana" })).json;
  await bia("POST", "/api/guardiao/aceitar", { codigo });
  await ana("DELETE", "/api/conta", { confirmar: "APAGAR" });
  assert.equal((await bia("GET", "/api/guardiao/acompanho")).json.carteiras.length, 0);
});
