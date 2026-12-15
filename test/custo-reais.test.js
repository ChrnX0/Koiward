import test from "node:test";
import assert from "node:assert/strict";
import { custoEmReais } from "../src/motor/declaracao.js";

const ptax = (d) => ({ "2025-01-10": 6.0, "2025-06-10": 5.0 })[d] ?? null;
const L = (tipo, quantidade, preco, data, taxas = 0) => ({ ativo: "VOO", tipo, quantidade, preco, data, taxas, moeda: "USD" });

test("custo em reais usa o dólar de cada compra", () => {
  const ls = [L("compra", 10, 100, "2025-01-10"), L("compra", 10, 100, "2025-06-10")];
  const r = custoEmReais(new Map([["VOO", ls]]), new Map([["VOO", 20]]), ptax);
  assert.equal(r.VOO, 11000); // 10*100*6 + 10*100*5
});

test("venda tira custo na proporção e taxas entram na compra", () => {
  const ls = [L("compra", 10, 100, "2025-01-10", 10), L("compra", 10, 100, "2025-06-10"), L("venda", 10, 120, "2025-06-10")];
  // custo antes da venda: 1010*6 + 1000*5 = 11060; vende metade
  const r = custoEmReais(new Map([["VOO", ls]]), new Map([["VOO", 10]]), ptax);
  assert.equal(r.VOO, 5530);
});

test("sem o dólar de alguma compra, o ativo fica de fora", () => {
  const ls = [L("compra", 10, 100, "2025-01-10"), L("compra", 1, 100, "2020-03-03")];
  assert.deepEqual(custoEmReais(new Map([["VOO", ls]]), new Map([["VOO", 11]]), ptax), {});
});

test("quantidade que não bate fica de fora", () => {
  const ls = [L("compra", 10, 100, "2025-01-10")];
  assert.deepEqual(custoEmReais(new Map([["VOO", ls]]), new Map([["VOO", 7]]), ptax), {});
});

import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";

test("/api/posicoes traz custoReais pelo dólar de cada compra, por carteira", async () => {
  const COMPARTILHADO = { idFromName: () => "x", get: () => ({ fetch: async () => Response.json({ valores: { "2025-01-10": 6, "2025-06-10": 5 } }) }) };
  const env = { SEGREDO_COFRE: "c".repeat(40), COMPARTILHADO, __relogio: () => Date.UTC(2026, 11, 14, 22) };
  const sql = criarSqlDeTeste();
  const co = new Coordenador({ storage: { sql, setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  const pedir = async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return r.json();
  };
  await pedir("POST", "/api/carteiras", { nome: "Fora" });
  await pedir("POST", "/api/lancamentos", { ativo: "VOO", tipo: "compra", quantidade: 10, preco: 100, data: "2025-01-10", moeda: "USD" });
  await pedir("POST", "/api/lancamentos", { ativo: "VOO", tipo: "compra", quantidade: 10, preco: 100, data: "2025-06-10", moeda: "USD", carteira: "fora" });
  await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "compra", quantidade: 10, preco: 30, data: "2025-06-10" });
  assert.deepEqual((await pedir("GET", "/api/posicoes")).custoReais, { VOO: 11000 });
  assert.deepEqual((await pedir("GET", "/api/posicoes?carteira=fora")).custoReais, { VOO: 5000 });
  assert.deepEqual((await pedir("GET", "/api/posicoes?carteira=principal")).custoReais, { VOO: 6000 });
});

test("lote zerado recomeça, mesmo de outra moeda, e venda no mesmo dia segue a ordem", () => {
  const B = (tipo, quantidade, preco, data, moeda) => ({ ativo: "BTC", tipo, quantidade, preco, data, moeda });
  const ls = [B("compra", 1, 300000, "2024-01-01", "BRL"), B("venda", 1, 310000, "2024-02-01", "BRL"),
    { ...B("compra", 2, 100, "2025-01-10", "USD"), id: 3 }, { ...B("venda", 2, 120, "2025-06-10", "USD"), id: 4 }, { ...B("compra", 1, 100, "2025-06-10", "USD"), id: 5 }];
  assert.deepEqual(custoEmReais(new Map([["BTC", ls]]), new Map([["BTC", 1]]), ptax), { BTC: 500 });
});
