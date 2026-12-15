// Cofre compartilhado: um Durable Object só, para dados abertos que servem a
// todo mundo e que não vale buscar uma vez por pessoa.
//
// Hoje guarda o dólar PTAX de venda do Ipeadata. Por que aqui e não numa ficha
// comum: o Banco Central recusa pedidos vindos da Cloudflare (HTTP 403), e o
// Ipeadata (que republica a série do Banco Central) responde, mas a API dele
// ignora filtros e devolve a série inteira desde 1985 (~1,8 MB). Buscar isso a
// cada cotação, em cada Coordenador, seria desperdício; aqui é uma vez a cada
// 12 horas para o app inteiro.
//
// Mesmo formato do Coordenador (classe simples com fetch), para os testes
// rodarem no Node sem nada da Cloudflare.

const HORA = 60 * 60 * 1000;
const RENOVAR_MS = 12 * HORA;
const SERIE_DOLAR = "GM366_ERV366"; // PTAX venda, origem Banco Central (Bacen/SGS)
export const URL_DOLAR = `https://www.ipeadata.gov.br/api/odata4/ValoresSerie(SERCODIGO='${SERIE_DOLAR}')`;
const MAX_BYTES = 8 * 1024 * 1024; // a série tem ~1,8 MB; acima disso, algo mudou do lado deles
// Índices para comparar a carteira (conferidos no Ipeadata em 14/12/2026):
// SGS366_CDI366 = "Taxa de juros - CDI", diária, em % ao dia (mesma série 12 do SGS do Banco Central);
// PRECOS12_IPCAG12 = "IPCA - geral - taxa de variação", mensal, em % ao mês (série 433 do SGS).
export const SERIES_INDICES = {
  cdi: { codigo: "SGS366_CDI366", tabela: "cdi", desde: "2015-01-01", faixa: [0, 1] },
  ipca: { codigo: "PRECOS12_IPCAG12", tabela: "ipca", desde: "2015-01-01", faixa: [-5, 10] },
};
// Selic do mês, acumulada, em % ao mês (BM12_TJOVER12, origem Banco Central; mesma série 4390 do SGS).
// Conferida em 15/12/2026 com a tabela do Sicalc (Receita): 36 meses de 2019 a 2021 iguais.
// Serve aos juros de mora do DARF vencido. Fica fora de SERIES_INDICES para não pesar no gráfico.
export const SERIES_EXTRAS = {
  selic: { codigo: "BM12_TJOVER12", tabela: "selic", desde: "2015-01-01", faixa: [0, 5] },
};
export const urlSerie = (codigo) => `https://www.ipeadata.gov.br/api/odata4/ValoresSerie(SERCODIGO='${codigo}')`;

export class Compartilhado {
  constructor(ctx, env) {
    this.sql = ctx.storage.sql;
    this.agora = env.__relogio ?? Date.now;
    this.fetchExterno = env.__fetch ?? ((...a) => fetch(...a));
    this.sql.exec("CREATE TABLE IF NOT EXISTS dados (chave TEXT PRIMARY KEY, valor TEXT NOT NULL, buscado INTEGER NOT NULL)");
    // Série do dólar desde 2015 (o IR converte operações em dólar pela PTAX do dia).
    this.sql.exec("CREATE TABLE IF NOT EXISTS ptax (data TEXT PRIMARY KEY, valor REAL NOT NULL)");
    // CDI (% ao dia, por dia útil) e IPCA (% ao mês; data = primeiro dia do mês).
    this.sql.exec("CREATE TABLE IF NOT EXISTS cdi (data TEXT PRIMARY KEY, valor REAL NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS ipca (data TEXT PRIMARY KEY, valor REAL NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS selic (data TEXT PRIMARY KEY, valor REAL NOT NULL)");
    // Índice do modo guardião: hash do código do convite -> quem convidou (ver guardiao.js).
    // Só o Worker e os Coordenadores chegam aqui; nenhuma rota de fora leva a este objeto.
    this.sql.exec("CREATE TABLE IF NOT EXISTS guardiao_indice (hash TEXT PRIMARY KEY, dono TEXT NOT NULL, expira INTEGER NOT NULL)");
    // Tentativas de código: aqui, e não no cofre de cada pessoa, para apagar a conta não zerar a conta.
    this.sql.exec("CREATE TABLE IF NOT EXISTS guardiao_tentativas (uid TEXT NOT NULL, ts INTEGER NOT NULL, falhou INTEGER NOT NULL)");
    this.buscando = null; // pedidos que chegam juntos esperam a mesma busca
    this.buscandoSerie = {};
  }

