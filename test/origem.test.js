// Testes do registro de origem. Rodar com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { RegistroOrigem } from "../src/motor/origem.js";

const T0 = Date.UTC(2026, 11, 14, 13, 0); // 14/12/2026 10h00 em Brasília
const MIN = 60_000;

function obs(preco, t, extra = {}) {
  return {
    ativo: "PETR4", fonte: "brapi", dono: "app", moeda: "BRL", preco,
    tsBolsa: t - 30 * MIN, tsChegada: t, atrasoDeclaradoMs: 30 * MIN,
    licenca: { redistribuir: true, escopo: "app" }, ...extra,
  };
}

test("cada tique ganha um endereço e o endereço devolve o mesmo número", () => {
  const r = new RegistroOrigem(criarSqlDeTeste());
  const ref = r.registrar(obs(37.42, T0));
  const e = r.localizar(ref);
  assert.equal(e.preco, 37.42);
  assert.equal(e.fonte, "brapi");
  assert.equal(e.tsChegada, T0);
  assert.equal(e.tsBolsa, T0 - 30 * MIN);
  // depois de gravado no banco, o mesmo endereço continua valendo
  r.descarregar(T0, { tudo: true });
  assert.deepEqual(r.localizar(ref), e);
});

test("preço repetido em menos de 1 minuto não grava de novo", () => {
  const r = new RegistroOrigem(criarSqlDeTeste());
  const a = r.registrar(obs(37.42, T0));
  const b = r.registrar(obs(37.42, T0 + 20_000));
  const c = r.registrar(obs(37.42, T0 + 70_000)); // passou 1 min: grava
  assert.equal(a, b);
  assert.notEqual(a, c);
});

test("o registro não aceita UPDATE nem DELETE", () => {
  const sql = criarSqlDeTeste();
  const r = new RegistroOrigem(sql);
  r.registrar(obs(37.42, T0));
  r.descarregar(T0, { tudo: true });
  assert.throws(() => sql.exec("UPDATE blocos SET ticks = '[]'"), /imutável/);
  assert.throws(() => sql.exec("DELETE FROM blocos"), /imutável/);
});

test("uma linha por bloco de 5 minutos, não uma por tique", () => {
  const sql = criarSqlDeTeste();
  const r = new RegistroOrigem(sql);
  // 1 tique a cada 10 s durante 1 hora, com preço mudando: 360 tiques
  for (let i = 0; i < 360; i++) {
    r.registrar(obs(37 + (i % 7) / 100, T0 + i * 10_000));
    r.descarregar(T0 + i * 10_000);
  }
  r.descarregar(T0 + 3600_000, { tudo: true });
  const blocos = sql.exec("SELECT COUNT(*) n FROM blocos").one().n;
  assert.equal(blocos, 12);
  assert.equal(r.eventos("PETR4", T0, T0 + 3600_000).length, 360);
});

test("correção: o original fica, a leitura mostra o valor corrigido", () => {
  const r = new RegistroOrigem(criarSqlDeTeste());
  const ref = r.registrar(obs(3.742, T0)); // vírgula no lugar errado
  r.descarregar(T0, { tudo: true });
  r.corrigir({ ref, tipo: "preco", preco: 37.42, motivo: "escala errada da fonte", ts: T0 + MIN });
  assert.equal(r.localizar(ref).preco, 37.42);
  assert.equal(r.localizar(ref, { semCorrecao: true }).preco, 3.742);
  assert.equal(r.localizar(ref).correcoes.length, 1);
});

test("invalidar um tique tira ele do 'o que o app sabia'", () => {
  const r = new RegistroOrigem(criarSqlDeTeste());
  r.registrar(obs(37.0, T0));
  const ruim = r.registrar(obs(99.0, T0 + 2 * MIN));
  r.corrigir({ ref: ruim, tipo: "invalida", motivo: "fonte mentiu", ts: T0 + 3 * MIN });
  assert.equal(r.ultimoAte("PETR4", T0 + 3 * MIN).preco, 37.0);
});

test("o que o app sabia às 10h32 usa a hora de chegada", () => {
  const r = new RegistroOrigem(criarSqlDeTeste());
  r.registrar(obs(37.0, T0 + 30 * MIN));
  r.registrar(obs(37.5, T0 + 33 * MIN));
  r.descarregar(T0 + 60 * MIN, { tudo: true });
  assert.equal(r.ultimoAte("PETR4", T0 + 32 * MIN).preco, 37.0);
  assert.equal(r.ultimoAte("PETR4", T0 + 34 * MIN).preco, 37.5);
  assert.equal(r.ultimoAte("PETR4", T0 + 29 * MIN), null);
});

test("dado da chave de uma pessoa só aparece para ela", () => {
  const r = new RegistroOrigem(criarSqlDeTeste());
  const pessoal = { dono: "uid-ana", licenca: { redistribuir: false, escopo: "usuario", dono: "uid-ana" } };
  r.registrar(obs(37.42, T0, pessoal));
  assert.equal(r.eventos("PETR4", T0 - MIN, T0 + MIN, { uid: "uid-ana" }).length, 1);
  assert.equal(r.eventos("PETR4", T0 - MIN, T0 + MIN, { uid: "uid-beto" }).length, 0);
  assert.equal(r.eventos("PETR4", T0 - MIN, T0 + MIN).length, 0);
});

test("dado de chave pessoal não pode se passar por dado do app", () => {
  const r = new RegistroOrigem(criarSqlDeTeste());
  assert.throws(() => r.registrar(obs(1, T0, { licenca: { escopo: "usuario" } })), /não pode ter dono 'app'/);
});

test("entradas inválidas são recusadas", () => {
  const r = new RegistroOrigem(criarSqlDeTeste());
  assert.throws(() => r.registrar(obs(0, T0)), /preço inválido/);
  assert.throws(() => r.registrar(obs(NaN, T0)), /preço inválido/);
  assert.throws(() => r.registrar(obs(1, T0, { ativo: "A|B" })), /não é aceito/);
  assert.throws(() => r.localizar("lixo"), /malformado/);
});
