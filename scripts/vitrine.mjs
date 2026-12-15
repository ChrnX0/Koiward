// Vitrine visual dos quadros de app/dados.js com dados de exemplo, nos temas claro e escuro.
// Monta uma página com o CSS de app/index.html e as funções de desenho copiadas de dados.js,
// abre no Edge (ou Chrome) sem janela e salva uma captura por quadro e tema.
// Uso: node scripts/vitrine.mjs <pasta-de-saida> [caminho-do-navegador]
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawn } from "node:child_process";

const saida = process.argv[2] ?? "vitrine";
const navegador = process.argv[3] ?? "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
mkdirSync(saida, { recursive: true });

const html = readFileSync(new URL("../app/index.html", import.meta.url), "utf8");
const css = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
const dadosJs = readFileSync(new URL("../app/dados.js", import.meta.url), "utf8"), dados = dadosJs;
const aporteJs = readFileSync(new URL("../app/aporte.js", import.meta.url), "utf8") + "\n" + readFileSync(new URL("../app/dolar.js", import.meta.url), "utf8") + "\n" + readFileSync(new URL("../app/estresse.js", import.meta.url), "utf8") + "\n" + readFileSync(new URL("../app/fundamentos.js", import.meta.url), "utf8");

/** Copia uma função de dados.js (ou de index.html, com "index:" na frente) pelo nome, contando chaves. */
function funcao(nomeCompleto) {
  const deIndex = nomeCompleto.startsWith("index:"), nome = nomeCompleto.replace(/^index:/, "");
  const dados = deIndex ? html : dadosJs;
  const i = dados.indexOf(`function ${nome}(`);
  if (i < 0) throw new Error("função não achada: " + nome);
  let j = dados.indexOf("{", i), nivel = 0, k = j;
  for (; k < dados.length; k++) {
    const c = dados[k];
    if (c === "{") nivel++;
    else if (c === "}" && --nivel === 0) break;
  }
  const corpo = (dados.slice(i - 6, i) === "async " ? "async " : "") + dados.slice(i, k + 1);
  // As funções de index.html usam o brl de lá (sem centavos a partir de R$ 10 mil).
  return deIndex ? `const ${nome} = (() => { const brl = brlIndex; return ${corpo}; })();` : corpo;
}

const filtro = process.argv[4]; // prefixo opcional: só os cenários cujo nome começa com ele
const cenarios = JSON.parse(readFileSync(new URL("./vitrine-dados.json", import.meta.url), "utf8")).filter((c) => !filtro || c.nome.startsWith(filtro));
/** Copia um trecho de dados.js entre duas linhas de comentário (inclui a primeira). */
function trecho(de, ate) {
  const i = dados.indexOf(de), j = dados.indexOf(ate, i + 1);
  if (i < 0 || j < 0) throw new Error("trecho não achado: " + de);
  return dados.slice(i, j);
}
const funcoes = [...new Set(cenarios.flatMap((c) => c.funcoes ?? []))].map(funcao).join("\n\n") + "\n" +
  [...new Set(cenarios.flatMap((c) => (c.trechos ?? []).map((t) => t.join("\u0000"))))].map((t) => trecho(...t.split("\u0000"))).join("\n");

