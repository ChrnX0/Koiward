// Patrimônio fora da bolsa: validação, totais e as rotas do motor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";
import { validarBem, resumoBens, TIPOS_BEM } from "../src/motor/bens.js";

test("valida o bem: tipo conhecido, valor positivo, data até hoje; nome vazio vira o nome do tipo", () => {
  assert.deepEqual(validarBem({ tipo: "imovel", valor: "450000.5", data: "2026-01-10" }, "2026-12-15"), { nome: "Imóvel", tipo: "imovel", valor: 450000.5, data: "2026-01-10" });
  assert.equal(validarBem({ tipo: "conta", nome: "  Nubank   reserva ", valor: 10 }, "2026-12-15").nome, "Nubank reserva");
  assert.equal(validarBem({ tipo: "conta", valor: 10 }, "2026-12-15").data, "2026-12-15");
  assert.throws(() => validarBem({ tipo: "ouro", valor: 1 }, "2026-12-15"), /tipo/);
  assert.throws(() => validarBem({ tipo: "conta", valor: 0 }, "2026-12-15"), /valor/);
  assert.throws(() => validarBem({ tipo: "conta", valor: -5 }, "2026-12-15"), /valor/);
  assert.throws(() => validarBem({ tipo: "conta", valor: "abc" }, "2026-12-15"), /valor/);
  assert.throws(() => validarBem({ tipo: "conta", valor: 0.004 }, "2026-12-15"), /maior que zero/);
  assert.throws(() => validarBem({ tipo: "conta", valor: 2e11 }, "2026-12-15"), /grande demais/);
  assert.throws(() => validarBem({ tipo: "conta", valor: 1, data: "2026-12-16" }, "2026-12-15"), /data/);
  assert.throws(() => validarBem({ tipo: "conta", valor: 1, data: "2026-02-31" }, "2026-12-15"), /data/);
  assert.equal(Object.keys(TIPOS_BEM).length, 8);
});

test("totais: dívida subtrai e valor com mais de um ano conta como velho", () => {
  const r = resumoBens([
    { tipo: "imovel", valor: 500000, data: "2026-06-01" },
    { tipo: "conta", valor: 20000, data: "2025-11-01" },
    { tipo: "divida", valor: 300000, data: "2026-12-01" },
  ], "2026-12-15");
  assert.equal(r.bens, 520000);
  assert.equal(r.dividas, 300000);
  assert.equal(r.liquido, 220000);
  assert.equal(r.velhos, 1);
});

test("rotas: cria, atualiza, apaga e exporta; dono diferente não lê", async () => {
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => Date.UTC(2026, 11, 15, 12) };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  const pedir = async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, j: await r.json() };
  };
  let r = await pedir("POST", "/api/bens", { tipo: "imovel", nome: "Apartamento", valor: 600000, data: "2026-03-01" });
  assert.equal(r.status, 200);
  r = await pedir("POST", "/api/bens", { tipo: "divida", nome: "Financiamento", valor: 250000 });
  assert.equal(r.j.totais.liquido, 350000);
  assert.deepEqual(r.j.bens.map((b) => b.nome), ["Apartamento", "Financiamento"]);
  const id = r.j.bens[0].id;
  r = await pedir("PUT", "/api/bens/" + id, { tipo: "imovel", nome: "Apartamento", valor: 650000, data: "2026-12-15" });
  assert.equal(r.j.totais.bens, 650000);
  r = await pedir("PUT", "/api/bens/999", { tipo: "imovel", valor: 1 });
  assert.equal(r.status, 404);
  r = await pedir("POST", "/api/bens", { tipo: "imovel", valor: -1 });
  assert.equal(r.status, 400);
  const exp = await pedir("GET", "/api/exportar");
  assert.equal(exp.j.bens.length, 2);
  r = await pedir("DELETE", "/api/bens/" + id);
  assert.equal(r.j.bens.length, 1);
  assert.equal(r.j.totais.liquido, -250000);
  const outro = await co.fetch(new Request("https://interno/api/bens", { headers: { "x-koiward-uid": "beto" } }));
  assert.notEqual(outro.status, 200);
});
