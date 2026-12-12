// Vigia de ações: um Worker + um único Durable Object na Cloudflare.
// O objeto segura as conexões em tempo real (Alpaca e Coinbase), confere os
// gatilhos, avisa no Telegram, mede o tempo online/offline e serve o painel.

import { DurableObject } from "cloudflare:workers";
import { paginaPainel, paginaLogin } from "./painel.js";

const MINUTO = 60_000;
const PRAZO_SILENCIO = 2 * MINUTO; // Coinbase: sem mensagem há mais que isso = offline
const PRAZO_SEM_REGISTRO = 3 * MINUTO; // sem batida há mais que isso = o vigia ficou parado
const MAX_ACOES_ALPACA = 30; // limite do plano grátis da Alpaca
const FEEDS = ["alpaca", "coinbase"];

// ---------------------------------------------------------------------------
// O vigia (Durable Object)
// ---------------------------------------------------------------------------
export class Vigia extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.conexoes = {}; // feed -> { ws, autenticado, ultimaMsg }
    this.precos = new Map(); // ticker -> { preco, ts, feed }
    this.precosSujos = new Set(); // tickers com preço novo ainda não gravado
    ctx.blockConcurrencyWhile(async () => this.criarTabelas());
  }

  criarTabelas() {
    // Esquema pensado para crescer: ativos, listas (favoritas, acompanhando...),
    // lançamentos da carteira e gatilhos. Painel de listas e carteira vem depois.
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS ativos (
        ticker TEXT PRIMARY KEY, mercado TEXT NOT NULL, nome TEXT,
        criado_em INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS listas (
        id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL UNIQUE,
        ordem INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS lista_ativos (
        lista_id INTEGER NOT NULL REFERENCES listas(id) ON DELETE CASCADE,
        ticker TEXT NOT NULL REFERENCES ativos(ticker) ON DELETE CASCADE,
        ordem INTEGER DEFAULT 0, PRIMARY KEY (lista_id, ticker));
      CREATE TABLE IF NOT EXISTS lancamentos (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ticker TEXT NOT NULL REFERENCES ativos(ticker),
        data TEXT NOT NULL, tipo TEXT NOT NULL CHECK (tipo IN ('compra', 'venda')),
        quantidade REAL NOT NULL, preco REAL NOT NULL, moeda TEXT NOT NULL,
        taxas REAL DEFAULT 0, obs TEXT);
      CREATE TABLE IF NOT EXISTS gatilhos (
        ticker TEXT PRIMARY KEY REFERENCES ativos(ticker) ON DELETE CASCADE,
        acima REAL, abaixo REAL,
        disparou_acima INTEGER DEFAULT 0, disparou_abaixo INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS eventos (
        id INTEGER PRIMARY KEY AUTOINCREMENT, feed TEXT NOT NULL,
        estado TEXT NOT NULL, ts INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS alertas (
        id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, ticker TEXT,
        regra TEXT, preco REAL, limite REAL, texto TEXT NOT NULL,
        enviado INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS precos (
        ticker TEXT PRIMARY KEY, preco REAL, ts INTEGER, feed TEXT);
      CREATE TABLE IF NOT EXISTS meta (chave TEXT PRIMARY KEY, valor TEXT);
      INSERT OR IGNORE INTO listas (nome, ordem) VALUES ('Favoritas', 1), ('Acompanhando', 2);
    `);
    this.gravarMeta("versao_esquema", 1);
    for (const p of this.sql.exec("SELECT * FROM precos").toArray()) {
      this.precos.set(p.ticker, { preco: p.preco, ts: p.ts, feed: p.feed });
    }
  }

  // --- metadados simples --------------------------------------------------
  lerMeta(chave) {
    const linha = this.sql.exec("SELECT valor FROM meta WHERE chave = ?", chave).toArray()[0];
    return linha ? linha.valor : null;
  }
  gravarMeta(chave, valor) {
    this.sql.exec(
      "INSERT INTO meta (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor",
      chave, String(valor));
  }

  // --- chamado pelo cron e por qualquer acesso: garante que o vigia está de pé
  async verificar() {
    await this.passo();
    if ((await this.ctx.storage.getAlarm()) === null) {
      await this.ctx.storage.setAlarm(Date.now() + MINUTO);
    }
    return { ok: true };
  }

  // --- alarme: roda a cada minuto ------------------------------------------
  async alarm() {
    try {
      await this.passo();
    } catch (erro) {
      console.log("erro no alarme:", erro && erro.stack ? erro.stack : erro);
    }
    // Reagenda sempre, mesmo se algo falhou, para o vigia não parar
    await this.ctx.storage.setAlarm(Date.now() + MINUTO);
  }

  // Um passo do vigia: preenche buracos, religa conexões, anota estados,
  // grava preços e manda o que estiver pendente no Telegram.
  async passo() {
    const agora = Date.now();
    this.registrarBuraco(agora);
    await this.garantirConexoes();
    this.anotarEstados(agora);
    this.gravarPrecos();
    this.gravarMeta("ultima_batida", agora);
    try {
      await this.enviarPendentes();
    } catch (erro) {
      // Telegram fora do ar não pode derrubar o vigia: tenta de novo no próximo minuto
      console.log("falha ao falar com o Telegram:", String(erro));
    }
  }

  // Se a última batida está velha, o vigia ficou parado: registra "sem_registro"
  // desde a última batida, para o tempo parado aparecer nas estatísticas.
  registrarBuraco(agora) {
    const ultima = Number(this.lerMeta("ultima_batida") || 0);
    if (!ultima || agora - ultima <= PRAZO_SEM_REGISTRO) return;
    for (const feed of FEEDS) {
      if (this.ultimoEstado(feed) !== "sem_registro") {
        this.sql.exec("INSERT INTO eventos (feed, estado, ts) VALUES (?, 'sem_registro', ?)", feed, ultima + MINUTO);
      }
    }
    this.novoAlerta({ texto: `O vigia ficou parado de ${hora(ultima)} até ${hora(agora)} e voltou.` });
  }

  // --- gatilhos ----------------------------------------------------------------
  listarGatilhos() {
    return this.sql.exec("SELECT g.ticker, a.mercado, g.acima, g.abaixo FROM gatilhos g JOIN ativos a USING (ticker) ORDER BY a.mercado, g.ticker").toArray();
  }

  // Substitui a lista inteira de gatilhos (vem do painel ou da planilha)
  async salvarGatilhos(lista) {
    const limpos = validarGatilhos(lista);
    this.sql.exec("DELETE FROM gatilhos");
    for (const g of limpos) {
      // O ativo fica cadastrado mesmo se o gatilho sair depois (listas e carteira usam)
      this.sql.exec(
        "INSERT INTO ativos (ticker, mercado, criado_em) VALUES (?, ?, ?) ON CONFLICT(ticker) DO UPDATE SET mercado = excluded.mercado",
        g.ticker, g.mercado, Date.now());
      this.sql.exec("INSERT INTO gatilhos (ticker, acima, abaixo) VALUES (?, ?, ?)", g.ticker, g.acima, g.abaixo);
    }
    // Fecha as conexões para elas reabrirem com a lista nova de ativos
    for (const feed of FEEDS) this.fecharConexao(feed);
    await this.verificar();
    return { ok: true, total: limpos.length };
  }

  tickersDo(mercado) {
    return this.sql.exec("SELECT g.ticker FROM gatilhos g JOIN ativos a USING (ticker) WHERE a.mercado = ?", mercado).toArray().map((r) => r.ticker);
  }

  // --- conexões ------------------------------------------------------------------
  feedConfigurado(feed) {
    if (feed === "alpaca") {
      return this.tickersDo("EUA").length > 0 && this.env.ALPACA_KEY_ID && this.env.ALPACA_SECRET_KEY;
    }
    return this.tickersDo("Cripto").length > 0;
  }

  async garantirConexoes() {
    for (const feed of FEEDS) {
      const c = this.conexoes[feed];
      if (!this.feedConfigurado(feed)) {
        this.fecharConexao(feed);
        continue;
      }
      if (c && c.ws && c.ws.readyState === 1) {
        // Coinbase: aberta mas muda demais = trata como caída e religa
        if (feed === "coinbase" && Date.now() - c.ultimaMsg > PRAZO_SILENCIO) this.fecharConexao(feed);
        else continue;
      }
      try {
        await this.abrirConexao(feed);
      } catch (erro) {
        console.log(`falha ao conectar ${feed}:`, String(erro));
        this.fecharConexao(feed);
      }
    }
  }

  fecharConexao(feed) {
    const c = this.conexoes[feed];
    if (c && c.ws) {
      try { c.ws.close(1000, "religando"); } catch (_) {}
    }
    delete this.conexoes[feed];
  }

  async abrirConexao(feed) {
    const url = feed === "alpaca" ? this.env.ALPACA_URL : this.env.COINBASE_URL;
    // No Worker, a conexão de saída usa fetch com o cabeçalho Upgrade e https://
    const resp = await fetch(url.replace(/^wss:/, "https:").replace(/^ws:/, "http:"), {
      headers: { Upgrade: "websocket" },
    });
    const ws = resp.webSocket;
    if (!ws) throw new Error(`${feed} recusou a conexão (HTTP ${resp.status})`);
    ws.accept();
    const c = { ws, autenticado: feed === "coinbase", ultimaMsg: Date.now() };
    this.conexoes[feed] = c;

    ws.addEventListener("message", (e) => {
      c.ultimaMsg = Date.now();
      try {
        if (feed === "alpaca") this.aoReceberAlpaca(c, e.data);
        else this.aoReceberCoinbase(e.data);
      } catch (erro) {
        console.log(`mensagem ruim de ${feed}:`, String(erro));
      }
    });
    ws.addEventListener("close", () => {
      if (this.conexoes[feed] === c) delete this.conexoes[feed];
    });
    ws.addEventListener("error", () => {
      if (this.conexoes[feed] === c) delete this.conexoes[feed];
    });

    if (feed === "alpaca") {
      ws.send(JSON.stringify({ action: "auth", key: this.env.ALPACA_KEY_ID, secret: this.env.ALPACA_SECRET_KEY }));
    } else {
      // Coinbase: um canal por mensagem; heartbeats evita a queda por silêncio
      ws.send(JSON.stringify({ type: "subscribe", channel: "heartbeats" }));
      ws.send(JSON.stringify({ type: "subscribe", channel: "ticker", product_ids: this.tickersDo("Cripto") }));
    }
  }

  aoReceberAlpaca(c, dados) {
    const mensagens = JSON.parse(dados);
    for (const m of Array.isArray(mensagens) ? mensagens : [mensagens]) {
      if (m.T === "success" && m.msg === "authenticated") {
        c.autenticado = true;
        const tickers = this.tickersDo("EUA").slice(0, MAX_ACOES_ALPACA);
        c.ws.send(JSON.stringify({ action: "subscribe", trades: tickers }));
      } else if (m.T === "error") {
        console.log("erro da Alpaca:", m.code, m.msg);
        if (m.code === 406) this.novoAlerta({ texto: "A Alpaca recusou: já existe outra conexão com a sua chave (erro 406)." });
      } else if (m.T === "t") {
        this.novoPreco(m.S, Number(m.p), "alpaca");
      }
    }
  }

  aoReceberCoinbase(dados) {
    const m = JSON.parse(dados);
    if (m.channel !== "ticker" || !Array.isArray(m.events)) return;
    for (const ev of m.events) {
      for (const t of ev.tickers || []) this.novoPreco(t.product_id, Number(t.price), "coinbase");
    }
  }

  // --- preços e alertas ---------------------------------------------------------
  novoPreco(ticker, preco, feed) {
    if (!ticker || !Number.isFinite(preco)) return;
    this.precos.set(ticker, { preco, ts: Date.now(), feed });
    this.precosSujos.add(ticker);
    this.conferirGatilho(ticker, preco);
  }

  // Dispara quando o preço cruza o limite e só dispara de novo depois que
  // o preço voltar para o outro lado (evita um alerta por negócio).
  conferirGatilho(ticker, preco) {
    const g = this.sql.exec("SELECT * FROM gatilhos WHERE ticker = ?", ticker).toArray()[0];
    if (!g) return;
    if (g.acima != null) {
      if (preco >= g.acima && !g.disparou_acima) {
        this.sql.exec("UPDATE gatilhos SET disparou_acima = 1 WHERE ticker = ?", ticker);
        this.novoAlerta({ ticker, regra: "acima", preco, limite: g.acima,
          texto: `${ticker} subiu para ${formatar(preco)}, acima de ${formatar(g.acima)}.` });
      } else if (preco < g.acima && g.disparou_acima) {
        this.sql.exec("UPDATE gatilhos SET disparou_acima = 0 WHERE ticker = ?", ticker);
      }
    }
    if (g.abaixo != null) {
      if (preco <= g.abaixo && !g.disparou_abaixo) {
        this.sql.exec("UPDATE gatilhos SET disparou_abaixo = 1 WHERE ticker = ?", ticker);
        this.novoAlerta({ ticker, regra: "abaixo", preco, limite: g.abaixo,
          texto: `${ticker} caiu para ${formatar(preco)}, abaixo de ${formatar(g.abaixo)}.` });
      } else if (preco > g.abaixo && g.disparou_abaixo) {
        this.sql.exec("UPDATE gatilhos SET disparou_abaixo = 0 WHERE ticker = ?", ticker);
      }
    }
  }

  novoAlerta({ ticker = null, regra = null, preco = null, limite = null, texto }) {
    this.sql.exec(
      "INSERT INTO alertas (ts, ticker, regra, preco, limite, texto) VALUES (?, ?, ?, ?, ?, ?)",
      Date.now(), ticker, regra, preco, limite, texto);
  }

  // Grava os preços novos no SQLite (no máximo uma linha por ativo por passo)
  gravarPrecos() {
    for (const ticker of this.precosSujos) {
      const p = this.precos.get(ticker);
      this.sql.exec(
        "INSERT INTO precos (ticker, preco, ts, feed) VALUES (?, ?, ?, ?) ON CONFLICT(ticker) DO UPDATE SET preco = excluded.preco, ts = excluded.ts, feed = excluded.feed",
        ticker, p.preco, p.ts, p.feed);
    }
    this.precosSujos.clear();
  }

  // Manda no Telegram os alertas ainda não enviados, até 10 por passo,
  // porque o plano grátis limita as chamadas externas de cada execução.
  async enviarPendentes() {
    if (!this.env.TELEGRAM_TOKEN || !this.env.TELEGRAM_CHAT_ID) return;
    const pendentes = this.sql.exec("SELECT id, texto FROM alertas WHERE enviado = 0 ORDER BY id LIMIT 10").toArray();
    for (const a of pendentes) {
      const resp = await fetch(`${this.env.TELEGRAM_API}/bot${this.env.TELEGRAM_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: this.env.TELEGRAM_CHAT_ID, text: a.texto }),
      });
      if (!resp.ok) {
        console.log("Telegram recusou:", resp.status, await resp.text());
        break; // tenta de novo no próximo passo
      }
      this.sql.exec("UPDATE alertas SET enviado = 1 WHERE id = ?", a.id);
    }
  }

  // --- estados online/offline --------------------------------------------------
  estadoAtual(feed, agora) {
    if (!this.feedConfigurado(feed)) return "desligado";
    const c = this.conexoes[feed];
    if (!c || !c.ws || c.ws.readyState !== 1) return "offline";
    if (feed === "coinbase") return agora - c.ultimaMsg <= PRAZO_SILENCIO ? "online" : "offline";
    if (!c.autenticado) return "offline";
    // Alpaca: fora do pregão o IEX não manda negócios; silêncio não é queda
    return mercadoAmericanoAberto(agora) ? "online" : "mercado_fechado";
  }

  ultimoEstado(feed) {
    const e = this.sql.exec("SELECT estado FROM eventos WHERE feed = ? ORDER BY id DESC LIMIT 1", feed).toArray()[0];
    return e ? e.estado : null;
  }

  anotarEstados(agora) {
    for (const feed of FEEDS) {
      const estado = this.estadoAtual(feed, agora);
      const anterior = this.ultimoEstado(feed);
      if (estado === anterior) continue;
      this.sql.exec("INSERT INTO eventos (feed, estado, ts) VALUES (?, ?, ?)", feed, estado, agora);
      const nome = feed === "alpaca" ? "Alpaca" : "Coinbase";
      if (estado === "offline" && anterior && anterior !== "desligado") {
        this.novoAlerta({ texto: `${nome} caiu às ${hora(agora)}. Vou tentar religar a cada minuto.` });
      } else if ((estado === "online" || estado === "mercado_fechado") && (anterior === "offline" || anterior === "sem_registro")) {
        this.novoAlerta({ texto: `${nome} voltou às ${hora(agora)}.` });
      }
    }
  }

  // Tempo e porcentagem em cada estado, por feed, no período [desde, agora]
  estatisticas(desde, agora) {
    const resultado = {};
    for (const feed of FEEDS) {
      const anterior = this.sql.exec(
        "SELECT estado, ts FROM eventos WHERE feed = ? AND ts <= ? ORDER BY ts DESC, id DESC LIMIT 1", feed, desde).toArray()[0];
      const depois = this.sql.exec(
        "SELECT estado, ts FROM eventos WHERE feed = ? AND ts > ? ORDER BY ts, id", feed, desde).toArray();
      const linha = anterior ? [{ estado: anterior.estado, ts: desde }, ...depois] : depois;
      const tempos = {};
      for (let i = 0; i < linha.length; i++) {
        const fim = i + 1 < linha.length ? linha[i + 1].ts : agora;
        tempos[linha[i].estado] = (tempos[linha[i].estado] || 0) + Math.max(0, fim - linha[i].ts);
      }
      const total = Object.values(tempos).reduce((a, b) => a + b, 0);
      resultado[feed] = Object.fromEntries(Object.entries(tempos).map(([estado, ms]) => [
        estado, { minutos: Math.round(ms / MINUTO), porcentagem: total ? Math.round((ms / total) * 1000) / 10 : 0 },
      ]));
    }
    return resultado;
  }

  // --- leituras para o painel e para a ponte -------------------------------------
  async estado() {
    await this.verificar();
    const agora = Date.now();
    return {
      agora,
      conexoes: Object.fromEntries(FEEDS.map((f) => [f, this.estadoAtual(f, agora)])),
      estatisticas: {
        dia: this.estatisticas(agora - 24 * 60 * MINUTO, agora),
        semana: this.estatisticas(agora - 7 * 24 * 60 * MINUTO, agora),
        mes: this.estatisticas(agora - 30 * 24 * 60 * MINUTO, agora),
      },
      precos: Object.fromEntries(this.precos),
      gatilhos: this.listarGatilhos(),
      alertas: this.sql.exec("SELECT id, ts, ticker, regra, preco, limite, texto FROM alertas ORDER BY id DESC LIMIT 30").toArray(),
    };
  }

  async alertasDesde(id) {
    await this.verificar();
    const agora = Date.now();
    return {
      alertas: this.sql.exec("SELECT id, ts, ticker, regra, preco, limite, texto FROM alertas WHERE id > ? ORDER BY id LIMIT 200", Number(id) || 0).toArray(),
      conexoes: Object.fromEntries(FEEDS.map((f) => [f, this.estadoAtual(f, agora)])),
      estatisticas_dia: this.estatisticas(agora - 24 * 60 * MINUTO, agora),
    };
  }
}

