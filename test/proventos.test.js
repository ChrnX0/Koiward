// Proventos: lançar à mão, ler da aba Movimentação do extrato da B3, próximos e
// efeito no histórico (provento recebido é dinheiro que saiu da carteira).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { Coordenador } from "../src/worker/koiward.js";

const raiz = new URL("../", import.meta.url);
const caixa = { TextDecoder, Blob, Response, DecompressionStream, Uint8Array, DataView };
vm.runInNewContext(readFileSync(new URL("app/xlsx.js", raiz), "utf8"), caixa);
const X = caixa.KoiwardXlsx;

const MOV = [
  ["Entrada/Saída", "Data", "Movimentação", "Produto", "Instituição", "Quantidade", "Preço unitário", "Valor da Operação"],
  ["Credito", "15/12/2026", "Dividendo", "PETR4 - PETROLEO BRASILEIRO S.A. PETROBRAS", "XP", "300", "0,52", "156,00"],
  ["Credito", "10/12/2026", "Juros Sobre Capital Próprio", "ITSA4 - ITAUSA S.A.", "XP", "37", "0,10", "3,15"],
  ["Credito", "12/12/2026", "Rendimento", "HGLG11 - CSHG LOGISTICA", "XP", 10, 1.1, 11],
  ["Credito", "11/12/2026", "Desdobro", "BBAS3 - BANCO DO BRASIL S.A.", "XP", "100", "-", "-"],
  ["Debito", "11/12/2026", "Transferência - Liquidação", "PETR4 - PETROLEO BRASILEIRO S.A. PETROBRAS", "XP", "100", "38,00", "3.800,00"],
  ["Credito", "13/12/2026", "Dividendo", "VALE3 - VALE S.A.", "XP", "10", "-", "-"],
];

test("Movimentação da B3: só os créditos de dividendo, JCP, rendimento e juros, com valor", () => {
  assert.equal(X.tipoDeExtrato({ "Movimentação": MOV }), "movimentacao");
  assert.equal(X.tipoDeExtrato({ "Negociação": [["Data do Negócio", "Tipo de Movimentação"]] }), "negociacao");
  assert.equal(X.tipoDeExtrato({ Planilha1: [["a", "b"]] }), null);
  const { proventos, ignoradas } = X.lerMovimentacao({ "Movimentação": MOV });
  assert.deepEqual(JSON.parse(JSON.stringify(proventos)), [
    { ativo: "PETR4", tipo: "dividendo", data: "2026-12-15", valor: 156, quantidade: 300, moeda: "BRL" },
    { ativo: "ITSA4", tipo: "jcp", data: "2026-12-10", valor: 3.15, quantidade: 37, moeda: "BRL" },
    { ativo: "HGLG11", tipo: "rendimento", data: "2026-12-12", valor: 11, quantidade: 10, moeda: "BRL" },
  ]);
  assert.equal(ignoradas.length, 3); // desdobro, débito e dividendo ainda sem valor
  assert.throws(() => X.lerMovimentacao({ Planilha1: [["x"]] }), /Movimentação/);
});

function coordenador() {
  const env = { SEGREDO_COFRE: "c".repeat(40), __relogio: () => Date.UTC(2026, 11, 14, 22) };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {} } }, env);
  return async (metodo, caminho, corpo) => {
    const r = await co.fetch(new Request(`https://interno${caminho}`, { method: metodo,
      headers: { "x-koiward-uid": "ana", "content-type": "application/json" }, body: corpo ? JSON.stringify(corpo) : undefined }));
    return { status: r.status, json: await r.json() };
  };
}

