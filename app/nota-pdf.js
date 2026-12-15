// Nota de corretagem em PDF, lida neste aparelho. O arquivo (e a senha, se tiver) não sai daqui:
// o pdf.js da Mozilla (Apache-2.0, em /pdf) tira o texto, e a leitura da nota é a mesma do texto colado.
// O pdf.js só é baixado quando a pessoa escolhe um PDF.
(() => {
  let lib = null;
  async function carregar() {
    if (!lib) {
      try { lib = await import("/pdf/pdf.min.mjs"); }
      catch { throw Object.assign(new Error("o leitor de PDF não carregou; confira a internet e tente de novo"), { codigo: "sem-rede" }); }
      lib.GlobalWorkerOptions.workerSrc = "/pdf/pdf.worker.min.mjs";
    }
    return lib;
  }

  /** Itens de texto de uma página viram linhas: mesma altura (com folga), da esquerda para a direita. */
  function linhasDosItens(itens) {
    const pedacos = itens.filter((i) => i && typeof i.str === "string" && i.str.trim() && i.transform)
      .map((i) => ({ x: i.transform[4], y: i.transform[5], h: Math.abs(i.transform[3]) || Math.abs(i.height) || 8, s: i.str }));
    pedacos.sort((a, b) => b.y - a.y || a.x - b.x);
    const linhas = [];
    for (const p of pedacos) {
      const l = linhas.at(-1);
      if (l && Math.abs(l.y - p.y) <= Math.max(2, Math.min(l.h, p.h) * 0.45)) l.itens.push(p);
      else linhas.push({ y: p.y, h: p.h, itens: [p] });
    }
    return linhas.map((l) => l.itens.sort((a, b) => a.x - b.x).map((i) => i.s.trim()).join(" ").replace(/\s+/g, " ").trim());
  }

  /**
   * Abre o PDF e devolve o texto de cada página (até MAX_FOLHAS) em .paginas e o total de folhas em .total.
   * pedirSenha(errou) devolve a senha ou null (desistiu).
   * Erros com .codigo: "senha" (desistiu da senha), "ilegivel" (não é PDF ou está quebrado), "sem-texto" (imagem escaneada), "sem-rede".
   * O leitor (e a cópia do arquivo que ele guarda) é destruído no fim, deu certo ou não.
   */
  async function textoDoPdf(dados, pedirSenha, libDada) {
    const pdfjs = libDada || await carregar(); // libDada: o teste passa o pdf.js direto
    const tarefa = pdfjs.getDocument({ data: new Uint8Array(dados), isEvalSupported: false, disableFontFace: true, enableXfa: false });
    const destruir = () => { try { Promise.resolve(tarefa.destroy()).catch(() => {}); } catch { /* já destruído */ } };
    let desistiu = false;
    tarefa.onPassword = (dar, motivo) => {
      Promise.resolve(pedirSenha(motivo === pdfjs.PasswordResponses.INCORRECT_PASSWORD)).then((s) => {
        if (s == null || s === "") { desistiu = true; destruir(); } else dar(String(s));
      }, () => { desistiu = true; destruir(); });
    };
    try {
      let doc;
      try { doc = await tarefa.promise; }
      catch { throw Object.assign(new Error(desistiu ? "sem a senha, não dá para ler" : "não consegui abrir este PDF"), { codigo: desistiu ? "senha" : "ilegivel" }); }
      const paginas = [];
      for (let i = 1; i <= Math.min(doc.numPages, MAX_FOLHAS); i++) {
        const pg = await doc.getPage(i);
        paginas.push(linhasDosItens((await pg.getTextContent()).items).join("\n"));
        pg.cleanup();
      }
      if (!paginas.some((p) => p.trim())) throw Object.assign(new Error("o PDF não tem texto (parece uma imagem escaneada)"), { codigo: "sem-texto" });
      return { paginas, total: doc.numPages };
    } finally { destruir(); }
  }
  const MAX_FOLHAS = 200;

  // "Nr. nota", "Nº nota", "N° nota", "No. da nota", "Número da nota"; número com 3 dígitos ou mais (não pega "Folha 2").
  const numeroDaNota = (t) => (t.match(/\bN(?:[rº°o]\.?|[úu]mero)\s*(?:d[ae]\s+)?nota\b[^\d\n]{0,15}(\d{3,})/i) || [])[1] || null;
  const comecoDeNota = (t) => /NOTA DE (NEGOCIA|CORRETAGEM)/i.test(t) && /\bFolha\s*:?\s*0*1\b/i.test(t);
  const dataDaNota = (t) => { const m = t.match(/preg[aã]o[\s\S]{0,80}?(\d{2})\/(\d{2})\/(\d{4})/i) || t.match(/\b(\d{2})\/(\d{2})\/(\d{4})\b/); return m ? `${m[3]}-${m[2]}-${m[1]}` : null; };

  /**
   * Junta as páginas de cada nota (o mesmo número de nota, ou a mesma data de pregão; página sem nenhum dos dois
   * continua a anterior) e lê cada uma com lerNota. Um PDF pode ter as notas de vários dias.
   */
  function lerNotasDoPdf(paginas, lerNota, ajuda) {
    const grupos = [];
    for (const p of paginas) {
      const n = numeroDaNota(p), d = dataDaNota(p), g = grupos.at(-1);
      // Mesma nota: mesmo número; sem número, mesma data (ou nenhuma), a menos que a folha diga que é a folha 1 de outra nota.
      const continua = g && ((n && n === g.n) || (!n && !comecoDeNota(p) && ((d && d === g.d) || !d)));
      if (continua) g.textos.push(p);
      else grupos.push({ n, d, textos: [p] });
    }
    // Grupo sem operações (só o resumo de taxas, por exemplo) junta com o anterior, para as taxas não sumirem.
    for (let i = grupos.length - 1; i > 0; i--) {
      if (!lerNota(grupos[i].textos.join("\n"), ajuda)) { grupos[i - 1].textos.push(...grupos[i].textos); grupos.splice(i, 1); }
    }
    const operacoes = [], naoAchei = [];
    let taxas = 0, notas = 0;
    for (const g of grupos) {
      const r = lerNota(g.textos.join("\n"), ajuda);
      if (!r || !r.operacoes.length) continue;
      notas++;
      const data = r.data || g.d;
      for (const o of r.operacoes) operacoes.push({ ...o, data: o.data || data || undefined });
      taxas += r.taxas || 0;
      naoAchei.push(...(r.naoAchei || []));
    }
    if (!operacoes.length) return null;
    const datas = [...new Set(operacoes.map((o) => o.data).filter(Boolean))];
    return { data: datas.length === 1 ? datas[0] : null, operacoes, taxas: Math.round(taxas * 100) / 100, naoAchei, notas };
  }

  globalThis.KoiwardNotaPdf = { textoDoPdf, linhasDosItens, lerNotasDoPdf, numeroDaNota, dataDaNota };
})();
