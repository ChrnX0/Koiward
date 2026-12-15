// Comparar ativos na página do ativo (app/dados.js): variação desde o primeiro dia que todos têm.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const dados = readFileSync(new URL("../app/dados.js", import.meta.url), "utf8");
const ini = dados.indexOf("  function variacoesComuns(");
const fim = dados.indexOf("\n  }\n", ini) + 4;
const caixa = {};
vm.runInNewContext(dados.slice(ini, fim) + "\nthis.f = variacoesComuns;", caixa);
const f = (s) => JSON.parse(JSON.stringify(caixa.f(s))).map((x) => ({ ...x, var: x.var.map(([d, v]) => [d, Math.round(v * 1e6) / 1e6]) }));

test("começa no primeiro dia que todas as séries têm e conta a % de cada uma desde lá", () => {
  const r = f([
    { t: "PETR4", pts: [["2026-09-15", 40], ["2026-09-16", 50], ["2026-09-17", 45]] },
    { t: "BTC", pts: [["2026-09-16", 100000], ["2026-09-17", 110000]] },
  ]);
  assert.equal(r[0].inicio, "2026-09-16");
  assert.deepEqual(r[0].var, [["2026-09-16", 0], ["2026-09-17", -10]]);
  assert.deepEqual(r[1].var, [["2026-09-16", 0], ["2026-09-17", 10]]);
});

test("preço zero ou negativo não vira base (evita divisão por zero)", () => {
  const r = f([{ t: "X", pts: [["2026-09-16", 0], ["2026-09-17", 10], ["2026-09-18", 12]] }, { t: "Y", pts: [["2026-09-16", 5], ["2026-09-17", 5]] }]);
  assert.deepEqual(r[0].var, [["2026-09-17", 0], ["2026-09-18", 20]]);
});

test("a página do ativo tem o quadro e o observador o preenche", () => {
  const html = readFileSync(new URL("../app/index.html", import.meta.url), "utf8");
  assert.match(html, /<div id="tw-comparar" data-t="\$\{t\}"><\/div>/);
  assert.match(dados, /quadroPrecos\(\); quadroComparar\(\);/);
});