  indiceGuardiao(acao, { hash, dono, expira, uid } = {}) {
    if (!/^[0-9a-f]{64}$/.test(String(hash))) return { erro: "hash inválido" };
    const agora = this.agora();
    this.sql.exec("DELETE FROM guardiao_indice WHERE expira < ?", agora);
    if (acao === "tentar") {
      // Limite por pessoa (10 por hora) e de erros somando todo mundo (1.000 por hora).
      this.sql.exec("DELETE FROM guardiao_tentativas WHERE ts < ?", agora - 3600000);
      if (typeof uid !== "string" || !uid) return { erro: "sem pessoa" };
      if (this.sql.exec("SELECT COUNT(*) AS n FROM guardiao_tentativas WHERE uid = ?", uid).one().n >= 10
        || this.sql.exec("SELECT COUNT(*) AS n FROM guardiao_tentativas WHERE falhou = 1").one().n >= 1000) return { limite: true };
      const achado = this.sql.exec("SELECT dono FROM guardiao_indice WHERE hash = ?", hash).toArray()[0]?.dono ?? null;
      this.sql.exec("INSERT INTO guardiao_tentativas (uid, ts, falhou) VALUES (?, ?, ?)", uid, agora, achado ? 0 : 1);
      return { dono: achado };
    }
    if (acao === "registrar") {
      if (typeof dono !== "string" || !dono || !(expira > agora)) return { erro: "convite inválido" };
      this.sql.exec("INSERT OR REPLACE INTO guardiao_indice (hash, dono, expira) VALUES (?, ?, ?)", hash, dono, expira);
      return { ok: true };
    }
    if (acao === "apagar") { this.sql.exec("DELETE FROM guardiao_indice WHERE hash = ?", hash); return { ok: true }; }
    return { erro: "ação desconhecida" };
  }

  async fetch(request) {
    const p = new URL(request.url).pathname;
    try {
      if (request.method === "POST" && p.startsWith("/guardiao/")) return Response.json(this.indiceGuardiao(p.slice(10), await request.json()));
      if (request.method === "GET" && p === "/dolar") return Response.json(await this.dolar());
      if (request.method === "GET" && p === "/ptax") {
        const u = new URL(request.url);
        const de = u.searchParams.get("de") ?? "", ate = u.searchParams.get("ate") ?? "";
        if (!/^\d{4}-\d{2}-\d{2}$/.test(de) || !/^\d{4}-\d{2}-\d{2}$/.test(ate)) return Response.json({ erro: "de e ate em AAAA-MM-DD" }, { status: 400 });
        await this.dolar(); // garante a série guardada (renova a cada 12 horas)
        const valores = Object.fromEntries(this.sql.exec("SELECT data, valor FROM ptax WHERE data >= ? AND data <= ? ORDER BY data", de, ate).toArray().map((l) => [l.data, l.valor]));
        return Response.json({ valores, fonte: "Ipeadata (série GM366_ERV366, dados do Banco Central)" });
      }
      if (request.method === "GET" && p === "/indices") {
        const u = new URL(request.url);
        const de = u.searchParams.get("de") ?? "", ate = u.searchParams.get("ate") ?? "";
        if (!/^\d{4}-\d{2}-\d{2}$/.test(de) || !/^\d{4}-\d{2}-\d{2}$/.test(ate)) return Response.json({ erro: "de e ate em AAAA-MM-DD" }, { status: 400 });
        // Cada série falha sozinha: sem IPCA, o CDI e o dólar continuam.
        const avisos = [];
        await this.dolar().catch((e) => avisos.push("dólar: " + e.message));
        for (const nome of Object.keys(SERIES_INDICES)) await this.serie(nome).catch((e) => avisos.push(nome + ": " + e.message));
        const ler = (tabela, desde) => Object.fromEntries(this.sql.exec(`SELECT data, valor FROM ${tabela} WHERE data >= ? AND data <= ? ORDER BY data`, desde, ate).toArray().map((l) => [l.data, l.valor]));
        return Response.json({
          cdi: ler("cdi", de),
          ipca: ler("ipca", de.slice(0, 8) + "01"), // o mês de início inteiro
          dolar: ler("ptax", new Date(Date.parse(de) - 10 * 24 * HORA).toISOString().slice(0, 10)), // dias antes, para fim de semana
          // Último dado publicado de cada série (o IPCA do mês só sai no mês seguinte).
          ultimos: Object.fromEntries(["cdi", "ipca", "ptax"].map((t) => [t, this.sql.exec(`SELECT MAX(data) AS d FROM ${t}`).toArray()[0]?.d ?? null])),
          avisos,
          fonte: "Ipeadata (séries SGS366_CDI366, PRECOS12_IPCAG12 e GM366_ERV366, dados do Banco Central e do IBGE)",
        });
      }
      if (request.method === "GET" && p === "/selic") {
        // Selic de cada mês (% ao mês) e quando a série foi buscada: o mês só vale para juros depois de fechado na fonte.
        await this.serie("selic");
        const mensal = Object.fromEntries(this.sql.exec("SELECT data, valor FROM selic ORDER BY data").toArray().map((l) => [l.data.slice(0, 7), l.valor]));
        const buscado = this.sql.exec("SELECT buscado FROM dados WHERE chave = 'serie:selic'").toArray()[0]?.buscado ?? null;
        return Response.json({ mensal, buscado, fonte: "Ipeadata (série BM12_TJOVER12, dados do Banco Central)" });
      }
      return Response.json({ erro: "não encontrado" }, { status: 404 });
    } catch (e) {
      return Response.json({ erro: e.message }, { status: 502 });
    }
  }

