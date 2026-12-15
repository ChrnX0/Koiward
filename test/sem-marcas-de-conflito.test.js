// Uma junção mal resolvida não pode chegar ao ar: nenhum arquivo do app, do motor ou dos scripts
// pode ter as marcas que o git deixa num conflito.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const raiz = new URL("../", import.meta.url).pathname;
function arquivos(pasta) {
  return readdirSync(join(raiz, pasta)).flatMap((n) => {
    const c = join(pasta, n);
    if (statSync(join(raiz, c)).isDirectory()) return n === "node_modules" || n === "pdf" || n.startsWith(".") ? [] : arquivos(c);
    return /\.(js|mjs|html|css|json|webmanifest|md)$/.test(n) ? [c] : [];
  });
}

test("nenhum arquivo tem marca de conflito do git", () => {
  const ruins = ["app", "src", "scripts", "docs", "test"].flatMap(arquivos)
    .filter((f) => /^(<{7}|>{7}|={7})( |$)/m.test(readFileSync(join(raiz, f), "utf8")));
  assert.deepEqual(ruins, []);
});
