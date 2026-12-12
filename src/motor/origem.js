// Registro de origem: cada cotação que o Tickwell recebe vira um evento que
// não pode ser apagado nem alterado. Assim todo número na tela sabe de onde veio.
//
// Por que em blocos: o plano grátis da Cloudflare permite 100 mil linhas
// gravadas por dia, e cada índice conta mais uma. Uma linha por tique estoura
// isso. Então os tiques ficam na memória e são gravados juntos, uma linha por
// ativo + fonte + dono a cada 5 minutos (docs/arquitetura.md, seção 4).
//
// Cada tique tem um endereço ("ref") que não muda depois de gravado:
//   ativo | fonte | dono | início do bloco | posição dentro do bloco

const CINCO_MIN = 5 * 60_000;
const UM_MIN = 60_000;

export class RegistroOrigem {
  /**
   * @param sql  o `ctx.storage.sql` do Durable Object (ou o imitador dos testes)
   * @param opcoes.duracaoBlocoMs  quanto tempo um bloco fica aberto na memória
   * @param opcoes.intervaloMinimoMs  um preço repetido só entra de novo após esse tempo
   */
  constructor(sql, { duracaoBlocoMs = CINCO_MIN, intervaloMinimoMs = UM_MIN } = {}) {
    this.sql = sql;
    this.duracaoBlocoMs = duracaoBlocoMs;
    this.intervaloMinimoMs = intervaloMinimoMs;
    this.abertos = new Map(); // chave do fluxo -> bloco ainda na memória
    this.criarTabelas();
  }