test("proventos: lote sem repetidos, recebidos e próximos separados, totais por mês e ativo, apagar", async () => {
  const pedir = coordenador();
  const { proventos } = X.lerMovimentacao({ "Movimentação": MOV });
  const r1 = (await pedir("POST", "/api/proventos/lote", { proventos: JSON.parse(JSON.stringify(proventos)), origem: "b3" })).json;
  assert.deepEqual([r1.importados, r1.repetidos], [3, 0]);
  const r2 = (await pedir("POST", "/api/proventos/lote", { proventos: JSON.parse(JSON.stringify(proventos)), origem: "b3" })).json;
  assert.deepEqual([r2.importados, r2.repetidos], [0, 3]);
  const novo = await pedir("POST", "/api/proventos", { ativo: "TAEE11", tipo: "dividendo", data: "2026-11-20", valor: 20.5 });
  assert.equal(novo.status, 200);
  assert.equal(novo.json.ids.length, 1); // o app desfaz por este id
  assert.equal((await pedir("POST", "/api/proventos", { ativo: "TAEE11", tipo: "dividendo", data: "2026-11-20", valor: 20.5 })).json.ids.length, 0); // repetido não entra
  assert.equal(r1.ids.length, 3);
  assert.equal((await pedir("POST", "/api/proventos", { ativo: "TAEE11", tipo: "bonus", data: "2026-11-20", valor: 1 })).status, 400);
  assert.equal((await pedir("POST", "/api/proventos", { ativo: "TAEE11", tipo: "dividendo", data: "20/11/2026", valor: 1 })).status, 400);
  assert.equal((await pedir("POST", "/api/proventos", { ativo: "TAEE11", tipo: "dividendo", data: "2026-11-20", valor: -1 })).status, 400);
  const l = (await pedir("GET", "/api/proventos")).json;
  assert.equal(l.proventos.length, 4);
  assert.deepEqual(l.proximos.map((x) => x.ativo), ["PETR4"]); // 15/12 ainda não caiu (hoje é 14/12)
  assert.deepEqual(l.resumo.porMes.BRL, { "2026-11": 20.5, "2026-12": 14.15 });
  assert.equal(l.resumo.ultimos12.BRL.total, 34.65);
  assert.equal(l.resumo.porAtivo.BRL.ITSA4, 3.15);
  const id = l.proventos.find((x) => x.ativo === "TAEE11").id;
  assert.equal((await pedir("DELETE", `/api/proventos/${id}`)).status, 200);
  assert.equal((await pedir("DELETE", `/api/proventos/${id}`)).status, 404);
});

test("histórico: provento recebido sai do dinheiro posto e das comparações", async () => {
  const pedir = coordenador();
  await pedir("POST", "/api/lancamentos", { ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 38, data: "2026-12-10", moeda: "BRL" });
  await pedir("POST", "/api/proventos", { ativo: "PETR4", tipo: "dividendo", data: "2026-12-12", valor: 52 });
  await pedir("POST", "/api/proventos", { ativo: "PETR4", tipo: "dividendo", data: "2026-12-30", valor: 99 }); // futuro: ainda não saiu
  const h = (await pedir("GET", "/api/historico")).json;
  assert.equal(h.comparacao.pontos.at(-1).investido, 3748);
});

test("provento dividido entre carteiras: partes iguais entram nas duas, e repetir não duplica", async () => {
  const pedir = coordenador();
  await pedir("POST", "/api/carteiras", { nome: "Aposentadoria" });
  const lista = [
    { ativo: "TAEE11", tipo: "dividendo", data: "2026-11-20", valor: 10, quantidade: 100, carteira: "principal" },
    { ativo: "TAEE11", tipo: "dividendo", data: "2026-11-20", valor: 10, quantidade: 100, carteira: "aposentadoria" },
  ];
  const r1 = (await pedir("POST", "/api/proventos/lote", { proventos: lista, origem: "brapi" })).json;
  assert.deepEqual([r1.importados, r1.repetidos], [2, 0]);
  const r2 = (await pedir("POST", "/api/proventos/lote", { proventos: lista, origem: "brapi" })).json;
  assert.deepEqual([r2.importados, r2.repetidos], [0, 2]);
  assert.equal((await pedir("POST", "/api/proventos/lote", { proventos: [{ ...lista[0], carteira: "nao-existe" }], origem: "brapi" })).status, 400);
});

test("proventos: Desfazer de um lote apaga de uma vez só os ids do lote, e conta os que já tinham saído", async () => {
  const pedir = coordenador();
  const { proventos } = X.lerMovimentacao({ "Movimentação": MOV });
  const outro = (await pedir("POST", "/api/proventos", { ativo: "TAEE11", tipo: "dividendo", data: "2026-11-20", valor: 20.5 })).json.ids[0];
  const lote = (await pedir("POST", "/api/proventos/lote", { proventos: JSON.parse(JSON.stringify(proventos)), origem: "b3" })).json.ids;
  assert.equal((await pedir("DELETE", "/api/proventos/" + lote[0])).status, 200); // um saiu antes, à mão
  const r = (await pedir("POST", "/api/proventos/apagar", { ids: lote })).json;
  assert.deepEqual([r.apagados, r.jaTinhamSaido], [2, 1]);
  assert.deepEqual((await pedir("GET", "/api/proventos")).json.proventos.map((x) => x.id), [outro]); // o de fora do lote fica
  for (const ids of [[], "1", [0], [1.5], Array(5001).fill(1)]) assert.equal((await pedir("POST", "/api/proventos/apagar", { ids })).status, 400);
});
