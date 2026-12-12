// Testes do índice de alertas. Rodar com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { IndiceAlertas, AlertasSQL } from "../src/motor/alertas.js";

const ids = (lista) => lista.map((a) => a.id).sort();

test("dispara quem foi cruzado na subida e na descida", () => {
  const ix = new IndiceAlertas();
  ix.adicionar({ id: "a38", uid: "u", ativo: "PETR4", lado: "acima", limite: 38 });
  ix.adicionar({ id: "a40", uid: "u", ativo: "PETR4", lado: "acima", limite: 40 });
  ix.adicionar({ id: "b36", uid: "u", ativo: "PETR4", lado: "abaixo", limite: 36 });
  assert.deepEqual(ids(ix.avaliar("PETR4", 37)), []);
  assert.deepEqual(ids(ix.avaliar("PETR4", 38.5)), ["a38"]);
  assert.deepEqual(ids(ix.avaliar("PETR4", 41)), ["a40"]);
  assert.deepEqual(ids(ix.avaliar("PETR4", 35)), ["b36"]);
});

test("dispara uma vez por cruzamento e rearma depois da margem", () => {
  const ix = new IndiceAlertas();
  ix.adicionar({ id: "a", uid: "u", ativo: "X", lado: "acima", limite: 100, margem: 0.01 });
  ix.avaliar("X", 99);
  assert.equal(ix.avaliar("X", 100.5).length, 1);
  assert.equal(ix.avaliar("X", 99.5).length, 0); // voltou, mas não passou da margem (99)
  assert.equal(ix.avaliar("X", 100.2).length, 0); // não rearmou: não dispara de novo
  ix.avaliar("X", 98.9); // passou da margem: rearma
  assert.equal(ix.avaliar("X", 100.1).length, 1);
});

test("dado em dúvida não dispara e não engole o cruzamento", () => {
  const ix = new IndiceAlertas();
  ix.adicionar({ id: "a", uid: "u", ativo: "X", lado: "acima", limite: 100 });
  ix.avaliar("X", 95);
  assert.equal(ix.avaliar("X", 150, { estado: "em_duvida" }).length, 0);
  // quando o preço se confirma, o cruzamento aparece
  assert.equal(ix.avaliar("X", 101, { estado: "confirmado" }).length, 1);
});

test("quem aceita dúvida dispara com dado em dúvida", () => {
  const ix = new IndiceAlertas();
  ix.adicionar({ id: "a", uid: "u", ativo: "X", lado: "acima", limite: 100, aceitaDuvida: true });
  ix.avaliar("X", 95);
  assert.equal(ix.avaliar("X", 101, { estado: "em_duvida" }).length, 1);
});

test("alerta que já nasce cumprido dispara no próximo preço", () => {
  const ix = new IndiceAlertas();
  ix.avaliar("X", 35);
  ix.adicionar({ id: "a", uid: "u", ativo: "X", lado: "acima", limite: 30 });
  assert.equal(ix.avaliar("X", 35.1).length, 1);
  assert.equal(ix.avaliar("X", 35.2).length, 0);
});

test("distância até o alerta mais próximo", () => {
  const ix = new IndiceAlertas();
  ix.adicionar({ id: "a", uid: "u", ativo: "X", lado: "acima", limite: 110 });
  ix.adicionar({ id: "b", uid: "u", ativo: "X", lado: "abaixo", limite: 95 });
  assert.ok(Math.abs(ix.distanciaMaisProxima("X", 100) - 0.05) < 1e-12);
  assert.equal(ix.distanciaMaisProxima("Y", 100), Infinity);
});

test("o índice dá o mesmo resultado que conferir um por um (2.000 alertas, 500 preços)", () => {
  // Gerador de números pseudoaleatórios fixo, para o teste ser repetível.
  let semente = 42;
  const aleatorio = () => ((semente = (semente * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);

  const ix = new IndiceAlertas();
  const todos = [];
  for (let i = 0; i < 2000; i++) {
    const a = { id: `a${i}`, uid: "u", ativo: "X", lado: aleatorio() < 0.5 ? "acima" : "abaixo",
      limite: 80 + aleatorio() * 40, margem: 0.002, armado: true };
    todos.push({ ...a });
    ix.adicionar(a);
  }
  // Referência ingênua: confere cada alerta a cada preço.
  let p0;
  let preco = 100;
  for (let passo = 0; passo < 500; passo++) {
    preco = Math.max(1, preco * (1 + (aleatorio() - 0.5) * 0.04));
    const esperado = [];
    for (const a of todos) {
      if (a.armado) {
        const cruzou = a.lado === "acima"
          ? (p0 === undefined ? preco >= a.limite : p0 < a.limite && preco >= a.limite)
          : (p0 === undefined ? preco <= a.limite : p0 > a.limite && preco <= a.limite);
        if (cruzou) { a.armado = false; esperado.push(a.id); }
      } else {
        const rearma = a.lado === "acima" ? preco < a.limite * (1 - a.margem) : preco > a.limite * (1 + a.margem);
        if (rearma) a.armado = true;
      }
    }
    assert.deepEqual(ids(ix.avaliar("X", preco)), esperado.sort(), `passo ${passo}`);
    p0 = preco;
  }
});

test("AlertasSQL remonta o índice do banco, com o estado de armado", () => {
  const sql = criarSqlDeTeste();
  const a = new AlertasSQL(sql);
  a.salvar({ id: "a", uid: "u", ativo: "X", lado: "acima", limite: 100 });
  a.avaliar("X", 99);
  assert.equal(a.avaliar("X", 101).length, 1);
  // o objeto "acorda" de novo: o alerta continua desarmado
  const b = new AlertasSQL(sql);
  b.avaliar("X", 101);
  assert.equal(b.avaliar("X", 102).length, 0);
  b.avaliar("X", 90); // rearma
  assert.equal(new AlertasSQL(sql).indice.porId.get("a").armado, true);
});

test("entradas inválidas são recusadas", () => {
  const ix = new IndiceAlertas();
  assert.throws(() => ix.adicionar({ id: "a", ativo: "X", lado: "lado", limite: 1 }), /lado/);
  assert.throws(() => ix.adicionar({ id: "a", ativo: "X", lado: "acima", limite: -1 }), /limite/);
  assert.throws(() => ix.avaliar("X", 0), /preço/);
});