  criarTabelas() {
    // `blocos`: um índice só (o UNIQUE), porque cada índice custa uma linha
    // gravada a mais. Os gatilhos impedem UPDATE e DELETE: o registro é imutável.
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS blocos (
        id INTEGER PRIMARY KEY,
        ativo TEXT NOT NULL, fonte TEXT NOT NULL, dono TEXT NOT NULL,
        moeda TEXT NOT NULL, licenca TEXT NOT NULL,
        atraso_declarado_ms INTEGER NOT NULL,
        inicio INTEGER NOT NULL, fim INTEGER NOT NULL,
        ticks TEXT NOT NULL,
        UNIQUE (ativo, fonte, dono, inicio));
      CREATE TABLE IF NOT EXISTS correcoes (
        id INTEGER PRIMARY KEY,
        ref TEXT NOT NULL,
        tipo TEXT NOT NULL CHECK (tipo IN ('invalida', 'preco')),
        preco REAL, motivo TEXT NOT NULL, ts INTEGER NOT NULL);
      CREATE TRIGGER IF NOT EXISTS blocos_sem_update BEFORE UPDATE ON blocos
        BEGIN SELECT RAISE(ABORT, 'registro de origem é imutável'); END;
      CREATE TRIGGER IF NOT EXISTS blocos_sem_delete BEFORE DELETE ON blocos
        BEGIN SELECT RAISE(ABORT, 'registro de origem é imutável'); END;
      CREATE TRIGGER IF NOT EXISTS correcoes_sem_update BEFORE UPDATE ON correcoes
        BEGIN SELECT RAISE(ABORT, 'correções são imutáveis'); END;
      CREATE TRIGGER IF NOT EXISTS correcoes_sem_delete BEFORE DELETE ON correcoes
        BEGIN SELECT RAISE(ABORT, 'correções são imutáveis'); END;
    `);
  }

  /**
   * Guarda uma observação de preço. Devolve o endereço (ref) do tique.
   * Se o preço não mudou e faz menos de 1 minuto do último, não guarda de novo
   * e devolve o ref do tique anterior (o número na tela é o mesmo).
   */
  registrar(obs) {
    validar(obs);
    const chaveFluxo = [obs.ativo, obs.fonte, obs.dono].join("|");
    let bloco = this.abertos.get(chaveFluxo);

    // Bloco velho demais ou de outra moeda/licença: fecha e grava antes de abrir outro.
    if (bloco && (obs.tsChegada - bloco.inicio >= this.duracaoBlocoMs || bloco.moeda !== obs.moeda)) {
      this.gravarBloco(bloco);
      this.abertos.delete(chaveFluxo);
      bloco = undefined;
    }

    if (bloco) {
      const ultimo = bloco.ticks[bloco.ticks.length - 1];
      const mesmoPreco = ultimo[2] === obs.preco;
      const recente = obs.tsChegada - (bloco.inicio + ultimo[1]) < this.intervaloMinimoMs;
      if (mesmoPreco && recente) return montarRef(bloco, bloco.ticks.length - 1);
    } else {
      bloco = {
        ativo: obs.ativo, fonte: obs.fonte, dono: obs.dono, moeda: obs.moeda,
        licenca: obs.licenca ?? {}, atrasoDeclaradoMs: obs.atrasoDeclaradoMs ?? 0,
        inicio: obs.tsChegada, ticks: [],
      };
      this.abertos.set(chaveFluxo, bloco);
    }

    // Tique compacto: [ts da bolsa relativo ao início, ts de chegada relativo, preço]
    bloco.ticks.push([obs.tsBolsa - bloco.inicio, obs.tsChegada - bloco.inicio, obs.preco]);
    return montarRef(bloco, bloco.ticks.length - 1);
  }

  /** Grava os blocos que já passaram do tempo (ou todos, com `tudo`). Chamar no alarme. */
  descarregar(agora, { tudo = false } = {}) {
    let gravados = 0;
    for (const [chave, bloco] of this.abertos) {
      if (tudo || agora - bloco.inicio >= this.duracaoBlocoMs) {
        this.gravarBloco(bloco);
        this.abertos.delete(chave);
        gravados++;
      }
    }
    return gravados;
  }

  gravarBloco(b) {
    if (!b.ticks.length) return;
    const fim = b.inicio + b.ticks[b.ticks.length - 1][1];
    this.sql.exec(
      `INSERT INTO blocos (ativo, fonte, dono, moeda, licenca, atraso_declarado_ms, inicio, fim, ticks)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      b.ativo, b.fonte, b.dono, b.moeda, JSON.stringify(b.licenca),
      b.atrasoDeclaradoMs, b.inicio, fim, JSON.stringify(b.ticks));
  }

  /** Registra uma correção (o original continua lá; a correção aponta para ele). */
  corrigir({ ref, tipo, preco = null, motivo, ts }) {
    if (!["invalida", "preco"].includes(tipo)) throw new Error("tipo de correção inválido");
    if (!motivo) throw new Error("toda correção precisa de motivo");
    if (tipo === "preco" && !(preco > 0)) throw new Error("correção de preço precisa de preço");
    this.localizar(ref, { semCorrecao: true }); // falha se o ref não existe
    this.sql.exec(
      "INSERT INTO correcoes (ref, tipo, preco, motivo, ts) VALUES (?, ?, ?, ?, ?)",
      ref, tipo, preco, motivo, ts);
  }

  /** Acha um tique pelo endereço, com as correções aplicadas. */
  localizar(ref, { semCorrecao = false } = {}) {
    const { ativo, fonte, dono, inicio, posicao } = lerRef(ref);
    const chaveFluxo = [ativo, fonte, dono].join("|");
    let bloco = this.abertos.get(chaveFluxo);
    if (!bloco || bloco.inicio !== inicio) {
      const linha = this.sql.exec(
        "SELECT * FROM blocos WHERE ativo = ? AND fonte = ? AND dono = ? AND inicio = ?",
        ativo, fonte, dono, inicio).toArray()[0];
      if (!linha) throw new Error(`ref não encontrado: ${ref}`);
      bloco = deLinha(linha);
    }
    const t = bloco.ticks[posicao];
    if (!t) throw new Error(`ref não encontrado: ${ref}`);
    const evento = paraEvento(bloco, posicao);
    return semCorrecao ? evento : this.aplicarCorrecoes(evento);
  }

  aplicarCorrecoes(evento) {
    const lista = this.sql.exec(
      "SELECT * FROM correcoes WHERE ref = ? ORDER BY id", evento.ref).toArray();
    if (!lista.length) return evento;
    const final = { ...evento, correcoes: lista };
    for (const c of lista) {
      if (c.tipo === "invalida") final.invalido = true;
      if (c.tipo === "preco") final.preco = c.preco;
    }
    return final;
  }

  /**
   * Todos os tiques de um ativo entre `de` e `ate` (pela hora de chegada),
   * só das fontes que `uid` pode ver. Os inválidos vêm marcados, não somem.
   */
  eventos(ativo, de, ate, { uid } = {}) {
    const donos = donosVisiveis(uid);
    const marcas = donos.map(() => "?").join(", ");
    // Um bloco começa no máximo `duracaoBlocoMs` antes do primeiro tique que interessa.
    const linhas = this.sql.exec(
      `SELECT * FROM blocos WHERE ativo = ? AND inicio >= ? AND inicio <= ? AND dono IN (${marcas})`,
      ativo, de - this.duracaoBlocoMs, ate, ...donos).toArray();
    const blocos = linhas.map(deLinha);
    for (const b of this.abertos.values()) {
      if (b.ativo === ativo && donos.includes(b.dono)) blocos.push(b);
    }
    const saida = [];
    for (const b of blocos) {
      b.ticks.forEach((_, i) => {
        const e = paraEvento(b, i);
        if (e.tsChegada >= de && e.tsChegada <= ate) saida.push(this.aplicarCorrecoes(e));
      });
    }
    return saida.sort((a, b) => a.tsChegada - b.tsChegada || a.ref.localeCompare(b.ref));
  }

  /** "O que o app sabia às 14h32": o último tique válido que tinha chegado até `t`. */
  ultimoAte(ativo, t, { uid, janelaMs = 24 * 60 * 60_000 } = {}) {
    const lista = this.eventos(ativo, t - janelaMs, t, { uid }).filter((e) => !e.invalido);
    return lista[lista.length - 1] ?? null;
  }
}

