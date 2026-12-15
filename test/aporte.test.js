// Aporte que aproxima dos alvos só com compras: contas conferidas à mão.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const caixa = vm.createContext({});
vm.runInContext(readFileSync(new URL("../app/aporte.js", import.meta.url), "utf8"), caixa);
const { dividir } = caixa.KoiwardAporte;
const de = (r, k) => r.classes.find((x) => x.classe === k);
const soma = (r) => Math.round(r.classes.reduce((s, x) => s + x.aporte, 0) * 100) / 100;

test("aporte: enche primeiro a classe mais longe do alvo, em pontos", () => {
  // Total 90 + 10 = 100. Alvos A 10, B 40, C 50. Hoje A 5, B 30, C 55 (C acima).
  // Faltas no total novo: A 5, B 10, C −5. Com 10: B sobe 5 até empatar com A, depois 2,5 cada.
  const r = dividir({ atual: { A: 5, B: 30, C: 55 }, alvos: { A: 10, B: 40, C: 50 }, aporte: 10 });
  assert.equal(de(r, "A").aporte, 2.5);
  assert.equal(de(r, "B").aporte, 7.5);
  assert.equal(de(r, "C").aporte, 0);
  assert.equal(soma(r), 10);
  // A fica em 7,5% (2,5 do alvo), B em 37,5% (2,5), C em 55% (5): a maior distância é a de C.
  assert.ok(Math.abs(r.maiorDepois - 5) < 1e-9);
  assert.ok(Math.abs(r.maiorAntes - (55 / 90 * 100 - 50)) < 1e-9);
});

test("aporte: valor que basta leva tudo ao alvo e sobra o resto pelo alvo", () => {
  const r = dividir({ atual: { A: 0, B: 50 }, alvos: { A: 50, B: 50 }, aporte: 150 });
  // Total 200: A precisa 100 e B 50.
  assert.equal(de(r, "A").aporte, 100);
  assert.equal(de(r, "B").aporte, 50);
  assert.ok(r.maiorDepois < 1e-9);
  assert.equal(r.paraZerar, 50); // com 50 a A já chegava a 50%
});

test("aporte: carteira vazia divide pelos alvos", () => {
  const r = dividir({ atual: {}, alvos: { "Ações BR": 40, EUA: 40, Cripto: 10, Caixa: 10 }, aporte: 1000 });
  assert.equal(JSON.stringify(r.classes.map((x) => x.aporte)), "[400,400,100,100]");
  assert.equal(r.paraZerar, 0);
});

test("aporte: centavos somam exatamente o aporte", () => {
  const r = dividir({ atual: { A: 0, B: 0, C: 0 }, alvos: { A: 33, B: 33, C: 34 }, aporte: 100.01 });
  assert.equal(soma(r), 100.01);
  for (const x of r.classes) assert.equal(Math.round(x.aporte * 100), x.aporte * 100);
  const r2 = dividir({ atual: { A: 1, B: 2, C: 3 }, alvos: { A: 1, B: 1, C: 1 }, aporte: 0.01 });
  assert.equal(soma(r2), 0.01);
  assert.equal(de(r2, "A").aporte, 0.01);
});

test("aporte: alvo 0 com dinheiro na classe nunca zera comprando", () => {
  const r = dividir({ atual: { A: 100, Cripto: 20 }, alvos: { A: 100, Cripto: 0 }, aporte: 50 });
  assert.equal(de(r, "A").aporte, 50);
  assert.equal(de(r, "Cripto").aporte, 0);
  assert.equal(JSON.stringify(r.inalcancaveis), "[\"Cripto\"]");
  assert.equal(r.paraZerar, null);
});

test("aporte: valores negativos (venda a descoberto) contam como zero e alvos sem soma 100 são refeitos", () => {
  const r = dividir({ atual: { A: -50, B: 100 }, alvos: { A: 1, B: 1 }, aporte: 100 });
  assert.equal(de(r, "A").aporte, 100);
  assert.equal(de(r, "A").alvoPct, 50);
});

test("aporte: sem alvos, ou aporte zero", () => {
  assert.equal(dividir({ atual: { A: 1 }, alvos: {}, aporte: 10 }).erro, "sem-alvos");
  const r = dividir({ atual: { A: 10, B: 30 }, alvos: { A: 50, B: 50 }, aporte: 0 });
  assert.equal(soma(r), 0);
  assert.equal(r.paraZerar, 20);
  assert.equal(r.maiorAntes, r.maiorDepois);
});

test("aporte: nunca piora a maior distância e nunca põe dinheiro em classe acima do alvo final", () => {
  let semente = 7;
  const rnd = () => ((semente = (semente * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 300; i++) {
    const atual = { A: rnd() * 1e5, B: rnd() * 1e5, C: rnd() * 1e4, D: rnd() * 1e3 };
    const alvos = { A: 40, B: 40, C: 10, D: 10 };
    const r = dividir({ atual, alvos, aporte: Math.round(rnd() * 5e4) });
    assert.ok(r.maiorDepois <= r.maiorAntes + 1e-6);
    for (const x of r.classes) if (x.aporte > 0.01) assert.ok(x.pctDepois <= x.alvoPct + 0.01, x.classe);
  }
});

test("aporte: valor que não é número finito não divide nada", () => {
  for (const v of [Infinity, NaN, -5, "x"]) assert.equal(soma(dividir({ atual: { A: 1 }, alvos: { A: 1 }, aporte: v })), 0);
  assert.equal(dividir({ atual: { A: 1 }, alvos: null, aporte: 5 }).erro, "sem-alvos");
});
