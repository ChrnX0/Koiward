// Provedores de IA para a conversa (docs/arquitetura.md, seção 13, caminhos 2 e 3).
// Cada provedor sabe três coisas: montar o pedido, ler a resposta e anexar o
// resultado das ferramentas. O resto (laço, conferência) é igual para todos.
//
// A chave da pessoa só vai para o endereço do provedor que ela escolheu, de uma
// lista fixa. Uma configuração não consegue mandar a chave para outro lugar.

// Endereços aceitos para o formato compatível com o da OpenAI.
// [não verificado] o formato exato de cada um além da OpenAI; conferir no primeiro uso real.
export const PROVEDORES_COMPATIVEIS = {
  openai: "https://api.openai.com/v1",
  xai: "https://api.x.ai/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta/openai",
  perplexity: "https://api.perplexity.ai",
  groq: "https://api.groq.com/openai/v1",
};

/**
 * Anthropic, pela API de mensagens, com fetch direto (sem pacote extra).
 * Formato: POST /v1/messages; ferramentas com input_schema; a resposta traz
 * blocos `tool_use`, e os resultados voltam como blocos `tool_result`.
 * O conteúdo da resposta volta inteiro para a conversa (inclusive blocos de
 * raciocínio), como a API pede.
 */
export function provedorAnthropic({ chave, modelo, fetch = globalThis.fetch, maxTokens = 4096 }) {
  if (!chave || !modelo) throw new Error("Anthropic precisa de chave e modelo");
  return {
    nome: "anthropic",
    iniciar(sistema, pergunta) {
      return { sistema, mensagens: [{ role: "user", content: pergunta }] };
    },
    async chamar(estado, definicoes) {
      const resp = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": chave, "anthropic-version": "2026-10-21" },
        body: JSON.stringify({
          model: modelo, max_tokens: maxTokens, system: estado.sistema, messages: estado.mensagens,
          tools: definicoes.map((d) => ({ name: d.name, description: d.description, input_schema: d.input_schema })),
        }),
      });
      if (!resp.ok) throw new Error(`Anthropic respondeu ${resp.status}`);
      const r = await resp.json();
      estado.ultima = r;
      return {
        recusou: r.stop_reason === "refusal",
        cortou: r.stop_reason === "max_tokens",
        texto: r.content.filter((b) => b.type === "text").map((b) => b.text).join(""),
        chamadas: r.content.filter((b) => b.type === "tool_use").map((b) => ({ id: b.id, nome: b.name, args: b.input })),
      };
    },
    anexarResultados(estado, resultados) {
      estado.mensagens.push({ role: "assistant", content: estado.ultima.content });
      // Todos os resultados numa mensagem só, como a API pede.
      estado.mensagens.push({ role: "user", content: resultados.map((x) => ({
        type: "tool_result", tool_use_id: x.id, content: JSON.stringify(x.saida), ...(x.erro ? { is_error: true } : {}),
      })) });
    },
    pedirCorrecao(estado, texto, problemas) {
      estado.mensagens.push({ role: "assistant", content: estado.ultima.content });
      estado.mensagens.push({ role: "user", content: mensagemDeCorrecao(problemas) });
    },
  };
}

/** Formato compatível com o da OpenAI (chat/completions com tools). */
export function provedorCompativel({ provedor, chave, modelo, fetch = globalThis.fetch }) {
  const base = PROVEDORES_COMPATIVEIS[provedor];
  if (!base) throw new Error(`provedor não aceito: ${provedor}`);
  if (!chave || !modelo) throw new Error("precisa de chave e modelo");
  return {
    nome: provedor,
    iniciar(sistema, pergunta) {
      return { mensagens: [{ role: "system", content: sistema }, { role: "user", content: pergunta }] };
    },
    async chamar(estado, definicoes) {
      const resp = await fetch(`${base}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${chave}` },
        body: JSON.stringify({ model: modelo, messages: estado.mensagens, tools: paraFuncoes(definicoes) }),
      });
      if (!resp.ok) throw new Error(`${provedor} respondeu ${resp.status}`);
      return lerCompativel(estado, await resp.json());
    },
    anexarResultados: anexarCompativel,
    pedirCorrecao: corrigirCompativel,
  };
}

/**
 * Workers AI (a reserva grátis da Cloudflare), pela ligação `env.AI`.
 * [não verificado] o formato exato da resposta com ferramentas; aceitamos o
 * formato compatível com o da OpenAI e o formato antigo { response, tool_calls }.
 */
export function provedorWorkersAI({ ai, modelo }) {
  if (!ai || !modelo) throw new Error("Workers AI precisa da ligação e do modelo");
  return {
    nome: "workers-ai",
    iniciar(sistema, pergunta) {
      return { mensagens: [{ role: "system", content: sistema }, { role: "user", content: pergunta }] };
    },
    async chamar(estado, definicoes) {
      const r = await ai.run(modelo, { messages: estado.mensagens, tools: paraFuncoes(definicoes) });
      if (r?.choices) return lerCompativel(estado, r);
      const chamadas = (r?.tool_calls ?? []).map((c, i) => ({ id: `t${Date.now()}-${i}`, nome: c.name, args: c.arguments ?? {} }));
      estado.ultima = { role: "assistant", content: r?.response ?? "", tool_calls: chamadas.map((c) => ({ id: c.id, type: "function", function: { name: c.nome, arguments: JSON.stringify(c.args) } })) };
      return { recusou: false, cortou: false, texto: r?.response ?? "", chamadas };
    },
    anexarResultados: anexarCompativel,
    pedirCorrecao: corrigirCompativel,
  };
}

// --- partes comuns do formato compatível --------------------------------------

function paraFuncoes(definicoes) {
  return definicoes.map((d) => ({ type: "function", function: { name: d.name, description: d.description, parameters: d.input_schema } }));
}

function lerCompativel(estado, r) {
  const msg = r.choices?.[0]?.message ?? {};
  estado.ultima = { role: "assistant", content: msg.content ?? "", ...(msg.tool_calls ? { tool_calls: msg.tool_calls } : {}) };
  const chamadas = (msg.tool_calls ?? []).map((c) => {
    let args = {};
    try { args = JSON.parse(c.function?.arguments || "{}"); } catch { args = { __invalido: true }; }
    return { id: c.id, nome: c.function?.name, args };
  });
  return { recusou: false, cortou: r.choices?.[0]?.finish_reason === "length", texto: msg.content ?? "", chamadas };
}

function anexarCompativel(estado, resultados) {
  estado.mensagens.push(estado.ultima);
  for (const x of resultados) estado.mensagens.push({ role: "tool", tool_call_id: x.id, content: JSON.stringify(x.saida) });
}

function corrigirCompativel(estado, texto, problemas) {
  estado.mensagens.push({ role: "assistant", content: texto });
  estado.mensagens.push({ role: "user", content: mensagemDeCorrecao(problemas) });
}

function mensagemDeCorrecao(problemas) {
  return `Sua resposta tem números que não vieram das ferramentas: ${problemas.join("; ")}. ` +
    "Reescreva usando só números devolvidos pelas ferramentas, cada um seguido do id entre colchetes, como [n3].";
}
