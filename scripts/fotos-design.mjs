// Fotos das telas principais para o trabalho de design (antes e depois), no Edge sem janela, contra o palco.
// Uso: node scripts/fotos-design.mjs <pasta> [navegador] [--so=nome]
// Baseado em scripts/palco-fotos.mjs.
// Cada cena começa com um motor novo e a mesma carteira de exemplo, num endereço próprio
// (o que uma cena guarda no navegador não vaza para a outra).
//
//   node scripts/palco-fotos.mjs <pasta-de-saida> [caminho-do-navegador] [--testar]
//
// Com --testar, cada cena confere o que a tela deveria mostrar e o script sai com erro se
// algo falhar. Sem ele, só fotografa (serve para o "antes", com o código antigo).
// Fala com o navegador pelo protocolo de depuração (CDP), com o WebSocket do próprio Node.
import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";
import { criarPalco, semear, servir } from "./palco.mjs";

const args = process.argv.slice(2);
const testar = args.includes("--testar");
const [saida = "fotos-palco", navegador = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"] = args.filter((a) => !a.startsWith("--"));
mkdirSync(saida, { recursive: true });
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- navegador ----------
const PORTA_CDP = 9351 + Math.floor(Math.random() * 40); // porta própria: outras threads usam 9333 no mesmo Dell
const perfil = mkdtempSync(join(tmpdir(), "palco-edge-"));
const nav = spawn(navegador, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check",
  `--remote-debugging-port=${PORTA_CDP}`, `--user-data-dir=${perfil}`, "about:blank"], { stdio: "ignore" });
let alvo = null;
for (let i = 0; i < 50 && !alvo; i++) {
  await espera(200);
  try { alvo = (await (await fetch(`http://127.0.0.1:${PORTA_CDP}/json/list`)).json()).find((t) => t.type === "page"); } catch { /* ainda abrindo */ }
}
if (!alvo) throw new Error("o navegador não abriu a porta de depuração");
const ws = new WebSocket(alvo.webSocketDebuggerUrl);
await new Promise((ok, falha) => { ws.onopen = ok; ws.onerror = falha; });
let nId = 0;
const pendentes = new Map();
const dialogos = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  // Uma janela do navegador (alert/confirm) trava a página: registra e fecha, para a cena falhar em vez de travar.
  if (d.method === "Page.javascriptDialogOpening") { dialogos.push(d.params.message); ws.send(JSON.stringify({ id: ++nId, method: "Page.handleJavaScriptDialog", params: { accept: false } })); return; }
  if (d.id && pendentes.has(d.id)) { const p = pendentes.get(d.id); pendentes.delete(d.id); clearTimeout(p.relogio); d.error ? p.falha(new Error(d.error.message)) : p.ok(d.result); }
};
const cdp = (method, params = {}) => new Promise((ok, falha) => {
  const id = ++nId;
  const relogio = setTimeout(() => { pendentes.delete(id); falha(new Error(method + " sem resposta em 20 s")); }, 20000);
  pendentes.set(id, { ok, falha, relogio }); ws.send(JSON.stringify({ id, method, params }));
});
await cdp("Page.enable"); await cdp("Runtime.enable");
await cdp("Page.addScriptToEvaluateOnNewDocument", { source: "window.__erros=[];addEventListener('error',e=>window.__erros.push(e.message));addEventListener('unhandledrejection',e=>window.__erros.push(String(e.reason)))" });