// ---------------------------------------------------------------------------
// Funções de apoio
// ---------------------------------------------------------------------------
function validarGatilhos(lista) {
  if (!Array.isArray(lista)) throw new Error("a lista de gatilhos precisa ser uma lista");
  const vistos = new Set();
  const limpos = [];
  for (const g of lista) {
    const ticker = String(g.ticker || "").trim().toUpperCase();
    const mercado = String(g.mercado || "").trim();
    if (!ticker) continue;
    if (!/^[A-Z0-9.\-]{1,20}$/.test(ticker)) throw new Error(`ticker inválido: ${ticker}`);
    if (mercado !== "EUA" && mercado !== "Cripto") throw new Error(`${ticker}: mercado precisa ser EUA ou Cripto`);
    const acima = numeroOuNulo(g.acima);
    const abaixo = numeroOuNulo(g.abaixo);
    if (vistos.has(ticker)) throw new Error(`${ticker} aparece duas vezes`);
    vistos.add(ticker);
    limpos.push({ ticker, mercado, acima, abaixo });
  }
  if (limpos.filter((g) => g.mercado === "EUA").length > MAX_ACOES_ALPACA) {
    throw new Error(`a Alpaca grátis aceita no máximo ${MAX_ACOES_ALPACA} ações`);
  }
  return limpos;
}

