// Filtro de Kalman de um ativo: junta as cotações de várias fontes, com ruído e
// atrasos diferentes, numa estimativa com barra de erro (docs/arquitetura.md, seção 7).
//
// Pense nas fontes como sensores num experimento. O filtro guarda:
//   x = melhor estimativa do log do preço
//   P = incerteza dessa estimativa (variância)
// A cada segundo sem medição, P cresce (o preço pode ter andado).
// A cada medição, x se move na direção dela e P diminui.
//
// REGRA: o que sai daqui é uma ESTIMATIVA. Ela leva `tipo: "estimativa"` e a
// função que formata cotação (exibir.js) recusa esse tipo. A estimativa só
// serve para a faixa de confiança e para a decisão de "em dúvida".

const SEG = 1000;

export const PADROES_KALMAN = {
  volDiariaInicial: 0.02, // 2% ao dia até o filtro medir a volatilidade do ativo
  segundosPorDia: 6.5 * 3600, // um pregão; cripto usa 24 h (passar 86400)
  ruidoInicial: 0.0005, // ruído de uma fonte nova: 0,05% (desvio padrão)
  alfaVol: 0.05, // peso de cada medida nova na volatilidade
  alfaRuido: 0.05, // peso de cada medida nova no ruído de cada fonte
  portao: 5, // medição a mais de 5 desvios do esperado é descartada
};

export class FiltroKalman {
  constructor(opcoes = {}) {
    this.o = { ...PADROES_KALMAN, ...opcoes };
    // q = variância do log do preço por segundo (a volatilidade ao quadrado)
    this.q = this.o.volDiariaInicial ** 2 / this.o.segundosPorDia;
    this.x = null; // ainda sem medição
    this.P = null;
    this.t = null; // hora a que x e P se referem
    this.ruido = new Map(); // fonte -> variância do ruído dela (aprendida)
    this.descartes = 0;
  }

  /** Volatilidade por raiz de segundo (usada pelo consenso e pelo agendador). */
  get volPorSeg() {
    return Math.sqrt(this.q);
  }

  ruidoDe(fonte) {
    return this.ruido.get(fonte) ?? this.o.ruidoInicial ** 2;
  }

  /**
   * Usa uma medição. `tsBolsa` é a hora a que o preço se refere (numa fonte
   * atrasada, é o passado). Devolve "usada", "inicial" ou "descartada".
   */
  medir({ fonte, preco, tsBolsa }) {
    if (!(preco > 0) || !Number.isFinite(tsBolsa)) throw new Error("medição inválida");
    const z = Math.log(preco);
    const R = this.ruidoDe(fonte);

    if (this.x === null) {
      this.x = z; this.P = R; this.t = tsBolsa;
      return "inicial";
    }

    // Medição nova: avança o filtro até a hora dela.
    // Medição atrasada (hora anterior à do filtro): ela mede o preço do passado.
    // Aproximação conservadora: tratamos como medição do preço de agora com o
    // ruído aumentado pelo quanto o preço pode ter andado desde então.
    let Refetivo = R;
    if (tsBolsa >= this.t) this.avancar(tsBolsa);
    else Refetivo = R + this.q * ((this.t - tsBolsa) / SEG);

    const inovacao = z - this.x; // quanto a medição surpreendeu
    const S = this.P + Refetivo; // quanto de surpresa se esperava
    if (Math.abs(inovacao) > this.o.portao * Math.sqrt(S)) {
      this.descartes++;
      return "descartada";
    }

    // Aprende o ruído desta fonte: a surpresa ao quadrado, menos a parte que
    // vem da incerteza do filtro. Nunca abaixo de um piso.
    const a = this.o.alfaRuido;
    const amostraR = Math.max(inovacao ** 2 - this.P, 1e-10);
    this.ruido.set(fonte, (1 - a) * R + a * amostraR);

    // Aprende a volatilidade: variação ao quadrado por segundo, quando houve tempo.
    const dt = this.ultimoDt;
    if (dt > 0) {
      const amostraQ = Math.max(inovacao ** 2 - Refetivo, 0) / dt;
      this.q = (1 - this.o.alfaVol) * this.q + this.o.alfaVol * amostraQ;
    }

    // Passo do Kalman: K entre 0 e 1 diz quanto confiar na medição.
    const K = this.P / S;
    this.x += K * inovacao;
    this.P *= 1 - K;
    return "usada";
  }

  avancar(t) {
    const dt = (t - this.t) / SEG;
    this.ultimoDt = dt;
    if (dt > 0) {
      this.P += this.q * dt;
      this.t = t;
    }
  }

  /**
   * Faixa de confiança na hora `t` (sem mexer no filtro).
   * nivel 0,95 → z = 1,96 desvios padrão.
   */
  faixa(t, { nivel = 0.95 } = {}) {
    if (this.x === null) return null;
    const dt = Math.max(0, (t - this.t) / SEG);
    const P = this.P + this.q * dt;
    const z = quantilNormal((1 + nivel) / 2);
    const sigma = Math.sqrt(P);
    return Object.freeze({
      tipo: "estimativa",
      centro: Math.exp(this.x),
      min: Math.exp(this.x - z * sigma),
      max: Math.exp(this.x + z * sigma),
      nivel,
      t,
      larguraRelativa: Math.exp(2 * z * sigma) - 1,
    });
  }

  paraJSON() {
    return { q: this.q, x: this.x, P: this.P, t: this.t, ruido: [...this.ruido], descartes: this.descartes };
  }

  static deJSON(d, opcoes) {
    const f = new FiltroKalman(opcoes);
    Object.assign(f, { ...d, ruido: new Map(d.ruido) });
    return f;
  }
}

// Inversa da distribuição normal padrão (aproximação de Acklam, erro < 1e-9).
export function quantilNormal(p) {
  if (!(p > 0 && p < 1)) throw new Error("p deve estar entre 0 e 1");
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const baixo = 0.02425;
  if (p < baixo) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (p > 1 - baixo) return -quantilNormal(1 - p);
  const q = p - 0.5, r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

// Distribuição normal acumulada (Φ), pela função erro (aproximação de Abramowitz e Stegun 7.1.26).
export function normalAcumulada(x) {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}
