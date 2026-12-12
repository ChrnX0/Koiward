// Testes do roteador. Rodar com: npm test
import { test } from "node:test";
import assert from "node:assert/strict";
import { Roteador, Saude, nota, licencaPermite } from "../src/motor/roteador.js";

const app = (id, extra = {}) => ({
  id, tipos: ["cotacao"], mercados: ["EUA"], atrasoDeclaradoMs: 0,
  licenca: { redistribuir: true, escopo: "app" }, ...extra,
});

// Relógio falso: cada chamada avança 100 ms, para medir latência sem esperar.
function relogioFalso(inicio = 1_000_000, passo = 100) {
  let t = inicio;
  const r = () => (t += passo);
  r.pular = (ms) => (t += ms);
  r.agora = () => t;
  return r;
}

test("licença: chave pessoal só serve à dona e nunca ao Mercado compartilhado", () => {
  const pessoal = { licenca: { escopo: "usuario", dono: "ana", redistribuir: false } };
  assert.equal(licencaPermite(pessoal, { uid: "ana" }), true);
  assert.equal(licencaPermite(pessoal, { uid: "beto" }), false);
  assert.equal(licencaPermite(pessoal, { uid: "ana", compartilhado: true }), false);
  // fonte do app que proíbe redistribuir não serve a ninguém
  assert.equal(licencaPermite({ licenca: { escopo: "app", redistribuir: false } }, { uid: "ana" }), false);
  assert.equal(licencaPermite({ licenca: { escopo: "app", redistribuir: true } }, { compartilhado: true }), true);
  assert.equal(licencaPermite({}, { uid: "ana" }), false);
});

test("fonte ao vivo tem nota maior que fonte com 30 min de atraso", () => {
  const s = new Saude();
  assert.ok(nota(app("iex"), s, 0) > nota(app("brapi", { atrasoDeclaradoMs: 30 * 60_000 }), s, 0));
});

test("3 falhas seguidas abrem o disjuntor; a pausa dobra; volta depois de um teste bom", () => {
  const s = new Saude();
  for (let i = 0; i < 3; i++) s.registrar({ ok: false, agora: 0 });
  assert.equal(s.disponivel(1000), false);
  assert.equal(s.disponivel(30_000), true); // passou a pausa: chamada de teste
  assert.equal(s.estado, "meio");
  s.registrar({ ok: false, agora: 30_000 }); // teste falhou: pausa dobra para 60 s
  assert.equal(s.disponivel(80_000), false);
  assert.equal(s.disponivel(90_000), true);
  s.registrar({ ok: true, latenciaMs: 50, agora: 90_000 });
  assert.equal(s.estado, "fechado");
  assert.equal(s.esperaMs, 30_000);
});

test("a pausa não passa de 30 minutos", () => {
  const s = new Saude();
  let t = 0;
  for (let i = 0; i < 3; i++) s.registrar({ ok: false, agora: t });
  for (let i = 0; i < 20; i++) {
    t = s.abertoAte;
    s.disponivel(t);
    s.registrar({ ok: false, agora: t });
  }
  assert.equal(s.esperaMs, 30 * 60_000);
});

test("busca cai para a próxima fonte quando a primeira falha", async () => {
  const r = new Roteador([app("a"), app("b", { atrasoDeclaradoMs: 60_000 })], { aleatorio: () => 1 });
  const rel = relogioFalso();
  const res = await r.buscar({ tipo: "cotacao", mercado: "EUA" }, async (f) => {
    if (f.id === "a") throw new Error("503");
    return { preco: 10 };
  }, rel);
  assert.equal(res.fonte.id, "b");
  assert.deepEqual(res.tentativas.map((t) => [t.fonte, t.ok]), [["a", false], ["b", true]]);
});

test("fonte que cai sai da fila e volta sozinha", async () => {
  const r = new Roteador([app("a")], { aleatorio: () => 1 });
  const rel = relogioFalso();
  let noAr = false;
  const executar = async () => {
    if (!noAr) throw new Error("caiu");
    return { preco: 10 };
  };
  for (let i = 0; i < 3; i++) await assert.rejects(r.buscar({ tipo: "cotacao" }, executar, rel));
  // falhou 3 vezes seguidas: sai da fila
  assert.deepEqual(r.candidatas({ tipo: "cotacao", agora: rel.agora() }), []);
  rel.pular(31_000);
  noAr = true;
  const res = await r.buscar({ tipo: "cotacao" }, executar, rel);
  assert.equal(res.fonte.id, "a"); // chamada de teste deu certo
  assert.equal(r.saude("a").estado, "fechado");
});

test("fonte que começa a errar perde o primeiro lugar", async () => {
  const r = new Roteador([app("a"), app("b", { atrasoDeclaradoMs: 60_000 })], { aleatorio: () => 1 });
  const rel = relogioFalso();
  const res = await r.buscar({ tipo: "cotacao" }, async (f) => {
    if (f.id === "a") throw new Error("503");
    return 1;
  }, rel);
  assert.equal(res.fonte.id, "b");
  assert.equal(r.candidatas({ tipo: "cotacao", agora: rel.agora() })[0].fonte.id, "b");
});

test("cota do dia esgotada tira a fonte da fila até o dia seguinte", async () => {
  const r = new Roteador([app("a", { cota: { porDia: 2 } })], { aleatorio: () => 1 });
  const rel = relogioFalso(0);
  await r.buscar({ tipo: "cotacao" }, async () => 1, rel);
  await r.buscar({ tipo: "cotacao" }, async () => 1, rel);
  await assert.rejects(r.buscar({ tipo: "cotacao" }, async () => 1, rel), /nenhuma fonte/);
  rel.pular(24 * 60 * 60_000);
  assert.equal((await r.buscar({ tipo: "cotacao" }, async () => 1, rel)).fonte.id, "a");
});

test("exploração: às vezes a segunda fonte vai primeiro", () => {
  const fontes = [app("a"), app("b", { atrasoDeclaradoMs: 60_000 })];
  assert.equal(new Roteador(fontes, { aleatorio: () => 0.01 }).candidatas({ agora: 0 })[0].fonte.id, "b");
  assert.equal(new Roteador(fontes, { aleatorio: () => 0.9 }).candidatas({ agora: 0 })[0].fonte.id, "a");
});

test("chave da Ana nunca é usada para o Beto", async () => {
  const daAna = app("brapi-ana", { licenca: { escopo: "usuario", dono: "ana", redistribuir: false } });
  const r = new Roteador([daAna], { aleatorio: () => 1 });
  await assert.rejects(r.buscar({ tipo: "cotacao", uid: "beto" }, async () => 1), /nenhuma fonte/);
  assert.equal((await r.buscar({ tipo: "cotacao", uid: "ana" }, async () => 1)).fonte.id, "brapi-ana");
});

test("saúde vai e volta do banco sem perder nada", () => {
  const r = new Roteador([app("a")]);
  r.saude("a").registrar({ ok: true, latenciaMs: 120, agora: 5 });
  const copia = new Roteador([app("a")]);
  copia.carregarSaudes(JSON.parse(JSON.stringify(r.saudesParaJSON())));
  assert.equal(copia.saude("a").latenciaMs, 120);
  assert.equal(copia.saude("a").disponivel(10), true);
});
