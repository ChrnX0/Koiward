// Exportar tudo: o .xlsx montado no aparelho tem de abrir de volta (lido pelo
// mesmo leitor do extrato da B3), e o CSV no jeito do Excel em português.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { crc32 } from "node:zlib";
import vm from "node:vm";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";

const raiz = new URL("../", import.meta.url);
const caixa = { TextDecoder, TextEncoder, Blob, Response, DecompressionStream, Uint8Array, Uint32Array, DataView, globalThis: undefined };
caixa.globalThis = caixa;
vm.createContext(caixa);
for (const f of ["app/xlsx.js", "app/exportar.js"]) vm.runInContext(readFileSync(new URL(f, raiz), "utf8"), caixa);
const { KoiwardExportar: E, KoiwardXlsx: X } = caixa;

test("zip: soma de conferência igual à do Node", () => {
  const dados = new TextEncoder().encode("Koiward ação ç");
  assert.equal(E.crc32(dados), crc32(Buffer.from(dados)));
});

test("planilha: abre de volta com as abas, números como número e texto com acento e sinais", async () => {
  const bytes = E.xlsx([
    { nome: "Lançamentos", linhas: [["Data", "Ativo", "Quantidade", "Preço"], ["2026-12-10", "PETR4", 100, 38.5], ["2026-12-11", "A&B <x> \"y\"", 0.01, 46000]] },
    { nome: "Vazia", linhas: [["Nada"]] },
  ]);
  const abas = await X.lerXlsx(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  assert.deepEqual(Object.keys(abas), ["Lançamentos", "Vazia"]);
  assert.deepEqual(JSON.parse(JSON.stringify(abas["Lançamentos"])), [["Data", "Ativo", "Quantidade", "Preço"], ["2026-12-10", "PETR4", 100, 38.5], ["2026-12-11", "A&B <x> \"y\"", 0.01, 46000]]);
});

test("CSV: ponto e vírgula, vírgula decimal, aspas quando precisa e marca UTF-8", () => {
  const t = E.csv([["Ativo", "Preço", "Obs"], ["PETR4", 38.5, 'diz "oi"; tchau']]);
  assert.equal(t, '﻿Ativo;Preço;Obs\r\nPETR4;38,5;"diz ""oi""; tchau"\r\n');
});

test("motor: exportar traz tudo e nenhuma chave guardada", async () => {
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => Date.UTC(2026, 11, 14, 22) };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  const pedir = async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return r.json();
  };
  await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 38, data: "2026-12-10" });
  await pedir("POST", "/api/proventos", { ativo: "PETR4", tipo: "dividendo", data: "2026-12-12", valor: 52 });
  await pedir("POST", "/api/fontes", { catalogo: "coingecko-usd", chave: "CG-segredo-da-ana" });
  const d = await pedir("GET", "/api/exportar");
  assert.equal(d.lancamentos.length, 1);
  assert.equal(d.proventos.length, 1);
  assert.equal(d.posicoes[0].quantidade, 100);
  assert.ok(!JSON.stringify(d).includes("CG-segredo-da-ana"));
  const tabs = E.tabelas(d);
  assert.deepEqual(JSON.parse(JSON.stringify(tabs.map((t) => t.nome))), ["Lançamentos", "Posições", "Proventos", "Renda fixa", "Fora da bolsa", "Carteiras", "Histórico", "Alertas", "Listas", "Taxas anuais", "Razões", "Modo guardião"]);
  assert.deepEqual(JSON.parse(JSON.stringify(tabs[0].linhas[1])), ["2026-12-10", "PETR4", "compra", 100, 38, 0, "BRL", "Principal", "app"]);
});
