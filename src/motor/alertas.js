// Índice de alertas: acha, numa busca só, todos os alertas que um movimento de
// preço cruzou, em vez de conferir alerta por alerta.
//
// Ideia: para cada ativo, os limites ficam em listas ordenadas. Quando o preço
// vai de p0 para p1, uma busca binária acha o pedaço da lista entre p0 e p1.
// O custo cresce com log(número de alertas) + os que dispararam, e não com o
// total (docs/arquitetura.md, seção 9).
//
// Cada alerta dispara uma vez por cruzamento. Ele se rearma quando o preço
// volta além de uma margem, para não piscar quando o preço fica em volta do limite.

const ESTADOS_QUE_DISPARAM = new Set(["confirmado", "fonte_unica"]);

export class IndiceAlertas {
  constructor() {
    this.porAtivo = new Map(); // ativo -> { ultimo, armAcima, armAbaixo, desAcima, desAbaixo }
    this.porId = new Map(); // id -> alerta
  }

  ativo(ativo) {
    let a = this.porAtivo.get(ativo);
    if (!a) {
      // Quatro listas ordenadas por um número ("chave"):
      // armAcima/armAbaixo: alertas armados, chave = limite
      // desAcima/desAbaixo: já dispararam, chave = preço que rearma
      // novos: alertas criados desde o último preço; são conferidos contra o
      // preço atual, para um alerta que já nasce cumprido disparar.
      a = { ultimo: undefined, armAcima: [], armAbaixo: [], desAcima: [], desAbaixo: [], novos: [] };
      this.porAtivo.set(ativo, a);
    }
    return a;
  }

  /**
   * alerta = { id, uid, ativo, lado: "acima"|"abaixo", limite, margem?, armado?, aceitaDuvida? }
   * margem: fração para rearmar (0,002 = 0,2%).
   */
  adicionar(alerta) {
    if (!["acima", "abaixo"].includes(alerta.lado)) throw new Error("lado deve ser acima ou abaixo");
    if (!(alerta.limite > 0)) throw new Error("limite inválido");
    if (this.porId.has(alerta.id)) this.remover(alerta.id);
    const a = { margem: 0.002, armado: true, aceitaDuvida: false, ...alerta };
    this.porId.set(a.id, a);
    inserirOrdenado(this.listaDe(a), chaveDe(a), a);
    if (a.armado) this.ativo(a.ativo).novos.push(a.id);
    return a;
  }

  remover(id) {
    const a = this.porId.get(id);
    if (!a) return false;
    const lista = this.listaDe(a);
    const i = lista.findIndex((x) => x.alerta.id === id);
    if (i >= 0) lista.splice(i, 1);
    this.porId.delete(id);
    return true;
  }

  listaDe(a) {
    const s = this.ativo(a.ativo);
    if (a.lado === "acima") return a.armado ? s.armAcima : s.desAcima;
    return a.armado ? s.armAbaixo : s.desAbaixo;
  }

