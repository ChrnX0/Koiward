// Fotos de telas inteiras do app (app/index.html, sem login), no modo real, nos temas claro e escuro.
// Cada cenário roda um trecho de JS na página antes da foto (ex.: abrir a tela de listas).
// Uso: node scripts/foto-tela.mjs <cenarios.json> <pasta-de-saida> [caminho-do-navegador]
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";

const cenarios = JSON.parse(readFileSync(process.argv[2], "utf8"));
const saida = process.argv[3] ?? "fotos";
const navegador = process.argv[4] ?? "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
mkdirSync(saida, { recursive: true });
const raiz = new URL("../app/", import.meta.url);
// Sem os scripts de fora (config, Firebase, ponte): o desenho roda sozinho, como no modo sem conta.
const html = readFileSync(new URL("index.html", raiz), "utf8").replace(/<script src="[^"]*"><\/script>/g, "");
const arquivo = join(mkdtempSync(join(tmpdir(), "kw-tela-")), "tela.html");
writeFileSync(arquivo, html);

const perfil = mkdtempSync(join(tmpdir(), "kw-edge-"));
const nav = spawn(navegador, ["--headless=new", "--remote-debugging-port=9338", `--user-data-dir=${perfil}`, "--no-first-run", "about:blank"]);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let alvo;
for (let i = 0; i < 40 && !alvo; i++) { await espera(250); try { alvo = (await (await fetch("http://127.0.0.1:9338/json")).json()).find((t) => t.type === "page"); } catch {} }
const ws = new WebSocket(alvo.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0; const pend = new Map(); const erros = [];
ws.addEventListener("message", (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); }
  if (d.method === "Runtime.exceptionThrown") erros.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
});
const cdp = (method, params = {}) => new Promise((r) => { const n = ++id; pend.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
await cdp("Runtime.enable"); await cdp("Page.enable");
for (const largura of [390, 1100]) {
  for (const tema of ["light", "dark"]) {
    for (const c of cenarios) {
      await cdp("Emulation.setDeviceMetricsOverride", { width: largura, height: 900, deviceScaleFactor: 1, mobile: largura < 600 });
      await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: tema }] });
      await cdp("Page.navigate", { url: "file:///" + arquivo.replace(/\\/g, "/") }); await espera(900);
      await cdp("Runtime.evaluate", { expression: `localStorage.clear(); TW.ST.tema = "${tema === "dark" ? "dark" : "light"}"; ${c.js}`, awaitPromise: true });
      await espera(700);
      const foto = await cdp("Page.captureScreenshot", { format: "png" });
      writeFileSync(join(saida, `${c.nome}-${tema}-${largura}.png`), Buffer.from(foto.result.data, "base64"));
    }
  }
}
console.log("fotos em", saida, "erros:", JSON.stringify(erros));
ws.close(); nav.kill(); process.exit(erros.length ? 1 : 0);
