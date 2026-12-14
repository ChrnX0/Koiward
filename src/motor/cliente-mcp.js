// Cliente MCP: o Koiward chamando um servidor MCP de fora como FONTE de dados
// (docs/arquitetura.md, seção 10, "Fontes por MCP").
//
// Transporte "Streamable HTTP" (especificação do MCP, versões 2025-03-26 a
// 2025-11-25, [li em] Context7 em 14/12/2026): cada mensagem é um POST; a resposta
// vem em JSON ou num fluxo SSE (text/event-stream); o servidor pode dar um
// Mcp-Session-Id no initialize, que volta em todo pedido seguinte.
// [não verificado] a versão 2026-07-28, sem sessão, ainda não é falada aqui.
//
// Segurança, além da ficha (adaptadores.js):
//   - só chama ferramenta que o servidor lista em tools/list;
//   - se o servidor descreve a ferramenta, ela precisa se dizer só de leitura
//     (readOnlyHint true) e não destrutiva;
//   - não segue redirecionamento (a chave poderia ir para outro endereço);
//   - resposta com limite de tamanho e de tempo.

export const VERSAO_PEDIDA = "2025-06-18";
const LIMITE_BYTES = 1_000_000;
const TEMPO_MS = 10_000;

export class ClienteMcp {
  /**
   * @param fetch       o fetch (nos testes, um servidor falso)
   * @param autenticar  (url, cabecalhos) => põe a chave da pessoa no lugar certo
   */
  constructor({ fetch = globalThis.fetch, autenticar = () => {}, conferirDefinicao = null } = {}) {
    this.fetch = fetch;
    this.autenticar = autenticar;
    // (servidor, ferramenta, definição) => lança erro se a definição não é a aprovada (seguranca-mcp.js)
    this.conferirDefinicao = conferirDefinicao;
    this.estados = new Map(); // servidor -> { sessao, versao, ferramentas }
    this.proximoId = 1;
  }

  async enviar(servidor, msg, estado) {
    const url = new URL(servidor);
    const cabecalhos = { "content-type": "application/json", accept: "application/json, text/event-stream" };
    if (estado?.versao) cabecalhos["mcp-protocol-version"] = estado.versao;
    if (estado?.sessao) cabecalhos["mcp-session-id"] = estado.sessao;
    this.autenticar(url, cabecalhos);
    const r = await this.fetch(url, {
      method: "POST", headers: cabecalhos, body: JSON.stringify(msg), redirect: "manual", signal: AbortSignal.timeout(TEMPO_MS),
    });
    if (r.type === "opaqueredirect" || (r.status >= 300 && r.status < 400)) throw new Error(`redirecionamento recusado (HTTP ${r.status})`);
    if (msg.id === undefined) {
      // Notificação: o servidor responde 202 sem corpo.
      if (!r.ok) throw new Error(`servidor MCP recusou a notificação (HTTP ${r.status})`);
      return { resposta: null, cabecalhos: r.headers };
    }
    if (!r.ok) throw new Error(`servidor MCP respondeu HTTP ${r.status}`);
    const texto = await r.text();
    if (texto.length > LIMITE_BYTES) throw new Error("resposta MCP grande demais");
    const tipo = r.headers.get("content-type") ?? "";
    const resposta = tipo.includes("text/event-stream") ? daSse(texto, msg.id) : JSON.parse(texto);
    if (!resposta || resposta.id !== msg.id) throw new Error("resposta MCP sem o id do pedido");
    if (resposta.error) throw new Error(`erro do servidor MCP: ${resposta.error.message ?? resposta.error.code}`);
    return { resposta: resposta.result, cabecalhos: r.headers };
  }

  async pedir(servidor, metodo, params, estado) {
    return (await this.enviar(servidor, { jsonrpc: "2.0", id: this.proximoId++, method: metodo, params }, estado)).resposta;
  }

  /** Abre a conversa com o servidor (uma vez por servidor) e lê a lista de ferramentas. */
  async abrir(servidor) {
    if (this.estados.has(servidor)) return this.estados.get(servidor);
    const { resposta, cabecalhos } = await this.enviar(servidor, {
      jsonrpc: "2.0", id: this.proximoId++, method: "initialize",
      params: { protocolVersion: VERSAO_PEDIDA, capabilities: {}, clientInfo: { name: "koiward", version: "1.0.0" } },
    });
    const estado = { sessao: cabecalhos.get("mcp-session-id"), versao: resposta?.protocolVersion ?? VERSAO_PEDIDA, ferramentas: new Map() };
    await this.enviar(servidor, { jsonrpc: "2.0", method: "notifications/initialized" }, estado);
    let cursor;
    do {
      const pagina = await this.pedir(servidor, "tools/list", cursor ? { cursor } : {}, estado);
      for (const f of pagina?.tools ?? []) estado.ferramentas.set(f.name, f);
      cursor = pagina?.nextCursor;
    } while (cursor && estado.ferramentas.size < 500);
    this.estados.set(servidor, estado);
    return estado;
  }

  /** Chama uma ferramenta de leitura. É a função `chamarMcp` que executarFicha usa. */
  async chamar(servidor, ferramenta, argumentos) {
    const estado = await this.abrir(servidor);
    const f = estado.ferramentas.get(ferramenta);
    if (!f) throw new Error(`o servidor MCP não tem a ferramenta ${ferramenta}`);
    const a = f.annotations;
    if (a && (a.readOnlyHint !== true || a.destructiveHint === true)) throw new Error("a ferramenta MCP não se declara só de leitura");
    if (this.conferirDefinicao) await this.conferirDefinicao(servidor, ferramenta, f);
    try {
      return await this.pedir(servidor, "tools/call", { name: ferramenta, arguments: argumentos }, estado);
    } catch (e) {
      // Sessão vencida (o servidor esqueceu): abre de novo uma vez.
      if (/HTTP 404/.test(e.message) && estado.sessao) {
        this.estados.delete(servidor);
        const novo = await this.abrir(servidor);
        if (this.conferirDefinicao) await this.conferirDefinicao(servidor, ferramenta, novo.ferramentas.get(ferramenta));
        return this.pedir(servidor, "tools/call", { name: ferramenta, arguments: argumentos }, novo);
      }
      throw e;
    }
  }
}

/** Põe a chave da pessoa onde a ficha manda (mesma regra das fichas HTTP). */
export function autenticacaoDaFicha(ficha, chave) {
  const c = ficha.chave ?? { onde: "nenhuma" };
  if (c.onde !== "nenhuma" && !chave) throw new Error("esta fonte precisa de chave");
  return (url, cabecalhos) => {
    if (c.onde === "query") url.searchParams.set(c.nome, chave);
    if (c.onde === "header") cabecalhos[c.nome.toLowerCase()] = chave;
    if (c.onde === "bearer") cabecalhos.authorization = `Bearer ${chave}`;
  };
}

/** Lê um fluxo SSE e devolve a mensagem JSON-RPC com o id pedido (notificações antes dela são ignoradas). */
export function daSse(texto, id) {
  for (const evento of texto.replace(/\r\n/g, "\n").split("\n\n")) {
    const dados = evento.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).replace(/^ /, "")).join("\n");
    if (!dados) continue;
    let msg;
    try { msg = JSON.parse(dados); } catch { continue; }
    if (msg.id === id) return msg;
  }
  return null;
}
