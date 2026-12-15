// Teste de estresse: choques hipotéticos sobre a carteira de hoje, contas à mão.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const caixa = vm.createContext({});
vm.runInContext(readFileSync(new URL("../app/estresse.js", import.meta.url), "utf8"), caixa);
const { cenario, PRONTOS, grupoDe } = caixa.KoiwardEstresse;
const plano = (v) => JSON.parse(JSON.stringify(v)); // objetos de outro contexto do vm

const linhas = [
  { t: "PETR4", v: 10000, m: "B3", moeda: "BRL" },
  { t: "AAPL34", v: 2000, m: "B3", moeda: "BRL" }, // BDR
  { t: "VOO", v: 5000, m: "EUA", moeda: "USD" },
  { t: "BTC", v: 3000, m: "Cripto", moeda: "USD" },
  { t: "USDT", v: 1000, m: "Cripto", moeda: "USD" },
  { t: "ABC", v: 500, m: "Europa", moeda: "EUR" },
];

test("estresse: grupos de cada ativo", () => {
  assert.deepEqual(plano(linhas.map(grupoDe)), ["br", "eua", "eua", "cripto", "dolar", null]);
});

test("estresse: a queda em dólar e a alta do dólar se multiplicam; renda fixa e caixa ficam", () => {
  const r = cenario({ linhas, caixa: 1500, rendaFixa: 7000, choques: { br: -30, eua: -20, cripto: -50, dolar: 25 } });
  // PETR4 7.000; BDR+VOO 7.000 × 0,8 × 1,25 = 7.000; BTC 3.000 × 0,5 × 1,25 = 1.875; USDT 1.250; fixo 9.000 (inclui ABC 500)
  assert.equal(r.antes, 30000);
  assert.equal(r.depois, 7000 + 7000 + 1875 + 1250 + 8500 + 500);
  assert.equal(r.diferenca, r.depois - r.antes);
  assert.deepEqual(plano(r.grupos.map((g) => [g.grupo, g.antes, g.depois])), [["br", 10000, 7000], ["eua", 7000, 7000], ["cripto", 3000, 1875], ["dolar", 1000, 1250], ["fixo", 8500, 8500], ["outros", 500, 500]]);
  assert.deepEqual(plano(r.maiores.map((a) => a.t)), ["PETR4", "BTC", "USDT"]);
  assert.deepEqual(plano(r.fora), ["ABC"]);
});

test("estresse: choques absurdos são limitados; sem choque nada muda; carteira vazia", () => {
  assert.equal(cenario({ linhas, choques: { br: -500 } }).grupos[0].depois, 0); // no máximo −100%
  const nada = cenario({ linhas, choques: {} });
  assert.equal(nada.diferenca, 0);
  assert.deepEqual(plano(nada.maiores), []);
  assert.deepEqual([cenario({}).antes, cenario({}).pct], [0, 0]);
  assert.equal(PRONTOS.length, 3);
});

test("estresse: ETF da B3 de índice de fora, câmbio com mercado errado, posição vendida e limite", () => {
  assert.deepEqual(plano(["IVVB11", "HASH11", "BOVA11"].map((t) => grupoDe({ t, m: "B3", moeda: "BRL" }))), ["eua", "cripto", "br"]);
  assert.deepEqual(plano([{ t: "EURBRL", m: "EUA" }, { t: "USDBRL", m: "EUA" }].map(grupoDe)), [null, "dolar"]);
  // "Crise no Brasil": IVVB11 sobe com o dólar em vez de cair com a bolsa daqui.
  const ivv = cenario({ linhas: [{ t: "IVVB11", v: 1000, m: "B3", moeda: "BRL" }], choques: { br: -30, eua: 0, cripto: 0, dolar: 20 } });
  assert.equal(ivv.depois, 1200);
  // Vendida a descoberto: entra com o sinal dela; numa queda, o resultado melhora.
  const v = cenario({ linhas: [{ t: "PETR4", v: 10000, m: "B3" }, { t: "BBAS3", v: -2000, m: "B3" }], choques: { br: -10 } });
  assert.deepEqual([v.antes, v.depois, v.diferenca], [8000, 7200, -800]);
  const l = cenario({ linhas, choques: { dolar: 800, br: -150 } });
  assert.deepEqual(plano(l.limitados).sort(), ["br", "dolar"]);
});
