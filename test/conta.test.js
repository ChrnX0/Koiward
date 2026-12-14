// Apagar a conta inteira: parte social primeiro, depois tudo o que o Coordenador guarda.
import { test } from "node:test";
import assert from "node:assert/strict";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador, Social } from "../src/worker/koiward.js";

const agora = Date.UTC(2026, 11, 14, 22);
function montar({ socialFalha = false } = {}) {
  const social = new Social({ storage: { sql: criarSqlDeTeste() } }, { __relogio: () => agora });
  const SOCIAL = { idFromName: (n) => n, get: () => ({ fetch: (r) => (socialFalha ? Promise.resolve(new Response("{}", { status: 500 })) : social.fetch(r)) }) };
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => agora, SOCIAL };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  const pedir = async (metodo, caminho, corpo, extra = {}) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json", ...extra }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
  const pedirSocial = async (uid, metodo, caminho, corpo) => (await social.fetch(new Request(`https://x/api/social${caminho}`, { method: metodo,
    headers: { "x-koiward-uid": uid }, body: corpo ? JSON.stringify(corpo) : undefined }))).json();
  return { pedir, pedirSocial };
}

test("apagar a conta: pede APAGAR, some a carteira e a parte social, e dá para começar de novo", async () => {
  const { pedir, pedirSocial } = montar();
  await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "compra", quantidade: 10, preco: 30, data: "2026-12-01" });
  await pedirSocial("ana", "POST", "/perfil", { nome: "Ana", maior18: true });
  await pedirSocial("bia", "POST", "/perfil", { nome: "Bia", maior18: true });
  const { codigo } = await pedirSocial("ana", "POST", "/convites", {});
  await pedirSocial("bia", "POST", "/entrar", { codigo });
  assert.equal((await pedir("DELETE", "/api/conta", {})).status, 400);
  assert.equal((await pedir("DELETE", "/api/conta", { confirmar: "apagar" })).status, 400);
  assert.equal((await pedir("GET", "/api/lancamentos")).json.lancamentos.length, 1); // nada apagado ainda
  const r = await pedir("DELETE", "/api/conta", { confirmar: "APAGAR" });
  assert.equal(r.status, 200);
  assert.equal(r.json.apagado, true);
  assert.equal((await pedir("GET", "/api/lancamentos")).json.lancamentos.length, 0);
  assert.equal((await pedir("GET", "/api/posicoes")).json.posicoes.length, 0);
  assert.equal((await pedirSocial("ana", "GET", "/")).perfil, null);
  assert.equal((await pedirSocial("bia", "GET", "/")).amigos.length, 0);
  // Entrar de novo começa do zero, e o cofre aceita lançar.
  assert.equal((await pedir("POST", "/api/lancamentos", { ativo: "VALE3", tipo: "compra", quantidade: 1, preco: 60, data: "2026-12-02" })).status, 200);
});

test("apagar a conta: se a parte social falhar, nada é apagado; pelo MCP, nunca", async () => {
  const { pedir } = montar({ socialFalha: true });
  await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "compra", quantidade: 10, preco: 30, data: "2026-12-01" });
  assert.equal((await pedir("DELETE", "/api/conta", { confirmar: "APAGAR" })).status, 502);
  assert.equal((await pedir("GET", "/api/lancamentos")).json.lancamentos.length, 1);
  assert.equal((await pedir("DELETE", "/api/conta", { confirmar: "APAGAR" }, { "x-koiward-concessao": "g-1" })).status >= 400, true);
  assert.equal((await pedir("GET", "/api/lancamentos")).json.lancamentos.length, 1);
});

test("aviso social chega pelo caminho interno e fica nos avisos da pessoa", async () => {
  const { pedir } = montar();
  assert.equal((await pedir("POST", "/interno/aviso-social", { texto: "2 novidades nos seus círculos: Faculdade (2)." })).status, 200);
  const avisos = (await pedir("GET", "/api/avisos")).json.avisos;
  assert.equal(avisos[0].texto, "2 novidades nos seus círculos: Faculdade (2).");
  assert.equal((await pedir("POST", "/interno/aviso-social", {})).status, 400);
});
