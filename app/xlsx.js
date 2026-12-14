// Leitura do extrato de Negociação da Área do Investidor da B3 (arquivo .xlsx
// que a própria pessoa baixa em investidor.b3.com.br). Tudo acontece no
// aparelho: o arquivo não sai do celular; só as operações lidas vão ao motor.
//
// Formato (não há documento oficial com as colunas; li em 6 importadores de
// código aberto que concordam entre si, commits de out. a dez. de 2026):
//   aba "Negociação"; colunas Data do Negócio | Tipo de Movimentação | Mercado |
//   Prazo/Vencimento | Instituição | Código de Negociação | Quantidade | Preço | Valor.
//   Data em texto dd/mm/aaaa (ou número de série do Excel); números como número
//   ou texto "1.234,56"; no mercado fracionário o código vem com F (PETR4F).
//   O extrato não traz corretagem nem taxas.
//
// Um .xlsx é um zip de arquivos XML. Aqui: o índice do zip, a descompressão do
// próprio navegador (DecompressionStream) e expressões simples para o XML.
// Arquivo comum (sem import/export) para o navegador e os testes lerem igual.
(function (raiz) {
  "use strict";
  const LIMITE = 20 * 1024 * 1024; // 20 MB: um extrato de anos tem bem menos

  async function lerZip(buf) {
    const b = new Uint8Array(buf), dv = new DataView(buf);
    if (b.length > LIMITE) throw new Error("arquivo grande demais");
    // Fim do diretório central: assinatura 0x06054b50, procurada de trás para frente.
    let fim = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { fim = i; break; }
    if (fim < 0) throw new Error("não é um arquivo .xlsx (zip) válido");
    const total = dv.getUint16(fim + 10, true);
    let p = dv.getUint32(fim + 16, true);
    const arquivos = new Map();
    for (let n = 0; n < total; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) throw new Error("índice do zip corrompido");
      const metodo = dv.getUint16(p + 10, true), tam = dv.getUint32(p + 20, true), tamReal = dv.getUint32(p + 24, true);
      const lnome = dv.getUint16(p + 28, true), lextra = dv.getUint16(p + 30, true), lcom = dv.getUint16(p + 32, true);
      const local = dv.getUint32(p + 42, true);
      const nome = new TextDecoder().decode(b.subarray(p + 46, p + 46 + lnome));
      arquivos.set(nome, { metodo, tam, tamReal, local });
      p += 46 + lnome + lextra + lcom;
    }
    return {
      nomes: [...arquivos.keys()],
      async texto(nome) {
        const a = arquivos.get(nome);
        if (!a) return null;
        if (a.tamReal > LIMITE) throw new Error("parte do arquivo grande demais");
        const ini = a.local + 30 + dv.getUint16(a.local + 26, true) + dv.getUint16(a.local + 28, true);
        const dados = b.subarray(ini, ini + a.tam);
        if (a.metodo === 0) return new TextDecoder().decode(dados);
        if (a.metodo !== 8) throw new Error("compressão do zip não suportada");
        const fluxo = new Blob([dados]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
        return new TextDecoder().decode(await new Response(fluxo).arrayBuffer());
      },
    };
  }

  const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
  const desfazer = (s) => s.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi, (_, e) =>
    e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e.toLowerCase()]);
  const textoDe = (xml) => desfazer([...xml.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join(""));
  const coluna = (ref) => [...ref.replace(/\d+/g, "")].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

  /** Lê todas as abas: { nomeDaAba: linhas[][] } (cada célula: texto ou número). */
  async function lerXlsx(buf) {
    const zip = await lerZip(buf);
    const compartilhadas = [...((await zip.texto("xl/sharedStrings.xml")) ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textoDe(m[1]));
    const livro = (await zip.texto("xl/workbook.xml")) ?? "";
    const rels = (await zip.texto("xl/_rels/workbook.xml.rels")) ?? "";
    const alvo = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [/Id="([^"]+)"/.exec(m[0])?.[1], /Target="([^"]+)"/.exec(m[0])?.[1]]));
    const abas = {};
    for (const m of livro.matchAll(/<sheet\b[^>]*>/g)) {
      const nome = desfazer(/name="([^"]*)"/.exec(m[0])?.[1] ?? "");
      const rid = /r:id="([^"]+)"/.exec(m[0])?.[1];
      let caminho = alvo.get(rid) ?? "";
      caminho = caminho.startsWith("/") ? caminho.slice(1) : "xl/" + caminho.replace(/^\.\//, "");
      const xml = (await zip.texto(caminho)) ?? "";
      const linhas = [];
      for (const r of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
        const linha = [];
        for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const at = c[1], corpo = c[2] ?? "";
          const ref = /r="([A-Z]+\d+)"/.exec(at)?.[1];
          const tipo = /t="([^"]+)"/.exec(at)?.[1];
          const v = /<v>([\s\S]*?)<\/v>/.exec(corpo)?.[1];
          let valor = null;
          if (tipo === "s") valor = compartilhadas[+v] ?? null;
          else if (tipo === "inlineStr") valor = textoDe(corpo);
          else if (tipo === "str") valor = v == null ? null : desfazer(v);
          else if (v != null) valor = Number(v);
          linha[ref ? coluna(ref) : linha.length] = valor;
        }
        linhas.push(linha);
      }
      abas[nome] = linhas;
    }
    return abas;
  }

  // Número em texto brasileiro ("1.234,56", "R$ 38,00") ou número de verdade.
  function numero(v) {
    if (typeof v === "number") return v;
    const s = String(v ?? "").replace(/R\$|\s/g, "");
    if (!s || s === "-") return NaN;
    return parseFloat(s.includes(",") ? s.replace(/\./g, "").replace(",", ".") : s);
  }
  // Data "dd/mm/aaaa" ou número de série do Excel (dias desde 30/12/1899) -> "aaaa-mm-dd".
  function data(v) {
    if (typeof v === "number" && v > 20000 && v < 80000) return new Date(Date.UTC(1899, 11, 30) + v * 86400000).toISOString().slice(0, 10);
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(v ?? "").trim());
    return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
  }
  const semAcento = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").trim().toLowerCase();

  /**
   * Linhas da aba Negociação -> lançamentos de compra e venda no mercado à vista
   * e fracionário. Opções, futuros e termo ficam de fora (o motor ainda não os trata).
   */
  function lerNegociacao(abas) {
    const nomeAba = Object.keys(abas).find((n) => semAcento(n) === "negociacao") ?? Object.keys(abas)[0];
    const linhas = abas[nomeAba] ?? [];
    const iCab = linhas.findIndex((l) => (l ?? []).some((c) => semAcento(c) === "data do negocio"));
    if (iCab < 0) throw new Error("não achei a coluna \"Data do Negócio\": este arquivo não parece o extrato de Negociação da B3");
    const cab = linhas[iCab].map(semAcento);
    const col = (nome) => cab.indexOf(nome);
    const c = { data: col("data do negocio"), tipo: col("tipo de movimentacao"), mercado: col("mercado"), codigo: col("codigo de negociacao"), qtd: col("quantidade"), preco: col("preco") };
    for (const [k, i] of Object.entries(c)) if (i < 0) throw new Error(`falta a coluna ${k} no extrato`);
    const iInst = col("instituicao"); // corretora de cada operação (para separar por carteira)
    const lancamentos = [], ignoradas = [];
    for (const l of linhas.slice(iCab + 1)) {
      if (!l || l.every((x) => x == null || x === "")) continue;
      const mercado = semAcento(l[c.mercado]);
      const tipo = { compra: "compra", venda: "venda" }[semAcento(l[c.tipo])];
      const d = data(l[c.data]);
      const ativo = String(l[c.codigo] ?? "").trim().toUpperCase();
      const quantidade = numero(l[c.qtd]), preco = numero(l[c.preco]);
      const aVista = mercado === "mercado a vista" || mercado === "mercado fracionario";
      if (!aVista || !tipo || !d || !/^[A-Z0-9]{4,12}$/.test(ativo) || !(quantidade > 0) || !(preco > 0)) {
        ignoradas.push({ ativo, mercado: l[c.mercado] ?? "", data: d });
        continue;
      }
      // Fracionário: PETR4F é a mesma ação PETR4.
      const codigo = mercado === "mercado fracionario" && /F$/.test(ativo) ? ativo.slice(0, -1) : ativo;
      const inst = iInst >= 0 ? String(l[iInst] ?? "").trim() : "";
      lancamentos.push({ ativo: codigo, tipo, quantidade, preco, data: d, taxas: 0, moeda: "BRL", ...(inst ? { instituicao: inst } : {}) });
    }
    return { lancamentos, ignoradas };
  }

  /**
   * Linhas da aba Movimentação -> proventos que caíram na conta (crédito).
   * Colunas (como descritas pelos importadores abertos; a B3 não publica o formato):
   * Entrada/Saída | Data | Movimentação | Produto | Instituição | Quantidade | Preço unitário | Valor da Operação.
   * Desdobro, bonificação, transferências e leilões ficam de fora (mudam a quantidade,
   * não são dinheiro; o Koiward ainda não os aplica sozinho).
   */
  const TIPO_MOV = { "dividendo": "dividendo", "juros sobre capital proprio": "jcp", "rendimento": "rendimento", "juros": "juros" };
  function lerMovimentacao(abas) {
    const nomeAba = Object.keys(abas).find((n) => semAcento(n) === "movimentacao") ?? Object.keys(abas)[0];
    const linhas = abas[nomeAba] ?? [];
    const iCab = linhas.findIndex((l) => (l ?? []).some((c) => semAcento(c) === "entrada/saida"));
    if (iCab < 0) throw new Error("não achei a coluna \"Entrada/Saída\": este arquivo não parece o extrato de Movimentação da B3");
    const cab = linhas[iCab].map(semAcento);
    const col = (nome) => cab.indexOf(nome);
    const c = { es: col("entrada/saida"), data: col("data"), mov: col("movimentacao"), produto: col("produto"), qtd: col("quantidade"), valor: col("valor da operacao") };
    for (const [k, i] of Object.entries(c)) if (i < 0) throw new Error(`falta a coluna ${k} no extrato`);
    const proventos = [], ignoradas = [];
    for (const l of linhas.slice(iCab + 1)) {
      if (!l || l.every((x) => x == null || x === "")) continue;
      const tipo = TIPO_MOV[semAcento(l[c.mov])];
      const d = data(l[c.data]);
      const ativo = String(l[c.produto] ?? "").split(" - ")[0].trim().toUpperCase();
      const valor = numero(l[c.valor]), quantidade = numero(l[c.qtd]);
      if (semAcento(l[c.es]) !== "credito" || !tipo || !d || !/^[A-Z0-9]{4,12}$/.test(ativo) || !(valor > 0)) {
        ignoradas.push({ movimentacao: l[c.mov] ?? "", ativo, data: d });
        continue;
      }
      proventos.push({ ativo, tipo, data: d, valor: Math.round(valor * 100) / 100, quantidade: quantidade > 0 ? quantidade : null, moeda: "BRL" });
    }
    return { proventos, ignoradas };
  }

  /** Qual extrato é: Negociação (compras e vendas) ou Movimentação (proventos e eventos). */
  function tipoDeExtrato(abas) {
    for (const linhas of Object.values(abas)) {
      for (const l of (linhas ?? []).slice(0, 30)) {
        const cel = (l ?? []).map(semAcento);
        if (cel.includes("data do negocio")) return "negociacao";
        if (cel.includes("entrada/saida")) return "movimentacao";
      }
    }
    return null;
  }

  raiz.KoiwardXlsx = { lerXlsx, lerNegociacao, lerMovimentacao, tipoDeExtrato, numero, data };
})(typeof window !== "undefined" ? window : globalThis);
