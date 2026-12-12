// Gera app/index.html a partir do protótipo da thread de design (prototipo/completo.html).
// O desenho não é tocado: só entram o manifesto do app instalável, a configuração,
// a ponte com o motor (app/dados.js) e um estilo que esconde a barra de controles
// do protótipo. Rodar de novo sempre que o protótipo mudar:  node scripts/montar-app.js
import { readFileSync, writeFileSync } from "node:fs";

const raiz = new URL("../", import.meta.url);
let html = readFileSync(new URL("prototipo/completo.html", raiz), "utf8");

// Troca uma parte exata do HTML; se não achar, para (melhor falhar do que gerar errado).
function trocar(de, para) {
  if (!html.includes(de)) throw new Error(`não achei no protótipo: ${de.slice(0, 60)}`);
  html = html.replace(de, para);
}

trocar(/<title>[^<]*<\/title>/.exec(html)?.[0] ?? "<title>", "<title>Tickwell</title>");
trocar("</head>", `<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" href="/icone.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/icone-192.png">
<meta name="theme-color" content="#111317">
<style>.proto{display:none!important}</style>
<script src="/config.js"></script>
</head>`);
// A ponte roda depois do script do protótipo (precisa das funções dele já criadas).
const fim = html.lastIndexOf("</body>");
if (fim < 0) throw new Error("não achei </body> no protótipo");
html = html.slice(0, fim) + '<script src="/dados.js"></script>\n' + html.slice(fim);

writeFileSync(new URL("app/index.html", raiz), html);
console.log(`app/index.html gerado (${html.length} caracteres)`);
