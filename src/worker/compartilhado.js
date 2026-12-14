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

export class Compartilhado {
  constructor(ctx, env) {
    this.sql = ctx.storage.sql;
    this.agora = env.__relogio ?? Date.now;
    this.fetchExterno = env.__fetch ?? ((...a) => fetch(...a));
    this.sql.exec("CREATE TABLE IF NOT EXISTS dados (chave TEXT PRIMARY KEY, valor TEXT NOT NULL, buscado INTEGER NOT NULL)");
    this.buscando = null; // pedidos que chegam juntos esperam a mesma busca
  }

  async fetch(request) {
    const p = new URL(request.url).pathname;
    try {
      if (request.method === "GET" && p === "/dolar") return Response.json(await this.dolar());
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

  async buscarDolar() {
    // "manual" (e não "error", que a Cloudflare recusa sem uma opção extra):
    // um redirecionamento vira erro aqui embaixo, nunca é seguido.
    const r = await this.fetchExterno(URL_DOLAR, { headers: { accept: "application/json" }, redirect: "manual" });
    if (r.type === "opaqueredirect" || (r.status >= 300 && r.status < 400)) throw new Error(`Ipeadata redirecionou (HTTP ${r.status})`);
    if (!r.ok) throw new Error(`Ipeadata respondeu HTTP ${r.status}`);
    const texto = await r.text();
    if (texto.length > MAX_BYTES) throw new Error("resposta do Ipeadata grande demais");
    return lerDolar(JSON.parse(texto), this.agora());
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
