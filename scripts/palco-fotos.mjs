// Fotos e testes de tela no Edge (ou Chrome), sem janela, contra o palco (scripts/palco.mjs).
// Cada cena começa com um motor novo e a mesma carteira de exemplo, num endereço próprio
// (o que uma cena guarda no navegador não vaza para a outra).
//
//   node scripts/palco-fotos.mjs <pasta-de-saida> [caminho-do-navegador] [--testar]
//
// Com --testar, cada cena confere o que a tela deveria mostrar e o script sai com erro se
// algo falhar. Sem ele, só fotografa (serve para o "antes", com o código antigo).
// Fala com o navegador pelo protocolo de depuração (CDP), com o WebSocket do próprio Node.
import { mkdirSync, writeFileSync, mkdtempSync, rmSync, readFileSync } from "node:fs";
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
// O Edge sem janela às vezes para de responder (nenhuma CPU, nenhuma resposta) no meio de uma cena.
// Quando isso acontece, o navegador é aberto de novo e a cena roda mais uma vez, do zero.
// Portas livres escolhidas pelo sistema: duas rodadas ao mesmo tempo (outra frente no mesmo Dell)
// não falam com o navegador nem com o servidor uma da outra.
let PORTA_CDP = 0;
let nav = null, ws = null, perfil = null, nId = 0;
const pendentes = new Map();
const dialogos = [];
const cdp = (method, params = {}) => new Promise((ok, falha) => {
  const id = ++nId;
  const relogio = setTimeout(() => { pendentes.delete(id); falha(new Error(method + " sem resposta em 20 s")); }, 20000);
  pendentes.set(id, { ok, falha, relogio }); ws.send(JSON.stringify({ id, method, params }));
});
async function abrirNavegador() {
  perfil = mkdtempSync(join(tmpdir(), "palco-edge-"));
  PORTA_CDP = 0;
  nav = spawn(navegador, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--no-default-browser-check",
    `--remote-debugging-port=0`, `--user-data-dir=${perfil}`, "about:blank"], { stdio: "ignore" });
  let alvo = null;
  for (let i = 0; i < 50 && !alvo; i++) {
    await espera(200);
    try {
      if (!PORTA_CDP) PORTA_CDP = Number(readFileSync(join(perfil, "DevToolsActivePort"), "utf8").split("\n")[0]) || 0;
      if (PORTA_CDP) alvo = (await (await fetch(`http://127.0.0.1:${PORTA_CDP}/json/list`)).json()).find((t) => t.type === "page");
    } catch { /* ainda abrindo */ }
  }
  if (!alvo) throw new Error("o navegador não abriu a porta de depuração");
  ws = new WebSocket(alvo.webSocketDebuggerUrl);
  await new Promise((ok, falha) => { ws.onopen = ok; ws.onerror = falha; });
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    // Uma janela do navegador (alert/confirm) trava a página: registra e fecha, para a cena falhar em vez de travar.
    if (d.method === "Page.javascriptDialogOpening") { dialogos.push(d.params.message); ws.send(JSON.stringify({ id: ++nId, method: "Page.handleJavaScriptDialog", params: { accept: false } })); return; }
    if (d.id && pendentes.has(d.id)) { const p = pendentes.get(d.id); pendentes.delete(d.id); clearTimeout(p.relogio); d.error ? p.falha(new Error(d.error.message)) : p.ok(d.result); }
  };
  await cdp("Page.enable"); await cdp("Runtime.enable");
  await cdp("Page.addScriptToEvaluateOnNewDocument", { source: "window.__erros=[];addEventListener('error',e=>window.__erros.push(e.message));addEventListener('unhandledrejection',e=>window.__erros.push(String(e.reason)))" });
}
async function fecharNavegador() {
  for (const [, x] of pendentes) clearTimeout(x.relogio);
  pendentes.clear();
  try { ws.close(); } catch { /* já fechado */ }
  try { nav.kill(); } catch { /* já saiu */ }
  await espera(800);
  try { rmSync(perfil, { recursive: true, force: true }); } catch { /* o Edge às vezes segura o perfil por um instante */ }
}
await abrirNavegador();

