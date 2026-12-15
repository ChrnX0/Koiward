// O app trabalhando pela pessoa: autocompletar de ativo em todo campo de ativo,
// lançamento que já vem preenchido, frase livre e nota de corretagem colada,
// Enter que avança, atalhos de teclado, desfazer no lugar de confirmar e erros
// que dizem como resolver. Plano e inventário em docs/sem-esforco.md.
//
// Roda depois de app/dados.js (ponte com o motor) e usa app/busca-ativos.js.
// Não muda o desenho das telas: acrescenta o que falta por cima delas.
(() => {
  "use strict";
  const TW = window.TW, KB = window.KoiwardBusca;
  if (!TW || !KB) return;
  const { ST, POS, A, $ } = TW;
  const api = () => window.KoiwardApi;
  const logado = () => !!(api() && api().logado && api().logado());

  // ---------- estilo (com as cores e raios do próprio app) ----------
  const css = document.createElement("style");
  css.textContent = `
.kw-ac{position:fixed;z-index:60;background:var(--s1);border:1px solid var(--line);border-radius:14px;box-shadow:0 12px 32px rgb(0 0 0/.18),0 2px 6px rgb(0 0 0/.08);overflow:auto;overscroll-behavior:contain;padding:4px;max-height:min(360px,46dvh)}
.kw-ac[hidden]{display:none}
.kw-sec{font-size:12px;font-weight:600;color:var(--mute);padding:8px 10px 4px;letter-spacing:.01em}
.kw-op{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:10px;align-items:center;padding:7px 10px;border-radius:10px;cursor:pointer;min-height:44px}
.kw-op[aria-selected=true]{background:var(--s2)}
@media (hover:hover){.kw-op:hover{background:var(--s2)}}
.kw-op .tk{font-weight:620}
.kw-op .nm{font-size:13px;color:var(--mute);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.kw-op mark{background:none;color:inherit;font-weight:700;text-decoration:underline;text-decoration-color:var(--sig);text-underline-offset:3px}
.kw-op .kw-dir{font-size:12.5px;color:var(--mute);text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
.kw-op .kw-dir b{display:block;color:var(--ink);font-weight:600;font-size:13.5px}
.kw-vazio{padding:12px 10px;font-size:13.5px;color:var(--mute)}
.kw-rodape{font-size:11.5px;color:var(--faint,var(--mute));padding:6px 10px 4px}
.seg button[role=radio][aria-checked=true]{background:var(--s1);color:var(--ink);box-shadow:0 1px 2px rgb(0 0 0/.12)}
.kw-dica{display:block;font-size:12.5px;color:var(--mute);margin-top:-2px;min-height:0}
.kw-dica.erro{color:var(--dn)}
.field input[aria-invalid=true],.field select[aria-invalid=true]{border-color:var(--dn);outline-color:var(--dn)}
.kw-chips{display:flex;gap:6px;flex-wrap:wrap;margin:2px 0 0}
.kw-chips .chip{min-height:32px;padding:4px 11px;font-size:13px}
.kw-repetir{display:flex;width:100%;justify-content:space-between;align-items:center;gap:10px;text-align:left;border:1px dashed var(--s3);background:none;border-radius:12px;padding:9px 12px;margin:0 0 14px;font-size:13.5px;color:var(--ink);cursor:pointer}
.kw-repetir span{color:var(--mute);font-size:12.5px;white-space:nowrap}
.kw-erro{border:1px solid var(--dn);background:light-dark(#fff1f1,#2a1718);border-radius:12px;padding:10px 12px;margin:0 0 12px;font-size:14px}
.kw-erro .row{margin-top:8px;gap:8px}
.kw-lote{margin:0 0 14px}
.kw-lote .kw-linha{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:10px;align-items:center;padding:8px 0;border-bottom:1px solid var(--line);font-size:14px}
.kw-lote .kw-linha:last-of-type{border-bottom:0}
.kw-lote .kw-tipo{font-size:12px;font-weight:650;padding:2px 7px;border-radius:7px;background:var(--s2)}
.kw-lote .kw-val{font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}
.kw-lote input{min-height:34px!important;padding:5px 8px!important;font-size:15px!important;margin-top:4px}
.kw-ativa{background:var(--s2)!important;border-radius:10px}
.kw-atalhos{display:grid;grid-template-columns:auto 1fr;gap:10px 14px;align-items:center;font-size:14.5px}
.kw-atalhos kbd,.kw-kbd{font:600 12.5px/1 ui-monospace,SFMono-Regular,Menlo,monospace;border:1px solid var(--line);border-bottom-width:2px;border-radius:6px;padding:4px 7px;background:var(--s2);color:var(--ink);white-space:nowrap}
@media (pointer:coarse){.kw-so-teclado{display:none!important}}
`;
  document.head.append(css);

  // ---------- pequenas ferramentas ----------
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const fmtNum = (v, max = 8) => Number(v).toLocaleString("pt-BR", { maximumFractionDigits: max });
  const fmtPreco = (v) => Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: v < 1 ? 8 : 2 });
  const moedaTxt = (t) => (mercadoDe(t) === "B3" ? "R$ " : "US$ ");
  const mercadoDe = (t) => (A[t] && A[t].m) || KB.mercadoPeloCodigo(t);
  const dataBr = (iso) => String(iso || "").split("-").reverse().join("/");
  const isoHoje = (n = 0) => { const d = new Date(); d.setDate(d.getDate() - n); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const ler = (k, padrao) => { try { const v = JSON.parse(localStorage.getItem(k)); return v ?? padrao; } catch { return padrao; } };
  const gravar = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem espaço: segue sem lembrar */ } };
  const proximoQuadro = (f) => requestAnimationFrame(() => requestAnimationFrame(f));
  // Foco logo depois do que está acontecendo, sem esperar um quadro (aba em segundo plano adia quadros)
  // e só se a pessoa não foi para outro campo nesse meio tempo.
  function focarDepois(el, opcoes) {
    const antes = document.activeElement;
    setTimeout(() => { if (el && document.contains(el) && document.activeElement === antes) el.focus(opcoes); }, 0);
  }

  // ---------- catálogo, recentes e últimos lançamentos ----------
  let indice = null, carregando = null;
  function catalogo() {
    if (indice) return Promise.resolve(indice);
    carregando ??= fetch("/ativos.json").then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((j) => { indice = KB.indexar(j.l); redesenharBuscas(); return indice; })
      .catch(() => { carregando = null; return null; });
    return carregando;
  }
  const CH_REC = "koiward-recentes", CH_ULT = "koiward-ultimos", CH_CONTA = "koiward-conta-lancar";
  const recentes = () => ler(CH_REC, []).filter((t) => typeof t === "string").slice(0, 12);
  function lembrar(t) { if (!t) return; gravar(CH_REC, [t, ...recentes().filter((x) => x !== t)].slice(0, 12)); }
  const ultimos = () => ler(CH_ULT, {});
  function lembrarLancamento(op) {
    const u = ultimos();
    u[op.ativo] = { tipo: op.tipo, quantidade: op.quantidade, preco: op.preco, data: op.data, carteira: op.carteira, taxas: op.taxas };
    u.__ultimo = { ativo: op.ativo, ...u[op.ativo] };
    gravar(CH_ULT, u);
    lembrar(op.ativo);
    if (op.carteira) gravar(CH_CONTA, op.carteira);
  }

  // Busca remota (brapi e CoinGecko com as chaves da própria pessoa): soma ao catálogo local.
  const remoto = new Map(); // texto -> resultados (ou "buscando")
  let esperaRemota = null;
  function pedirRemoto(q) {
    q = q.trim();
    if (!logado() || q.length < 2 || remoto.has(q.toLowerCase())) return;
    clearTimeout(esperaRemota);
    esperaRemota = setTimeout(async () => {
      const k = q.toLowerCase();
      if (remoto.has(k)) return;
      remoto.set(k, "buscando");
      try {
        const r = await api().api("GET", "/api/busca?q=" + encodeURIComponent(q));
        remoto.set(k, (r.resultados || []).filter((x) => /^[A-Z0-9.\-^=_]{1,24}$/.test(x.ativo)).map((x) => ({
          t: x.ativo, n: limpo(x.nome || x.ativo), tipo: x.mercado === "Cripto" ? "CRIPTO" : x.mercado === "B3" ? "" : x.mercado === "EUA" ? "EUA" : "", fech: x.fechamento,
        })));
        redesenharBuscas();
      } catch { remoto.delete(k); }
    }, 320);
  }

  function opcoesBusca(q, mercado) {
    const carteira = new Set(Object.keys(POS).filter((t) => POS[t] && POS[t][0] > 0));
    const extras = [];
    for (const t of Object.keys(A)) if (A[t].real || POS[t] || !ST.real) extras.push({ t, n: A[t].n && A[t].n !== t ? A[t].n : t, tipo: A[t].m === "Cripto" ? "CRIPTO" : "" });
    const rem = remoto.get(String(q || "").trim().toLowerCase());
    if (Array.isArray(rem)) for (const r of rem) if (!extras.some((e) => e.t === r.t)) extras.push(r);
    return { carteira, recentes: recentes(), extras, mercado };
  }

  /** Busca e põe cada achado em A (o desenho precisa de A[t] para mostrar nome e ícone). */
  const memo = new Map();
  let versaoBusca = 0;
  function achar(q, n = 8, mercado) {
    catalogo();
    pedirRemoto(q || "");
    const chave = [versaoBusca, Object.keys(POS).length, recentes().join(","), q, n, mercado].join("|");
    let r = memo.get(chave);
    if (!r) {
      r = KB.buscar(indice, q || "", { ...opcoesBusca(q, mercado), limite: n });
      memo.set(chave, r);
      if (memo.size > 60) memo.delete(memo.keys().next().value);
    }
    r = r.slice();
    if (!String(q || "").trim() && r.length < n && indice) {
      // sem texto: carteira e recentes, e completa com os mais negociados (para o primeiro uso não abrir vazio)
      const mais = [...KB.LIQUIDOS].map((t) => indice.porCodigo.get(t)).filter((it) => it && (!mercado || it.m === mercado) && !r.some((x) => x.t === it.t));
      r = r.concat(mais.slice(0, n - r.length).map((it) => ({ t: it.t, n: it.n, m: it.m, k: it.k, tipo: it.tipo, nota: 0 })));
    }
    for (const x of r) garantir(x);
    return r;
  }
  const limpo = (n) => String(n ?? "").replace(/[<>&"`]/g, "").slice(0, 80);
  function garantir(x) {
    if (x.n) x = { ...x, n: limpo(x.n) };
    if (!A[x.t]) A[x.t] = { n: x.n || x.t, m: x.m || KB.mercadoPeloCodigo(x.t), k: x.k || "Ação", p: 0, d: 0, w: 0, s: 2, nd: 1 };
    else if ((!A[x.t].n || A[x.t].n === x.t) && x.n) A[x.t].n = x.n;
    return A[x.t];
  }

  // Ganchos do desenho (Ctrl+K, Adicionar ativo, primeiro uso): lista de códigos.
  const KW = (window.KW = window.KW || {});
  KW.ativos = (q, n, m) => achar(q, n, m).map((x) => x.t);
  /** Classe do ativo pela lista oficial (CVM e B3): "FII", "ETF", "Unit", "BDR", "Ação", ou "" se não souber. */
  KW.classeDe = (t) => { const x = achar(String(t || "").toUpperCase(), 3).find((i) => i.t === String(t || "").toUpperCase()); return x ? x.k || "" : ""; };

  // Quando o catálogo ou a busca remota chegam, as listas abertas se redesenham.
  function redesenharBuscas() {
    versaoBusca++;
    for (const id of ["cq", "aq", "obq"]) {
      const el = document.getElementById(id);
      if (el && document.contains(el)) el.dispatchEvent(new Event("input", { bubbles: true }));
    }
    for (const ac of combos) if (ac.aberto) ac.desenhar();
  }

  // ---------- autocompletar ----------
  const combos = new Set();
  let nComb = 0;
  /**
   * Liga um autocompletar num campo de texto.
   * opcoes: { aoEscolher(item), mercado, limite, aceitaLivre } -- aceitaLivre: oferece usar o código digitado.
   */
  function autocompletar(input, opcoes = {}) {
    if (input.dataset.kwAc) return;
    input.dataset.kwAc = "1";
    const id = "kw-ac-" + ++nComb;
    const lista = document.createElement("div");
    lista.className = "kw-ac"; lista.id = id; lista.setAttribute("role", "listbox"); lista.hidden = true;
    lista.setAttribute("aria-label", "Sugestões de ativo");
    document.body.append(lista);
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-controls", id);
    input.setAttribute("aria-expanded", "false");
    input.setAttribute("autocomplete", "off");
    input.setAttribute("autocapitalize", "characters");
    input.setAttribute("autocorrect", "off");
    input.setAttribute("spellcheck", "false");
    if (!input.getAttribute("enterkeyhint")) input.setAttribute("enterkeyhint", "next");
    let itens = [], ativo = -1, calado = false, ativoT = null;
    const parar = new AbortController();
    const ac = {
      aberto: false,
      desenhar() {
        const q = input.value;
        itens = achar(q, opcoes.limite || 7, opcoes.mercado);
        // a lista pode ter mudado (catálogo ou busca remota chegaram): a marca segue o mesmo ativo
        ativo = ativoT ? itens.findIndex((x) => x.t === ativoT) : -1;
        if (ativo < 0) { ativoT = null; input.removeAttribute("aria-activedescendant"); }
        const qn = KB.norm(q);
        const marca = (txt) => {
          const s = String(txt);
          if (!qn) return esc(s);
          const i = KB.norm(s).indexOf(qn.split(" ")[0]);
          // norm preserva o tamanho na maioria dos nomes (só tira acento); se não bater, sem destaque
          if (i < 0 || KB.norm(s).length !== s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").length) return esc(s);
          const fim = i + qn.split(" ")[0].length;
          return esc(s.slice(0, i)) + "<mark>" + esc(s.slice(i, fim)) + "</mark>" + esc(s.slice(fim));
        };
        let h = "", sec = null;
        const livre = q.trim().toUpperCase().replace(/\s+/g, "");
        itens.forEach((x, i) => {
          if (!qn) {
            const s = x.carteira ? "Na sua carteira" : x.recente ? "Usados há pouco" : "Mais negociados";
            if (s !== sec) { h += `<div class="kw-sec" role="presentation">${s}</div>`; sec = s; }
          } else if (i === 0 && itens.every((y) => y.fuzzy)) h += `<div class="kw-sec" role="presentation">Você quis dizer</div>`;
          const a = A[x.t] || {};
          const dir = x.carteira && POS[x.t] ? `<b>${fmtNum(POS[x.t][0])}</b>na carteira`
            : a.real && a.p ? `<b>${esc(TW.px(x.t))}</b>${esc(x.m || "")}` : esc([x.m, x.k && x.k !== "Ação" ? x.k : ""].filter(Boolean).join(" · "));
          h += `<div class="kw-op" role="option" id="${id}-${i}" data-i="${i}" aria-selected="${i === ativo}">${TW.av(x.t, "s")}<div><span class="tk">${marca(x.t)}</span><div class="nm">${marca(x.n && x.n !== x.t ? x.n : (x.m || ""))}</div></div><div class="kw-dir">${dir}</div></div>`;
        });
        const codigoValido = /^[A-Z][A-Z0-9.\-]{1,11}$/.test(livre);
        if (opcoes.aceitaLivre !== false && codigoValido && !itens.some((x) => x.t === livre)) {
          h += `<div class="kw-op" role="option" id="${id}-livre" data-livre="${esc(livre)}" aria-selected="${ativo === itens.length}"><span class="av s" style="--h:220" aria-hidden="true">?</span><div><span class="tk">Usar ${esc(livre)}</span><div class="nm">Código que não está na lista. Confira antes de lançar.</div></div><div></div></div>`;
        }
        if (!h) h = `<div class="kw-vazio">${qn ? `Nada com “${esc(q.trim())}”. Confira a grafia ou escreva o código, como PETR4.` : "Comece a escrever o código ou o nome."}</div>`;
        if (!indice && carregando) h += `<div class="kw-rodape">Carregando a lista completa de ativos…</div>`;
        else if (qn && remoto.get(q.trim().toLowerCase()) === "buscando") h += `<div class="kw-rodape">Buscando também com as suas chaves…</div>`;
        lista.innerHTML = h;
        ac.posicionar();
      },
      abrir() {
        if (ac.aberto) return;
        ac.aberto = true; lista.hidden = false; input.setAttribute("aria-expanded", "true");
        ativo = -1; ativoT = null; ac.desenhar();
      },
      aoDigitar() { if (calado) return; ativo = -1; ativoT = null; input.removeAttribute("aria-activedescendant"); if (!ac.aberto) ac.abrir(); else ac.desenhar(); },
      fechar() {
        if (!ac.aberto) return;
        ac.aberto = false; lista.hidden = true; input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant");
      },
      posicionar() {
        const r = input.getBoundingClientRect();
        const alto = Math.min(360, window.innerHeight * 0.46);
        const embaixo = window.innerHeight - r.bottom;
        lista.style.left = Math.max(8, r.left) + "px";
        lista.style.width = Math.max(r.width, Math.min(380, window.innerWidth - 16)) + "px";
        if (embaixo < Math.min(alto, 220) && r.top > embaixo) { lista.style.top = ""; lista.style.bottom = window.innerHeight - r.top + 6 + "px"; }
        else { lista.style.bottom = ""; lista.style.top = r.bottom + 6 + "px"; }
        if (parseFloat(lista.style.left) + parseFloat(lista.style.width) > window.innerWidth - 8) lista.style.left = Math.max(8, window.innerWidth - 8 - parseFloat(lista.style.width)) + "px";
      },
      marcar(i) {
        const n = lista.querySelectorAll(".kw-op").length;
        if (!n) return;
        ativo = (i + n) % n;
        ativoT = itens[ativo] ? itens[ativo].t : null;
        lista.querySelectorAll(".kw-op").forEach((o, j) => o.setAttribute("aria-selected", String(j === ativo)));
        const op = lista.querySelectorAll(".kw-op")[ativo];
        input.setAttribute("aria-activedescendant", op.id);
        op.scrollIntoView({ block: "nearest" });
      },
      escolher(i) {
        const op = lista.querySelectorAll(".kw-op")[i];
        if (!op) return false;
        const item = op.dataset.livre ? { t: op.dataset.livre, n: op.dataset.livre, m: KB.mercadoPeloCodigo(op.dataset.livre), livre: true } : itens[+op.dataset.i];
        if (!item) return false;
        garantir(item);
        lembrar(item.t);
        calado = true;
        input.value = item.t;
        input.removeAttribute("aria-invalid");
        limparDica(input);
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.dispatchEvent(new Event("change", { bubbles: true }));
        calado = false;
        ac.fechar();
        if (opcoes.aoEscolher) opcoes.aoEscolher(item, input);
        return true;
      },
    };
    combos.add(ac);
    input.addEventListener("focus", () => ac.abrir());
    input.addEventListener("click", () => ac.abrir());
    input.addEventListener("input", () => ac.aoDigitar());
    input.addEventListener("blur", () => setTimeout(() => { if (document.activeElement !== input) ac.fechar(); }, 150));
    input.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        if (!ac.aberto) ac.abrir();
        ac.marcar(ativo < 0 ? (e.key === "ArrowDown" ? 0 : -1) : ativo + (e.key === "ArrowDown" ? 1 : -1));
      } else if (e.key === "Enter") {
        if (!ac.aberto) return;
        // Enter escolhe o marcado; sem marcado, o primeiro quando ele é o próprio código ou o único achado
        const v = input.value.trim().toUpperCase();
        let i = ativo;
        if (i < 0 && itens.length && (itens[0].t === v || itens.length === 1 || itens[0].nota >= 900)) i = 0;
        if (i < 0 && !itens.length && lista.querySelector("[data-livre]")) i = 0;
        if (i >= 0 && ac.escolher(i)) { e.preventDefault(); e.stopPropagation(); }
      } else if (e.key === "Escape") {
        if (ac.aberto) { e.preventDefault(); e.stopPropagation(); ac.fechar(); }
      } else if (e.key === "Tab") {
        if (ac.aberto && ativo >= 0) ac.escolher(ativo);
        else ac.fechar();
      }
    });
    lista.addEventListener("pointerdown", (e) => { e.preventDefault(); }); // não tira o foco do campo
    lista.addEventListener("click", (e) => { const op = e.target.closest(".kw-op"); if (op) ac.escolher([...lista.querySelectorAll(".kw-op")].indexOf(op)); });
    window.addEventListener("resize", () => ac.aberto && ac.posicionar(), { signal: parar.signal });
    document.addEventListener("scroll", () => ac.aberto && ac.posicionar(), { capture: true, signal: parar.signal });
    // campo removido da página (folha fechou): some junto, com os ouvintes
    const vigia = new MutationObserver(() => { if (!document.contains(input)) { ac.fechar(); lista.remove(); combos.delete(ac); parar.abort(); vigia.disconnect(); } });
    vigia.observe(document.body, { childList: true, subtree: true });
    return ac;
  }
  KW.autocompletar = autocompletar;

  // ---------- dicas e erros nos campos ----------
  // A dica fixa de um campo (data-fixa) fica guardada: o erro aparece no lugar dela e, ao corrigir, ela volta.
  function dica(input, texto, erro) {
    const campo = input.closest(".field") || input.parentElement;
    let d = campo.querySelector(":scope > .kw-dica");
    if (!d) { d = document.createElement("small"); d.className = "kw-dica"; campo.append(d); }
    if (!d.id) d.id = "kw-dica-" + (input.id || Math.random().toString(36).slice(2));
    const mostrar = texto || d.dataset.fixa || "";
    d.textContent = mostrar;
    d.classList.toggle("erro", !!(erro && texto));
    if (mostrar) input.setAttribute("aria-describedby", d.id); else input.removeAttribute("aria-describedby");
    return d;
  }
  function limparDica(input) { const d = (input.closest(".field") || input.parentElement).querySelector(":scope > .kw-dica.erro"); if (d) { d.textContent = d.dataset.fixa || ""; d.classList.remove("erro"); } }
  KW.erroNoCampo = (id, msg) => {
    const el = document.getElementById(id);
    if (!el) { TW.toast(msg); return; }
    el.setAttribute("aria-invalid", "true");
    dica(el, msg, true);
    el.focus();
    el.addEventListener("input", () => { el.removeAttribute("aria-invalid"); limparDica(el); }, { once: true });
  };
  /** Erro no topo da folha aberta, com o botão que resolve. */
  function erroNaFolha(msg, rotulo, acao, rotulo2, acao2) {
    const P = document.getElementById("shp");
    if (!P) { TW.toast(msg); return; }
    let box = P.querySelector(".kw-erro");
    if (!box) { box = document.createElement("div"); box.className = "kw-erro"; box.setAttribute("role", "alert"); const hd = P.querySelector(".hd"); (hd || P.firstChild) ? (hd ? hd.after(box) : P.prepend(box)) : P.append(box); }
    box.innerHTML = `<div>${esc(msg)}</div><div class="row"></div>`;
    const linha = box.querySelector(".row");
    for (const [r, f, pri] of [[rotulo, acao, true], [rotulo2, acao2, false]]) {
      if (!r) continue;
      const b = document.createElement("button");
      b.type = "button"; b.className = "btn sm" + (pri ? " pri" : ""); b.textContent = r;
      b.addEventListener("click", () => { box.remove(); f(); });
      linha.append(b);
    }
    box.scrollIntoView({ block: "nearest" });
  }
  KW.erroNaFolha = erroNaFolha;

  /** O motor recusou um lançamento: diz por quê e oferece o conserto. */
  KW.erroAoLancar = (e, ctx) => {
    const m = String(e && e.message || "");
    if (/venda maior que a posi/.test(m)) {
      const tem = POS[ctx.ativo] ? POS[ctx.ativo][0] : 0;
      if (tem > 0) return erroNaFolha(`Você tem ${fmtNum(tem)} ${ctx.ativo} na carteira, menos que os ${fmtNum(ctx.quantidade)} desta venda.`, `Vender as ${fmtNum(tem)}`, () => { const q = document.getElementById("fq"); q.value = fmtNum(tem); q.dispatchEvent(new Event("input", { bubbles: true })); TW.prevLanc(); q.focus(); }, "Ver os lançamentos", () => { TW.fechar(); location.hash = "ativo-" + ctx.ativo.toLowerCase(); });
      return erroNaFolha(`Não há ${ctx.ativo} na sua carteira para vender. Se a compra foi antes, lance a compra primeiro.`, "Lançar a compra", () => { document.querySelector('[data-tp="c"]')?.click(); document.getElementById("fq").focus(); });
    }
    if (/moeda diferente/.test(m)) return erroNaFolha(`${ctx.ativo} já está na carteira em outra moeda. Confira se o código é o mesmo ativo.`, "Trocar o ativo", () => { const f = document.getElementById("ftk"); f.select(); f.focus(); });
    if (/c[oó]digo de ativo inv/.test(m)) return KW.erroNoCampo("ftk", "Esse código não vale. Escolha o ativo na lista.");
    if (/failed to fetch|networkerror|load failed|rede/i.test(m) || !navigator.onLine) return erroNaFolha("Sem conexão com o Koiward agora. O que você preencheu continua aqui.", "Tentar de novo", () => document.querySelector('#shp [data-saved="Operação lançada"]')?.click());
    erroNaFolha("O Koiward não aceitou: " + m + ". O que você preencheu continua aqui.", "Tentar de novo", () => document.querySelector('#shp [data-saved="Operação lançada"]')?.click());
  };

  /** O motor aceitou: lembra, fecha e oferece desfazer. */
  KW.lancou = (op) => {
    lembrarLancamento(op);
    TW.fechar();
    const txt = `Lançado: ${op.tipo} de ${fmtNum(op.quantidade)} ${op.ativo} a ${op.moeda === "BRL" ? "R$ " : "US$ "}${fmtPreco(op.preco)}${op.data !== isoHoje() ? ", " + dataBr(op.data) : ""}.`;
    const desfazer = op.id ? async () => {
      try { await api().api("DELETE", "/api/lancamentos/" + op.id); api().esquecerLancamentos?.(op.ativo); if (A[op.ativo]) { A[op.ativo].real = 0; A[op.ativo].pede = 0; } TW.toast("Lançamento desfeito."); api().recarregar(); }
      catch (e) { TW.toast("Não consegui desfazer: " + e.message + ". Apague na página de " + op.ativo + "."); }
    } : null;
    TW.toast(txt, desfazer);
  };

  // ---------- frase livre e nota de corretagem ----------
  const ajudaFrase = () => ({ indice, ...opcoesBusca(""), posicao: (t) => (POS[t] ? POS[t][0] : 0) });
  KW.parseNL = (texto) => {
    const s = String(texto || "");
    if (!s.trim()) { mostrarLote(null); return null; }
    if (KB.pareceNota(s)) { mostrarLote(KB.lerNota(s, ajudaFrase()), "nota"); return null; }
    const varias = KB.lerFrases(s, ajudaFrase());
    if (varias.length > 1) { mostrarLote({ operacoes: varias.map((r) => ({ tipo: r.tipo, ativo: r.ativo, quantidade: r.quantidade, preco: r.preco, data: r.data, taxas: 0 })) }, "frases"); return null; }
    mostrarLote(null);
    const r = varias[0];
    if (!r) return null;
    if (r.ativo) garantir({ t: r.ativo, n: indice?.porCodigo.get(r.ativo)?.n });
    const hoje = isoHoje(), ontem = isoHoje(1);
    // preço: o da frase; sem ele, o app preenche sozinho ao trocar o ativo (ver preencherPreco)
    const fp = document.getElementById("fp");
    if (fp) fp.dataset.kwAuto = r.preco == null ? "1" : "0";
    if (r.ativo && r.preco == null) setTimeout(() => preencherPreco(r.ativo, true), 0);
    const qTxt = r.quantidade != null ? fmtNum(r.quantidade) : r.total != null && r.ativo ? moedaTxt(r.ativo) + fmtPreco(r.total) : "";
    return {
      v: r.tipo === "venda", t: r.ativo, q: qTxt, p: r.preco != null ? fmtPreco(r.preco) : "",
      d: r.data ? (r.data === hoje ? "hoje" : r.data === ontem ? "ontem" : dataBr(r.data)) : "", iso: r.data || "",
      falta: r.faltou.filter((f) => !(f === "preço" && r.ativo) && !(f === "quantidade" && r.total != null)), // o preço o app tenta pôr sozinho
    };
  };

  let loteAtual = null;
  function mostrarLote(lote, origem) {
    const nl = document.getElementById("nl");
    let box = document.getElementById("kw-lote");
    if (!nl) { loteAtual = null; return; } // Ctrl+K: lê, mas o lote só aparece na folha de lançar
    if (!lote || !lote.operacoes || !lote.operacoes.length) { loteAtual = null; if (box) box.remove(); return; }
    loteAtual = { ...lote, origem };
    if (!box) { box = document.createElement("div"); box.id = "kw-lote"; box.className = "kw-lote preview"; (document.getElementById("nlok") || nl).after(box); }
    const ops = lote.operacoes;
    const data = lote.data || "";
    const linhas = ops.map((o, i) => {
      const m = o.ativo ? (mercadoDe(o.ativo) === "B3" ? "R$ " : "US$ ") : "";
      const falta = !o.ativo ? `<div class="nm">Não achei o código de “${esc(o.especificacao || "")}”.</div><input data-kw-lote="${i}" placeholder="Código, ex.: PETR4" aria-label="Código do ativo da linha ${i + 1}">`
        : !(o.quantidade > 0) || !(o.preco > 0) ? `<div class="nm">Falta ${!(o.quantidade > 0) && !(o.preco > 0) ? "a quantidade e o preço" : !(o.quantidade > 0) ? "a quantidade" : "o preço"}.</div><div class="row" style="gap:6px;margin-top:4px">${!(o.quantidade > 0) ? `<input data-kw-q="${i}" inputmode="decimal" enterkeyhint="done" autocomplete="off" placeholder="Quantidade" aria-label="Quantidade da linha ${i + 1}, ${esc(o.ativo)}" style="max-width:9em">` : ""}${!(o.preco > 0) ? `<input data-kw-p="${i}" inputmode="decimal" enterkeyhint="done" autocomplete="off" placeholder="Preço (${m.trim()})" aria-label="Preço da linha ${i + 1}, ${esc(o.ativo)}" style="max-width:9em">` : ""}</div>` : "";
      return `<div class="kw-linha"><span class="kw-tipo">${o.tipo === "venda" ? "Venda" : "Compra"}</span><div><b>${esc(o.ativo || "?")}</b> <span class="sub small">${o.quantidade ? fmtNum(o.quantidade) : "?"} × ${o.preco ? m + fmtPreco(o.preco) : "?"}${o.data && o.data !== data ? " · " + dataBr(o.data) : ""}</span>${falta}</div><span class="kw-val small">${o.taxas ? "taxas " + m + fmtPreco(o.taxas) : ""}</span></div>`;
    }).join("");
    const prontas = ops.filter((o) => o.ativo && o.quantidade > 0 && o.preco > 0).length;
    const datasProprias = !data && ops.every((o) => o.data);
    box.innerHTML = `<b>${origem === "nota" ? `${lote.notas > 1 ? lote.notas + " notas" : "Nota"}${data ? " de " + dataBr(data) : ""}: ${ops.length} ${ops.length > 1 ? "operações" : "operação"}` : `${ops.length} operações`}</b>${lote.taxas ? `<div class="sub small">Taxas ${lote.notas > 1 ? "das " + lote.notas + " notas" : "da nota"}, R$ ${fmtPreco(lote.taxas)}, divididas pelo valor de cada operação e somadas ao custo.</div>` : ""}<div style="margin-top:6px">${linhas}</div><button class="btn pri wide" type="button" data-kw-lancar-lote ${prontas === ops.length ? "" : "disabled"} style="margin-top:10px">${prontas === ops.length ? `Lançar ${ops.length > 1 ? "as " + ops.length : "esta"}` : `Complete ${ops.length - prontas === 1 ? "a linha marcada" : "as linhas marcadas"}`}</button><p class="note" style="margin-top:6px">Data: ${data ? dataBr(data) : datasProprias ? (origem === "nota" ? "a de cada nota" : "a de cada linha") : ops.some((o) => o.data) ? "a de cada linha; sem data, a do campo Data abaixo" : "a do campo Data abaixo"}. Conta: a escolhida abaixo.</p>`;
    box.querySelectorAll("[data-kw-lote]").forEach((inp) => autocompletar(inp, { aoEscolher: (it) => { ops[+inp.dataset.kwLote].ativo = it.t; mostrarLote(loteAtual, origem); } }));
    // Completar na própria linha: quantidade ou preço que a nota ou a frase não trouxe. Com o valor da
    // operação na nota, o outro sai da conta (valor ÷ quantidade, ou valor ÷ preço).
    box.querySelectorAll("[data-kw-q],[data-kw-p]").forEach((inp) => {
      const campo = "kwQ" in inp.dataset ? "quantidade" : "preco", i = +(inp.dataset.kwQ ?? inp.dataset.kwP);
      const gravar = () => {
        if (!inp.isConnected) return false; // o redesenho já levou este campo
        const v = KB.lerNumero(inp.value);
        if (!inp.value.trim()) return false;
        if (!(v > 0)) { inp.setAttribute("aria-invalid", "true"); return false; }
        const o = ops[i];
        o[campo] = v;
        const outro = campo === "quantidade" ? "preco" : "quantidade";
        if (!(o[outro] > 0) && o.valor > 0) o[outro] = campo === "quantidade" ? Math.round(o.valor / v * 10000) / 10000 : Math.round(o.valor / v);
        const ia = [...box.querySelectorAll("[data-kw-q],[data-kw-p],[data-kw-lote]")].indexOf(inp);
        mostrarLote(loteAtual, origem);
        // O foco segue para o próximo campo que falta, ou para Lançar quando nada mais falta.
        const resto = [...box.querySelectorAll("[data-kw-q],[data-kw-p],[data-kw-lote]")];
        (resto[Math.min(ia, resto.length - 1)] || box.querySelector("[data-kw-lancar-lote]"))?.focus();
        return true;
      };
      inp.addEventListener("change", gravar);
      inp.addEventListener("input", () => inp.removeAttribute("aria-invalid"));
      inp.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); e.stopPropagation(); gravar(); } });
    });
  }

  // ---------- nota de corretagem em PDF (lida neste aparelho) ----------
  // Uma ou várias notas de uma vez (escolhidas ou compartilhadas do celular). As folhas de todos os
  // arquivos são lidas juntas; uma folha repetida (a mesma nota em dois arquivos) entra uma vez só.
  const MAX_PDFS = 20, MAX_PDF = 15 * 1024 * 1024;
  // Fechar a folha só esconde (o DOM fica): "aberta" é estar no DOM e a folha com a classe open.
  const folhaAberta = (caixa) => caixa.isConnected && !!document.getElementById("sh")?.classList.contains("open");
  async function lerArquivosPdf(caixa, arquivos) {
    const b = caixa.querySelector("button"), msg = caixa.querySelector("[role=status]");
    if (caixa.dataset.lendo) return;
    const lista = [...arquivos].filter(Boolean);
    if (!lista.length) return;
    const avisos = [];
    if (lista.length > MAX_PDFS) avisos.push("Li só os " + MAX_PDFS + " primeiros arquivos.");
    const usar = lista.slice(0, MAX_PDFS);
    caixa.dataset.lendo = "1"; b.setAttribute("aria-disabled", "true");
    let foiPara = null;
    let senhaDoLote = null; // a corretora costuma usar a mesma senha em todas as notas: tenta a última antes de perguntar (só na memória, até o fim desta leitura)
    try {
      const paginas = [], vistas = new Set();
      let repetidas = 0, cortou = 0, lidos = 0;
      for (let i = 0; i < usar.length; i++) {
        if (!folhaAberta(caixa)) return; // fechou a folha (Esc ou ✕): para o lote
        const arq = usar[i];
        msg.textContent = "Lendo " + (usar.length > 1 ? (i + 1) + " de " + usar.length + ": " : "") + arq.name + " neste aparelho…";
        if (arq.size > MAX_PDF) { avisos.push(arq.name + ": grande demais (até 15 MB)."); continue; }
        let tentouLembrada = false, perguntou = false;
        const pedir = async (errou) => {
          if (senhaDoLote && !tentouLembrada) { tentouLembrada = true; return senhaDoLote; }
          const motivo = !perguntou && tentouLembrada ? "outra" : errou; // a 1ª pergunta depois da senha lembrada diz que foi ela que não serviu
          perguntou = true; tentouLembrada = true; // o que a pessoa digitar não é reenviado em silêncio
          const s = await pedirSenhaPdf(caixa, motivo, usar.length > 1 ? arq.name : "");
          if (s) senhaDoLote = s;
          return s;
        };
        try {
          const r = await window.KoiwardNotaPdf.textoDoPdf(await arq.arrayBuffer(), pedir);
          if (!folhaAberta(caixa)) return;
          lidos++;
          if (r.total > r.paginas.length) cortou++;
          for (const pg of r.paginas) { const k = pg.trim(); if (!k) continue; if (vistas.has(k)) { repetidas++; continue; } vistas.add(k); paginas.push(pg); }
        } catch (e) {
          if (!folhaAberta(caixa)) return;
          avisos.push((usar.length > 1 ? arq.name + ": " : "") + (e.codigo === "senha" ? "sem a senha, não abre. A senha costuma ser os 3 primeiros dígitos do CPF; confira no site da corretora."
            : e.codigo === "sem-texto" ? "é uma imagem (escaneado), sem texto para ler. Baixe a nota de novo no site da corretora, ou copie o texto e cole acima."
            : e.codigo === "sem-rede" ? "o leitor de PDF não carregou. Confira a internet e tente de novo."
            : "não consegui ler (" + e.message + ")."));
          if (e.codigo === "sem-rede") break; // sem o leitor, os outros também não abrem
        }
      }
      if (repetidas) avisos.push(repetidas + (repetidas > 1 ? " folhas repetidas (a mesma nota em mais de um arquivo) entraram" : " folha repetida entrou") + " uma vez só.");
      if (cortou) avisos.push("Li só as primeiras 200 folhas de " + (cortou > 1 ? cortou + " arquivos" : "um arquivo") + "; divida o PDF para ler o resto.");
      if (!folhaAberta(caixa)) return;
      const lote = paginas.length ? window.KoiwardNotaPdf.lerNotasDoPdf(paginas, KB.lerNota, ajudaFrase()) : null;
      if (!lote) {
        if (lidos) avisos.unshift("Não achei compras ou vendas à vista " + (lidos > 1 ? "nestes PDFs" : "neste PDF") + ". É nota de corretagem (padrão Sinacor)? Opções, termo e futuros ficam de fora.");
        msg.textContent = avisos.join(" ");
        return;
      }
      msg.textContent = avisos.join(" ");
      mostrarLote(lote, "nota");
      foiPara = document.getElementById("kw-lote")?.querySelector("input,button");
      foiPara?.focus();
    } finally {
      senhaDoLote = null;
      delete caixa.dataset.lendo; b.removeAttribute("aria-disabled");
      caixa.fecharSenha?.();
      const a = document.activeElement;
      if (!foiPara && caixa.isConnected && (!a || a === document.body || !a.isConnected)) b.focus();
    }
  }
  function botaoNotaPdf(P) {
    const caixa = document.createElement("div");
    caixa.className = "kw-pdf";
    caixa.style.cssText = "margin:-6px 0 14px";
    const entrada = document.createElement("input");
    entrada.type = "file"; entrada.accept = ".pdf,application/pdf"; entrada.multiple = true; entrada.hidden = true;
    const b = document.createElement("button");
    b.type = "button"; b.className = "btn sm"; b.textContent = "Ler notas em PDF";
    b.title = "Uma ou várias de uma vez";
    const msg = document.createElement("p");
    msg.className = "sub small"; msg.setAttribute("role", "status"); msg.style.marginTop = "6px";
    b.addEventListener("click", () => { if (!caixa.dataset.lendo) entrada.click(); });
    entrada.addEventListener("change", () => { const fs = [...(entrada.files || [])]; entrada.value = ""; lerArquivosPdf(caixa, fs); });
    caixa.append(b, entrada, msg);
    (document.getElementById("nlok") || document.getElementById("nl")).after(caixa);
  }
  /** Senha do PDF num campo da própria folha: fica neste aparelho, só para abrir o arquivo, e não é guardada. */
  function pedirSenhaPdf(caixa, errou, nome) {
    return new Promise((resolver) => {
      caixa.fecharSenha?.(); // pedido anterior, se houver, termina como "desistiu"
      if (!folhaAberta(caixa)) { resolver(null); return; }
      const f = document.createElement("div");
      f.className = "kw-senha"; f.style.marginTop = "8px";
      const id = "kw-senha-pdf";
      f.innerHTML = `<label class="field" style="margin-bottom:6px"><span>${errou === "outra" ? "A senha da nota anterior não abriu esta" : errou ? "Senha errada. Tente de novo" : "Este PDF tem senha"}${nome ? " (" + esc(nome) + ")" : ""}</span><input id="${id}" type="password" autocomplete="one-time-code" enterkeyhint="go" aria-describedby="${id}-d"></label><small class="kw-dica" id="${id}-d">Costuma ser os 3 primeiros dígitos do CPF. Fica só neste aparelho, para abrir o arquivo.</small><div class="row" style="gap:8px;margin-top:8px"><button type="button" class="btn sm pri" data-ok>Abrir</button><button type="button" class="btn sm q" data-nao>Cancelar</button></div>`;
      caixa.append(f);
      const campo = f.querySelector("input");
      let vigia = null;
      // A senha só passa para o pdf.js; o campo some (e com ele o texto) assim que a pessoa responde.
      const fim = (v) => { if (vigia) vigia.disconnect(); caixa.fecharSenha = null; campo.value = ""; f.remove(); resolver(v); };
      caixa.fecharSenha = () => fim(null);
      const abrir = () => { const v = campo.value; if (!v) { campo.setAttribute("aria-invalid", "true"); campo.focus(); return; } fim(v); };
      f.querySelector("[data-ok]").addEventListener("click", abrir);
      f.querySelector("[data-nao]").addEventListener("click", () => fim(null));
      campo.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); abrir(); } });
      // Folha fechada (Esc ou ✕) no meio da pergunta: a leitura termina como "desistiu", sem ficar pendurada.
      vigia = new MutationObserver(() => { if (!caixa.isConnected || !document.getElementById("sh")?.classList.contains("open")) fim(null); });
      vigia.observe(document.getElementById("sh") || document.body, { attributes: true, attributeFilter: ["class"], childList: true, subtree: true });
      if (errou) campo.setAttribute("aria-invalid", "true");
      setTimeout(() => campo.focus(), 0);
    });
  }
  KW.lerNotaPdf = () => { const i = document.querySelector(".kw-pdf input[type=file]"); if (i && !i.closest(".kw-pdf").dataset.lendo) i.click(); return !!i; };
  /** PDFs que chegaram pelo Compartilhar do celular: abre a folha de lançar e lê como se tivessem sido escolhidos. */
  KW.lerPdfsRecebidos = (arquivos) => new Promise((pronto) => {
    KW.abrirLancamento();
    let n = 0;
    const tentar = () => {
      const c = document.querySelector(".kw-pdf");
      if (c) { lerArquivosPdf(c, arquivos).finally(() => pronto(true)); return; }
      if (++n > 40) { pronto(false); return; } // a folha não montou (sem login ou sem o leitor)
      setTimeout(tentar, 50);
    };
    tentar();
  });
  KW.abrirLancamento = () => { pedidoT = null; pedidoNl = null; TW.sheet("lanc"); };

  async function lancarLote(botao) {
    if (!loteAtual) return;
    const dataCampo = document.getElementById("fdt")?.value || isoHoje();
    const conta = document.getElementById("fconta");
    const carteira = (conta && conta.dataset.real && conta.value) || api()?.carteiraDeLancar?.() || "principal";
    const lancamentos = loteAtual.operacoes.map((o) => ({ ativo: o.ativo, tipo: o.tipo, quantidade: o.quantidade, preco: o.preco, data: o.data || loteAtual.data || dataCampo, taxas: o.taxas || 0, moeda: mercadoDe(o.ativo) === "B3" ? "BRL" : "USD" }));
    if (!logado()) { TW.fechar(); TW.toast("Sem conta, o lançamento fica só neste aparelho e é de exemplo."); return; }
    const texto = botao.textContent;
    botao.disabled = true; botao.textContent = "Lançando…";
    try {
      const r = await api().api("POST", "/api/lancamentos/lote", { lancamentos, origem: loteAtual.origem === "nota" ? "nota" : "app", carteira });
      for (const l of lancamentos) lembrarLancamento({ ...l, carteira });
      TW.fechar();
      const ids = r.ids || [];
      // Desfazer tira só o que este lote lançou (o motor confere as posições antes de apagar).
      TW.toast(`${r.importados} ${r.importados === 1 ? "operação lançada" : "operações lançadas"}${r.repetidos ? `; ${r.repetidos} já ${r.repetidos === 1 ? "estava" : "estavam"} na carteira e ficaram de fora` : ""}.`, ids.length ? async () => {
        try { const d = await api().api("POST", "/api/lancamentos/desfazer-lote", { ids }); TW.toast(d.apagados === 1 ? "Desfeito: a operação saiu." : `Desfeito: ${d.apagados} operações saíram.`); api().recarregar(); }
        catch (e) { TW.toast("Não consegui desfazer: " + e.message); }
      } : null);
      api().recarregar();
    } catch (e) {
      botao.disabled = false; botao.textContent = texto;
      erroNaFolha("O Koiward não aceitou a nota: " + e.message + ". Nada foi lançado.", "Tentar de novo", () => lancarLote(botao));
    }
  }

  // ---------- folha "Lançar operação" ----------
  let pedidoT = null, pedidoNl = null, pedidoAlerta = null;
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-open]");
    if (b) {
      if (b.dataset.open === "lanc") { pedidoT = b.dataset.t || null; pedidoNl = b.dataset.nl || null; }
      if (b.dataset.open === "newalert") pedidoAlerta = b.dataset.t || null;
    }
    const l = e.target.closest("[data-kw-lancar-lote]");
    if (l) { e.preventDefault(); lancarLote(l); }
  }, true);

  async function preencherPreco(t, forcar) {
    const fp = document.getElementById("fp");
    if (!fp || !t) return;
    const auto = fp.dataset.kwAuto === "1" || !fp.value.trim();
    if (!auto && !forcar) return;
    const tipo = (document.querySelector("[data-tp][aria-pressed=true]") || { dataset: {} }).dataset.tp || "c";
    if (!["c", "v"].includes(tipo)) return; // opção, termo etc. têm preço próprio
    const por = (p, txt) => {
      if (document.getElementById("ftk")?.value.toUpperCase() !== t) return;
      fp.value = fmtPreco(p); fp.dataset.kwAuto = "1"; dica(fp, txt);
      const fq = document.getElementById("fq");
      if (fq && /^(r\$|us\$)/i.test(fq.value.trim())) fq.dispatchEvent(new Event("change")); // valor total esperando o preço
      TW.prevLanc();
    };
    const a = A[t];
    const u = ultimos()[t];
    if (a && a.real && a.p > 0) por(a.p, "Cotação de agora. Troque se pagou outro preço.");
    else if (u && u.preco > 0) por(u.preco, `Seu último preço, de ${dataBr(u.data)}. Confira.`);
    else { fp.value = ""; fp.dataset.kwAuto = "1"; dica(fp, logado() ? "Buscando a cotação…" : ""); TW.prevLanc(); }
    if (logado() && !(a && a.real)) {
      try {
        const p = await api().cotacao(t);
        if (p > 0 && fp.dataset.kwAuto === "1") por(p, "Cotação de agora. Troque se pagou outro preço.");
        else if (fp.dataset.kwAuto === "1" && !fp.value) dica(fp, "Sem cotação agora. Escreva o preço que você pagou.");
      } catch { if (fp.dataset.kwAuto === "1" && !fp.value) dica(fp, "Sem cotação agora. Escreva o preço que você pagou."); }
    }
  }

  function prepararLancamento(P) {
    const ftk = $("#ftk"), fq = $("#fq"), fp = $("#fp"), fdt = $("#fdt"), taxa = $("#ftaxa"), conta = $("#fconta");
    if (!ftk || ftk.dataset.kwPronto) return;
    ftk.dataset.kwPronto = "1";
    const u = ultimos();
    if (ST.real && !pedidoNl) {
      // Nada de exemplo: ativo só se veio de onde a pessoa tocou; quantidade e preço em branco até haver o que sugerir.
      if (!pedidoT && !pedidoNl) ftk.value = "";
      fq.value = ""; fp.value = ""; fp.dataset.kwAuto = "1";
      if (taxa) { taxa.value = ""; taxa.placeholder = "0,00"; }
    }
    ftk.placeholder = "PETR4, Petrobras, bitcoin…";
    const ultimoQ = (u[ftk.value] || u.__ultimo || {}).quantidade;
    fq.placeholder = ultimoQ ? "ex.: " + fmtNum(ultimoQ) : "ex.: 100";
    fp.placeholder = "0,00";
    for (const el of [fq, fp, taxa]) if (el) { el.setAttribute("inputmode", "decimal"); el.setAttribute("enterkeyhint", "next"); el.setAttribute("autocomplete", "off"); }
    fp.setAttribute("enterkeyhint", "done");
    dica(fq, "Ou o valor, como R$ 1.000.");
    if (ftk.value && ST.real && !pedidoNl) preencherPreco(ftk.value.toUpperCase(), true);
    let escolhido = ftk.value.toUpperCase();
    // trocar de ativo troca o preço; escolher de novo o mesmo não mexe no que a pessoa escreveu
    autocompletar(ftk, { aoEscolher: (it) => { preencherPreco(it.t, it.t !== escolhido); escolhido = it.t; TW.prevLanc(); focarDepois(fq); } });
    // com mouse e teclado, a lista já aparece ao abrir (carteira e usados há pouco); no toque, só quando tocar no campo
    setTimeout(() => { if (document.activeElement === ftk && !ftk.value && matchMedia("(pointer: fine)").matches) ftk.click(); }, 0);
    fp.addEventListener("input", () => { fp.dataset.kwAuto = "0"; dica(fp, ""); });
    // quantidade escrita como valor ("R$ 1000", "1000 reais"): vira quantidade pelo preço
    const converter = () => {
      const v = fq.value.trim();
      if (!/^(r\$|us\$|u\$|\$)|\b(reais|real|d[oó]lares)\b/i.test(v)) return;
      const total = KB.lerNumero(v.replace(/\b(reais|real|d[oó]lares)\b/i, "").trim());
      const p = KB.lerNumero(fp.value), t = ftk.value.trim().toUpperCase();
      if (!(total > 0)) return;
      if (!(p > 0)) { dica(fq, "Diga o preço para o app calcular a quantidade de " + v + ".", true); return; }
      const q = mercadoDe(t) === "B3" ? Math.floor(total / p) : Math.floor(total / p * 1e8) / 1e8;
      const sobra = total - q * p;
      fq.value = fmtNum(q);
      dica(fq, `${moedaTxt(t)}${fmtPreco(total)} ÷ ${moedaTxt(t)}${fmtPreco(p)} = ${fmtNum(q)}${sobra >= 0.01 ? `, sobram ${moedaTxt(t)}${fmtPreco(sobra)}` : ""}.`);
      TW.prevLanc();
    };
    fq.addEventListener("change", converter);
    fq.addEventListener("blur", converter);
    // datas rápidas
    if (fdt && !P.querySelector(".kw-datas")) {
      const ch = document.createElement("div");
      ch.className = "kw-chips kw-datas"; ch.setAttribute("role", "group"); ch.setAttribute("aria-label", "Data rápida");
      const marcar = () => ch.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.kwD === fdt.value)));
      for (const [rot, n] of [["Hoje", 0], ["Ontem", 1], ["Anteontem", 2]]) {
        const b = document.createElement("button");
        b.type = "button"; b.className = "chip"; b.textContent = rot; b.dataset.kwD = isoHoje(n);
        b.addEventListener("click", () => { fdt.value = b.dataset.kwD; marcar(); fdt.dispatchEvent(new Event("input", { bubbles: true })); });
        ch.append(b);
      }
      fdt.closest(".field").append(ch); // dentro do campo: a grade de duas colunas não ganha uma célula a mais
      fdt.addEventListener("input", marcar);
      fdt.addEventListener("change", marcar);
      marcar();
    }
    // conta: as carteiras de verdade, lembrando a última usada
    if (conta && logado() && api().pedirCarteiras) {
      api().pedirCarteiras().then((lista) => {
        if (!lista || !document.contains(conta)) return;
        const lembrada = ler(CH_CONTA, null);
        const atual = api().carteiraDeLancar();
        conta.innerHTML = lista.map((c) => `<option value="${esc(c.id)}">${esc(c.nome)}${c.instituicao && c.instituicao !== c.nome ? " · " + esc(c.instituicao) : ""}</option>`).join("");
        conta.value = atual !== "principal" ? atual : (lista.some((c) => c.id === lembrada) ? lembrada : atual);
        conta.dataset.real = "1";
        if (lista.length < 2) conta.closest(".field").hidden = true; // uma conta só: nada a escolher
      });
    }
    // repetir a última operação
    const ult = u.__ultimo;
    if (ult && ult.ativo && !pedidoT && !pedidoNl && !P.querySelector(".kw-repetir")) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "kw-repetir";
      b.innerHTML = `<b>Repetir: ${esc(ult.tipo)} de ${fmtNum(ult.quantidade)} ${esc(ult.ativo)}</b><span>${dataBr(ult.data)}</span>`;
      b.addEventListener("click", () => {
        garantir({ t: ult.ativo, n: indice?.porCodigo.get(ult.ativo)?.n });
        ftk.value = ult.ativo; fq.value = fmtNum(ult.quantidade);
        document.querySelector(`[data-tp="${ult.tipo === "venda" ? "v" : "c"}"]`)?.click();
        if (taxa && ult.taxas) taxa.value = fmtPreco(ult.taxas);
        fdt.value = isoHoje(); fdt.dispatchEvent(new Event("input", { bubbles: true }));
        fp.value = ""; fp.dataset.kwAuto = "1";
        preencherPreco(ult.ativo, true);
        if (!fp.value) { fp.value = fmtPreco(ult.preco); dica(fp, `Preço da última vez, de ${dataBr(ult.data)}. Confira.`); }
        TW.prevLanc();
        b.remove();
        fp.focus(); fp.select();
      });
      const hd = P.querySelector(".hd");
      hd ? hd.after(b) : P.prepend(b);
    }
    // a frase livre cresce com o texto colado
    const nl = $("#nl");
    if (nl) {
      nl.setAttribute("enterkeyhint", "next");
      const crescer = () => { nl.style.height = "auto"; nl.style.height = Math.min(nl.scrollHeight + 2, 220) + "px"; };
      nl.addEventListener("input", crescer);
      crescer();
    }
    if (nl && window.KoiwardNotaPdf && logado() && !P.querySelector(".kw-pdf")) botaoNotaPdf(P);
    TW.prevLanc();
    if (!pedidoT && !pedidoNl) focarDepois(ST.real ? ftk : (nl || ftk), { preventScroll: true });
    else if (pedidoT && !pedidoNl) focarDepois(fq, { preventScroll: true });
  }

  // ---------- folha "Novo alerta" ----------
  function prepararAlerta() {
    const alt = $("#alt"), alv = $("#alv");
    if (!alt || alt.dataset.kwPronto) return;
    alt.dataset.kwPronto = "1";
    alt.placeholder = "PETR4, Apple, bitcoin ou USD";
    if (alv) { alv.setAttribute("inputmode", "decimal"); alv.setAttribute("enterkeyhint", "done"); }
    const sugerir = (t) => {
      const a = A[t];
      if (!alv || !a) return;
      if (ST.real) {
        if (a.real && a.p > 0) { alv.value = fmtPreco(a.p * 0.95); dica(alv, `Hoje: ${TW.px(t)}. Sugestão: 5% abaixo.`); }
        else { alv.value = ""; dica(alv, logado() ? "Buscando a cotação…" : ""); api()?.cotacao?.(t).then((p) => { if (p > 0 && !alv.value && $("#alt")?.value.toUpperCase() === t) { alv.value = fmtPreco(p * 0.95); dica(alv, `Hoje: ${TW.px(t)}. Sugestão: 5% abaixo.`); TW.alPrev(); } else if (!alv.value) dica(alv, "Sem cotação agora. Escreva o preço do aviso."); }); }
      }
      TW.alPrev();
    };
    if (ST.real && !pedidoAlerta) { alt.value = ""; if (alv) alv.value = ""; TW.alPrev(); }
    autocompletar(alt, { aoEscolher: (it) => { sugerir(it.t); focarDepois(alv); } });
    if (ST.real && alt.value) sugerir(alt.value.toUpperCase());
  }

  // ---------- Ctrl+K e "Adicionar ativo": setas e Enter ----------
  function navegarLista(input, seletor, acao) {
    if (input.dataset.kwNav) return;
    input.dataset.kwNav = "1";
    input.setAttribute("enterkeyhint", "go");
    input.setAttribute("autocapitalize", "off");
    input.setAttribute("autocorrect", "off");
    input.setAttribute("spellcheck", "false");
    let i = -1;
    const itens = () => [...document.querySelectorAll(seletor)];
    const marcar = (n) => { const l = itens(); l.forEach((x) => x.classList.remove("kw-ativa")); if (!l.length) { i = -1; return; } i = (n + l.length) % l.length; l[i].classList.add("kw-ativa"); l[i].scrollIntoView({ block: "nearest" }); };
    input.addEventListener("input", () => { i = -1; proximoQuadro(() => { const l = itens(); if (l.length && input.value.trim()) { l[0].classList.add("kw-ativa"); i = 0; } }); });
    input.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); marcar(i < 0 ? (e.key === "ArrowDown" ? 0 : -1) : i + (e.key === "ArrowDown" ? 1 : -1)); }
      else if (e.key === "Enter") { const l = itens(); const alvo = l[i >= 0 ? i : 0]; if (alvo) { e.preventDefault(); e.stopPropagation(); if (alvo.dataset.go || alvo.dataset.go === "") lembrar((alvo.dataset.go || "").replace(/^ativo-/, "").toUpperCase()); acao(alvo); } }
    });
  }

  // ---------- Enter avança em qualquer folha ----------
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" || e.defaultPrevented || e.isComposing || e.shiftKey || e.altKey || e.ctrlKey || e.metaKey) return;
    const el = e.target;
    const P = document.getElementById("shp");
    if (!P || !P.contains(el) || !el.matches("input:not([type=checkbox]):not([type=radio]):not([type=range]), select, textarea#nl")) return;
    if (el.getAttribute("aria-expanded") === "true") return; // o autocompletar cuida
    const campos = [...P.querySelectorAll("input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=hidden]), select, textarea")]
      .filter((c) => !c.disabled && c.offsetParent !== null && !c.closest("[hidden]") && !c.closest(".kw-lote"));
    const i = campos.indexOf(el);
    // da frase livre: pula para depois dos campos que ela preencheu
    let prox = el.id === "nl" ? ["ftk", "fq", "fp"].map((id) => document.getElementById(id)).find((c) => c && c.offsetParent !== null && !c.value.trim())
      : campos.slice(i + 1).find((c) => c.id !== "ftaxa" || !document.getElementById("fp")?.value);
    if (el.id === "nl" && document.getElementById("kw-lote")) { e.preventDefault(); document.querySelector("[data-kw-lancar-lote]:not([disabled])")?.click(); return; }
    if (el.id === "fp" || el.id === "ftaxa") prox = null; // preço preenchido: Enter salva (data, taxas e conta já vêm prontas)
    e.preventDefault();
    if (prox) { prox.focus(); if (prox.select && prox.type !== "date") prox.select(); return; }
    const pri = [...P.querySelectorAll("button.btn.pri:not([disabled]):not([data-kw-lancar-lote])")].find((x) => !x.closest(".kw-erro"));
    if (pri) pri.click();
  });

  // Botão de arquivo feito de label: Enter e espaço abrem a escolha, como num botão.
  document.addEventListener("keydown", (e) => {
    if ((e.key !== "Enter" && e.key !== " ") || !(e.target instanceof HTMLLabelElement) || e.target.getAttribute("role") !== "button") return;
    const f = e.target.querySelector("input[type=file]"); if (!f) return;
    e.preventDefault(); f.click();
  });
  // "Colar a chave" do primeiro uso leva direto ao quadro de Fontes em Ajustes.
  document.addEventListener("click", (e) => {
    if (!e.target.closest("[data-kw-fontes]")) return;
    let n = 0;
    const achar = () => { const f = document.getElementById("tw-fontes"); if (f) { f.scrollIntoView({ block: "start" }); focarDepois(f.querySelector("button, input")); } else if (n++ < 20) setTimeout(achar, 150); };
    setTimeout(achar, 150);
  });

  // ---------- cada folha que abre ----------
  const folha = document.getElementById("shp");
  if (folha) new MutationObserver(() => {
    if ($("#ftk")) prepararLancamento(folha);
    if ($("#alt")) prepararAlerta();
    const cq = $("#cq"); if (cq) navegarLista(cq, "#cr button.it", (b) => b.click());
    const aq = $("#aq"); if (aq) navegarLista(aq, "#ar .it", (row) => row.querySelector('[data-tg^="fav:"]')?.click());
    const pvt = $("#pvt"); if (pvt) autocompletar(pvt, {});
    // Círculos: tese, palpite, pacto e outro ativo também acham pelo nome
    folha.querySelectorAll("#kw-a, #kw-oat").forEach((i) => autocompletar(i, {}));
    // teclado certo no celular para todo número
    folha.querySelectorAll("input[inputmode=decimal], input[inputmode=numeric]").forEach((i) => { if (!i.getAttribute("enterkeyhint")) i.setAttribute("enterkeyhint", "next"); });
    if (!$("#ftk")) { pedidoT = null; pedidoNl = null; }
    if (!$("#alt")) pedidoAlerta = null;
  }).observe(folha, { childList: true });

  // Primeiro uso: a busca de ativos também usa a lista completa.
  // Busca da Carteira (app/dados.js): troca a lista própria pelo autocompletar.
  new MutationObserver(() => {
    const b = document.querySelector("#tw-busca input");
    if (b && !b.dataset.kwAc) {
      const velha = b.nextElementSibling;
      if (velha && velha.getAttribute("role") === "list") velha.hidden = true;
      b.placeholder = "Buscar ativo: código, nome ou apelido (PETR4, Itaú, magalu)";
      const ac = autocompletar(b, { aoEscolher: (it) => { b.value = ""; location.hash = "ativo-" + it.t.toLowerCase(); } });
      // corta a busca antiga do dados.js; como isso também corta o ouvinte do autocompletar, ele é chamado aqui
      b.addEventListener("input", (e) => { if (velha) velha.hidden = true; e.stopImmediatePropagation(); ac.aoDigitar(); }, true);
    }
    const obq = document.getElementById("obq");
    if (obq && !obq.dataset.kwNav) { obq.dataset.kwNav = "1"; obq.setAttribute("autocapitalize", "off"); obq.setAttribute("autocorrect", "off"); obq.setAttribute("spellcheck", "false"); catalogo(); }
  }).observe(document.getElementById("main") || document.body, { childList: true, subtree: true });

  // ---------- atalhos de teclado ----------
  const ATALHOS = [["/", "Buscar ativo ou comando"], ["Ctrl K", "O mesmo, de qualquer lugar"], ["N", "Lançar operação"], ["A", "Novo alerta"], ["G e I", "Ir para o Início"], ["G e C", "Ir para a Carteira"], ["G e L", "Ir para as Listas"], ["?", "Ver estes atalhos"], ["Enter", "Na folha: vai para o próximo campo e, no último, salva"], ["Esc", "Fecha a lista ou a folha"]];
  let esperaG = 0;
  document.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const el = e.target;
    if (el.closest && el.closest("input, textarea, select, [contenteditable=true], [role=combobox]")) return;
    if (document.getElementById("sh")?.classList.contains("open")) return;
    const k = e.key.toLowerCase();
    if (Date.now() - esperaG < 1200) {
      esperaG = 0;
      const ir = { i: "inicio", c: "carteira", l: "listas", a: "alertas" }[k];
      if (ir) { e.preventDefault(); location.hash = ir; }
      return;
    }
    if (e.key === "/") { e.preventDefault(); TW.sheet("cmd"); }
    else if (k === "n") { e.preventDefault(); pedidoT = null; pedidoNl = null; TW.sheet("lanc"); }
    else if (k === "a") { e.preventDefault(); pedidoAlerta = null; TW.sheet("newalert"); }
    else if (k === "g") { esperaG = Date.now(); }
    else if (e.key === "?") { e.preventDefault(); TW.abrir(`<div class="hd"><h2 id="sht">Atalhos de teclado</h2><button class="ib" data-close aria-label="Fechar">✕</button></div><div class="kw-atalhos">${ATALHOS.map(([a, b]) => `<span>${a.split(" ").map((x) => `<kbd>${esc(x)}</kbd>`).join(" ")}</span><span>${esc(b)}</span>`).join("")}</div>`); }
  });

  // Dica discreta dos atalhos no Ctrl+K (só com teclado físico)
  new MutationObserver(() => {
    const cq = document.getElementById("cq");
    if (cq && !document.getElementById("kw-dica-atalhos")) {
      const p = document.createElement("p");
      p.id = "kw-dica-atalhos"; p.className = "note kw-so-teclado"; p.style.margin = "8px 0 0";
      p.innerHTML = `<span class="kw-kbd">↑</span> <span class="kw-kbd">↓</span> escolhem, <span class="kw-kbd">Enter</span> abre. Em qualquer tela: <span class="kw-kbd">N</span> lança, <span class="kw-kbd">?</span> mostra os atalhos.`;
      document.getElementById("cr")?.after(p);
    }
  }).observe(folha || document.body, { childList: true });

  // ---------- folhas do app no lugar das janelas do navegador ----------
  // KW.formulario({ titulo, texto, campos, botao, perigo, enviar }) abre uma folha com campos;
  // enviar(valores) roda ao salvar: se lançar erro, a folha fica aberta com o erro e os valores.
  // Devolve o que enviar devolveu, ou null se a pessoa fechou.
  // Campo: { id, rotulo, tipo: texto|numero|dinheiro|data|mes|ativo|escolha|lista, valor, dica, opcoes:[[valor, rótulo]],
  //          obrigatorio, sugestoes:[texto], validar(v, todos) => mensagem }
  let nForm = 0;
  // Ao fechar uma folha, o foco volta para quem a abriu (como as janelas do navegador faziam).
  function devolverFoco(el) { setTimeout(() => { if (el && document.contains(el) && el.offsetParent !== null && !document.getElementById("sh")?.classList.contains("open")) el.focus(); }, 0); }
  KW.formulario = (op) => new Promise((resolver) => {
    const f = "kwf" + ++nForm;
    const voltar = document.activeElement;
    const campoHtml = (c) => {
      const id = `${f}-${c.id}`;
      const v = c.valor == null ? "" : String(c.valor);
      const dicaHtml = c.dica ? `<small class="kw-dica" id="${id}-d" data-fixa="${esc(c.dica)}">${esc(c.dica)}</small>` : "";
      const desc = c.dica ? ` aria-describedby="${id}-d"` : "";
      if (c.tipo === "escolha") {
        // grupo de rádio: só o marcado entra no Tab; setas trocam
        return `<div class="field"><span id="${id}-r">${esc(c.rotulo)}</span><div class="seg" role="radiogroup" aria-labelledby="${id}-r"${desc} data-kwf-escolha="${esc(c.id)}">${c.opcoes.map(([val, rot]) => `<button type="button" role="radio" aria-checked="${val === v}" tabindex="${val === v ? 0 : -1}" data-v="${esc(val)}">${esc(rot)}</button>`).join("")}</div>${dicaHtml}</div>`;
      }
      if (c.tipo === "lista") {
        return `<label class="field"><span>${esc(c.rotulo)}</span><select id="${id}"${desc}>${c.opcoes.map(([val, rot]) => `<option value="${esc(val)}" ${val === v ? "selected" : ""}>${esc(rot)}</option>`).join("")}</select>${dicaHtml}</label>`;
      }
      const tipo = { data: "date", mes: "month" }[c.tipo] || "text";
      const modo = c.tipo === "numero" || c.tipo === "dinheiro" ? ' inputmode="decimal"' : "";
      const lista = c.sugestoes ? ` list="${id}-l"` : "";
      return `<label class="field"><span>${esc(c.rotulo)}</span><input id="${id}" type="${tipo}"${modo}${lista}${desc} value="${esc(v)}" autocomplete="off" ${c.placeholder ? `placeholder="${esc(c.placeholder)}"` : ""} enterkeyhint="next">${c.sugestoes ? `<datalist id="${id}-l">${c.sugestoes.map((x) => `<option value="${esc(x)}">`).join("")}</datalist>` : ""}${dicaHtml}</label>`;
    };
    const perigo = op.perigo ? ' style="background:var(--dn);color:var(--bg);border-color:var(--dn)"' : "";
    TW.abrir(`<div class="hd"><h2 id="sht">${esc(op.titulo)}</h2><button class="ib" data-close aria-label="Fechar">✕</button></div>${op.texto ? `<p class="sub" style="margin:-2px 0 14px">${esc(op.texto)}</p>` : ""}<div data-kwf="${f}">${(op.campos || []).map(campoHtml).join("")}</div><button class="btn pri wide" type="button" data-kwf-ok="${f}"${perigo}>${esc(op.botao || "Salvar")}</button>${op.rodape ? `<p class="note" style="margin-top:8px">${esc(op.rodape)}</p>` : ""}`);
    const P = document.getElementById("shp");
    const caixa = P.querySelector(`[data-kwf="${f}"]`);
    let feito = false, salvando = false;
    const fim = (v) => { if (feito) return; feito = true; vigia.disconnect(); resolver(v); devolverFoco(voltar); };
    // Fechar no meio do envio não cancela o envio: a resposta ainda chega a quem pediu.
    const vigia = new MutationObserver(() => { if (!salvando && (!document.contains(caixa) || !document.getElementById("sh")?.classList.contains("open"))) fim(null); });
    vigia.observe(document.getElementById("sh"), { attributes: true, attributeFilter: ["class"], childList: true, subtree: true });
    // escolhas (botões que se comportam como rádio)
    const marcarEscolha = (g, b) => {
      g.querySelectorAll("button").forEach((x) => { x.setAttribute("aria-checked", String(x === b)); x.tabIndex = x === b ? 0 : -1; });
      g.dispatchEvent(new Event("change", { bubbles: true }));
    };
    KW.marcarEscolha = (id, valor) => { const g = caixa.querySelector(`[data-kwf-escolha="${id}"]`); const b = g?.querySelector(`[data-v="${valor}"]`); if (b) marcarEscolha(g, b); };
    caixa.querySelectorAll("[data-kwf-escolha]").forEach((g) => {
      g.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) marcarEscolha(g, b); });
      g.addEventListener("keydown", (e) => {
        const passo = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!passo) return;
        e.preventDefault();
        const bs = [...g.querySelectorAll("button")], i = bs.indexOf(document.activeElement);
        const b = bs[(i + passo + bs.length) % bs.length]; marcarEscolha(g, b); b.focus();
      });
    });
    for (const c of op.campos || []) {
      const el = document.getElementById(`${f}-${c.id}`);
      if (c.tipo === "ativo" && el) autocompletar(el, { aoEscolher: (it) => c.aoEscolher && c.aoEscolher(it, ler()) });
      if (c.aoMudar) (el || caixa.querySelector(`[data-kwf-escolha="${c.id}"]`))?.addEventListener("change", () => c.aoMudar(ler()));
    }
    function ler() {
      const v = {};
      for (const c of op.campos || []) {
        if (c.tipo === "escolha") { v[c.id] = caixa.querySelector(`[data-kwf-escolha="${c.id}"] [aria-checked=true]`)?.dataset.v ?? ""; continue; }
        const el = document.getElementById(`${f}-${c.id}`);
        const bruto = el ? el.value.trim() : "";
        v[c.id] = c.tipo === "numero" || c.tipo === "dinheiro" ? (bruto ? KB.lerNumero(bruto) : null) : c.tipo === "ativo" ? bruto.toUpperCase() : bruto;
      }
      return v;
    }
    // Enter passa para o próximo campo; no último, salva.
    caixa.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.isComposing || e.defaultPrevented || !(e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement)) return;
      if (e.target.getAttribute("aria-expanded") === "true") return; // a lista de ativos aberta usa o Enter
      e.preventDefault();
      const campos = [...caixa.querySelectorAll("input,select")];
      const i = campos.indexOf(e.target);
      if (i >= 0 && i < campos.length - 1) campos[i + 1].focus(); else P.querySelector(`[data-kwf-ok="${f}"]`).click();
    });
    focarDepois(caixa.querySelector("input,select") || P.querySelector(`[data-kwf-ok="${f}"]`));
    KW.formularioAberto = { ler, texto: (id) => document.getElementById(`${f}-${id}`)?.value ?? "", definir: (id, valor) => { const el = document.getElementById(`${f}-${id}`); if (el) { el.value = valor; } } };
    const ok = P.querySelector(`[data-kwf-ok="${f}"]`);
    ok.addEventListener("click", async () => {
      const v = ler();
      for (const c of op.campos || []) {
        const x = v[c.id];
        let msg = "";
        if (c.obrigatorio && (x == null || x === "")) msg = c.faltou || `Preencha ${c.rotulo.toLowerCase()}.`;
        else if ((c.tipo === "numero" || c.tipo === "dinheiro") && x != null && !(x >= 0)) msg = `${c.rotulo}: escreva um número, como 1.234,56.`;
        else if (c.validar) msg = c.validar(x, v) || "";
        if (msg) { if (c.tipo === "escolha") erroNaFolha(msg); else KW.erroNoCampo(`${f}-${c.id}`, msg); return; }
      }
      if (!op.enviar) { TW.fechar(); fim(v); return; }
      const texto = ok.textContent;
      ok.disabled = true; ok.textContent = op.enviando || "Salvando…"; salvando = true;
      const aberta = () => document.contains(caixa) && document.getElementById("sh")?.classList.contains("open");
      try {
        const r = await op.enviar(v);
        salvando = false;
        const estaAberta = aberta(); // só fecha a folha se ainda for esta (a pessoa pode ter aberto outra)
        fim(r === undefined ? v : r);
        if (estaAberta) TW.fechar();
      } catch (e) {
        salvando = false;
        if (!aberta()) { fim(null); TW.toast((op.erro || "O Koiward não aceitou") + ": " + e.message); return; }
        ok.disabled = false; ok.textContent = texto; erroNaFolha((op.erro || "O Koiward não aceitou") + ": " + e.message + ". O que você preencheu continua aqui.", "Tentar de novo", () => ok.click());
      }
    });
  });

  /** Pergunta de sim ou não numa folha do app. Devolve "ok", "outro" (segundo botão) ou null. */
  KW.confirmar = (op) => new Promise((resolver) => {
    const voltar = document.activeElement;
    const perigo = op.perigo ? ' style="background:var(--dn);color:var(--bg);border-color:var(--dn)"' : "";
    TW.abrir(`<div class="hd"><h2 id="sht">${esc(op.titulo)}</h2><button class="ib" data-close aria-label="Fechar">✕</button></div>${op.texto ? `<p class="sub" style="margin:-2px 0 14px;white-space:pre-line">${esc(op.texto)}</p>` : ""}${op.html || ""}<div class="${op.outro || op.sozinho ? "" : "two"}" style="display:grid;gap:8px;${op.outro || op.sozinho ? "" : "grid-template-columns:1fr 1fr"}"><button class="btn pri" type="button" data-kwc="ok"${perigo}>${esc(op.botao || "Confirmar")}</button>${op.outro ? `<button class="btn" type="button" data-kwc="outro">${esc(op.outro)}</button>` : ""}${op.sozinho ? "" : `<button class="btn${op.outro ? " q" : ""}" type="button" data-kwc="nao">${esc(op.cancelar || "Cancelar")}</button>`}</div>`);
    const P = document.getElementById("shp");
    let feito = false;
    const fim = (v) => { if (feito) return; feito = true; vigia.disconnect(); resolver(v); devolverFoco(voltar); };
    const marca = P.querySelector("[data-kwc]");
    const vigia = new MutationObserver(() => { if (!document.contains(marca) || !document.getElementById("sh")?.classList.contains("open")) fim(null); });
    vigia.observe(document.getElementById("sh"), { attributes: true, attributeFilter: ["class"], childList: true, subtree: true });
    P.querySelectorAll("[data-kwc]").forEach((b) => b.addEventListener("click", () => { const v = b.dataset.kwc; fim(v === "nao" ? null : v); TW.fechar(); }));
    // o que não tem volta começa no Cancelar; o resto, no botão principal
    focarDepois(P.querySelector(op.perigo ? '[data-kwc="nao"]' : '[data-kwc="ok"]'));
  });

  /** Mostra que algo foi feito e oferece desfazer (no lugar de perguntar antes). */
  KW.feito = (texto, desfazer) => TW.toast(texto, desfazer || null);

  // A lista completa chega logo depois que o app abre, sem atrasar a primeira tela.
  (window.requestIdleCallback || ((f) => setTimeout(f, 1200)))(() => catalogo());
})();