function numeroOuNulo(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(",", "."));
  if (!Number.isFinite(n)) throw new Error(`valor inválido: ${v}`);
  return n;
}

function formatar(n) {
  return Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 6 });
}

function hora(ts) {
  return new Date(ts).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
}

// Pregão regular da bolsa americana: 9h30 às 16h de Nova York, dias úteis.
// Feriados não estão incluídos nesta versão.
function mercadoAmericanoAberto(ts) {
  const partes = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(ts)).map((p) => [p.type, p.value]));
  if (partes.weekday === "Sat" || partes.weekday === "Sun") return false;
  const minutos = Number(partes.hour) * 60 + Number(partes.minute);
  return minutos >= 9 * 60 + 30 && minutos < 16 * 60;
}

// --- login do painel: senha -> cookie assinado com HMAC -----------------------
async function chaveHmac(env) {
  return crypto.subtle.importKey("raw", new TextEncoder().encode("painel:" + env.PAINEL_SENHA),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
}

async function assinar(env, texto) {
  const assinatura = await crypto.subtle.sign("HMAC", await chaveHmac(env), new TextEncoder().encode(texto));
  return btoa(String.fromCharCode(...new Uint8Array(assinatura))).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");
}

async function cookieValido(env, req) {
  if (!env.PAINEL_SENHA) return false;
  const cookie = req.headers.get("cookie") || "";
  const m = cookie.match(/(?:^|;\s*)vigia=([^;]+)/);
  if (!m) return false;
  const [validade, assinatura] = decodeURIComponent(m[1]).split(".");
  if (!validade || !assinatura || Number(validade) < Date.now()) return false;
  return iguaisSemVazar(assinatura, await assinar(env, validade));
}

// Compara dois textos sem vazar, pelo tempo, onde eles diferem
async function iguaisSemVazar(a, b) {
  const [ha, hb] = await Promise.all([a, b].map((t) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(t)))));
  const va = new Uint8Array(ha), vb = new Uint8Array(hb);
  let dif = 0;
  for (let i = 0; i < va.length; i++) dif |= va[i] ^ vb[i];
  return dif === 0;
}

