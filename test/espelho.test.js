// Espelho das decisões: TIR contra TWR e o que foi vendido.
import { test } from "node:test";
import assert from "node:assert/strict";
import { tir, twrAnual } from "../src/motor/rentabilidade.js";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";

test("TIR: 1000 que viram 1100 em um ano dão 10% ao ano; sem troca de sinal, null", () => {
  assert.ok(Math.abs(tir(new Map([["2025-01-01", 1000]]), { data: "2026-01-01", valor: 1100 }) - 0.1) < 1e-6);
  // Pôs mais 1000 no meio do ano e terminou com 2150: a TIR fica entre 0 e 10%.
  const r = tir(new Map([["2025-01-01", 1000], ["2025-07-02", 1000]]), { data: "2026-01-01", valor: 2150 });
  assert.ok(r > 0.09 && r < 0.11);
  assert.equal(tir(new Map(), { data: "2026-01-01", valor: 100 }), null);
});

test("TWR anual: só com 30 dias ou mais", () => {
  assert.equal(twrAnual([{ data: "2026-12-01", indice: 1 }, { data: "2026-12-14", indice: 1.01 }]), null);
  assert.ok(Math.abs(twrAnual([{ data: "2025-12-14", indice: 1 }, { data: "2026-12-14", indice: 1.2 }]) - 0.2) < 1e-9);
});

test("motor: vendas por ativo, com o que entrou de fato", async () => {
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => Date.UTC(2026, 11, 14, 22) };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  const pedir = async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return r.json();
  };
  await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "compra", quantidade: 300, preco: 30, data: "2026-11-01" });
  await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "venda", quantidade: 100, preco: 35, data: "2026-11-20", taxas: 5 });
  await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "venda", quantidade: 100, preco: 33, data: "2026-12-01" });
  const e = await pedir("GET", "/api/espelho");
  assert.deepEqual(e.vendas, [{ ativo: "PETR4", moeda: "BRL", quantidade: 200, recebido: 6795, primeira: "2026-11-20", ultima: "2026-12-01", vezes: 2 }]);
  assert.equal(e.ritmo, null); // sem fotos ainda
});
