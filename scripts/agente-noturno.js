// Agente noturno: confere cada ficha de fonte contra uma chamada real e diz
// quais quebraram (docs/arquitetura.md, seção 11). Roda no GitHub Actions, sem
// depender de nenhuma máquina ligada.
//
// Uso:  node scripts/agente-noturno.js
// Chaves (segredos do repositório): TICKWELL_CHAVE_<ID>, ex.: TICKWELL_CHAVE_BRAPI_COTACAO
// IA opcional para propor a correção: TICKWELL_IA_CHAVE e TICKWELL_IA_MODELO (Anthropic).
// Sai com código 1 se alguma ficha quebrou (o workflow usa isso para abrir o PR).

import { readdir, readFile, writeFile } from "node:fs/promises";
import { executarFicha, validarFicha } from "../src/motor/adaptadores.js";
import { proporFicha } from "../src/motor/propor-ficha.js";

export async function conferirFichas({ pasta = "fontes", env = process.env, fetch = globalThis.fetch, agora = Date.now() } = {}) {
  const resultados = [];
  for (const nome of (await readdir(pasta)).filter((n) => n.endsWith(".json")).sort()) {
    const ficha = JSON.parse(await readFile(`${pasta}/${nome}`, "utf8"));
    const erros = validarFicha(ficha);
    if (erros.length) { resultados.push({ id: ficha.id, arquivo: nome, estado: "ficha inválida", detalhe: erros.join("; ") }); continue; }
    if (ficha.tipo === "mcp") { resultados.push({ id: ficha.id, arquivo: nome, estado: "pulada", detalhe: "conferência de fontes MCP ainda não existe" }); continue; }
    const chave = env[`TICKWELL_CHAVE_${ficha.id.toUpperCase().replaceAll("-", "_")}`];
    if ((ficha.chave?.onde ?? "nenhuma") !== "nenhuma" && !chave) { resultados.push({ id: ficha.id, arquivo: nome, estado: "pulada", detalhe: "sem chave nos segredos" }); continue; }
    for (const ativo of ficha.canario ?? []) {
      try {
        const r = await executarFicha(ficha, ativo, { chave, fetch, agora });
        resultados.push({ id: ficha.id, arquivo: nome, ativo, estado: "ok", detalhe: `${r.moeda} ${r.preco}, ${new Date(r.tsBolsa).toISOString()}` });
      } catch (e) {
        // A mensagem de erro nunca leva a chave: executarFicha não a inclui.
        resultados.push({ id: ficha.id, arquivo: nome, ativo, estado: "quebrou", detalhe: String(e.message) });
      }
    }
  }
  return resultados;
}

export function relatorio(resultados, quando = new Date()) {
  const linhas = resultados.map((r) => `| ${r.id} | ${r.ativo ?? ""} | ${r.estado} | ${String(r.detalhe).replaceAll("|", "/")} |`);
  return [`# Agente noturno, ${quando.toISOString().slice(0, 10)}`, "", "| Ficha | Ativo | Estado | Detalhe |", "| --- | --- | --- | --- |", ...linhas, ""].join("\n");
}

// IA da Anthropic por fetch, só para propor a ficha corrigida.
function iaAnthropic(chave, modelo, fetch) {
  return async (instrucoes, texto) => {
    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": chave, "anthropic-version": "2026-10-21" },
      body: JSON.stringify({ model: modelo, max_tokens: 4096, system: instrucoes, messages: [{ role: "user", content: texto }] }),
    });
    if (!resp.ok) throw new Error(`IA respondeu ${resp.status}`);
    const r = await resp.json();
    return r.content.filter((b) => b.type === "text").map((b) => b.text).join("");
  };
}

async function principal() {
  const resultados = await conferirFichas();
  const texto = relatorio(resultados);
  await writeFile("relatorio-agente.md", texto);
  console.log(texto);
  const quebradas = [...new Set(resultados.filter((r) => r.estado === "quebrou").map((r) => r.arquivo))];
  if (!quebradas.length) return;

  const { TICKWELL_IA_CHAVE: chave, TICKWELL_IA_MODELO: modelo } = process.env;
  if (chave && modelo) {
    for (const arquivo of quebradas) {
      const atual = JSON.parse(await readFile(`fontes/${arquivo}`, "utf8"));
      const docs = await (await fetch(atual.docs)).text();
      const { ficha, erros } = await proporFicha({ docsUrl: atual.docs, docsTexto: docs, ia: iaAnthropic(chave, modelo, fetch) });
      if (ficha && !erros.length) {
        ficha.conferida = false;
        ficha.canario = atual.canario;
        await writeFile(`fontes/${arquivo}`, JSON.stringify(ficha, null, 2) + "\n");
        console.log(`Proposta de correção escrita em fontes/${arquivo}`);
      } else {
        console.log(`A IA não propôs uma ficha válida para ${arquivo}: ${erros.join("; ")}`);
      }
    }
  }
  process.exitCode = 1;
}

if (import.meta.url === `file://${process.argv[1]}`) await principal();
