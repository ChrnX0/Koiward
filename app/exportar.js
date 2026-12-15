// Exportar tudo: planilha .xlsx (uma aba por assunto) e CSVs num .zip.
// Feito no próprio aparelho, sem biblioteca de fora: o .xlsx é um zip com alguns
// arquivos XML. Os arquivos vão "guardados" (sem compressão), o que o Excel, o
// LibreOffice e o Google Planilhas aceitam.
(function (raiz) {
  "use strict";
  const codificar = (s) => new TextEncoder().encode(s);

  // CRC-32 (o zip exige a soma de conferência de cada arquivo).
  const TABELA = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  function crc32(bytes) { let c = 0xffffffff; for (const b of bytes) c = TABELA[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

  /** Zip simples: { "nome": texto ou bytes } -> Uint8Array. */
  function zip(arquivos) {
    const partes = [], indice = [];
    let pos = 0;
    for (const [nome, conteudo] of Object.entries(arquivos)) {
      const dados = typeof conteudo === "string" ? codificar(conteudo) : conteudo, n = codificar(nome), crc = crc32(dados);
      const local = new Uint8Array(30 + n.length), dl = new DataView(local.buffer);
      dl.setUint32(0, 0x04034b50, true); dl.setUint16(4, 20, true); dl.setUint16(6, 0x0800, true); // nomes em UTF-8
      dl.setUint32(14, crc, true); dl.setUint32(18, dados.length, true); dl.setUint32(22, dados.length, true); dl.setUint16(26, n.length, true);
      local.set(n, 30);
      const central = new Uint8Array(46 + n.length), dc = new DataView(central.buffer);
      dc.setUint32(0, 0x02014b50, true); dc.setUint16(4, 20, true); dc.setUint16(6, 20, true); dc.setUint16(8, 0x0800, true);
      dc.setUint32(16, crc, true); dc.setUint32(20, dados.length, true); dc.setUint32(24, dados.length, true);
      dc.setUint16(28, n.length, true); dc.setUint32(42, pos, true);
      central.set(n, 46);
      partes.push(local, dados); indice.push(central);
      pos += local.length + dados.length;
    }
    const tamIndice = indice.reduce((s, x) => s + x.length, 0);
    const fim = new Uint8Array(22), df = new DataView(fim.buffer);
    const total = Object.keys(arquivos).length;
    df.setUint32(0, 0x06054b50, true); df.setUint16(8, total, true); df.setUint16(10, total, true);
    df.setUint32(12, tamIndice, true); df.setUint32(16, pos, true);
    const saida = new Uint8Array(pos + tamIndice + 22);
    let o = 0;
    for (const p of [...partes, ...indice, fim]) { saida.set(p, o); o += p.length; }
    return saida;
  }

  const xml = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c])
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ""); // XML não aceita esses caracteres
  const letra = (i) => { let s = ""; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s; };

  /** Planilha: [{ nome, linhas: [[...]] }] -> bytes do .xlsx. Número vira número; o resto, texto. */
  function xlsx(abas) {
    const arq = {
      "[Content_Types].xml": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        abas.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("") +
        "</Types>",
      "_rels/.rels": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
      "xl/workbook.xml": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
        abas.map((a, i) => `<sheet name="${xml(a.nome.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("") + "</sheets></workbook>",
      "xl/_rels/workbook.xml.rels": '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        abas.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("") +
        "</Relationships>",
    };
    abas.forEach((a, i) => {
      const linhas = a.linhas.map((l, r) => `<row r="${r + 1}">` + l.map((v, c) => {
        const ref = letra(c) + (r + 1);
        if (v == null || v === "") return "";
        if (typeof v === "number" && Number.isFinite(v)) return `<c r="${ref}"><v>${v}</v></c>`;
        return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xml(v)}</t></is></c>`;
      }).join("") + "</row>").join("");
      arq[`xl/worksheets/sheet${i + 1}.xml`] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' + linhas + "</sheetData></worksheet>";
    });
    return zip(arq);
  }

  /**
   * CSV no jeito que o Excel em português abre direto: separador ";", vírgula
   * decimal e marca UTF-8 no começo (para os acentos saírem certos).
   */
  function csv(linhas) {
    const cel = (v) => {
      if (v == null) return "";
      if (typeof v === "number") return String(v).replace(".", ",");
      const s = String(v);
      // Texto que começa como fórmula (= + @, ou - seguido de letra) vira texto no Excel: não roda.
      const t = /^[=+@\t\r]|^-[^\d.,]/.test(s) ? "'" + s : s;
      return /[";\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
    };
    return "﻿" + linhas.map((l) => l.map(cel).join(";")).join("\r\n") + "\r\n";
  }

  const NOME_BEM = { conta: "Conta e poupança", imovel: "Imóvel", veiculo: "Veículo", previdencia: "Previdência", fgts: "FGTS", negocio: "Participação em empresa", outro: "Outro bem", divida: "Dívida" };
  /** As tabelas do Koiward a partir da resposta do motor (GET /api/exportar). */
  function tabelas(d) {
    const dia = (ms) => (ms ? new Date(ms).toISOString().slice(0, 10) : "");
    const nomeCart = Object.fromEntries((d.carteiras || []).map((c) => [c.id, c.nome]));
    return [
      { nome: "Lançamentos", arquivo: "lancamentos", linhas: [["Data", "Ativo", "Tipo", "Quantidade", "Preço", "Taxas", "Moeda", "Carteira", "Origem"],
        ...(d.lancamentos || []).map((l) => [l.data, l.ativo, l.tipo, l.quantidade, l.preco, l.taxas, l.moeda, nomeCart[l.carteira] ?? l.carteira, l.origem])] },
      { nome: "Posições", arquivo: "posicoes", linhas: [["Ativo", "Quantidade", "Preço médio", "Moeda"],
        ...(d.posicoes || []).map((p) => [p.ativo, p.quantidade, p.precoMedio, p.moeda])] },
      { nome: "Proventos", arquivo: "proventos", linhas: [["Data", "Ativo", "Tipo", "Valor", "Quantidade", "Moeda", "Carteira", "Origem"],
        ...(d.proventos || []).map((x) => [x.data, x.ativo, x.tipo, x.valor, x.quantidade, x.moeda, nomeCart[x.carteira] ?? x.carteira, x.origem])] },
      { nome: "Renda fixa", arquivo: "renda-fixa", linhas: [["Nome", "Tipo", "Instituição", "Indexador", "Taxa", "Aplicado", "Data", "Vencimento", "Isento de IR", "Carteira"],
        ...(d.rendaFixa || []).map((t) => [t.nome, t.tipo, t.emissor, t.indexador, t.taxa, t.aplicado, t.data, t.vencimento, t.isento ? "sim" : "não", nomeCart[t.carteira] ?? t.carteira])] },
      { nome: "Fora da bolsa", arquivo: "fora-da-bolsa", linhas: [["Nome", "Tipo", "Valor", "Valor em"],
        ...(d.bens || []).map((x) => [x.nome, NOME_BEM[x.tipo] || x.tipo, x.tipo === "divida" ? -x.valor : x.valor, x.data])] },
      { nome: "Carteiras", arquivo: "carteiras", linhas: [["Nome", "Corretora ou banco", "Lançamentos", "Proventos"],
        ...(d.carteiras || []).map((c) => [c.nome, c.instituicao, c.lancamentos, c.proventos])] },
      { nome: "Histórico", arquivo: "historico", linhas: [["Data", "Valor da carteira", "Custo"],
        ...(d.historico || []).map((h) => [h.data, h.valor, h.investido])] },
      { nome: "Alertas", arquivo: "alertas", linhas: [["Ativo", "Avisa quando o preço", "Limite", "Armado"],
        ...(d.alertas || []).map((a) => [a.ativo, a.lado === "acima" ? "passar de" : a.lado === "abaixo" ? "cair abaixo de" : a.lado, a.limite, a.armado ? "sim" : "não"])] },
      { nome: "Listas", arquivo: "listas", linhas: [["Lista", "Ativo"],
        ...(d.listas || []).flatMap((l) => ((l.itens || []).length ? l.itens : [""]).map((t) => [l.nome, t]))] },
      { nome: "Taxas anuais", arquivo: "taxas-anuais", linhas: [["Ativo", "% ao ano"], ...(d.taxasAnuais || []).map((c) => [c.ativo, c.pct])] },
      { nome: "Razões", arquivo: "razoes", linhas: [["Anotada em", "Ativo", "Razão", "Operação", "Data da operação", "Quem anotou", "Situação", "Revista em"],
        ...(d.notas || []).map((n) => [n.anotadaEm || "", n.ativo, n.texto, n.tipo || "", n.data || "", n.origem === "app" ? "você" : n.origem || "",
          n.estado === "mudou" ? "mudou" : "valendo", n.revista || ""])] },
      { nome: "Modo guardião", arquivo: "guardiao", linhas: [["Lado", "Pessoa", "E-mail", "Situação", "Desde", "Última leitura"],
        ...(d.guardioes || []).map((g) => ["acompanha você", g.nome || "", g.email || "", g.estado, dia(g.liberado), dia(g.ultimoAcesso)]),
        ...(d.acompanho || []).map((a) => ["você acompanha", a.nomeDono, "", "aceito", dia(a.desde), ""])] },
    ];
  }

  raiz.KoiwardExportar = { zip, xlsx, csv, tabelas, crc32 };
})(typeof window !== "undefined" ? window : globalThis);