  /**
   * Novo preço para um ativo. Devolve os alertas que dispararam.
   * `estado` vem do consenso: só "confirmado" e "fonte_unica" disparam,
   * a menos que o alerta aceite dado em dúvida. Com dado em dúvida o último
   * preço não muda, então o cruzamento ainda é visto quando o preço se confirmar.
   */
  avaliar(ativo, preco, { estado = "confirmado" } = {}) {
    if (!(preco > 0)) throw new Error("preço inválido");
    const s = this.ativo(ativo);
    const confiavel = ESTADOS_QUE_DISPARAM.has(estado);
    const p0 = s.ultimo;
    const disparados = [];
    const rearmados = [];

    const disparar = (lista, de, ate) => {
      // Tira da lista armada o pedaço [de, ate) e passa para a lista desarmada.
      const pedaco = lista.splice(de, ate - de);
      for (const item of pedaco) {
        const a = item.alerta;
        if (!confiavel && !a.aceitaDuvida) {
          // fica armado: devolve à lista
          inserirOrdenado(lista, item.chave, a);
          continue;
        }
        a.armado = false;
        inserirOrdenado(this.listaDe(a), chaveDe(a), a);
        disparados.push({ ...a, preco, estado });
      }
    };

    // Alertas novos que já nascem cumpridos (ex.: "acima de 30" com o preço em 35).
    if (p0 !== undefined && s.novos.length) {
      const pendentes = [];
      for (const id of s.novos) {
        const a = this.porId.get(id);
        if (!a || !a.armado) continue;
        const cumprido = a.lado === "acima" ? preco >= a.limite : preco <= a.limite;
        if (!cumprido) continue;
        if (!confiavel && !a.aceitaDuvida) { pendentes.push(id); continue; }
        const lista = this.listaDe(a);
        lista.splice(lista.findIndex((x) => x.alerta.id === id), 1);
        a.armado = false;
        inserirOrdenado(this.listaDe(a), chaveDe(a), a);
        disparados.push({ ...a, preco, estado });
      }
      s.novos = pendentes;
    } else if (p0 === undefined) {
      s.novos = []; // sem preço anterior, a regra do primeiro preço abaixo já cobre
    }

    // "acima": dispara quem tem limite em (p0, p1]. Sem p0 (primeiro preço): limite <= p1.
    if (p0 === undefined || preco > p0) {
      const de = p0 === undefined ? 0 : primeiroMaiorQue(s.armAcima, p0);
      const ate = primeiroMaiorQue(s.armAcima, preco);
      if (ate > de) disparar(s.armAcima, de, ate);
    }
    // "abaixo": dispara quem tem limite em [p1, p0). Sem p0: limite >= p1.
    if (p0 === undefined || preco < p0) {
      const de = primeiroMaiorOuIgual(s.armAbaixo, preco);
      const ate = p0 === undefined ? s.armAbaixo.length : primeiroMaiorOuIgual(s.armAbaixo, p0);
      if (ate > de) disparar(s.armAbaixo, de, ate);
    }

    // Rearme: quem disparou "acima" rearma quando o preço cai abaixo de limite*(1-margem).
    // Só com preço confiável, para um dado em dúvida não rearmar nada.
    if (confiavel) {
      rearmar(s.desAcima, primeiroMaiorQue(s.desAcima, preco), s.desAcima.length, this, rearmados);
      rearmar(s.desAbaixo, 0, primeiroMaiorOuIgual(s.desAbaixo, preco), this, rearmados);
      s.ultimo = preco;
    }
    // Guardado para quem precisa gravar só o que mudou (AlertasSQL).
    this.ultimaMudanca = { disparados: disparados.map((a) => a.id), rearmados };
    return disparados;
  }

  /** O limite armado mais perto do preço, em fração do preço (para a busca adaptativa). */
  distanciaMaisProxima(ativo, preco) {
    const s = this.porAtivo.get(ativo);
    if (!s) return Infinity;
    let melhor = Infinity;
    const i = primeiroMaiorQue(s.armAcima, preco);
    if (i < s.armAcima.length) melhor = Math.min(melhor, (s.armAcima[i].chave - preco) / preco);
    const j = primeiroMaiorOuIgual(s.armAbaixo, preco) - 1;
    if (j >= 0) melhor = Math.min(melhor, (preco - s.armAbaixo[j].chave) / preco);
    return melhor;
  }

  /** Quantos alertas armados um ativo tem (atenção, para o agendador). */
  armados(ativo) {
    const s = this.porAtivo.get(ativo);
    return s ? s.armAcima.length + s.armAbaixo.length : 0;
  }
}

// --- listas ordenadas -------------------------------------------------------
// Cada item é { chave, alerta }, em ordem crescente de chave.

