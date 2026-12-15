// Risco a partir do índice TWR das fotos: conta conferida à mão.
import { test } from "node:test";
import assert from "node:assert/strict";
import { risco } from "../src/motor/risco.js";

const serie = (valores, passo = 1) => valores.map((v, i) => ({ data: new Date(Date.UTC(2026, 0, 1) + i * passo * 86400000).toISOString().slice(0, 10), indice: v }));

test("risco: precisa de 10 fotos e 30 dias", () => {
  assert.equal(risco(serie([1, 1.1, 1.2])), null);
  assert.equal(risco(serie(Array(20).fill(1))), null); // 19 dias
});

test("risco: crescimento constante tem volatilidade zero; pior queda e quanto falta para o pico", () => {
  const c = serie(Array.from({ length: 40 }, (_, i) => 1.001 ** i));
  const r = risco(c, 0.1);
  assert.equal(r.volatilidade, 0);
  assert.equal(r.piorQueda, null);
  assert.equal(r.sharpe, null); // sem oscilação, não há razão
  assert.equal(r.retornoAnual, Math.round((1.001 ** 365 - 1) * 1e4) / 1e2);
  const v = [1, 1.1, 1.2, 0.9, 1, 1.05, 1.1, 1, 1.15, 1.1, 1.08, 1.12, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1, 1.1];
  const q = risco(serie(v), 0.14);
  assert.equal(q.piorQueda.pct, -25); // de 1,2 para 0,9
  assert.equal(q.piorQueda.pico, "2026-01-03"); assert.equal(q.piorQueda.vale, "2026-01-04");
  assert.equal(q.abaixoDoPico, Math.round((1.1 / 1.2 - 1) * 1e4) / 1e2);
  assert.equal(q.piorIntervalo.pct, -25);
  assert.ok(q.volatilidade > 50);
  assert.equal(q.sharpe, Math.round(((q.retornoAnual - 14) / q.volatilidade) * 100) / 100);
});

test("risco: 9 dias seguidos e um buraco de 30 dias não bastam; estimador sem viés com intervalos irregulares", () => {
  const datas = [...Array.from({ length: 10 }, (_, i) => i), 40];
  const curta = datas.map((d, i) => ({ data: new Date(Date.UTC(2026, 0, 1) + d * 86400000).toISOString().slice(0, 10), indice: 1 + (i % 2) * 0.01 }));
  assert.equal(risco(curta), null);
  // Passos de exatamente 1σ por raiz do intervalo, alternando o sinal, com intervalos de 1 a 5 dias:
  // a volatilidade estimada fica perto da real (30% ao ano).
  const sd = 0.3 / Math.sqrt(365);
  let t = Date.UTC(2026, 0, 1), v = 1;
  const s = [{ data: "2026-01-01", indice: 1 }];
  for (let i = 1; i < 120; i++) { const g = 1 + (i % 5); t += g * 86400000; v *= Math.exp((i % 2 ? 1 : -1) * sd * Math.sqrt(g)); s.push({ data: new Date(t).toISOString().slice(0, 10), indice: v }); }
  const r = risco(s);
  assert.ok(Math.abs(r.volatilidade - 30) < 1.5, String(r.volatilidade));
});

test("risco: intervalo de 7 dias pesa como 7 dias na volatilidade", () => {
  // Mesmo ziguezague, com fotos diárias e semanais: a volatilidade por dia cai com raiz do intervalo.
  const z = Array.from({ length: 40 }, (_, i) => (i % 2 ? 1.01 : 1));
  const d = risco(serie(z, 1)), s = risco(serie(z, 7));
  assert.ok(Math.abs(d.volatilidade / s.volatilidade - Math.sqrt(7)) < 0.01);
});
