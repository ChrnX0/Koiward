// Páginas do painel: login e painel principal.
// Tudo num arquivo só, sem dependências, para funcionar no celular e no computador.

const estilo = `
  :root { color-scheme: light dark; --borda: #8884; --suave: #8882; }
  * { box-sizing: border-box; }
  body { font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; margin: 0; padding: 16px; max-width: 960px; margin-inline: auto; line-height: 1.4; }
  h1 { font-size: 1.3rem; margin: 0 0 4px; }
  h2 { font-size: 1.05rem; margin: 24px 0 8px; }
  .sub { opacity: .7; font-size: .9rem; margin-bottom: 12px; }
  .cartoes { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; }
  .cartao { border: 1px solid var(--borda); border-radius: 10px; padding: 12px; }
  .estado { font-weight: 600; }
  .online { color: #1a7f37; } .offline { color: #cf222e; } .mercado_fechado, .desligado, .sem_registro { color: #9a6700; }
  table { width: 100%; border-collapse: collapse; font-size: .92rem; }
  th, td { text-align: left; padding: 6px 8px; border-bottom: 1px solid var(--borda); }
  th { background: var(--suave); }
  .rolar { overflow-x: auto; }
  input, select, button { font: inherit; padding: 6px 8px; border-radius: 6px; border: 1px solid var(--borda); }
  input[type=text], input[type=number] { width: 100%; min-width: 70px; }
  button { cursor: pointer; }
  .primario { background: #0969da; color: white; border-color: #0969da; }
  .aviso { padding: 8px 12px; border-radius: 8px; background: var(--suave); margin: 8px 0; }
  .erro { color: #cf222e; }
`;