const p = {
  async ir(url, { largura, altura, celular }) {
    await cdp("Emulation.setDeviceMetricsOverride", { width: largura, height: altura, deviceScaleFactor: celular ? 2 : 1, mobile: !!celular });
    await cdp("Emulation.setTouchEmulationEnabled", celular ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
    await cdp("Emulation.setFocusEmulationEnabled", { enabled: true }); // sem janela, a página não recebe foco sozinha
    await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: "dark" }, { name: "prefers-reduced-motion", value: "reduce" }] });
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
  async foto(nome) {
    await espera(250);
    const r = await cdp("Page.captureScreenshot", { format: "png" });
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
const CENAS = [
  ["01-lancar-abre", async () => { await abrirFolha("lanc"); }],
  ["02-lancar-digitando-petro", async () => { await abrirFolha("lanc"); await focar("#ftk"); await p.escrever("petro"); conferir((await texto(".kw-ac:not([hidden]) .kw-op .tk")).startsWith("PETR4"), "digitar 'petro' sugere PETR4 primeiro"); }],
  ["03-lancar-escolheu-petr4", async () => { await abrirFolha("lanc"); await focar("#ftk"); await p.escrever("petro"); await p.tecla("Enter");
    // a cotação chega pela rede do palco: espera até 3 s
    await p.js("for(let i=0;i<30&&document.getElementById('fp')?.value!=='38,55';i++)await new Promise(r=>setTimeout(r,100))");
    conferir(await valor("#ftk") === "PETR4", "Enter escolhe PETR4"); conferir(await valor("#fp") === "38,55", "preço vem da cotação (38,55)"); await espera(300);
    conferir(await p.js("return document.activeElement?.id") === "fq", "o cursor pula para a quantidade"); }],
  ["04-lancar-frase", async () => { await abrirFolha("lanc"); await focar("#nl"); await p.escrever("comprei 100 itub4 a 30,10 ontem"); await espera(400);
    conferir(await valor("#ftk") === "ITUB4" && await valor("#fq") === "100" && await valor("#fp") === "30,10", "frase preenche ativo, quantidade e preço"); }],
  ["05-lancar-nota-colada", async () => { await abrirFolha("lanc"); await focar("#nl");
    // colar = o texto inteiro de uma vez (insertText com quebras de linha simula Enter tecla a tecla)
    await p.js(`const n=document.getElementById('nl');n.value=${JSON.stringify(NOTA)};n.dispatchEvent(new Event('input',{bubbles:true}));`); await espera(600);
    const foco = await p.js("const a=document.activeElement;return a?(a.id||a.tagName+'.'+a.className):''");
    conferir(foco === "nl", "colar a nota não tira o foco do campo (" + foco + ")");
    const t = await p.js("return document.getElementById('kw-lote')?.textContent||''");
    conferir(t.includes("3 operações") && t.includes("PETR4") && t.includes("ITUB4") && t.includes("WEGE3"), "nota colada vira 3 operações com os códigos certos"); }],
  ["23-nota-lancada-desfazer", async () => { await abrirFolha("lanc"); await focar("#nl");
    await p.js(`const n=document.getElementById('nl');n.value=${JSON.stringify(NOTA)};n.dispatchEvent(new Event('input',{bubbles:true}));`); await espera(600);
    await p.js("document.querySelector('[data-kw-lancar-lote]').click()"); await espera(2000);
    const t = await p.js("return document.getElementById('toast')?.textContent||''");
    conferir(t.includes("operações lançadas") && t.includes("Desfazer"), "lançar a nota oferece Desfazer (" + t + ")");
    const antes = await p.js("const r=await KoiwardApi.api('GET','/api/lancamentos');return r.lancamentos.length");
    await p.js("document.getElementById('undo').click()"); await espera(2000);
    const depois = await p.js("const r=await KoiwardApi.api('GET','/api/lancamentos');return r.lancamentos.length");
    conferir(antes - depois === 3, "Desfazer tira as 3 operações da nota (" + antes + " → " + depois + ")"); }],
  ["24-lancar-esta-venda", async () => { await p.js("location.hash='ativo-petr4'"); await espera(2500);
    const tem = await p.js("return !!document.querySelector('#tw-sim [data-open=lanc]')");
    conferir(tem, "o simulador de venda oferece Lançar esta venda");
    await p.js("document.querySelector('#tw-sim [data-open=lanc]').click()"); await espera(1200);
    const v = await p.js("return JSON.stringify([document.getElementById('ftk')?.value,document.getElementById('fq')?.value,document.querySelector('[data-tp=v]')?.getAttribute('aria-pressed')])");
    conferir(v.includes('"PETR4","100"') && v.includes('"true"'), "a folha de lançar abre com a venda simulada (" + v + ")"); }],
  ["06-lancar-venda-maior", async () => { await abrirFolha("lanc"); await focar("#ftk"); await p.escrever("WEGE3"); await p.tecla("Enter");
    await p.js(`document.querySelector('[data-tp="v"]').click()`); await focar("#fq"); await p.escrever("80"); await focar("#fp"); await p.escrever("50");
    await p.js(`document.querySelector('#shp [data-saved]').click()`); await espera(900);
    const t = await p.js("return document.querySelector('.kw-erro')?.textContent||''");
    conferir(t.includes("Vender as 50"), "venda maior que a posição oferece vender as 50"); conferir(await valor("#fq") === "80", "a folha fica aberta com o que foi digitado"); }],
  ["07-lancou-com-desfazer", async () => { await abrirFolha("lanc", "PETR4"); await espera(600); await focar("#fq"); await p.escrever("10"); await p.tecla("Enter"); await p.tecla("Enter"); await espera(1000);
    const t = await p.js("return document.getElementById('toast')?.textContent||''");
    const diag = await p.js("return JSON.stringify({foco:document.activeElement?.id,erro:document.querySelector('.kw-erro')?.textContent,botao:document.querySelector('#shp [data-saved]')?.textContent,aberta:document.getElementById('sh')?.classList.contains('open'),erros:window.__erros})");
    conferir(t.includes("Lançado: compra de 10 PETR4") && t.includes("Desfazer"), "lançou e oferece Desfazer " + (t.includes("Lançado") ? "" : diag)); }],
  ["08-ctrlk-itau", async () => { await abrirFolha("cmd"); await focar("#cq"); await p.escrever("itau"); await espera(500);
    conferir((await texto("#cr .tk")).startsWith("ITUB4"), "Ctrl+K com 'itau' traz ITUB4 primeiro"); }],
  ["09-alerta-apple", async () => { await abrirFolha("newalert"); await focar("#alt"); await p.escrever("apple"); conferir((await texto(".kw-ac:not([hidden]) .kw-op .tk")).startsWith("AAPL"), "alerta: 'apple' sugere AAPL"); }],
  ["10-carteira-busca-magalu", async () => { await p.js("location.hash='carteira'"); await espera(900); await focar("#tw-busca input"); await p.escrever("magalu"); await espera(400);
    conferir((await texto(".kw-ac:not([hidden]) .kw-op .tk")).startsWith("MGLU3"), "busca da Carteira: 'magalu' sugere MGLU3"); }],
  ["11-busca-vazia-carteira-primeiro", async () => { await abrirFolha("lanc"); await focar("#ftk"); await espera(400);
    conferir((await texto(".kw-ac:not([hidden]) .kw-sec")).includes("Na sua carteira"), "campo vazio mostra a carteira primeiro"); }],
  ["13-provento-folha", async () => { await p.js("location.hash='carteira'"); await espera(1500);
    const achou = await p.js("for(let i=0;i<40;i++){const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Lançar provento');if(b){b.scrollIntoView();b.click();return true}await new Promise(r=>setTimeout(r,200))}return false");
    conferir(achou, "a Carteira tem o botão Lançar provento"); await espera(500);
    conferir(await p.js("return document.getElementById('sht')?.textContent||''") === "Lançar provento", "o botão abre uma folha do app, sem janela do navegador");
    await p.escrever("hglg"); await espera(300); await p.tecla("Enter"); await espera(300);
    conferir(await p.js("return document.querySelector('[data-kwf-escolha=tipo] [aria-checked=true]')?.dataset.v") === "rendimento", "escolher um FII marca Rendimento sozinho");
    conferir(/^\d{4}-\d{2}-\d{2}$/.test(await p.js("return document.querySelector('#shp input[type=date]')?.value||''")), "a data já vem com hoje"); }],
  ["14-meta-folha", async () => { await p.js("location.hash='carteira'"); await espera(1500);
    const achou = await p.js("for(let i=0;i<40;i++){const b=[...document.querySelectorAll('button')].find(x=>x.textContent.trim()==='Nova meta');if(b){b.scrollIntoView();b.click();return true}await new Promise(r=>setTimeout(r,200))}return false");
    conferir(achou, "a Carteira tem o botão Nova meta"); await espera(500);
    conferir(await p.js("return document.getElementById('sht')?.textContent||''") === "Nova meta", "Nova meta abre uma folha do app");
    await p.escrever("Viagem"); await p.tecla("Enter"); await p.escrever("20.000"); await p.tecla("Enter"); await p.tecla("Enter"); await p.escrever("500"); await p.tecla("Enter"); await p.tecla("Enter"); await espera(1200);
    const t = await p.js("return document.getElementById('toast')?.textContent||''");
    conferir(t.includes("Meta criada"), "Enter vai de campo em campo e cria a meta (" + t + ")"); }],
  ["15-venda-simulada", async () => { await abrirFolha("lanc", "WEGE3"); await espera(700);
    await p.js(`document.querySelector('[data-tp="v"]').click()`); await focar("#fq"); await p.escrever("20"); await espera(1800);
    const t = await p.js("return document.getElementById('prev-ir')?.textContent||''");
    conferir(t.includes("Sobra para você"), "a prévia da venda vem do motor (" + t.slice(0, 60) + ")");
    conferir(!(await p.js("return document.getElementById('prev')?.textContent||''")).includes("14.300"), "a prévia não usa as vendas de exemplo"); }],
  ["16-alerta-honesto", async () => { await abrirFolha("newalert", "PETR4"); await espera(600);
    conferir(await p.js("return [...document.querySelectorAll('#alk .chip')].filter(c=>c.offsetParent).map(c=>c.dataset.alk).join(',')") === "abaixo,acima,var,pm", "só os tipos de alerta que o motor guarda, todos à vista");
    conferir(await p.js("return !document.getElementById('alu').closest('.sw').offsetParent && !document.getElementById('alm').offsetParent"), "Urgente e Motivo não aparecem");
    conferir((await p.js("return document.getElementById('alp')?.textContent||''")).includes("confere a cada 15 minutos"), "a prévia diz o que o alerta faz de verdade"); }],
  ["17-primeiro-uso", async () => { await espera(800);
    const t0 = await p.js("return document.getElementById('main')?.textContent||document.body.textContent");
    conferir(t0.includes("Colar a chave") && !t0.includes("Alpaca"), "primeiro uso: chave da brapi de verdade, sem fonte de exemplo");
    const prox = () => p.js("document.querySelector('.obnav .btn.pri').click();await new Promise(r=>setTimeout(r,400))");
    await prox(); await focar("#obq"); await p.escrever("petro"); await espera(400);
    await p.js("document.querySelector('[data-pick=PETR4]').click()"); await prox();
    await p.js("document.querySelector('[data-have=PETR4]').click();await new Promise(r=>setTimeout(r,300))");
    conferir(await valor("[data-hp=PETR4]") === "", "o preço médio começa vazio (não usa o de hoje)");
    await focar("[data-hq=PETR4]"); await p.escrever("100"); await focar("[data-hp=PETR4]"); await p.escrever("30,00");
    await p.js("const d=document.getElementById('obdesde');d.value='2025-03';d.dispatchEvent(new Event('input',{bubbles:true}))"); await prox();
    conferir((await p.js("return document.body.textContent")).includes("PETR4 ficar abaixo de R$ 27,00"), "o alerta sugerido é um preço que o motor guarda");
    await prox(); await p.js("document.querySelector('[data-obdone]').click()"); await espera(2500);
    const toastT = await p.js("return document.getElementById('toast')?.textContent||''");
    conferir(toastT.includes("1 posição lançada") && toastT.includes("1 alerta ligado"), "concluir lança a posição e liga o alerta (" + toastT + ")");
    const l = await p.js("const r=await KoiwardApi.api('GET','/api/lancamentos');return JSON.stringify(r.lancamentos.map(x=>[x.ativo,x.data,x.preco]))");
    conferir(l.includes('["PETR4","2025-03-01",30]'), "a posição entra com o mês e o preço médio que a pessoa disse (" + l + ")"); }, { vazio: true }],
  ["18-zona-de-compra", async () => { await p.js("location.hash='ativo-petr4'"); await espera(1800);
    await focar("#zate"); await p.escrever("40,00"); await p.js("document.querySelector('[data-zona]').click()"); await espera(500);
    conferir((await p.js("return document.querySelector('.kw-dica.erro')?.textContent||''")).includes("já está abaixo"), "faixa acima do preço de agora é recusada com o motivo");
    await focar("#zate"); await p.escrever("35,00"); await focar("#zde"); await p.escrever("33,00");
    await p.js("document.querySelector('[data-zona]').click()"); await espera(1500);
    conferir((await p.js("return document.getElementById('toast')?.textContent||''")).includes("Pronto: aviso quando PETR4 chegar a R$ 35,00"), "a zona vira um alerta de verdade, com Desfazer");
    const al = await p.js("const r=await KoiwardApi.api('GET','/api/alertas');return JSON.stringify(r.alertas.map(x=>[x.ativo,x.lado,x.limite]))");
    conferir(al.includes('["PETR4","abaixo",35]'), "o motor guarda o alerta da zona (" + al + ")"); }],
  ["19-desdobramento", async () => { await p.js("location.hash='ativo-petr4'"); await espera(1800);
    await p.js("document.querySelector('[data-open=desd]').click()"); await espera(600);
    conferir((await p.js("return document.getElementById('sht')?.textContent||''")).startsWith("Desdobramento ou grupamento de PETR4"), "o botão abre a folha de verdade");
    await p.js("document.querySelector('#shp .btn.pri').click()"); await espera(400);
    conferir((await p.js("return document.querySelector('#shp .kw-dica.erro')?.textContent||''")).includes("data ex"), "sem a data ex, a folha pede a data (não supõe hoje)");
    await p.js("const d=document.querySelector('#shp input[type=date]');d.value='2026-06-01';d.dispatchEvent(new Event('input',{bubbles:true}))");
    await p.js("document.querySelector('#shp .btn.pri').click()"); await espera(1800);
    conferir((await p.js("return document.getElementById('toast')?.textContent||''")).includes("Agora você tem 200"), "100 PETR4 com desdobramento de 1 para 2 viram 200, com Desfazer");
    const l = await p.js("const r=await KoiwardApi.api('GET','/api/lancamentos?ativo=PETR4');return JSON.stringify(r.lancamentos.map(x=>[x.quantidade,x.preco]))");
    conferir(l === "[[200,16.05]]", "o lançamento passa a 200 a R$ 16,05, mesmo custo (" + l + ")"); }],
  ["20-peso-alvo", async () => { await p.js("location.hash='carteira'"); await espera(1800);
    await p.js("document.querySelector('[data-open=alvos]').click()"); await espera(600);
    conferir(await p.js("return !!document.querySelector('#shp [data-tola=PETR4]:not([data-so-exemplo] *)')"), "a folha de alvos lista as posições de verdade, por ativo");
    await focar("[data-tola=PETR4]"); await p.escrever("5"); await focar("[data-tolb=PETR4]"); await p.escrever("1");
    conferir((await p.js("return document.querySelector('[data-tolx=PETR4]')?.textContent||''")).startsWith("Faixa de 4% a 6%"), "a faixa aparece enquanto digita");
    await p.js("document.querySelector('[data-alvsave]').click()"); await espera(1500);
    conferir((await p.js("return document.getElementById('toast')?.textContent||''")).includes("Alvos guardados na sua conta, com 1 ativo por faixa"), "os alvos vão para a conta, com Desfazer");
    const al = await p.js("const r=await KoiwardApi.api('GET','/api/alvos');return JSON.stringify(r.ativos)");
    conferir(al === '{"PETR4":{"alvo":5,"tol":1}}', "o motor guarda o alvo do ativo (" + al + ")");
    await p.js("location.hash='inicio'"); await espera(1200);
    conferir((await p.js("return document.body.textContent")).includes("PETR4 acima da sua faixa"), "quem sai da faixa aparece em Precisa de você");
    await p.js("location.hash='ativo-petr4'"); await espera(1500);
    conferir((await p.js("return document.body.textContent")).includes("acima da faixa"), "a página do ativo mostra o peso contra o alvo"); }],
  ["21-extrato-compartilhado", async () => {
    // O "Compartilhar" do celular manda o .xlsx por POST para /compartilhar; o sw.js guarda e abre a prévia.
    const b64 = readFileSync(new URL("./fixtures/extrato-b3.xlsx", import.meta.url)).toString("base64");
    const via = await p.js(`const pronto=await Promise.race([navigator.serviceWorker.ready.then(()=>1),new Promise(r=>setTimeout(()=>r(0),8000))]);if(!pronto)return 'sw não instalou';for(let i=0;i<30&&!navigator.serviceWorker.controller;i++)await new Promise(r=>setTimeout(r,200));
      if(!navigator.serviceWorker.controller)return 'sem sw';const b=Uint8Array.from(atob('${b64}'),c=>c.charCodeAt(0));const fd=new FormData();
      fd.append('extrato',new File([b],'Negociacao-2026.xlsx'));const r=await fetch('/compartilhar',{method:'POST',body:fd});return r.url`);
    conferir(String(via).includes("compartilhado=1"), "o service worker recebe o arquivo e manda para a prévia (" + via + ")");
    await p.js("location.href='/?compartilhado=1#carteira'"); await espera(3500);
    const sht = await p.js("return document.getElementById('sht')?.textContent||''");
    conferir(sht === "Importar 3 operações?", "o extrato compartilhado abre a prévia, sem importar sozinho (" + sht + ")");
    const prev = await p.js("return document.getElementById('shp')?.textContent||''");
    conferir(prev.includes("Compra VALE3") && prev.includes("Entram na carteira: VALE3."), "a prévia mostra as operações e quem entra na carteira (ITUB4 e WEGE3 já estavam)");
    conferir(!(await p.js("return location.search")), "o endereço fica limpo depois de abrir");
    await p.js("document.querySelector('[data-kwc=ok]').click()"); await espera(2500);
    conferir((await p.js("return document.getElementById('toast')?.textContent||''")).includes("3 operações importadas"), "importar dá o aviso com Desfazer");
    await p.js("document.getElementById('undo').click()"); await espera(2500);
    conferir((await p.js("return document.getElementById('toast')?.textContent||''")).includes("Importação desfeita: 3 operações saíram"), "Desfazer tira a importação inteira");
    const n = await p.js("const r=await KoiwardApi.api('GET','/api/lancamentos');return r.lancamentos.filter(x=>x.origem==='b3').length");
    conferir(n === 0, "nenhum lançamento da importação ficou (" + n + ")"); }, { comSW: true }],
  ["22-desdobramento-alertas", async () => {
    await p.js("await KoiwardApi.api('POST','/api/alertas',{ativo:'PETR4',lado:'abaixo',limite:28});location.hash='inicio'"); await espera(600);
    await p.js("location.hash='ativo-petr4'"); await espera(1800);
    await p.js("document.querySelector('[data-open=desd]').click()"); await espera(600);
    await p.js("const d=document.querySelector('#shp input[type=date]');d.value='2026-06-01';d.dispatchEvent(new Event('input',{bubbles:true}))");
    await p.js("document.querySelector('#shp .btn.pri').click()"); await espera(2500);
    conferir((await p.js("return document.getElementById('sht')?.textContent||''")) === "Ajustar os alertas de PETR4?", "depois do desdobramento, a folha pergunta pelos alertas");
    conferir((await p.js("return document.getElementById('shp')?.textContent||''")).includes("R$ 28,00 → R$ 14,00"), "cada alerta mostra o valor de antes e o novo");
    await p.js("document.querySelector('[data-kwc=ok]').click()"); await espera(2500);
    conferir((await p.js("return document.getElementById('toast')?.textContent||''")).includes("Alertas ajustados"), "ajustar dá o aviso com Desfazer");
    const lim = () => p.js("const r=await KoiwardApi.api('GET','/api/alertas');return r.alertas.filter(x=>x.ativo==='PETR4').map(x=>x.limite).join(',')");
    conferir((await lim()) === "14", "o motor guarda o alerta em R$ 14,00");
    await p.js("document.getElementById('undo').click()"); await espera(2500);
    conferir((await lim()) === "28", "Desfazer volta o alerta para R$ 28,00");
    const l = await p.js("const r=await KoiwardApi.api('GET','/api/lancamentos?ativo=PETR4');return JSON.stringify(r.lancamentos.map(x=>x.quantidade))");
    conferir(l === "[100]", "e o desdobramento também (" + l + ")"); }],
  ["25-guardiao-colar", async () => { await p.js("location.hash='dados'"); await espera(2500);
    await p.js("const c=document.getElementById('tw-guardiao-cod');c.focus();c.value='Criei um convite para você acompanhar a minha carteira no Koiward, só lendo. Use o código kg-ab23-cd34-ef56 até amanhã.';c.dispatchEvent(new Event('paste',{bubbles:true}))"); await espera(300);
    conferir((await valor("#tw-guardiao-cod")) === "KG-AB23-CD34-EF56", "colar a mensagem inteira do convite deixa só o código");
    await p.js("const c=document.getElementById('tw-guardiao-cod');c.value='abc';document.querySelector('#tw-guardiao-cod').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))"); await espera(400);
    conferir((await p.js("return document.querySelector('.kw-dica.erro')?.textContent||''")).includes("formato KG-"), "código errado mostra o erro no próprio campo"); }],
  ["26-estresse-sinal", async () => { await p.js("location.hash='carteira'"); await espera(2500);
    const id = await p.js("const i=document.querySelector('#tw-estresse input');i.value='30';i.dispatchEvent(new Event('input',{bubbles:true}));return i.id");
    await p.js("document.querySelector('#tw-estresse .btn.q[aria-label^=\"Trocar\"]').click()"); await espera(300);
    conferir((await valor("#" + id)) === "-30", "o botão ± troca 30 por −30 sem procurar o sinal no teclado"); }],
  ["27-completar-na-linha", async () => { await abrirFolha("lanc"); await focar("#nl");
    await p.js(`const n=document.getElementById('nl');n.value="comprei 100 PETR4\\ncomprei 50 VALE3 a 61,40";n.dispatchEvent(new Event('input',{bubbles:true}));`); await espera(600);
    conferir(await p.js("return !!document.querySelector('[data-kw-p=\"0\"]') && document.querySelector('[data-kw-lancar-lote]').disabled"), "a linha sem preço ganha o campo de preço, e Lançar espera");
    await p.js("const i=document.querySelector('[data-kw-p=\"0\"]');i.focus();i.value='38,20';i.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))"); await espera(300);
    const b = await p.js("const b=document.querySelector('[data-kw-lancar-lote]');return (b.disabled?'travado ':'')+b.textContent+(document.activeElement===b?' (foco)':'')");
    conferir(b === "Lançar as 2 (foco)", "com o preço na linha, Lançar libera e recebe o foco (" + b + ")");
    conferir((await p.js("return document.getElementById('kw-lote').textContent")).includes("100 × R$ 38,20"), "a linha mostra o preço digitado"); }],
  ["28-notas-compartilhadas", async () => {
    // Várias notas em PDF pelo Compartilhar: o sw.js guarda, o app abre a folha de lançar e lê todas juntas.
    const b64 = (f) => readFileSync(new URL("./fixtures/" + f, import.meta.url)).toString("base64");
    const via = await p.js(`const pronto=await Promise.race([navigator.serviceWorker.ready.then(()=>1),new Promise(r=>setTimeout(()=>r(0),8000))]);if(!pronto)return 'sw não instalou';for(let i=0;i<30&&!navigator.serviceWorker.controller;i++)await new Promise(r=>setTimeout(r,200));
      if(!navigator.serviceWorker.controller)return 'sem sw';const arq=(b,n)=>new File([Uint8Array.from(atob(b),c=>c.charCodeAt(0))],n,{type:'application/pdf'});const fd=new FormData();
      fd.append('nota',arq('${b64("nota-a.pdf")}','nota-03-12.pdf'));fd.append('nota',arq('${b64("nota-b.pdf")}','nota-05-12.pdf'));fd.append('nota',arq('${b64("nota-a.pdf")}','nota-03-12 (1).pdf'));
      const r=await fetch('/compartilhar',{method:'POST',body:fd});return r.url`);
    conferir(String(via).includes("compartilhado=1"), "o service worker recebe as notas (" + via + ")");
    await p.js("location.href='/?compartilhado=1#carteira'");
    let lote = "";
    for (let i = 0; i < 30 && !lote.includes("operações"); i++) { await espera(500); lote = await p.js("return document.getElementById('kw-lote')?.textContent||''"); }
    conferir(lote.includes("2 notas") && lote.includes("PETR4") && lote.includes("HGLG11"), "as notas compartilhadas abrem já lidas na folha de lançar (" + lote.slice(0, 80) + ")");
    const msg = await p.js("return document.querySelector('.kw-pdf [role=status]')?.textContent||''");
    conferir(msg.includes("repetida"), "a nota mandada duas vezes entra uma vez só (" + msg + ")");
    conferir(!(await p.js("return location.search")), "o endereço fica limpo depois de abrir"); }, { comSW: true }],
  ["29-darf-vencido", async () => {
    // Uma venda de 70 mil em setembro deixa um DARF vencido em 30/10: multa e juros se pagar hoje, e o Copiar dados leva o total.
    const ids = await p.js("const a=await KoiwardApi.api('POST','/api/lancamentos',{ativo:'VALE3',tipo:'compra',quantidade:1000,preco:60,data:'2026-08-03',moeda:'BRL'});const b=await KoiwardApi.api('POST','/api/lancamentos',{ativo:'VALE3',tipo:'venda',quantidade:1000,preco:70,data:'2026-09-15',moeda:'BRL'});return JSON.stringify([a.id,b.id])");
    await p.js("KoiwardApi.recarregar&&KoiwardApi.recarregar();location.hash='carteira'"); await espera(3500);
    const ir = await p.js("return document.getElementById('tw-ir')?.textContent||''");
    conferir(/Se pagar hoje: multa de R\$ [\d.,]+ \([\d,]+%, \d+ dias\) e juros de R\$ [\d.,]+ \([\d,]+%, Selic/.test(ir) && ir.includes("Total: R$"), "o DARF vencido mostra multa, juros e total se pagar hoje");
    await p.js("window.__copiado='';navigator.clipboard.writeText=async(t)=>{window.__copiado=t};[...document.querySelectorAll('#tw-ir button')].find(b=>b.textContent==='Copiar dados').click()"); await espera(300);
    conferir((await p.js("return window.__copiado")).includes("Valor total: R$"), "Copiar dados leva multa, juros e total para o Sicalc");
    await p.js(`for (const id of ${ids}.reverse()) await KoiwardApi.api('DELETE','/api/lancamentos/'+id)`); }],
  ["30-guardiao-link", async () => {
    await p.js("location.href='/?guardiao=KG-AB23-CD34-EF56#carteira'");
    let v = null;
    for (let i = 0; i < 20 && !v; i++) { await espera(400); v = await valor("#tw-guardiao-cod"); }
    conferir(v === "KG-AB23-CD34-EF56", "o link do convite abre o Modo guardião com o código no campo (" + v + ")");
    conferir((await p.js("return location.search+'|'+location.hash")) === "|#dados", "o endereço fica sem o código");
    conferir((await p.js("return document.activeElement?.id")) === "tw-guardiao-meu", "o foco vai para o nome, e a pessoa só confere e aceita"); }],
  ["31-filtro-atalho", async () => { await p.js("location.hash='listas'"); await espera(2500);
    const b = await p.js("const b=[...document.querySelectorAll('#tw-filtro button')].find(x=>x.textContent==='ROE de 15% ou mais');if(!b)return 'sem botão';b.click();return 'ok'"); await espera(400);
    conferir(b === "ok" && (await valor("#tw-filtro-roe")) === "15" && (await p.js("return document.getElementById('tw-filtro-lucro').checked")), "o atalho preenche ROE 15 e só com lucro");
    await p.js("[...document.querySelectorAll('#tw-filtro button')].find(x=>x.textContent==='Limpar filtros')?.click()"); }],
  ["32-comparar-setor", async () => { await p.js("location.hash='ativo-petr4'"); await espera(3500);
    const chips = await p.js("const g=document.querySelector('#tw-comparar [aria-label=\"Comparar com empresas do mesmo setor\"]');return g?[...g.querySelectorAll('button')].map(b=>b.textContent).join(','):''");
    conferir(chips.split(",").filter(Boolean).length >= 1, "o comparador oferece empresas do mesmo setor (" + chips + ")");
    if (chips) { const c = chips.split(",")[0];
      await p.js("[...document.querySelectorAll('#tw-comparar button')].find(b=>b.textContent===" + JSON.stringify(c) + ").click()"); await espera(800);
      conferir((await p.js("return [...document.querySelectorAll('#tw-comparar .chip')].map(x=>x.textContent).join(',')")).includes(c), "um toque põe a empresa na comparação");
      await p.js("document.querySelector('#tw-comparar [data-ctira]')?.click()"); } }],
  ["33-calendario-acao", async () => {
    const ids = await p.js("const a=await KoiwardApi.api('POST','/api/lancamentos',{ativo:'VALE3',tipo:'compra',quantidade:1000,preco:60,data:'2026-08-03',moeda:'BRL'});const b=await KoiwardApi.api('POST','/api/lancamentos',{ativo:'VALE3',tipo:'venda',quantidade:1000,preco:70,data:'2026-09-15',moeda:'BRL'});return JSON.stringify([a.id,b.id])");
    await p.js("KoiwardApi.recarregar&&KoiwardApi.recarregar();location.hash='carteira'"); await espera(4000);
    const tem = await p.js("const b=[...document.querySelectorAll('#tw-cal button')].find(x=>x.textContent==='Ver o DARF');if(!b)return false;b.click();return true"); await espera(500);
    conferir(tem, "a data do DARF no calendário tem o botão Ver o DARF");
    conferir((await p.js("return document.activeElement?.closest('#tw-ir')?'ir':document.activeElement?.tagName")) === "ir", "o botão leva ao quadro do imposto");
    await p.js(`for (const id of ${ids}.reverse()) await KoiwardApi.api('DELETE','/api/lancamentos/'+id)`); }],
  ["34-filtro-linha", async () => { await p.js("location.hash='listas'"); await espera(2500);
    const marcados = await p.js("const bs=[...document.querySelectorAll('#tw-filtro li button[aria-pressed]:not([data-tg])')].slice(0,2);bs[0]?.click();await new Promise(r=>setTimeout(r,200));[...document.querySelectorAll('#tw-filtro li button[aria-pressed]:not([data-tg])')][1]?.click();await new Promise(r=>setTimeout(r,200));return [...document.querySelectorAll('#tw-filtro li button[aria-pressed=true]:not([data-tg])')].length");
    conferir(marcados === 2, "Comparar marca duas empresas na própria linha (" + marcados + ")");
    const ir = await p.js("const b=[...document.querySelectorAll('#tw-filtro button')].find(x=>x.textContent==='Comparar 2');if(!b)return 'sem botão';b.click();return 'ok'"); await espera(3000);
    conferir(ir === "ok" && (await p.js("return location.hash")).startsWith("#ativo-") && (await p.js("return document.querySelectorAll('#tw-comparar .chip').length")) === 2, "Comparar 2 abre a página da primeira já com a outra na comparação");
    await p.js("document.querySelector('#tw-comparar [data-ctira]')?.click()");
    await p.js("location.hash='listas'"); await espera(2500);
    const fav = await p.js("const b=document.querySelector('#tw-filtro li [data-tg]');if(!b)return 'sem botão';const t=b.dataset.tg;b.click();await new Promise(r=>setTimeout(r,400));const L=TW.LISTS().find(l=>l.id==='fav');const c=t.split(':')[1];const ok=L.itens.includes(c)&&document.activeElement?.dataset?.tg===t;if(L.itens.includes(c))L.itens.splice(L.itens.indexOf(c),1);TW.save();return ok?'ok':'não entrou'");
    conferir(fav === "ok", "+ Favoritas põe a empresa na lista com um toque (" + fav + ")"); }],
  ["12-atalhos", async () => { await p.js("document.activeElement&&document.activeElement.blur()"); await p.tecla("?"); await espera(400);
    conferir((await p.js("return document.getElementById('shp')?.textContent||''")).includes("Atalhos de teclado"), "? mostra os atalhos"); }, { soComputador: true }],
];

const TAMANHOS = [["pc", { largura: 1280, altura: 900 }], ["cel", { largura: 390, altura: 844, celular: true }]];
const so = args.find((a) => a.startsWith("--so="))?.slice(5);
for (const [nome, passos, op = {}] of CENAS) {
  if (so && !nome.includes(so)) continue;
  for (const [tam, medida] of TAMANHOS) {
    if (op.soComputador && tam === "cel") continue;
    for (let tentativa = 1; tentativa <= 2; tentativa++) {
      const palco = criarPalco();
      if (!op.vazio) await semear(palco);
      const srv = await servir(palco, 0, { comSW: !!op.comSW });
      const porta = srv.address().port;
      const antes = falhas;
      let travou = false;
      try {
        dialogos.length = 0;
        await p.ir(`http://127.0.0.1:${porta}/#inicio`, medida);
        if (testar) console.log(`# ${nome} (${tam})` + (tentativa > 1 ? " de novo, com o navegador aberto outra vez" : ""));
        await passos();
        conferir(!dialogos.length, "nenhuma janela do navegador apareceu" + (dialogos.length ? ": " + dialogos.join(" | ") : ""));
        await p.foto(`${nome}-${tam}`);
      } catch (e) {
        travou = /sem resposta/.test(e.message) && tentativa === 1;
        if (!travou) { console.log(`FALHOU: ${nome} (${tam}) quebrou: ${e.message}`); falhas++; }
      }
      srv.close();
      if (!travou) break;
      console.log(`# o navegador parou de responder em ${nome} (${tam}); abrindo de novo`);
      falhas = antes;
      await fecharNavegador(); await abrirNavegador();
    }
  }
}
await fecharNavegador();
console.log(testar ? (falhas ? `${falhas} falha(s)` : "tudo certo") : "fotos em " + saida);
process.exit(falhas ? 1 : 0);