function chaveDe(a) {
  if (a.armado) return a.limite;
  // desarmado: a chave é o preço que rearma
  return a.lado === "acima" ? a.limite * (1 - a.margem) : a.limite * (1 + a.margem);
}

function rearmar(lista, de, ate, indice, rearmados) {
  if (ate <= de) return;
  for (const item of lista.splice(de, ate - de)) {
    item.alerta.armado = true;
    rearmados.push(item.alerta.id);
    inserirOrdenado(indice.listaDe(item.alerta), chaveDe(item.alerta), item.alerta);
  }
}

// Busca binária: posição do primeiro item com chave > x.
function primeiroMaiorQue(lista, x) {
  let lo = 0, hi = lista.length;
  while (lo < hi) {
    const meio = (lo + hi) >> 1;
    if (lista[meio].chave > x) hi = meio; else lo = meio + 1;
  }
  return lo;
}

// Busca binária: posição do primeiro item com chave >= x.
function primeiroMaiorOuIgual(lista, x) {
  let lo = 0, hi = lista.length;
  while (lo < hi) {
    const meio = (lo + hi) >> 1;
    if (lista[meio].chave >= x) hi = meio; else lo = meio + 1;
  }
  return lo;
}

function inserirOrdenado(lista, chave, alerta) {
  lista.splice(primeiroMaiorQue(lista, chave), 0, { chave, alerta });
}

// --- guardar no banco --------------------------------------------------------
// O índice vive na memória para ser rápido; o banco guarda os alertas para o
// índice ser remontado quando o Durable Object acordar.

export class AlertasSQL {
  constructor(sql) {
    this.sql = sql;
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS alertas_def (
        id TEXT PRIMARY KEY, uid TEXT NOT NULL, ativo TEXT NOT NULL,
        lado TEXT NOT NULL CHECK (lado IN ('acima', 'abaixo')),
        limite REAL NOT NULL, margem REAL NOT NULL DEFAULT 0.002,
        armado INTEGER NOT NULL DEFAULT 1, aceita_duvida INTEGER NOT NULL DEFAULT 0);
      CREATE INDEX IF NOT EXISTS alertas_def_ordem ON alertas_def (ativo, lado, limite);
    `);
    this.indice = new IndiceAlertas();
    for (const l of this.sql.exec("SELECT * FROM alertas_def").toArray()) {
      this.indice.adicionar({
        id: l.id, uid: l.uid, ativo: l.ativo, lado: l.lado, limite: l.limite,
        margem: l.margem, armado: !!l.armado, aceitaDuvida: !!l.aceita_duvida,
      });
    }
  }

  salvar(alerta) {
    const a = this.indice.adicionar(alerta); // valida antes de gravar
    this.sql.exec(
      `INSERT INTO alertas_def (id, uid, ativo, lado, limite, margem, armado, aceita_duvida)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET uid=excluded.uid, ativo=excluded.ativo, lado=excluded.lado,
         limite=excluded.limite, margem=excluded.margem, armado=excluded.armado,
         aceita_duvida=excluded.aceita_duvida`,
      a.id, a.uid, a.ativo, a.lado, a.limite, a.margem, a.armado ? 1 : 0, a.aceitaDuvida ? 1 : 0);
    return a;
  }

  apagar(id) {
    this.indice.remover(id);
    this.sql.exec("DELETE FROM alertas_def WHERE id = ?", id);
  }

  /** Avalia e grava só o que mudou de estado (disparou ou rearmou). */
  avaliar(ativo, preco, opcoes) {
    const disparados = this.indice.avaliar(ativo, preco, opcoes);
    const { disparados: ids, rearmados } = this.indice.ultimaMudanca;
    for (const id of ids) this.sql.exec("UPDATE alertas_def SET armado = 0 WHERE id = ?", id);
    for (const id of rearmados) this.sql.exec("UPDATE alertas_def SET armado = 1 WHERE id = ?", id);
    return disparados;
  }
}
