// Testes do consenso e do "em dúvida". Rodar com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { decidir, aplicarNaSaude, EstadoDosAtivos } from "../src/motor/consenso.js";
import { Roteador } from "../src/motor/roteador.js";

const AGORA = 1_000_000_000;
const MIN = 60_000;
const o = (fonte, preco, idadeMs = 0, atraso = 0) => ({
  fonte, preco, moeda: "USD", tsBolsa: AGORA - idadeMs, tsChegada: AGORA,
  atrasoDeclaradoMs: atraso, ref: `ref-${fonte}`,
});

test("duas fontes que concordam: confirmado, mostrando a cotação mais nova", () => {
  const r = decidir([o("iex", 100.0, 1000), o("coinbase", 100.1, 0)], { agora: AGORA });
  assert.equal(r.estado, "confirmado");
  assert.equal(r.mostrar.fonte, "coinbase");
  assert.equal(r.mostrar.preco, 100.1);
  assert.deepEqual(r.ultimoConfirmado, r.mostrar);
});

test("duas fontes que discordam: em dúvida, mostrando o último confirmado", () => {
  const anterior = decidir([o("a", 100), o("b", 100)], { agora: AGORA });
  const r = decidir([o("a", 100), o("b", 110)], { agora: AGORA, anterior });
  assert.equal(r.estado, "em_duvida");
  assert.equal(r.mostrar.preco, 100);
  assert.equal(r.divergencia.length, 2);
});

test("três fontes, uma mente: confirmado com as duas que concordam e a mentirosa marcada", () => {
  const r = decidir([o("a", 100), o("b", 100.05), o("c", 92)], { agora: AGORA });
  assert.equal(r.estado, "confirmado");
  assert.deepEqual(r.concordantes.sort(), ["a", "b"]);
  assert.equal(r.discordantes[0].fonte, "c");
});

test("o atraso conta: brapi 30 min atrás pode estar 1% longe sem ser erro", () => {
  // volatilidade diária de 2% num pregão de 6,5 h
  const volPorSeg = 0.02 / Math.sqrt(6.5 * 3600);
  const obs = [o("iex", 101, 0), o("brapi", 100, 30 * MIN, 30 * MIN)];
  assert.equal(decidir(obs, { agora: AGORA, volPorSeg }).estado, "confirmado");
  // sem volatilidade conhecida, 1% é diferença demais
  assert.equal(decidir(obs, { agora: AGORA, volPorSeg: 0 }).estado, "em_duvida");
});

test("uma fonte só: fonte_unica, e ela não vira 'último confirmado'", () => {
  const r = decidir([o("iex", 100)], { agora: AGORA });
  assert.equal(r.estado, "fonte_unica");
  assert.equal(r.mostrar.preco, 100);
  assert.equal(r.ultimoConfirmado, null);
});

test("nada recente: velho, mostrando o último confirmado", () => {
  const anterior = decidir([o("a", 100), o("b", 100)], { agora: AGORA });
  const r = decidir([o("a", 105, 20 * MIN)], { agora: AGORA, anterior });
  assert.equal(r.estado, "velho");
  assert.equal(r.mostrar.preco, 100);
});

test("o passo mínimo de preço entra na tolerância (ação de centavos)", () => {
  // R$ 1,00 e R$ 1,02: 2% de diferença, mas são 2 passos de 1 centavo
  const r = decidir([o("a", 1.0), o("b", 1.02)], { agora: AGORA, passo: 0.01 });
  assert.equal(r.estado, "confirmado");
});

test("fontes em moedas diferentes são recusadas", () => {
  assert.throws(() => decidir([o("a", 1), { ...o("b", 5), moeda: "BRL" }], { agora: AGORA }), /moedas/);
});

test("o consenso alimenta a nota de acerto do roteador", () => {
  const fonte = (id) => ({ id, tipos: ["cotacao"], licenca: { escopo: "app", redistribuir: true } });
  const rot = new Roteador([fonte("a"), fonte("b"), fonte("c")]);
  for (let i = 0; i < 10; i++) {
    aplicarNaSaude(rot, decidir([o("a", 100), o("b", 100), o("c", 90)], { agora: AGORA }));
  }
  assert.ok(rot.saude("c").acerto() < 0.1);
  assert.ok(rot.saude("a").acerto() > 0.9);
});

test("EstadoDosAtivos guarda o último confirmado e grava pouco", () => {
  const sql = criarSqlDeTeste();
  const est = new EstadoDosAtivos(sql);
  est.atualizar("AAPL", [o("a", 100), o("b", 100)], { agora: AGORA });
  const antes = sql.linhasEscritas;
  // 30 confirmações em 30 segundos: nenhuma gravação nova (mesmo estado, < 1 min)
  for (let i = 1; i <= 30; i++) {
    est.atualizar("AAPL", [o("a", 100 + i / 100), o("b", 100 + i / 100)], { agora: AGORA + i * 1000 });
  }
  assert.equal(sql.linhasEscritas, antes);
  // mudou para em dúvida: grava na hora
  est.atualizar("AAPL", [o("a", 100), o("b", 120)], { agora: AGORA + 31_000 });
  assert.equal(sql.linhasEscritas, antes + 1);
  // o objeto acorda de novo: o último confirmado volta do banco
  const outra = new EstadoDosAtivos(sql);
  assert.equal(outra.anterior("AAPL").estado, "em_duvida");
  assert.equal(outra.anterior("AAPL").ultimoConfirmado.preco, 100.3);
});