const pagina = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>${css}</style></head><body><main id="main" style="padding:16px"></main>
<script>
const brl = (v) => "R$ " + Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dataBr = (iso) => String(iso).split("-").reverse().join("/");
const pct = (v) => v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + "%";
const toast = () => {}; const api = async () => ({}); const render = () => {};
let carteiraAtual = "todas", usuario = {}, proventos = null, historico = null;
const ST = { real: true, r: "carteira" };
const NOME_MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const hoje = () => "2026-12-15";
function num(s){s=String(s).trim().replace(/\\s/g,'');if(s.includes(','))return parseFloat(s.replace(/\\./g,'').replace(',','.'));if(/^[1-9]\\d{0,2}(\\.\\d{3})+$/.test(s))return parseFloat(s.replace(/\\./g,''));return parseFloat(s)} // igual ao de app/index.html
const carteiraDeLancar = () => "principal";
const nomeDaCarteira = () => "Principal"; const mercado = (a) => (/^(BTC|ETH|SOL)$/.test(a) ? "Cripto" : /^[A-Z]{4}\\d{1,2}$/.test(a) ? "B3" : "EUA");
const fmtQtd = (q) => Number(q).toLocaleString("pt-BR", { maximumFractionDigits: 8 }); const lancamentosDe = new Map(); const carregar = () => {};
${readFileSync(new URL("../app/planilha.js", import.meta.url), "utf8")}
const nf=(v,d=2)=>v.toLocaleString('pt-BR',{minimumFractionDigits:d,maximumFractionDigits:d}); // igual ao de app/index.html
const brlIndex=v=>(v<0?'−':'')+'R$ '+nf(Math.abs(v),Math.abs(v)>=10000?0:2);
const CLS={'Ações BR':{alvo:40,c:'var(--c1)'},'EUA':{alvo:40,c:'var(--c2)'},'Cripto':{alvo:10,c:'var(--c3)'},'Caixa':{alvo:10,c:'var(--c4)'}};
${aporteJs}
${funcoes}
window.desenhar = (c) => { const m = document.getElementById("main"); m.replaceChildren();
  for (const [k, v] of Object.entries(c.globais || {})) eval(k + " = " + JSON.stringify(v)); // chega nos let do trecho copiado
  const caixa = document.createElement("div"); caixa.className = "surf"; m.append(caixa);
  const r = eval(c.chamada); if (r instanceof Node) caixa.append(r); else if (typeof r === "string") caixa.innerHTML = r; };
</script></body></html>`;
const arquivo = join(mkdtempSync(join(tmpdir(), "kw-vitrine-")), "vitrine.html");
writeFileSync(arquivo, pagina);

const perfil = mkdtempSync(join(tmpdir(), "kw-edge-"));
const nav = spawn(navegador, ["--headless=new", "--remote-debugging-port=9337", `--user-data-dir=${perfil}`, "--no-first-run", "about:blank"]);
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
let alvo;
for (let i = 0; i < 40 && !alvo; i++) { await espera(250); try { alvo = (await (await fetch("http://127.0.0.1:9337/json")).json()).find((t) => t.type === "page"); } catch {} }
const ws = new WebSocket(alvo.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener("open", r));
let id = 0; const pend = new Map(); const erros = [];
ws.addEventListener("message", (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pend.has(d.id)) { pend.get(d.id)(d); pend.delete(d.id); }
  if (d.method === "Runtime.exceptionThrown") erros.push(d.params.exceptionDetails.exception?.description || d.params.exceptionDetails.text);
});
// Cada chamada tem 20 s: um quadro que trava o navegador vira erro com o nome do cenário, não uma espera sem fim.
const cdp = (method, params = {}) => new Promise((r, rej) => { const n = ++id; pend.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); setTimeout(() => { if (pend.delete(n)) rej(new Error("sem resposta em 20 s: " + method)); }, 20000); });
await cdp("Runtime.enable"); await cdp("Page.enable");
await cdp("Page.navigate", { url: "file:///" + arquivo.replace(/\\/g, "/") }); await espera(1200);
for (const largura of [390, 900]) {
  await cdp("Emulation.setDeviceMetricsOverride", { width: largura, height: 900, deviceScaleFactor: 1, mobile: largura < 600 });
  for (const tema of ["light", "dark"]) {
    await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: tema }] });
    for (const c of cenarios) try {
      const r = await cdp("Runtime.evaluate", { expression: `desenhar(${JSON.stringify(c)}); document.getElementById("main").scrollHeight`, returnByValue: true });
      const altura = Math.min(2400, (r.result?.result?.value ?? 900) + 32);
      await cdp("Emulation.setDeviceMetricsOverride", { width: largura, height: altura, deviceScaleFactor: 1, mobile: largura < 600 });
      await espera(150);
      const foto = await cdp("Page.captureScreenshot", { format: "png" });
      writeFileSync(join(saida, `${c.nome}-${tema}-${largura}.png`), Buffer.from(foto.result.data, "base64"));
    } catch (e) { erros.push(c.nome + " " + tema + " " + largura + ": " + e.message); }
  }
}
console.log("capturas em", saida, "erros:", JSON.stringify(erros));
ws.close(); nav.kill(); process.exit(erros.length ? 1 : 0);
