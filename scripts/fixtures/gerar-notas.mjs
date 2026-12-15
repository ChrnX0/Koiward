// Duas notas de corretagem em PDF, mínimas e sem senha, para a cena do Compartilhar com várias notas.
// Texto simples em Helvetica, uma linha por operação, no padrão Sinacor que a leitura entende.
import { writeFileSync } from "node:fs";
function pdf(linhas) {
  const conteudo = "BT /F1 9 Tf 40 780 Td 12 TL " + linhas.map((l) => "(" + l.replace(/[()\\]/g, "\\$&") + ") '").join(" ") + " ET";
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Length " + Buffer.byteLength(conteudo, "latin1") + " >>\nstream\n" + conteudo + "\nendstream",
  ];
  let s = "%PDF-1.4\n";
  const pos = [];
  objs.forEach((o, i) => { pos.push(Buffer.byteLength(s, "latin1")); s += (i + 1) + " 0 obj\n" + o + "\nendobj\n"; });
  const xref = Buffer.byteLength(s, "latin1");
  s += "xref\n0 " + (objs.length + 1) + "\n0000000000 65535 f \n" + pos.map((p) => String(p).padStart(10, "0") + " 00000 n \n").join("");
  s += "trailer\n<< /Size " + (objs.length + 1) + " /Root 1 0 R >>\nstartxref\n" + xref + "\n%%EOF\n";
  return Buffer.from(s, "latin1");
}
const aqui = new URL("./", import.meta.url);
writeFileSync(new URL("nota-a.pdf", aqui), pdf(["NOTA DE NEGOCIACAO   Nr. nota 777001   Data pregao 03/12/2026", "1-BOVESPA C VISTA PETROBRAS PN N2 100 38,20 3.820,00 D", "Taxa de liquidacao 0,95"]));
writeFileSync(new URL("nota-b.pdf", aqui), pdf(["NOTA DE NEGOCIACAO   Nr. nota 777002   Data pregao 05/12/2026", "1-BOVESPA C VISTA FII CSHG LOG HGLG11 CI 10 158,30 1.583,00 D", "Taxa de liquidacao 0,39"]));