// --- funções auxiliares -----------------------------------------------------

// Quem vê o quê: dados do app ("app") todo mundo vê; dados da chave de uma
// pessoa só ela vê. Sem `uid`, só os do app.
export function donosVisiveis(uid) {
  return uid ? ["app", uid] : ["app"];
}

function validar(o) {
  for (const campo of ["ativo", "fonte", "dono", "moeda"]) {
    if (typeof o[campo] !== "string" || !o[campo]) throw new Error(`campo obrigatório: ${campo}`);
    if (o[campo].includes("|")) throw new Error(`"|" não é aceito em ${campo}`);
  }
  if (!(Number.isFinite(o.preco) && o.preco > 0)) throw new Error("preço inválido");
  if (!Number.isFinite(o.tsBolsa) || !Number.isFinite(o.tsChegada)) throw new Error("horários inválidos");
  // Dado da chave de uma pessoa nunca pode ser marcado como do app.
  if (o.licenca?.escopo === "usuario" && o.dono === "app") {
    throw new Error("dado de chave pessoal não pode ter dono 'app'");
  }
}

function montarRef(b, posicao) {
  return [b.ativo, b.fonte, b.dono, b.inicio, posicao].join("|");
}

function lerRef(ref) {
  const partes = String(ref).split("|");
  if (partes.length !== 5) throw new Error(`ref malformado: ${ref}`);
  const [ativo, fonte, dono, inicio, posicao] = partes;
  return { ativo, fonte, dono, inicio: Number(inicio), posicao: Number(posicao) };
}

function deLinha(l) {
  return {
    ativo: l.ativo, fonte: l.fonte, dono: l.dono, moeda: l.moeda,
    licenca: JSON.parse(l.licenca), atrasoDeclaradoMs: l.atraso_declarado_ms,
    inicio: l.inicio, ticks: JSON.parse(l.ticks),
  };
}

function paraEvento(b, i) {
  const [dBolsa, dChegada, preco] = b.ticks[i];
  return {
    ref: montarRef(b, i), ativo: b.ativo, fonte: b.fonte, dono: b.dono,
    moeda: b.moeda, licenca: b.licenca, atrasoDeclaradoMs: b.atrasoDeclaradoMs,
    preco, tsBolsa: b.inicio + dBolsa, tsChegada: b.inicio + dChegada,
  };
}
