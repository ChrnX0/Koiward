// Palco: o app de verdade (app/) com um login falso e o motor de verdade (Coordenador)
// rodando em memória neste computador. Serve para fotografar telas e testar fluxos no
// navegador sem tocar na conta de ninguém nem no motor publicado.
//
//   node scripts/palco.mjs [porta]     abre em http://127.0.0.1:8787
//
// O que é falso: o login (sempre "Paulo, palco"), as cotações (preços fixos abaixo) e a
// brapi da busca (respostas fixas). O resto (carteira, lançamentos, carteiras, alertas,
// IR) é o código do motor, com SQLite em memória. Precisa de Node 22.5+ (node:sqlite).
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { join, extname, normalize } from "node:path";

const RAIZ = new URL("../", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const APP = join(RAIZ, "app");
const { Coordenador } = await import(new URL("../src/worker/coordenador.js", import.meta.url));
const { criarSqlDeTeste } = await import(new URL("../test/apoio/sqlite-do.js", import.meta.url));

// Preços fixos do palco (não são cotação de ninguém; só para a tela ter números).
export const PRECOS = { PETR4: 38.55, PETR3: 41.2, ITUB4: 30.12, VALE3: 61.2, WEGE3: 52.3, BBAS3: 22.05, HGLG11: 158.4, MXRF11: 9.71, AAPL: 231.4, NVDA: 142.1, "BTC-USD": 61250, "ETH-USD": 2410, USDBRL: 5.42 };
const BRAPI_LISTA = { indexes: [], stocks: [
  { stock: "PETR4", name: "PETROBRAS PN", close: 38.55, sector: "Energy Minerals", type: "stock" },
  { stock: "PETR3", name: "PETROBRAS ON", close: 41.2, sector: "Energy Minerals", type: "stock" },
  { stock: "BOVA11", name: "ISHARES BOVA", close: 128.4, sector: "Miscellaneous", type: "fund" },
] };

export function criarPalco() {
  const env = {
    SEGREDO_COFRE: "p".repeat(40),
    // Selic do mês (% ao mês) como o Ipeadata mostrava em 15/12/2026; buscada "agora", então os meses passados estão fechados.
    __selic: () => ({ mensal: { "2026-08": 1.09, "2026-09": 1.08, "2026-10": 1.07, "2026-11": 0.97, "2026-12": 0.46 }, buscado: Date.now() }),
    __fetch: async (url) => {
      const u = new URL(String(url));
      if (u.hostname === "brapi.dev" && u.pathname.includes("/quote/list")) return { ok: true, status: 200, json: async () => BRAPI_LISTA };
      return { ok: false, status: 404, json: async () => ({}) };
    },
  };
  const co = new Coordenador({ storage: { sql: criarSqlDeTeste(), setAlarm: async () => {}, deleteAlarm: async () => {}, getAlarm: async () => null } }, env);
  async function chamar(metodo, caminho, corpo) {
    const r = await co.fetch(new Request("https://interno" + caminho, { method: metodo,
      headers: { "x-koiward-uid": "paulo", "content-type": "application/json" }, body: corpo == null ? undefined : JSON.stringify(corpo) }));
    return { status: r.status, corpo: await r.text() };
  }
  return { chamar };
}

/** Uma carteira de exemplo: o que a foto mostra. */
export async function semear({ chamar }) {
  const L = [
    ["PETR4", "compra", 100, 32.1, "2026-03-10", "BRL"], ["ITUB4", "compra", 200, 28.5, "2026-05-02", "BRL"],
    ["WEGE3", "compra", 50, 45, "2026-06-18", "BRL"], ["HGLG11", "compra", 20, 155, "2026-08-01", "BRL"],
    ["AAPL", "compra", 10, 180, "2026-02-03", "USD"], ["BTC", "compra", 0.05, 60000, "2026-09-09", "USD"],
  ];
  for (const [ativo, tipo, quantidade, preco, data, moeda] of L) await chamar("POST", "/api/lancamentos", { ativo, tipo, quantidade, preco, data, moeda });
  await chamar("POST", "/api/carteiras", { nome: "Aposentadoria", instituicao: "XP" });
  await chamar("POST", "/api/fontes", { catalogo: "brapi-cotacao", chave: "chave-do-palco" });
}

const TIPOS = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".pdf": "application/pdf", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".webmanifest": "application/manifest+json", ".css": "text/css" };
const FIREBASE_APP = "export function initializeApp(c){return {c}}";
const FIREBASE_AUTH = `const u={displayName:"Paulo (palco)",email:"palco@koiward.invalid",uid:"paulo"};
export function getAuth(){return {}}
export function onAuthStateChanged(i,cb){setTimeout(()=>cb(new URLSearchParams(location.search).has("semlogin")?null:u),30)}
export async function getIdToken(){return "palco"}
export async function signInWithPopup(){} export async function signOut(){}
export class GoogleAuthProvider{}`;

