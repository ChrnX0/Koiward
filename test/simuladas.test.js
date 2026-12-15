// Carteiras simuladas: compras de mentira, separadas dos lançamentos de verdade.
import { test } from "node:test";
import assert from "node:assert/strict";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";

function motor() {
  const agora = Date.UTC(2026, 11, 15, 2); // 14/12 23h em Brasília
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => agora, __fetch: async () => ({ ok: false, status: 500, text: async () => "" }) };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  return async (metodo, caminho, corpo, cabecalhos = {}) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json", ...cabecalhos }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
}

test("criar, comprar de mentira, renomear, tirar e apagar", async () => {
  const pedir = motor();
  const c = await pedir("POST", "/api/simuladas", { nome: "  Ideia de dividendos  " });
  assert.equal(c.status, 200);
  const id = c.json.id;
  const a = await pedir("POST", `/api/simuladas/${id}/itens`, { ativo: "taee11", quantidade: 100, preco: 35.2, moeda: "BRL", data: "2026-12-01" });
  const b = await pedir("POST", `/api/simuladas/${id}/itens`, { ativo: "BTC-USD", quantidade: 0.01, preco: 98000, moeda: "USD" });
  assert.equal(a.status, 200); assert.equal(b.status, 200);
  let l = (await pedir("GET", "/api/simuladas")).json.simuladas;
  assert.equal(l.length, 1);
  assert.equal(l[0].nome, "Ideia de dividendos");
  assert.deepEqual(l[0].itens.map((i) => [i.ativo, i.quantidade, i.preco, i.moeda, i.data]), [["TAEE11", 100, 35.2, "BRL", "2026-12-01"], ["BTC", 0.01, 98000, "USD", "2026-12-14"]]);
  assert.equal((await pedir("PATCH", `/api/simuladas/${id}`, { nome: "Renda" })).status, 200);
  assert.equal((await pedir("DELETE", `/api/simuladas/${id}/itens/${a.json.id}`)).status, 200);
  l = (await pedir("GET", "/api/simuladas")).json.simuladas;
  assert.equal(l[0].nome, "Renda"); assert.equal(l[0].itens.length, 1);
  assert.equal((await pedir("DELETE", `/api/simuladas/${id}`)).status, 200);
  assert.deepEqual((await pedir("GET", "/api/simuladas")).json.simuladas, []);
});

test("não mistura com a carteira de verdade nem com o imposto", async () => {
  const pedir = motor();
  const { json: { id } } = await pedir("POST", "/api/simuladas", { nome: "Teste" });
  await pedir("POST", `/api/simuladas/${id}/itens`, { ativo: "PETR4", quantidade: 100, preco: 30, moeda: "BRL", data: "2026-12-01" });
  assert.deepEqual((await pedir("GET", "/api/posicoes")).json.posicoes, []);
  assert.deepEqual((await pedir("GET", "/api/lancamentos")).json.lancamentos, []);
  const exp = (await pedir("GET", "/api/exportar")).json;
  assert.equal(exp.simuladas[0].itens[0].ativo, "PETR4");
});

test("recusa o que não faz sentido, com o motivo", async () => {
  const pedir = motor();
  assert.match((await pedir("POST", "/api/simuladas", { nome: "   " })).json.erro, /nome/);
  const { json: { id } } = await pedir("POST", "/api/simuladas", { nome: "X" });
  const casos = [
    [{ ativo: "PETR4<", quantidade: 1, preco: 1 }, /código/],
    [{ ativo: "PETR4", quantidade: 0, preco: 1 }, /quantidade/],
    [{ ativo: "PETR4", quantidade: 1, preco: -1 }, /preço/],
    [{ ativo: "PETR4", quantidade: 1, preco: 1, moeda: "EUR" }, /moeda/],
    [{ ativo: "PETR4", quantidade: 1, preco: 1, data: "2026-12-16" }, /futuro/],
    [{ ativo: "PETR4", quantidade: 1, preco: 1, data: "2026-13-40" }, /data/],
    [{ ativo: "PETR4", quantidade: 1, preco: 1, data: "2026-02-31" }, /data/],
    [{ ativo: "PETR4", quantidade: 1, preco: 1, data: "1999-12-31" }, /data/],
  ];
  for (const [c, re] of casos) { const r = await pedir("POST", `/api/simuladas/${id}/itens`, c); assert.equal(r.status, 400); assert.match(r.json.erro, re); }
  assert.match((await pedir("POST", "/api/simuladas", { nome: "Y", itens: [null] })).json.erro, /compra simulada inválida/);
  assert.equal((await pedir("POST", "/api/simuladas/999/itens", { ativo: "PETR4", quantidade: 1, preco: 1 })).status, 404);
});

test("Desfazer de quem apagou: recria com as compras; limite de carteiras", async () => {
  const pedir = motor();
  const r = await pedir("POST", "/api/simuladas", { nome: "Volta", itens: [{ ativo: "VALE3", quantidade: 10, preco: 60, moeda: "BRL", data: "2026-11-02" }] });
  assert.equal((await pedir("GET", "/api/simuladas")).json.simuladas.find((s) => s.id === r.json.id).itens[0].ativo, "VALE3");
  for (let i = 0; i < 9; i++) assert.equal((await pedir("POST", "/api/simuladas", { nome: "n" + i })).status, 200);
  assert.match((await pedir("POST", "/api/simuladas", { nome: "onze" })).json.erro, /no máximo 10/);
});

import { readFileSync } from "node:fs";
import vm from "node:vm";
test("conta da tela: por moeda, sem misturar, e compra sem cotação fica de fora", () => {
  const dados = readFileSync(new URL("../app/dados.js", import.meta.url), "utf8");
  const i = dados.indexOf("  function contaSimulada("), j = dados.indexOf("  // fim de contaSimulada");
  const cx = {}; vm.runInNewContext(dados.slice(i, j) + "\nthis.f = contaSimulada;", cx);
  const precos = { TAEE11: 38, VALE3: null, AAPL: 210 };
  const r = JSON.parse(JSON.stringify(cx.f([
    { ativo: "TAEE11", quantidade: 100, preco: 35, moeda: "BRL" },
    { ativo: "VALE3", quantidade: 10, preco: 60, moeda: "BRL" },
    { ativo: "AAPL", quantidade: 2, preco: 200, moeda: "USD" },
  ], (it) => precos[it.ativo])));
  assert.deepEqual(r, { BRL: { custo: 3500, agora: 3800, semPreco: 1, n: 2 }, USD: { custo: 400, agora: 420, semPreco: 0, n: 1 } });
});