  /** O último dólar guardado; busca de novo se tiver mais de 12 horas. */
  async dolar() {
    const linha = this.sql.exec("SELECT valor, buscado FROM dados WHERE chave = 'dolar'").toArray()[0];
    const guardado = linha ? JSON.parse(linha.valor) : null;
    if (guardado && this.agora() - linha.buscado < RENOVAR_MS) return guardado;
    try {
      this.buscando ??= this.buscarDolar().finally(() => { this.buscando = null; });
      const novo = await this.buscando;
      this.sql.exec("INSERT INTO dados (chave, valor, buscado) VALUES ('dolar', ?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, buscado = excluded.buscado",
        JSON.stringify(novo), this.agora());
      return novo;
    } catch (e) {
      if (guardado) return guardado; // a fonte falhou: o último valor bom continua valendo (com a hora dele)
      throw e;
    }
  }

  /** Série de índice (CDI ou IPCA) guardada; renova a cada 12 horas, uma busca por vez. */
  async serie(nome) {
    const def = SERIES_INDICES[nome] ?? SERIES_EXTRAS[nome];
    const linha = this.sql.exec("SELECT buscado FROM dados WHERE chave = ?", "serie:" + nome).toArray()[0];
    if (linha && this.agora() - linha.buscado < RENOVAR_MS) return;
    try {
      this.buscandoSerie[nome] ??= this.baixar(urlSerie(def.codigo)).finally(() => { delete this.buscandoSerie[nome]; });
      const corpo = await this.buscandoSerie[nome];
      let n = 0;
      for (const l of corpo.value) {
        const data = String(l?.VALDATA ?? "").slice(0, 10);
        if (data >= def.desde && typeof l.VALVALOR === "number" && l.VALVALOR >= def.faixa[0] && l.VALVALOR <= def.faixa[1]) {
          this.sql.exec(`INSERT INTO ${def.tabela} (data, valor) VALUES (?, ?) ON CONFLICT(data) DO UPDATE SET valor = excluded.valor`, data, l.VALVALOR);
          n++;
        }
      }
      if (!n) throw new Error("série sem valores");
      this.sql.exec("INSERT INTO dados (chave, valor, buscado) VALUES (?, ?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, buscado = excluded.buscado",
        "serie:" + nome, String(n), this.agora());
    } catch (e) {
      if (linha) return; // a fonte falhou: a série guardada continua valendo
      throw e;
    }
  }

  async baixar(url) {
    // "manual" (e não "error", que a Cloudflare recusa sem uma opção extra):
    // um redirecionamento vira erro aqui embaixo, nunca é seguido.
    const r = await this.fetchExterno(url, { headers: { accept: "application/json" }, redirect: "manual" });
    if (r.type === "opaqueredirect" || (r.status >= 300 && r.status < 400)) throw new Error(`Ipeadata redirecionou (HTTP ${r.status})`);
    if (!r.ok) throw new Error(`Ipeadata respondeu HTTP ${r.status}`);
    const texto = await r.text();
    if (texto.length > MAX_BYTES) throw new Error("resposta do Ipeadata grande demais");
    const corpo = JSON.parse(texto);
    if (!Array.isArray(corpo?.value)) throw new Error("Ipeadata sem a lista de valores");
    return corpo;
  }

  async buscarDolar() {
    const corpo = await this.baixar(URL_DOLAR);
    const ultimo = lerDolar(corpo, this.agora());
    for (const l of corpo.value) {
      const data = String(l?.VALDATA ?? "").slice(0, 10);
      if (data >= "2015-01-01" && typeof l.VALVALOR === "number" && l.VALVALOR > 1 && l.VALVALOR < 20) {
        this.sql.exec("INSERT INTO ptax (data, valor) VALUES (?, ?) ON CONFLICT(data) DO UPDATE SET valor = excluded.valor", data, l.VALVALOR);
      }
    }
    return ultimo;
  }
}

/**
 * Último valor válido da série. As datas vêm como "2026-12-11T00:00:00-03:00"
 * (meia-noite de Brasília); valores nulos (fins de semana, feriados) são pulados.
 */
export function lerDolar(corpo, agora) {
  const lista = Array.isArray(corpo?.value) ? corpo.value : null;
  if (!lista?.length) throw new Error("Ipeadata sem a lista de valores");
  for (let i = lista.length - 1; i >= 0; i--) {
    const { VALDATA: data, VALVALOR: valor } = lista[i] ?? {};
    if (typeof valor !== "number" || !Number.isFinite(valor)) continue;
    const ts = Date.parse(data);
    // Faixa de bom senso: dólar entre R$ 1 e R$ 20, de no máximo 10 dias atrás, nunca do futuro.
    if (!(valor > 1 && valor < 20) || !Number.isFinite(ts) || ts > agora + HORA || agora - ts > 10 * 24 * HORA) {
      throw new Error("último dólar do Ipeadata fora da faixa esperada");
    }
    return { preco: valor, hora: ts, data: String(data).slice(0, 10), fonte: "ipea-cambio" };
  }
  throw new Error("Ipeadata sem nenhum valor");
}
