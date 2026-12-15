import { writeFileSync } from "node:fs";
import { deflateRawSync, crc32 } from "node:zlib";
// Zip mínimo (o que um .xlsx é), com arquivos comprimidos em deflate como o Excel faz.
function zip(arquivos) {
  const partes = [], indice = [];
  let pos = 0;
  for (const [nome, texto] of Object.entries(arquivos)) {
    const dados = Buffer.from(texto, "utf8"), comp = deflateRawSync(dados), n = Buffer.from(nome);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc32(dados), 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(dados.length, 22); local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc32(dados), 16); central.writeUInt32LE(comp.length, 20); central.writeUInt32LE(dados.length, 24);
    central.writeUInt16LE(n.length, 28); central.writeUInt32LE(pos, 42);
    partes.push(local, n, comp); indice.push(central, n);
    pos += 30 + n.length + comp.length;
  }
  const dir = Buffer.concat(indice), fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(Object.keys(arquivos).length, 8); fim.writeUInt16LE(Object.keys(arquivos).length, 10);
  fim.writeUInt32LE(dir.length, 12); fim.writeUInt32LE(pos, 16);
  const b = Buffer.concat([...partes, dir, fim]);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.length);
}

// Planilha no formato que os importadores de código aberto descrevem (aba "Negociação").
function extrato(linhas, { numerosComoTexto = false } = {}) {
  const textos = [];
  const s = (t) => { let i = textos.indexOf(t); if (i < 0) { textos.push(t); i = textos.length - 1; } return i; };
  // A data (coluna A) fica número mesmo quando os outros números vêm como texto.
  const cel = (ref, v) => typeof v === "number" && (!numerosComoTexto || ref.startsWith("A")) ? `<c r="${ref}"><v>${v}</v></c>`
    : `<c r="${ref}" t="s"><v>${s(typeof v === "number" ? v.toLocaleString("pt-BR", { minimumFractionDigits: 2 }) : v)}</v></c>`;
  const cab = ["Data do Negócio", "Tipo de Movimentação", "Mercado", "Prazo/Vencimento", "Instituição", "Código de Negociação", "Quantidade", "Preço", "Valor"];
  const todas = [cab, ...linhas];
  const sheet = `<?xml version="1.0"?><worksheet><sheetData>${todas.map((l, r) =>
    `<row r="${r + 1}">${l.map((v, c) => cel(String.fromCharCode(65 + c) + (r + 1), v)).join("")}</row>`).join("")}</sheetData></worksheet>`;
  const sst = `<?xml version="1.0"?><sst>${textos.map((t) => `<si><t>${t.replace(/&/g, "&amp;")}</t></si>`).join("")}</sst>`;
  return zip({
    "[Content_Types].xml": "<Types/>",
    "xl/workbook.xml": `<workbook><sheets><sheet name="Negociação" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
    "xl/worksheets/sheet1.xml": sheet,
    "xl/sharedStrings.xml": sst,
  });
}


// Extrato de exemplo para o palco (scripts/palco-fotos.mjs, cena 21). Gerado por scripts/fixtures/gerar-extrato.mjs.
const linhas = [
  ["03/11/2026", "Compra", "Mercado à Vista", "-", "XP INVESTIMENTOS CCTVM S/A", "VALE3", 50, 61.2, 3060],
  ["15/10/2026", "Compra", "Mercado à Vista", "-", "XP INVESTIMENTOS CCTVM S/A", "ITUB4", 200, 33.1, 6620],
  ["02/09/2026", "Compra", "Mercado à Vista", "-", "XP INVESTIMENTOS CCTVM S/A", "WEGE3", 40, 52.5, 2100],
];
writeFileSync(new URL("./extrato-b3.xlsx", import.meta.url), Buffer.from(extrato(linhas)));
