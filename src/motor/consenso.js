// Consenso entre fontes: confere as fontes umas contra as outras e decide o
// estado do preço de um ativo (docs/arquitetura.md, seção 6).
//
//   confirmado   2 ou mais fontes concordam (e são maioria)
//   fonte_unica  só uma fonte tem dado recente
//   em_duvida    as fontes discordam e não há maioria
//   velho        nenhuma fonte tem dado recente
//
// Regra principal: em dúvida ou velho, o app mostra o ÚLTIMO preço confirmado,
// nunca o número suspeito.

const SEG = 1000;
const MIN = 60 * SEG;

export const PADROES_CONSENSO = {
  toleranciaMinima: 0.003, // 0,3%: diferença que sempre se aceita
  passosDePreco: 2, // ou 2 vezes o passo mínimo de preço (tick)
  sigmas: 3, // ou o que a volatilidade explica: 3 desvios padrão
  folgaVelhoMs: 10 * MIN, // além do atraso declarado, quanto tempo até virar "velho"
  intervaloGravacaoMs: MIN, // grava o último confirmado no máximo 1 vez por minuto
};

/**
 * Decide o estado a partir das observações mais recentes de cada fonte.
 *
 * @param obs  [{ fonte, preco, moeda, tsBolsa, tsChegada, atrasoDeclaradoMs, ref }]
 * @param ctx.agora        hora atual (ms)
 * @param ctx.passo        passo mínimo de preço do ativo (ex.: 0,01)
 * @param ctx.volPorSeg    volatilidade do log do preço por raiz de segundo
 * @param ctx.anterior     resultado anterior (para o "último confirmado")
 */
export function decidir(obs, { agora, passo = 0.01, volPorSeg = 0, anterior = null, ...opcoes } = {}) {
  const o = { ...PADROES_CONSENSO, ...opcoes };
  const ultimoConfirmado = anterior?.ultimoConfirmado ?? null;

  // Uma observação por fonte: a mais nova de cada uma.
  const porFonte = new Map();
  for (const x of obs) {
    if (!(x.preco > 0)) continue;
    const atual = porFonte.get(x.fonte);
    if (!atual || x.tsBolsa > atual.tsBolsa) porFonte.set(x.fonte, x);
  }
  const lista = [...porFonte.values()];
  const moedas = new Set(lista.map((x) => x.moeda));
  if (moedas.size > 1) throw new Error("fontes em moedas diferentes: converter antes do consenso");

  // Recente = a idade não passa do atraso declarado + a folga.
  const recentes = lista.filter((x) => agora - x.tsBolsa <= (x.atrasoDeclaradoMs ?? 0) + o.folgaVelhoMs);

  const base = { ultimoConfirmado, concordantes: [], discordantes: [], agora };

  if (!recentes.length) {
    return { ...base, estado: "velho", mostrar: ultimoConfirmado };
  }
  if (recentes.length === 1) {
    const x = recentes[0];
    // Uma fonte só: mostra, marcada como "uma fonte". Ela vira o "último confirmado"? Não:
    // o último confirmado só muda com concordância. Mas o que se mostra é ela.
    return { ...base, estado: "fonte_unica", mostrar: paraMostrar(x), concordantes: [x.fonte] };
  }

  // Compara as fontes duas a duas, no logaritmo (a diferença vira porcentagem).
  // Duas observações concordam se a diferença cabe na tolerância, que cresce
  // com a distância no tempo entre elas (o preço anda enquanto uma está atrasada).
  const tol = (x, y) => Math.max(
    o.toleranciaMinima,
    (o.passosDePreco * passo) / Math.min(x.preco, y.preco),
    o.sigmas * volPorSeg * Math.sqrt(Math.abs(x.tsBolsa - y.tsBolsa) / SEG),
  );
  const dif = (x, y) => Math.abs(Math.log(x.preco) - Math.log(y.preco));
  const concordaCom = recentes.map((x) => recentes.filter((y) => y !== x && dif(x, y) <= tol(x, y)));

  // Âncora: a fonte que concorda com mais outras (empate: a mais nova).
  let ancora = 0;
  recentes.forEach((x, i) => {
    const melhor = concordaCom[i].length - concordaCom[ancora].length || x.tsBolsa - recentes[ancora].tsBolsa;
    if (melhor > 0) ancora = i;
  });
  const avaliadas = recentes.map((x) => {
    const y = recentes[ancora];
    return { x, desvio: dif(x, y), tol: tol(x, y), concorda: x === y || dif(x, y) <= tol(x, y) };
  });

  const concordam = avaliadas.filter((a) => a.concorda);
  const discordam = avaliadas.filter((a) => !a.concorda);
  const maioria = concordam.length >= 2 && concordam.length > recentes.length / 2;

  if (maioria) {
    // Mostra a cotação real mais nova entre as que concordam (nunca uma média:
    // a média não é uma cotação de ninguém).
    const melhor = concordam.reduce((a, b) => (b.x.tsBolsa > a.x.tsBolsa ? b : a)).x;
    const mostrar = paraMostrar(melhor);
    return {
      ...base,
      estado: "confirmado",
      mostrar,
      ultimoConfirmado: mostrar,
      concordantes: concordam.map((a) => a.x.fonte),
      discordantes: discordam.map((a) => ({ fonte: a.x.fonte, desvio: a.desvio, tolerancia: a.tol, ref: a.x.ref })),
    };
  }

  return {
    ...base,
    estado: "em_duvida",
    mostrar: ultimoConfirmado,
    // Sem maioria não dá para saber quem errou: lista todas, ninguém é punido.
    divergencia: avaliadas.map((a) => ({ fonte: a.x.fonte, preco: a.x.preco, desvio: a.desvio, ref: a.x.ref })),
  };
}

