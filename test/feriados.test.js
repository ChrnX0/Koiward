// Dias sem expediente bancário nacional, para o vencimento do DARF.
import { test } from "node:test";
import assert from "node:assert/strict";
import { pascoa, feriadosDoAno, diaUtil } from "../src/motor/feriados.js";

test("Páscoa e os feriados que dependem dela", () => {
  const p = (a) => new Date(pascoa(a)).toISOString().slice(0, 10);
  assert.deepEqual([2018, 2024, 2025, 2026, 2027, 2028].map(p), ["2018-04-01", "2024-03-31", "2025-04-20", "2026-04-05", "2027-03-28", "2028-04-16"]);
  const f = feriadosDoAno(2026);
  for (const d of ["2026-02-16", "2026-02-17", "2026-04-03", "2026-06-04", "2026-11-20", "2026-12-25", "2026-12-31"]) assert.ok(f.has(d), d);
  assert.ok(!feriadosDoAno(2023).has("2023-11-20")); // Consciência Negra nacional só a partir de 2024
});

test("dia útil: fim de semana e feriado não contam", () => {
  assert.equal(diaUtil("2026-12-30"), true);
  assert.equal(diaUtil("2026-12-31"), false);
  assert.equal(diaUtil("2026-12-26"), false); // sábado
  assert.equal(diaUtil("2026-06-04"), false); // Corpus Christi
});
