// Koiward: pequenos detalhes vivos da identidade "lago à noite" (v10).
// 1) Separa "R$", inteiros e centavos dos números grandes (.big), para o R$ ficar pequeno e alto.
// 2) Marca o bloco do patrimônio como um lago (.lago) e solta uma onda quando o valor muda:
//    o movimento explica a mudança, e não aparece com "menos movimento" ligado.
// Não mexe em dado nenhum: só lê o texto que as telas já escreveram.
(() => {
  const RE = /^\s*(R\$|US\$|\$)\s?([\d.]+)(,\d+)?\s*$/;
  let ultimoPatrimonio = ""; // as telas redesenham o <main> inteiro, então guardo o texto, não o elemento
  const calmo = matchMedia("(prefers-reduced-motion: reduce)");

  function partes(el) {
    if (el.querySelector(".vm")) return;
    const m = el.textContent.match(RE);
    if (!m) return;
    const esc = (t) => t.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
    el.innerHTML = `<span class="vm">${esc(m[1])}</span>${esc(m[2])}${m[3] ? `<span class="vc">${esc(m[3])}</span>` : ""}`;
  }

  function onda(lago) {
    if (calmo.matches) return;
    let a = lago.querySelector(":scope > .anel");
    if (!a) { a = document.createElement("i"); a.className = "anel"; a.setAttribute("aria-hidden", "true"); lago.prepend(a); }
    a.classList.remove("vai"); void a.offsetWidth; a.classList.add("vai");
  }

  function passar() {
    document.querySelectorAll("main .big").forEach((el) => {
      const txt = el.textContent.replace(/\s/g, "");
      partes(el);
      const lago = el.closest(".homegrid > div");
      if (lago && !lago.classList.contains("lago")) lago.classList.add("lago");
      if (!lago) return;
      // só no modo real: na demonstração o preço anda sem redesenhar a tela, e a onda pareceria resposta a um toque
      const real = typeof ST !== "undefined" && ST ? !!ST.real : true; // ST é "let" do index.html: não fica em window
      if (real && ultimoPatrimonio && ultimoPatrimonio !== txt) onda(lago);
      ultimoPatrimonio = txt;
    });
  }

  let pedido = 0;
  const agendar = () => { if (!pedido) pedido = requestAnimationFrame(() => { pedido = 0; passar(); }); };
  new MutationObserver(agendar).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  addEventListener("DOMContentLoaded", agendar);
  agendar();
})();
