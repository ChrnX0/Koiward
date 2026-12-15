// Importar planilha de outro app (app/planilha.js): leitura do CSV, colunas, números, datas e tipos.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const caixa = {};
vm.runInNewContext(readFileSync(new URL("../app/planilha.js", import.meta.url), "utf8"), caixa);
const P = caixa.KoiwardPlanilha;
const moedaPadrao = (a) => (/^[A-Z]{4}\d{1,2}$/.test(a) ? "BRL" : "USD");
const limpo = (x) => JSON.parse(JSON.stringify(x));

test("CSV com ponto e vírgula, aspas e BOM", () => {
  const l = P.lerCsv('﻿Data;Ativo;Obs\r\n01/02/2026;PETR4;"tem ; e ""aspas"""\r\n\r\n');
  assert.deepEqual(limpo(l), [["Data", "Ativo", "Obs"], ["01/02/2026", "PETR4", 'tem ; e "aspas"']]);
  assert.deepEqual(limpo(P.lerCsv("a,b\n1,2")), [["a", "b"], ["1", "2"]]);
});

test("números em formato brasileiro, americano e com moeda", () => {
  assert.equal(P.numero("1.234,56"), 1234.56);
  assert.equal(P.numero("1,234.56"), 1234.56);
  assert.equal(P.numero("R$ 38,00"), 38);
  assert.equal(P.numero("US$ 12.30"), 12.3);
  assert.equal(P.numero("1.234.567"), 1234567);
  assert.equal(P.numero("(12,5)"), -12.5);
  assert.equal(P.numero("-3"), -3);
  assert.ok(Number.isNaN(P.numero("")));
});

test("datas: ISO, AAAAMMDD (Yahoo), dia/mês, mês/dia e série do Excel; data impossível é recusada", () => {
  assert.equal(P.data("2026-02-01"), "2026-02-01");
  assert.equal(P.data("20240115"), "2024-01-15");
  assert.equal(P.data("01/02/2026"), "2026-02-01");
  assert.equal(P.data("01/02/2026", "mdy"), "2026-01-02");
  assert.equal(P.data(46054), "2026-02-01");
  assert.equal(P.data("31/02/2026"), null);
  assert.equal(P.formatoDasDatas(["01/02/2026", "25/03/2026"]), "dmy");
  assert.equal(P.formatoDasDatas(["01/02/2026", "03/25/2026"]), "mdy");
  assert.equal(P.formatoDasDatas(["01/02/2026"]), null);
});

test("tipos e códigos", () => {
  assert.equal(P.tipo("C"), "compra");
  assert.equal(P.tipo("Venda"), "venda");
  assert.equal(P.tipo("BUY"), "compra");
  assert.equal(P.tipo("dividend"), null);
  assert.equal(P.ativo("petr4.sa"), "PETR4");
  assert.equal(P.ativo("BTC-USD"), "BTC");
  assert.equal(P.ativo("ITSA4F"), "ITSA4");
  assert.equal(P.ativo("BRK.B"), "BRK.B");
  assert.equal(P.ativo("<x>"), null);
});

test("planilha no jeito de muitos apps brasileiros: acha as colunas e converte", () => {
  const linhas = P.lerCsv([
    "Data operação;Categoria;Código Ativo;Operação C/V;Quantidade;Preço unitário;Corretora;Corretagem",
    "10/01/2026;Ações;PETR4;C;100;38,50;XP;4,90",
    "15/01/2026;Ações;PETR4;V;40;41,00;XP;0",
    "20/01/2026;FII;HGLG11;Desdobramento;10;0;XP;0",
    "32/01/2026;Ações;VALE3;C;10;60;XP;0",
  ].join("\n"));
  const d = P.detectar(linhas);
  assert.deepEqual(limpo(d.mapa), { data: 0, ativo: 2, tipo: 3, quantidade: 4, preco: 5, taxas: 7, instituicao: 6 });
  const r = P.converter(linhas, { ...d, moedaPadrao });
  assert.deepEqual(limpo(r.lancamentos), [
    { ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 38.5, taxas: 4.9, data: "2026-01-10", moeda: "BRL", instituicao: "XP" },
    { ativo: "PETR4", tipo: "venda", quantidade: 40, preco: 41, taxas: 0, data: "2026-01-15", moeda: "BRL", instituicao: "XP" },
  ]);
  assert.equal(r.ignoradas.length, 1); // desdobramento não é compra nem venda
  assert.equal(r.problemas[0].motivo.startsWith("data que não entendi"), true);
});

test("export do Yahoo Finance: data AAAAMMDD, sem tipo (compra), código .SA, linhas de lista sem compra", () => {
  const linhas = P.lerCsv([
    "Symbol,Current Price,Date,Time,Change,Open,High,Low,Volume,Trade Date,Purchase Price,Quantity,Commission,High Limit,Low Limit,Comment",
    "AAPL,190.1,2026/12/12,16:00 EST,1.2,189,191,188,1000,20240115,185.5,10,1,,,",
    "PETR4.SA,39.55,2026/12/12,17:00 BRT,0.1,39,40,39,1000,20250301,35.2,100,,,,",
    "MSFT,410,2026/12/12,16:00 EST,1,409,411,408,1000,,,,,,,",
  ].join("\n"));
  const d = P.detectar(linhas);
  assert.equal(d.mapa.data, 9); // Trade Date, não a data da cotação
  assert.equal(d.mapa.preco, 10); // Purchase Price
  const r = P.converter(linhas, { ...d, moedaPadrao });
  assert.deepEqual(limpo(r.lancamentos.map((l) => [l.ativo, l.tipo, l.quantidade, l.preco, l.data, l.moeda])),
    [["AAPL", "compra", 10, 185.5, "2024-01-15", "USD"], ["PETR4", "compra", 100, 35.2, "2025-03-01", "BRL"]]);
  assert.equal(r.problemas.length, 1); // MSFT só estava na lista, sem compra
});

test("sem preço unitário: usa o valor total dividido pela quantidade; venda pelo sinal", () => {
  const linhas = [["Date", "Ticker", "Quantity", "Amount", "Currency"], ["2026-03-02", "VOO", "2", "1000", "USD"], ["2026-03-05", "VOO", "-1", "510", "usd"]];
  const r = P.converter(linhas, { ...P.detectar(linhas), moedaPadrao });
  assert.deepEqual(limpo(r.lancamentos.map((l) => [l.tipo, l.quantidade, l.preco, l.moeda])), [["compra", 2, 500, "USD"], ["venda", 1, 510, "USD"]]);
});
