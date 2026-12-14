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

trocar(/<title>[^<]*<\/title>/.exec(html)?.[0] ?? "<title>", "<title>Koiward</title>");
// Nome do app: Paulo trocou Tickwell por Koiward (12/12). O protótipo ainda pode trazer o
// nome antigo; aqui ele vira o novo em tudo que aparece na tela. A chave interna onde o
// protótipo guarda as preferências no aparelho ("tickwell-completo", minúscula) fica igual.
const NOME = "Koiward";
html = html.replaceAll("Tickwell", NOME);
trocar("</head>", `<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" href="/icone.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/icone-192.png">
<meta name="theme-color" content="#111317">
<style>.proto{display:none!important}.nologin .app{grid-template-columns:minmax(0,1fr)!important}</style>
<script src="/config.js"></script>
</head>`);
// Dólar: o protótipo traz um valor fixo (const FX=5.42). No app, a ponte põe o dólar
// do Banco Central; para isso FX vira "let" e a porta ganha fx(valor).
const fx = /const FX=([0-9.]+),FX0=/.exec(html);
if (!fx) throw new Error("não achei o dólar fixo (const FX=...,FX0=) no protótipo");
html = html.replace(fx[0], `let FX=${fx[1]};const FX0=`);
// O script do protótipo fica dentro de um bloco { ... }, então as variáveis dele
// não são vistas de fora. Esta "porta" entrega à ponte só o que ela usa.
const fimDoBloco = html.lastIndexOf("}\n</script>");
if (fimDoBloco < 0) throw new Error("não achei o fim do bloco do script do protótipo");
html = html.slice(0, fimDoBloco) +
  "window.TW={ST,POS,A,render:()=>render(),toast:(t)=>toast(t),num:(s)=>num(s),$:(s)=>$(s),fx:(v)=>{if(v>0)FX=v}};\n" +
  html.slice(fimDoBloco);
// A ponte roda depois do script do protótipo (precisa das funções dele já criadas).
const fim = html.lastIndexOf("</body>");
if (fim < 0) throw new Error("não achei </body> no protótipo");
html = html.slice(0, fim) + '<script src="/dados.js"></script>\n' + html.slice(fim);

writeFileSync(new URL("app/index.html", raiz), html);
console.log(`app/index.html gerado (${html.length} caracteres)`);
