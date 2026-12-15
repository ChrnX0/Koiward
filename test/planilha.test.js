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
  assert.equal(P.formatoDasDatas(["2026-01-02", 46054]), "iso");
});

test("tipos e códigos", () => {
  assert.equal(P.tipo("C"), "compra");
  assert.equal(P.tipo("Venda"), "venda");
  assert.equal(P.tipo("BUY"), "compra");
  assert.equal(P.tipo("dividend"), null);
  assert.equal(P.tipo("Crédito"), null); // na Movimentação da B3, crédito também é bonificação e dividendo
  assert.equal(P.tipo("Entrada"), null);
  assert.equal(P.ativo("petr4.sa"), "PETR4");
  assert.deepEqual(limpo(P.ativo("BTC-BRL")), { codigo: "BTC", moeda: "BRL" });
  assert.equal(P.ativo("TOTAL"), null);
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
  assert.equal(P.separadorDecimal(linhas, d, ";"), ",");
  const r = P.converter(linhas, { ...d, decimal: ",", moedaPadrao, hoje: "2026-12-15" });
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
  const r = P.converter(linhas, { ...d, decimal: P.separadorDecimal(linhas, d, ","), moedaPadrao, hoje: "2026-12-15" });
  assert.deepEqual(limpo(r.lancamentos.map((l) => [l.ativo, l.tipo, l.quantidade, l.preco, l.data, l.moeda])),
    [["AAPL", "compra", 10, 185.5, "2024-01-15", "USD"], ["PETR4", "compra", 100, 35.2, "2025-03-01", "BRL"]]);
  assert.equal(r.problemas.length, 1); // MSFT só estava na lista, sem compra
});

test("sem preço unitário: usa o valor total dividido pela quantidade; venda pelo sinal", () => {
  const linhas = [["Date", "Ticker", "Quantity", "Amount", "Currency"], ["2026-03-02", "VOO", "2", "1000", "USD"], ["2026-03-05", "VOO", "-1", "510", "usd"]];
  const r = P.converter(linhas, { ...P.detectar(linhas), decimal: ".", moedaPadrao, hoje: "2026-12-15" });
  assert.deepEqual(limpo(r.lancamentos.map((l) => [l.tipo, l.quantidade, l.preco, l.moeda, !!l.precoDoTotal])), [["compra", 2, 500, "USD", true], ["venda", 1, 510, "USD", true]]);
});

test("números que o separador decimal decide: mil, decimal, notação científica, menos unicode", () => {
  assert.equal(P.numero("1.000", ","), 1000);
  assert.equal(P.numero("1.000", "."), 1);
  assert.equal(P.numero("1,000,000"), 1000000);
  assert.equal(P.numero("1,5E-05"), 0.000015);
  assert.equal(P.numero("1E-05"), 0.00001);
  assert.equal(P.numero("\u22123,5"), -3.5);
  assert.equal(P.numero("38-"), -38);
  assert.equal(P.ambiguo("1.000"), true);
  assert.equal(P.ambiguo("1.000,00"), false);
  const ls = [["Data", "Ativo", "Quantidade", "Preço"], ["2026-01-02", "HGLG11", "1.000", "160"]];
  const d = P.detectar(ls);
  assert.equal(P.separadorDecimal(ls, d, ","), null); // separado por vírgula e só "1.000": pergunta
  assert.equal(P.separadorDecimal(ls, d, ";"), ","); // planilha brasileira: ponto é milhar
  const r = P.converter(ls, { ...d, decimal: null, hoje: "2026-12-15" });
  assert.equal(r.lancamentos.length, 0);
  assert.match(r.problemas[0].motivo, /mil ou decimal/);
});

test("linhas que não podem entrar caladas", () => {
  const ls = [
    ["Data", "Ativo", "Quantidade", "Preço", "Total", "Taxas", "Emolumentos"],
    ["2026-01-02", "PETR4", "10", "38", "380", "4,90", "0,10"],
    ["2026-01-03", "PETR4", "10", "38", "3800", "0", "0"],
    ["2027-05-01", "PETR4", "10", "38", "380", "0", "0"],
    ["2026-01-04", "VALE3", "10", "60", "50", "0", "0", "extra"],
    ["", "TOTAL", "", "", "4560", "", ""],
  ];
  const d = P.detectar(ls);
  assert.deepEqual(limpo(d.mapa.taxasExtras), [6]);
  const r = P.converter(ls, { ...d, decimal: ",", hoje: "2026-12-15" });
  assert.deepEqual(limpo(r.lancamentos.map((l) => [l.data, l.taxas])), [["2026-01-02", 5]]); // taxas somadas
  assert.deepEqual(limpo(r.problemas.map((p) => p.motivo.split(" (")[0].split(":")[0])), ["preço × quantidade não bate com o total", "data no futuro", "colunas a mais que o título"]);
  assert.deepEqual(limpo(r.ignoradas.map((p) => p.motivo)), ["linha de total"]);
});

test("coluna Tipo com a categoria não engana: vale a coluna Operação", () => {
  const ls = [["Data", "Tipo", "Ativo", "Operação", "Quantidade", "Preço"], ["02/01/2026", "Ação", "PETR4", "Compra", "10", "38,00"]];
  const d = P.detectar(ls);
  assert.equal(d.mapa.tipo, 3);
});

test("moeda: símbolo, sufixo do código e padrão", () => {
  assert.equal(P.moedaDe("R$"), "BRL");
  assert.equal(P.moedaDe("$"), "USD");
  const ls = [["Data", "Ativo", "Quantidade", "Preço", "Moeda"], ["2026-01-02", "BTC-BRL", "0,5", "300000", ""], ["2026-01-02", "ETH", "1", "15000", "R$"]];
  const r = P.converter(ls, { ...P.detectar(ls), decimal: ",", moedaPadrao: () => "USD", hoje: "2026-12-15" });
  assert.deepEqual(limpo(r.lancamentos.map((l) => [l.ativo, l.moeda])), [["BTC", "BRL"], ["ETH", "BRL"]]);
});

test("resumo por ativo", () => {
  const r = P.resumoPorAtivo([{ ativo: "PETR4", tipo: "compra", quantidade: 100, preco: 38, taxas: 2, moeda: "BRL" }, { ativo: "PETR4", tipo: "venda", quantidade: 40, preco: 41, taxas: 0, moeda: "BRL" }]);
  assert.deepEqual(limpo(r), [{ ativo: "PETR4", moeda: "BRL", quantidade: 60, comprado: 3802, operacoes: 2 }]);
});

test("datas que leem diferente como dia/mês e mês/dia esperam a escolha do formato", () => {
  const linhas = P.lerCsv("Date,Ticker,Type,Quantity,Price\n01/02/2026,AAPL,Buy,10,190\n05/05/2026,MSFT,Buy,2,410");
  const det = P.detectar(linhas);
  const r = P.converter(linhas, { linhaCabecalho: det.linhaCabecalho, mapa: det.mapa, formatoData: null, decimal: ".", moedaPadrao, hoje: "2026-12-15" });
  assert.deepEqual(limpo(r.lancamentos.map((l) => l.ativo)), ["MSFT"]); // 05/05 é igual nos dois jeitos
  assert.match(r.problemas[0].motivo, /escolha o formato/);
  const mdy = P.converter(linhas, { linhaCabecalho: det.linhaCabecalho, mapa: det.mapa, formatoData: "mdy", decimal: ".", moedaPadrao, hoje: "2026-12-15" });
  assert.equal(mdy.lancamentos.find((l) => l.ativo === "AAPL").data, "2026-01-02");
});