export function servir(palco, porta = 8787, { comSW = false } = {}) {
  const srv = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://palco");
      if (url.pathname.startsWith("/api/")) {
        const m = url.pathname.match(/^\/api\/cotacao\/([A-Z0-9.\-^=_]+)$/);
        if (m) {
          const preco = PRECOS[m[1]];
          res.writeHead(200, { "content-type": "application/json" });
          return res.end(JSON.stringify(preco ? { mostrar: { preco, estado: "confirmado" }, atribuicao: "Preços do palco (fixos)" } : { mostrar: null }));
        }
        let corpo = "";
        for await (const c of req) corpo += c;
        const r = await palco.chamar(req.method, url.pathname + url.search, corpo ? JSON.parse(corpo) : null);
        res.writeHead(r.status, { "content-type": "application/json" });
        return res.end(r.corpo);
      }
      if (url.pathname === "/__palco/firebase-app.js") { res.writeHead(200, { "content-type": TIPOS[".js"] }); return res.end(FIREBASE_APP); }
      if (url.pathname === "/__palco/firebase-auth.js") { res.writeHead(200, { "content-type": TIPOS[".js"] }); return res.end(FIREBASE_AUTH); }
      if (url.pathname === "/sw.js" && !comSW) { res.writeHead(404); return res.end(); } // sem cache no palco (a cena do Compartilhar liga)
      let arq = normalize(join(APP, url.pathname === "/" ? "index.html" : decodeURIComponent(url.pathname)));
      if (!arq.startsWith(APP) || !existsSync(arq) || statSync(arq).isDirectory()) { res.writeHead(404); return res.end("não achei"); }
      let dados = readFileSync(arq);
      if (arq.endsWith("index.html")) {
        let html = dados.toString("utf8");
        const v = "13.4.0";
        html = html.replace('<script src="/config.js"></script>', `<script type="importmap">${JSON.stringify({ imports: {
          [`https://www.gstatic.com/firebasejs/${v}/firebase-app.js`]: "/__palco/firebase-app.js",
          [`https://www.gstatic.com/firebasejs/${v}/firebase-auth.js`]: "/__palco/firebase-auth.js" } })}</script>
<script>window.KOIWARD_CONFIG={api:"",firebase:{apiKey:"palco",projectId:"palco",appId:"palco",authDomain:"palco"},firebaseVersao:"${v}",vapidPublica:""};try{localStorage.setItem("koiward-avisos-perguntado","1")}catch{}</script>`);
        dados = Buffer.from(html);
      }
      res.writeHead(200, { "content-type": TIPOS[extname(arq)] || "application/octet-stream", "cache-control": "no-store" });
      res.end(dados);
    } catch (e) { res.writeHead(500); res.end(String(e && e.stack || e)); }
  });
  return new Promise((ok) => srv.listen(porta, "127.0.0.1", () => ok(srv)));
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("palco.mjs")) {
  const palco = criarPalco();
  await semear(palco);
  const porta = +(process.argv[2] || 8787);
  await servir(palco, porta);
  console.log(`palco em http://127.0.0.1:${porta}`);
}
