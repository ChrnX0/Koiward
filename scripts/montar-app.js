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
<script src="/aporte.js"></script>
<script src="/dolar.js"></script><script src="/estresse.js"></script>
</head>`);
// Dólar: o protótipo traz um valor fixo (const FX=5.42). No app, a ponte põe o dólar
// do Banco Central; para isso FX vira "let" e a porta ganha fx(valor).
const fx = /const FX=([0-9.]+),FX0=/.exec(html);
if (!fx) throw new Error("não achei o dólar fixo (const FX=...,FX0=) no protótipo");
html = html.replace(fx[0], `let FX=${fx[1]};const FX0=`);
// Números digitados: o protótipo lê sempre no jeito brasileiro (ponto = milhar), então
// "0.01" virava 1 e "1.00" virava 100. No celular o teclado numérico costuma ter só o
// ponto, e cripto se compra em frações. Aqui: com vírgula, jeito brasileiro; sem vírgula,
// o ponto é milhar só no formato 1.234 ou 1.234.567 (e nunca depois de um zero sozinho).
const numAntigo = "function num(s){return parseFloat(String(s).replace(/\\./g,'').replace(',','.'))}";
trocar(numAntigo, "function num(s){s=String(s).trim().replace(/\\s/g,'');if(s.includes(','))return parseFloat(s.replace(/\\./g,'').replace(',','.'));if(/^[1-9]\\d{0,2}(\\.\\d{3})+$/.test(s))return parseFloat(s.replace(/\\./g,''));return parseFloat(s)}");
// "Ao vivo" de mentira: o protótipo mexe sozinho, ao acaso, nos preços fora da B3
// (a cada poucos segundos). Com os dados da pessoa isso inventaria preço (o BTC de
// 14/12 apareceu a ~US$ 90 mil em vez de 46 mil). No modo real, nada se mexe sozinho.
trocar("setInterval(()=>{if(ST.state!=='normal'||document.hidden)return;const ts=Object.keys(A)",
  "setInterval(()=>{if(ST.state!=='normal'||document.hidden||ST.real)return;const ts=Object.keys(A)");
// O script do protótipo fica dentro de um bloco { ... }, então as variáveis dele
// não são vistas de fora. Esta "porta" entrega à ponte só o que ela usa.
const fimDoBloco = html.lastIndexOf("}\n</script>");
if (fimDoBloco < 0) throw new Error("não achei o fim do bloco do script do protótipo");
html = html.slice(0, fimDoBloco) +
  "window.TW={ST,POS,A,render:()=>render(),toast:(t)=>toast(t),num:(s)=>num(s),$:(s)=>$(s),fx:(v)=>{if(v>0)FX=v}," +
  // Para a parte social (app/social.js): o mesmo desenho (ícones, barras de classe, folha de baixo).
  "MASC,totais:()=>totals(),totals:()=>totals(),ic:(n,c)=>ic(n,c),esc:(s)=>esc(s),nf:(v,d)=>nf(v,d),CLS,clsBar:(c)=>clsBar(c),brTxt:(b)=>brTxt(b)," +
  "abrir:(h)=>{sheet('__kw');const P=$('#shp');P.innerHTML=h;const f=P.querySelector('input,textarea');f&&f.focus({preventScroll:true})},fechar:()=>closeSheet()};\n" +
  html.slice(fimDoBloco);
// A ponte roda depois do script do protótipo (precisa das funções dele já criadas).
const fim = html.lastIndexOf("</body>");
if (fim < 0) throw new Error("não achei </body> no protótipo");
html = html.slice(0, fim) + '<script src="/aparelho.js"></script>\n<script src="/xlsx.js"></script>\n<script src="/exportar.js"></script>\n<script src="/dados.js"></script>\n<script src="/social.js"></script>\n' + html.slice(fim);

writeFileSync(new URL("app/index.html", raiz), html);
console.log(`app/index.html gerado (${html.length} caracteres)`);
