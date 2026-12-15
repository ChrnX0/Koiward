// Exposição ao dólar: contas à mão.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const caixa = vm.createContext({});
vm.runInContext(readFileSync(new URL("../app/dolar.js", import.meta.url), "utf8"), caixa);
const { exposicao } = caixa.KoiwardDolar;

test("dólar: EUA, BDR, cripto e stablecoin contam; ação brasileira, FII e caixa em reais não", () => {
  const r = exposicao({
    linhas: [
      { t: "PETR4", v: 40000, m: "B3" }, { t: "HGLG11", v: 10000, m: "B3" },
      { t: "AAPL", v: 20000, m: "EUA" }, { t: "AAPL34", v: 5000, m: "B3" },
      { t: "BTC-USD", v: 15000, m: "Cripto" }, { t: "USDT", v: 5000, m: "Cripto" },
      { t: "BBAS3", v: -2840, m: "B3" }, // vendida a descoberto: fora
    ],
    caixa: 5000, rendaFixa: 0,
  });
  assert.equal(r.total, 100000);
  assert.equal(r.dolar, 45000);
  assert.equal(r.pct, 45);
  assert.equal(r.dezPorCento, 4500);
  assert.equal(JSON.stringify(r.partes.map((p) => [p.grupo, p.valor])), JSON.stringify([["eua", 20000], ["cripto", 15000], ["bdr", 5000], ["estavel", 5000]]));
  assert.equal(JSON.stringify(r.partes.find((p) => p.grupo === "cripto").ativos), '["BTC"]');
});

test("dólar: a renda fixa entra no total; carteira vazia dá zero sem dividir por zero", () => {
  const r = exposicao({ linhas: [{ t: "VOO", v: 10000, m: "EUA" }], rendaFixa: 30000 });
  assert.equal(r.pct, 25);
  const v = exposicao({});
  assert.equal(v.pct, 0);
  assert.equal(v.partes.length, 0);
});

test("dólar: câmbio conta só o dólar (euro não)", () => {
  const r = exposicao({ linhas: [{ t: "USDBRL", v: 1000, m: "Câmbio" }, { t: "EURBRL", v: 1000, m: "Câmbio" }] });
  assert.equal(r.dolar, 1000);
  assert.equal(r.total, 2000);
});

test("revisão: câmbio pelo código, stablecoin pelo código, ativo cotado em dólar fora da lista", () => {
  const r = exposicao({ linhas: [
    { t: "EURBRL", v: 1000, m: "EUA" }, { t: "USDBRL", v: 1000, m: "EUA" }, // mercado errado vindo de uma lista
    { t: "DAI", v: 500, m: "EUA" }, { t: "IVV", v: 2000, m: "B3", moeda: "USD" }, { t: "IVVB11", v: 3000, m: "B3", moeda: "BRL" },
  ] });
  assert.equal(r.dolar, 6500); // IVVB11 agora entra, pela lista de ETFs da B3 de índices de fora
  assert.equal(JSON.stringify(r.partes.find((p) => p.grupo === "estavel").ativos), '["USDBRL","DAI"]');
  assert.equal(JSON.stringify(r.partes.find((p) => p.grupo === "eua").ativos), '["IVV"]');
  assert.equal(JSON.stringify(r.partes.find((p) => p.grupo === "etf").ativos), '["IVVB11"]');
});
