// "Subir ou cair X%" e "X% abaixo do preço médio" viram preços que o motor já vigia (app/dados.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const dados = readFileSync(new URL("../app/dados.js", import.meta.url), "utf8");
const inicio = dados.indexOf("  function pedidosDoAlerta(");
const fim = dados.indexOf("\n", dados.indexOf("  function precoAlerta("));
const bloco = dados.slice(inicio, fim);
const caixa = {};
vm.runInNewContext(bloco + "\nthis.conta = pedidosDoAlerta; this.preco = precoAlerta;", caixa);
const conta = caixa.conta;
const c = (x) => JSON.parse(JSON.stringify(conta(x)));

test("acima e abaixo passam como vieram; preço precisa ser maior que zero", () => {
  assert.deepEqual(c({ lado: "acima", valor: 40, ativo: "PETR4" }), { pedidos: [["acima", 40]] });
  assert.deepEqual(c({ lado: "acima", valor: 5.555, ativo: "PETR4" }), { pedidos: [["acima", 5.56]] });
  assert.deepEqual(c({ lado: "abaixo", valor: 0.0000123456, ativo: "SHIB" }), { pedidos: [["abaixo", 0.0000123456]] });
  assert.match(c({ lado: "abaixo", valor: 0, ativo: "PETR4" }).erro, /maior que zero/);
});

test("subir ou cair 5% vira dois alertas contados do preço de agora", () => {
  assert.deepEqual(c({ lado: "var", valor: 5, ativo: "PETR4", preco: 38.4 }), { pedidos: [["acima", 40.32], ["abaixo", 36.48]] });
  // preço abaixo de 1: 4 algarismos significativos, também para frações de centavo
  assert.deepEqual(c({ lado: "var", valor: 10, ativo: "DOGE", preco: 0.123456 }), { pedidos: [["acima", 0.1358], ["abaixo", 0.1111]] });
  assert.deepEqual(c({ lado: "var", valor: 10, ativo: "SHIB", preco: 0.00001234 }), { pedidos: [["acima", 0.00001357], ["abaixo", 0.00001111]] });
  assert.match(c({ lado: "var", valor: 5, ativo: "PETR4", preco: 0 }).erro, /cotação de agora/);
  assert.match(c({ lado: "var", valor: 0, ativo: "PETR4", preco: 10 }).erro, /entre 0 e 100/);
  assert.match(c({ lado: "var", valor: 100, ativo: "PETR4", preco: 10 }).erro, /entre 0 e 100/);
  assert.match(c({ lado: "var", valor: NaN, ativo: "PETR4", preco: 10 }).erro, /entre 0 e 100/);
});

test("variação que, arredondada, cai no preço de agora é recusada com o mínimo", () => {
  const r = c({ lado: "var", valor: 0.1, ativo: "MGLU3", preco: 2.5 });
  assert.match(r.erro, /pequena demais/);
  assert.match(r.erro, /0,4%/);
});

test("10% abaixo do preço médio vira um alerta abaixo; sem posição, explica", () => {
  assert.deepEqual(c({ lado: "pm", valor: 10, ativo: "ITUB4", pos: [100, 32.5], moedaLanc: "BRL", moedaAlerta: "BRL" }), { pedidos: [["abaixo", 29.25]] });
  assert.match(c({ lado: "pm", valor: 10, ativo: "ITUB4", pos: undefined }).erro, /não tem ITUB4/);
  assert.match(c({ lado: "pm", valor: 10, ativo: "ITUB4", pos: [0, 30] }).erro, /não tem ITUB4/);
  // já abaixo: dispararia na hora
  assert.match(c({ lado: "pm", valor: 10, ativo: "ITUB4", pos: [100, 32.5], moedaLanc: "BRL", moedaAlerta: "BRL", preco: 25 }).erro, /já está/);
});

test("preço médio e cotação em moedas diferentes: recusa (ação dos EUA lançada em reais, cripto em reais)", () => {
  assert.match(c({ lado: "pm", valor: 10, ativo: "AAPL", pos: [10, 1100], moedaLanc: "BRL", moedaAlerta: "USD" }).erro, /em reais e a cotação vem em dólares/);
  assert.match(c({ lado: "pm", valor: 20, ativo: "BTC", pos: [1, 250000], moedaLanc: "BRL", moedaAlerta: "USD" }).erro, /em reais/);
  // sem cotação de agora não dá para saber a moeda: recusa em vez de supor
  assert.match(c({ lado: "pm", valor: 10, ativo: "AAPL", pos: [10, 1100], moedaLanc: "BRL", moedaAlerta: null }).erro, /conferir a moeda/);
  assert.deepEqual(c({ lado: "pm", valor: 20, ativo: "BTC", pos: [1, 50000], moedaLanc: "USD", moedaAlerta: "USD" }), { pedidos: [["abaixo", 40000]] });
});

test("a folha e o aviso escrevem o preço do mesmo jeito", () => {
  assert.equal(caixa.preco(40.32), "40,32");
  assert.equal(caixa.preco(0.1358), "0,1358");
  assert.equal(caixa.preco(0.00001111), "0,00001111");
  assert.equal(caixa.preco(0.0000123456), "0,0000123456");
});

test("dólar e tipos que o motor não vigia são recusados com o motivo", () => {
  assert.match(c({ lado: "var", valor: 5, ativo: "USDBRL", preco: 5.4 }).erro, /dólar/);
  assert.match(c({ lado: "sem", valor: 5, ativo: "PETR4" }).erro, /Por enquanto/);
});

test("a tela de alerta do app real oferece só os tipos que o motor vigia", () => {
  const html = readFileSync(new URL("../app/index.html", import.meta.url), "utf8");
  assert.match(html, /const ALV=\(\)=>ST\.real\?AL\.filter\(x=>\['abaixo','acima','var','pm'\]\.includes\(x\[0\]\)\)/);
  assert.match(html, /AL\.map|ALV\(\)\.map/);
});