/** Passa o resultado do consenso para as notas de acerto do roteador. */
export function aplicarNaSaude(roteador, resultado) {
  if (resultado.estado !== "confirmado") return;
  for (const f of resultado.concordantes) {
    const s = roteador.saude(f);
    if (s) s.concordou++;
  }
  for (const d of resultado.discordantes) {
    const s = roteador.saude(d.fonte);
    if (s) s.discordou++;
  }
}

/**
 * Guarda o estado de cada ativo e grava o último confirmado no banco, para ele
 * sobreviver quando o Durable Object é tirado da memória.
 * Grava só quando o estado muda ou no máximo 1 vez por minuto (cota de linhas).
 */
export class EstadoDosAtivos {
  constructor(sql, opcoes = {}) {
    this.sql = sql;
    this.o = { ...PADROES_CONSENSO, ...opcoes };
    this.memoria = new Map(); // ativo -> { resultado, gravadoEm, estadoGravado }
    this.sql.exec(`CREATE TABLE IF NOT EXISTS ultimo_confirmado (
      ativo TEXT PRIMARY KEY, estado TEXT NOT NULL, preco REAL, fonte TEXT, ref TEXT,
      ts_bolsa INTEGER, moeda TEXT, gravado_em INTEGER NOT NULL)`);
    for (const l of this.sql.exec("SELECT * FROM ultimo_confirmado").toArray()) {
      const uc = l.preco ? { preco: l.preco, fonte: l.fonte, ref: l.ref, tsBolsa: l.ts_bolsa, moeda: l.moeda } : null;
      this.memoria.set(l.ativo, {
        resultado: { estado: l.estado, mostrar: uc, ultimoConfirmado: uc },
        gravadoEm: l.gravado_em, estadoGravado: l.estado,
      });
    }
  }

  anterior(ativo) {
    return this.memoria.get(ativo)?.resultado ?? null;
  }

  atualizar(ativo, obs, ctx) {
    const resultado = decidir(obs, { ...ctx, anterior: this.anterior(ativo), ...this.o });
    const m = this.memoria.get(ativo) ?? { gravadoEm: -Infinity, estadoGravado: null };
    m.resultado = resultado;
    const mudou = m.estadoGravado !== resultado.estado;
    if (mudou || ctx.agora - m.gravadoEm >= this.o.intervaloGravacaoMs) {
      const uc = resultado.ultimoConfirmado;
      this.sql.exec(
        `INSERT INTO ultimo_confirmado (ativo, estado, preco, fonte, ref, ts_bolsa, moeda, gravado_em)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(ativo) DO UPDATE SET estado=excluded.estado, preco=excluded.preco,
           fonte=excluded.fonte, ref=excluded.ref, ts_bolsa=excluded.ts_bolsa,
           moeda=excluded.moeda, gravado_em=excluded.gravado_em`,
        ativo, resultado.estado, uc?.preco ?? null, uc?.fonte ?? null, uc?.ref ?? null,
        uc?.tsBolsa ?? null, uc?.moeda ?? null, ctx.agora);
      m.gravadoEm = ctx.agora;
      m.estadoGravado = resultado.estado;
    }
    this.memoria.set(ativo, m);
    return resultado;
  }
}

function paraMostrar(x) {
  return { preco: x.preco, fonte: x.fonte, ref: x.ref, tsBolsa: x.tsBolsa, moeda: x.moeda };
}