const p = {
  async ir(url, { largura, altura, celular, esquema = "dark" }) {
    await cdp("Emulation.setDeviceMetricsOverride", { width: largura, height: altura, deviceScaleFactor: celular ? 2 : 1, mobile: !!celular });
    await cdp("Emulation.setTouchEmulationEnabled", celular ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
    await cdp("Emulation.setFocusEmulationEnabled", { enabled: true }); // sem janela, a página não recebe foco sozinha
    await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: esquema }, { name: "prefers-reduced-motion", value: args.includes("--movimento") ? "no-preference" : "reduce" }] });
    await cdp("Page.navigate", { url });
    await espera(1800);
  },
  async js(expr) {
    const r = await cdp("Runtime.evaluate", { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  },
  async escrever(texto) { await cdp("Input.insertText", { text: texto }); await espera(450); },
  async tecla(key, mod = 0) {
    const cod = { Enter: 13, ArrowDown: 40, ArrowUp: 38, Escape: 27, Tab: 9 }[key] || key.toUpperCase().charCodeAt(0);
    const texto = key.length === 1 ? key : key === "Enter" ? "\r" : undefined;
    await cdp("Input.dispatchKeyEvent", { type: texto ? "keyDown" : "rawKeyDown", key, code: key.length === 1 ? (/\d/.test(key) ? "Digit" + key : "Key" + key.toUpperCase()) : key, windowsVirtualKeyCode: cod, text: texto, modifiers: mod });
    await cdp("Input.dispatchKeyEvent", { type: "keyUp", key, windowsVirtualKeyCode: cod, modifiers: mod });
    await espera(350);
  },
  async foto(nome, inteira = false) {
    await espera(250);
    let clip;
    if (inteira) { const m = await cdp("Page.getLayoutMetrics"); const c = m.cssContentSize || m.contentSize; clip = { x: 0, y: 0, width: c.width, height: Math.min(c.height, 6000), scale: 1 }; }
    const r = await cdp("Page.captureScreenshot", { format: "png", captureBeyondViewport: inteira, ...(clip ? { clip } : {}) });
    writeFileSync(join(saida, nome + ".png"), Buffer.from(r.data, "base64"));
  },
};

// Abre uma folha do jeito que um toque abriria (funciona no código antigo e no novo).
const abrirFolha = (k, t) => p.js(`const b=document.createElement('button');b.dataset.open='${k}';${t ? `b.dataset.t='${t}';` : ""}b.hidden=true;document.body.append(b);b.click();b.remove();await new Promise(r=>setTimeout(r,500));`);
const focar = (sel) => p.js(`const e=document.querySelector(${JSON.stringify(sel)});if(!e)return false;e.focus();e.select&&e.select();return true;`);
const valor = (sel) => p.js(`return document.querySelector(${JSON.stringify(sel)})?.value ?? null`);
const texto = (sel) => p.js(`return [...document.querySelectorAll(${JSON.stringify(sel)})].filter(e=>!e.hidden&&e.offsetParent!==null||e.matches('.kw-ac:not([hidden]) *')).map(e=>e.textContent).join(' | ')`);

let falhas = 0;
const conferir = (ok, msg) => { if (!testar) return; console.log((ok ? "ok: " : "FALHOU: ") + msg); if (!ok) falhas++; };

const NOTA = `NOTA DE NEGOCIAÇÃO
Nr. nota Folha Data pregão
123456 1 12/12/2026
Q Negociação C/V Tipo mercado Prazo Especificação do título Obs. (*) Quantidade Preço / Ajuste Valor Operação / Ajuste D/C
1-BOVESPA C VISTA PETROBRAS PN N2 100 38,20 3.820,00 D
1-BOVESPA C FRACIONARIO ITAUUNIBANCO PN EJ N1 # 7 30,00 210,00 D
1-BOVESPA V VISTA WEG ON NM 20 52,00 1.040,00 C
Resumo dos Negócios
Taxa de liquidação 1,26
Emolumentos 0,25`;

// ---------- cenas ----------
const vai = (h) => p.js(`location.hash='${h}';await new Promise(r=>setTimeout(r,1400))`);
const CENAS = [
  ["01-login", async () => {}, { url: "/?semlogin#inicio" }],
  ["02-inicio", async () => { await espera(900); }, { inteira: true }],
  ["03-inicio-claro", async () => { await p.js("const b=document.createElement('button');b.dataset.tema='light';b.hidden=true;document.body.append(b);b.click();b.remove();location.hash='inicio';await new Promise(r=>setTimeout(r,1200))"); }, { esquema: "light", inteira: true }],
  ["11-carteira-clara", async () => { await p.js("const b=document.createElement('button');b.dataset.tema='light';b.hidden=true;document.body.append(b);b.click();b.remove();location.hash='carteira';await new Promise(r=>setTimeout(r,1400))"); }, { esquema: "light" }],
  ["04-carteira", async () => { await vai("carteira"); }, { inteira: true }],
  ["05-ativo", async () => { await vai("ativo-petr4"); }, { inteira: true }],
  ["06-listas", async () => { await vai("listas"); }],
  ["07-alertas", async () => { await vai("alertas"); }],
  ["08-social", async () => { await vai("social"); }],
  ["09-dados", async () => { await vai("dados"); }],
  ["10-lancar", async () => { await abrirFolha("lanc"); }],
  ["12-carregando", async () => { await p.js("TW.ST.state='loading';TW.render();await new Promise(r=>setTimeout(r,900))"); }],
  ["13-lista-vazia", async () => { await vai("listas"); }],
];
const TAMANHOS = [["pc", { largura: 1280, altura: 900 }], ["cel", { largura: 390, altura: 844, celular: true }]];
let porta = 8850;
const so = args.find((a) => a.startsWith("--so="))?.slice(5);
const sonda = args.find((a) => a.startsWith("--sonda="))?.slice(8); // JS que devolve um valor, para conferir o DOM
for (const [nome, passos, op = {}] of CENAS) {
  if (so && !nome.includes(so)) continue;
  for (const [tam, medida] of TAMANHOS) {
    const palco = criarPalco();
    await semear(palco);
    const srv = await servir(palco, ++porta);
    try {
      await p.ir(`http://127.0.0.1:${porta}${op.url || "/#inicio"}`, { ...medida, esquema: op.esquema || "dark" });
      await passos();
      await p.foto(`${nome}-${tam}`, !!op.inteira);
      if (sonda) console.log(`sonda ${nome}-${tam}:`, JSON.stringify(await p.js(sonda)));
      const erros = await p.js("return window.__erros||[]");
      if (erros.length) console.log(`erros em ${nome}-${tam}: ${erros.join(" | ")}`);
    } catch (e) { console.log(`FALHOU: ${nome} (${tam}): ${e.message}`); }
    srv.close();
  }
}
ws.close(); nav.kill();
try { rmSync(perfil, { recursive: true, force: true }); } catch { /* o Edge às vezes segura o perfil */ }
console.log("fotos em " + saida);
process.exit(0);