export function paginaLogin(mensagem) {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Vigia de ações</title><style>${estilo} form { max-width: 320px; margin: 15vh auto; display: grid; gap: 10px; }</style></head>
<body><form method="post" action="/login">
<h1>Vigia de ações</h1>
${mensagem ? `<div class="aviso erro">${mensagem}</div>` : ""}
<input type="password" name="senha" placeholder="Senha do painel" autocomplete="current-password" required autofocus>
<button class="primario" type="submit">Entrar</button>
</form></body></html>`;
}

export function paginaPainel() {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<title>Vigia de ações</title><style>${estilo}</style></head>
<body>
<h1>Vigia de ações</h1>
<div class="sub">Atualiza sozinho a cada 15 segundos. <span id="atualizado"></span> · <a href="/sair">Sair</a></div>
<div id="erro" class="aviso erro" hidden></div>

<h2>Conexões agora</h2>
<div class="cartoes" id="conexoes"></div>

<h2>Tempo em cada estado</h2>
<div class="sub">
  <label><input type="radio" name="periodo" value="dia" checked> 24 horas</label>
  <label><input type="radio" name="periodo" value="semana"> 7 dias</label>
  <label><input type="radio" name="periodo" value="mes"> 30 dias</label>
</div>
<div class="rolar"><table id="tempos"></table></div>

<h2>Últimas cotações</h2>
<div class="rolar"><table id="precos"></table></div>

<h2>Últimos alertas</h2>
<div class="rolar"><table id="alertas"></table></div>

<h2>Gatilhos</h2>
<div class="sub">Mercado: EUA (até 30 ações, via Alpaca) ou Cripto (pares da Coinbase, como BTC-USD). Deixe um limite vazio para não usar.</div>
<div class="rolar"><table id="gatilhos"></table></div>
<p><button id="maisLinha">Adicionar linha</button> <button class="primario" id="salvar">Salvar gatilhos</button> <span id="salvo"></span></p>

<script>
const NOMES = { alpaca: "Alpaca (ações EUA)", coinbase: "Coinbase (cripto)" };
const ESTADOS = { online: "Online", offline: "Offline", mercado_fechado: "Mercado fechado", desligado: "Desligado", sem_registro: "Sem registro" };
let ultimo = null;

const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const hora = (ts) => new Date(ts).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const num = (n) => n == null ? "" : Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 6 });
const duracao = (min) => min >= 1440 ? (min / 1440).toFixed(1).replace(".", ",") + " dias" : min >= 60 ? (min / 60).toFixed(1).replace(".", ",") + " h" : min + " min";

async function carregar() {
  try {
    const r = await fetch("/api/estado", { cache: "no-store" });
    if (r.status === 401) { location.href = "/painel"; return; }
    const d = await r.json();
    if (d.erro) throw new Error(d.erro);
    ultimo = d;
    document.getElementById("erro").hidden = true;
    desenhar();
  } catch (e) {
    const el = document.getElementById("erro"); el.hidden = false; el.textContent = "Não consegui ler o vigia: " + e.message;
  }
}

function desenhar() {
  const d = ultimo;
  document.getElementById("atualizado").textContent = "Lido às " + hora(d.agora) + ".";
  document.getElementById("conexoes").innerHTML = Object.entries(d.conexoes).map(([f, e]) =>
    '<div class="cartao"><div>' + esc(NOMES[f] || f) + '</div><div class="estado ' + esc(e) + '">' + esc(ESTADOS[e] || e) + '</div></div>').join("");

  const periodo = document.querySelector("input[name=periodo]:checked").value;
  const est = d.estatisticas[periodo];
  let linhas = "<tr><th>Conexão</th><th>Estado</th><th>Tempo</th><th>%</th></tr>";
  for (const [f, estados] of Object.entries(est)) {
    const itens = Object.entries(estados);
    if (!itens.length) linhas += "<tr><td>" + esc(NOMES[f]) + "</td><td colspan=3>Ainda sem dados</td></tr>";
    for (const [e, v] of itens) linhas += "<tr><td>" + esc(NOMES[f]) + '</td><td class="' + esc(e) + '">' + esc(ESTADOS[e] || e) + "</td><td>" + duracao(v.minutos) + "</td><td>" + String(v.porcentagem).replace(".", ",") + "%</td></tr>";
  }
  document.getElementById("tempos").innerHTML = linhas;

  const precos = Object.entries(d.precos);
  document.getElementById("precos").innerHTML = "<tr><th>Ativo</th><th>Preço</th><th>Fonte</th><th>Quando</th></tr>" +
    (precos.length ? precos.map(([t, p]) => "<tr><td>" + esc(t) + "</td><td>" + num(p.preco) + "</td><td>" + esc(p.feed) + "</td><td>" + hora(p.ts) + "</td></tr>").join("") : "<tr><td colspan=4>Nenhuma cotação ainda</td></tr>");

  document.getElementById("alertas").innerHTML = "<tr><th>Quando</th><th>Alerta</th></tr>" +
    (d.alertas.length ? d.alertas.map((a) => "<tr><td>" + hora(a.ts) + "</td><td>" + esc(a.texto) + "</td></tr>").join("") : "<tr><td colspan=2>Nenhum alerta ainda</td></tr>");

  if (!document.getElementById("gatilhos").dataset.editando) desenharGatilhos(d.gatilhos);
}

function linhaGatilho(g = {}) {
  return "<tr><td><input type=text class=ticker value='" + esc(g.ticker) + "' placeholder='AAPL ou BTC-USD'></td>" +
    "<td><select class=mercado><option" + (g.mercado === "EUA" ? " selected" : "") + ">EUA</option><option" + (g.mercado === "Cripto" ? " selected" : "") + ">Cripto</option></select></td>" +
    "<td><input type=number step=any class=acima value='" + esc(g.acima ?? "") + "'></td>" +
    "<td><input type=number step=any class=abaixo value='" + esc(g.abaixo ?? "") + "'></td>" +
    "<td><button class=remover title='Remover'>✕</button></td></tr>";
}

function desenharGatilhos(lista) {
  const t = document.getElementById("gatilhos");
  t.innerHTML = "<tr><th>Ativo</th><th>Mercado</th><th>Avisar acima de</th><th>Avisar abaixo de</th><th></th></tr>" + (lista.length ? lista : [{}]).map(linhaGatilho).join("");
}

document.getElementById("gatilhos").addEventListener("input", (e) => { e.currentTarget.dataset.editando = "1"; });
document.getElementById("gatilhos").addEventListener("click", (e) => {
  if (e.target.classList.contains("remover")) { e.target.closest("tr").remove(); e.currentTarget.dataset.editando = "1"; }
});
document.getElementById("maisLinha").onclick = () => {
  const t = document.getElementById("gatilhos"); t.dataset.editando = "1"; t.insertAdjacentHTML("beforeend", linhaGatilho());
};
document.getElementById("salvar").onclick = async () => {
  const lista = [...document.querySelectorAll("#gatilhos tr")].slice(1).map((tr) => ({
    ticker: tr.querySelector(".ticker").value, mercado: tr.querySelector(".mercado").value,
    acima: tr.querySelector(".acima").value, abaixo: tr.querySelector(".abaixo").value,
  })).filter((g) => g.ticker.trim());
  const aviso = document.getElementById("salvo");
  aviso.textContent = "Salvando…";
  const r = await fetch("/api/gatilhos", { method: "POST", headers: { "content-type": "application/json", "x-painel": "1" }, body: JSON.stringify(lista) });
  const d = await r.json();
  if (d.erro) { aviso.textContent = "Não salvou: " + d.erro; aviso.className = "erro"; return; }
  aviso.textContent = "Salvo: " + d.total + " gatilhos."; aviso.className = "";
  delete document.getElementById("gatilhos").dataset.editando;
  carregar();
};
document.querySelectorAll("input[name=periodo]").forEach((r) => r.onchange = () => ultimo && desenhar());

carregar();
setInterval(carregar, 15000);
</script>
</body></html>`;
}