function json(dados, status = 200) {
  return new Response(JSON.stringify(dados), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

function html(corpo, status = 200, extras = {}) {
  return new Response(corpo, { status, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", ...extras } });
}

// ---------------------------------------------------------------------------
// O Worker: painel, ponte com a planilha e cron
// ---------------------------------------------------------------------------
export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const vigia = env.VIGIA.get(env.VIGIA.idFromName("unico"));

    try {
      // Ponte com a planilha: protegida pela chave secreta no cabeçalho
      if (url.pathname.startsWith("/ponte/")) {
        if (!env.PONTE_CHAVE || !(await iguaisSemVazar(req.headers.get("x-ponte-chave") || "", env.PONTE_CHAVE))) {
          return json({ erro: "chave inválida" }, 401);
        }
        if (url.pathname === "/ponte/alertas" && req.method === "GET") {
          return json(await vigia.alertasDesde(url.searchParams.get("desde")));
        }
        if (url.pathname === "/ponte/gatilhos" && req.method === "POST") {
          return json(await vigia.salvarGatilhos(await req.json()));
        }
        return json({ erro: "caminho desconhecido" }, 404);
      }

      // Login do painel
      if (url.pathname === "/login" && req.method === "POST") {
        const form = await req.formData();
        const senhaCerta = env.PAINEL_SENHA && (await iguaisSemVazar(String(form.get("senha") || ""), env.PAINEL_SENHA));
        if (!senhaCerta) return html(paginaLogin("Senha errada."), 401);
        const validade = String(Date.now() + 30 * 24 * 60 * MINUTO); // 30 dias
        const valor = encodeURIComponent(`${validade}.${await assinar(env, validade)}`);
        return new Response(null, { status: 303, headers: {
          location: "/painel",
          "set-cookie": `vigia=${valor}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${30 * 24 * 3600}`,
        } });
      }
      if (url.pathname === "/sair") {
        return new Response(null, { status: 303, headers: { location: "/painel", "set-cookie": "vigia=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0" } });
      }

      // Daqui para baixo, só com login
      const logado = await cookieValido(env, req);
      if (url.pathname === "/" || url.pathname === "/painel") {
        return logado ? html(paginaPainel()) : html(paginaLogin(env.PAINEL_SENHA ? "" : "Falta configurar a senha do painel (PAINEL_SENHA)."));
      }
      if (!logado) return json({ erro: "faça login" }, 401);

      if (url.pathname === "/api/estado" && req.method === "GET") {
        return json(await vigia.estado());
      }
      if (url.pathname === "/api/gatilhos" && req.method === "POST") {
        // Proteção extra: o pedido precisa vir do próprio painel
        if (req.headers.get("x-painel") !== "1") return json({ erro: "pedido recusado" }, 403);
        return json(await vigia.salvarGatilhos(await req.json()));
      }
      return json({ erro: "não encontrado" }, 404);
    } catch (erro) {
      return json({ erro: String(erro && erro.message ? erro.message : erro) }, 400);
    }
  },

  // Cron a cada 5 minutos: acorda o vigia se ele tiver parado
  async scheduled(_evento, env, ctx) {
    const vigia = env.VIGIA.get(env.VIGIA.idFromName("unico"));
    ctx.waitUntil(vigia.verificar());
  },
};
