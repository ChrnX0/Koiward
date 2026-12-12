// Testes do filtro de Kalman, da trava de exibição e da busca adaptativa.
import { test } from "node:test";
import assert from "node:assert/strict";
import { FiltroKalman, quantilNormal, normalAcumulada } from "../src/motor/kalman.js";
import { formatarCotacao, formatarFaixa } from "../src/motor/exibir.js";
import { chanceDeTocar, intervaloIdeal, planejar, PADROES_AGENDA } from "../src/motor/agendador.js";

const T0 = Date.UTC(2026, 11, 14, 15, 0);
const SEG = 1000, MIN = 60 * SEG;

// Gerador fixo (repetível) e ruído normal pela inversa da normal.
function gerador(semente = 7) {
  let s = semente;
  const u = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) + 0.5) / 2 ** 31;
  return { u, normal: () => quantilNormal(u()) };
}

test("funções da normal batem com valores conhecidos", () => {
  assert.ok(Math.abs(quantilNormal(0.975) - 1.959964) < 1e-5);
  assert.ok(Math.abs(normalAcumulada(1.959964) - 0.975) < 1e-5);
  assert.ok(Math.abs(normalAcumulada(0) - 0.5) < 1e-7);
});

test("a faixa contém o preço verdadeiro ~95% das vezes (calibração)", () => {
  const g = gerador();
  const volPorSeg = 0.02 / Math.sqrt(6.5 * 3600);
  let dentro = 0, total = 0;
  for (let rodada = 0; rodada < 40; rodada++) {
    const f = new FiltroKalman();
    let logP = Math.log(100);
    let t = T0;
    for (let i = 0; i < 300; i++) {
      t += 10 * SEG;
      logP += volPorSeg * Math.sqrt(10) * g.normal();
      // duas fontes com ruído de 0,05% e 0,1%
      f.medir({ fonte: "a", preco: Math.exp(logP + 0.0005 * g.normal()), tsBolsa: t });
      f.medir({ fonte: "b", preco: Math.exp(logP + 0.001 * g.normal()), tsBolsa: t });
      if (i > 50) {
        const fx = f.faixa(t);
        total++;
        if (Math.exp(logP) >= fx.min && Math.exp(logP) <= fx.max) dentro++;
      }
    }
  }
  const taxa = dentro / total;
  console.log(`# cobertura da faixa de 95%: ${(taxa * 100).toFixed(1)}%`);
  assert.ok(taxa > 0.88 && taxa < 0.995, `cobertura ${taxa.toFixed(3)}`);
});

test("sem medição, a faixa alarga com o tempo", () => {
  const f = new FiltroKalman();
  f.medir({ fonte: "a", preco: 100, tsBolsa: T0 });
  f.medir({ fonte: "a", preco: 100.01, tsBolsa: T0 + 10 * SEG });
  const agora = f.faixa(T0 + 10 * SEG).larguraRelativa;
  const depois = f.faixa(T0 + 30 * MIN).larguraRelativa;
  assert.ok(depois > agora * 3);
});

test("medição atrasada pesa menos que medição ao vivo", () => {
  const vivo = new FiltroKalman();
  vivo.medir({ fonte: "iex", preco: 100, tsBolsa: T0 });
  vivo.medir({ fonte: "iex", preco: 100.05, tsBolsa: T0 + SEG });
  const atrasado = new FiltroKalman();
  atrasado.medir({ fonte: "iex", preco: 100, tsBolsa: T0 + SEG });
  atrasado.medir({ fonte: "brapi", preco: 100.05, tsBolsa: T0 + SEG - 30 * MIN });
  const mexeuVivo = Math.abs(vivo.faixa(T0 + SEG).centro - 100);
  const mexeuAtrasado = Math.abs(atrasado.faixa(T0 + SEG).centro - 100);
  assert.ok(mexeuAtrasado < mexeuVivo, `${mexeuAtrasado} < ${mexeuVivo}`);
});

test("medição absurda é descartada e não move a estimativa", () => {
  const f = new FiltroKalman();
  for (let i = 0; i < 20; i++) f.medir({ fonte: "a", preco: 100 + (i % 2) * 0.02, tsBolsa: T0 + i * SEG });
  const antes = f.faixa(T0 + 20 * SEG).centro;
  assert.equal(f.medir({ fonte: "b", preco: 150, tsBolsa: T0 + 20 * SEG }), "descartada");
  assert.equal(f.faixa(T0 + 20 * SEG).centro, antes);
});

test("o filtro vai e volta do banco", () => {
  const f = new FiltroKalman();
  f.medir({ fonte: "a", preco: 100, tsBolsa: T0 });
  f.medir({ fonte: "a", preco: 100.1, tsBolsa: T0 + SEG });
  const g = FiltroKalman.deJSON(JSON.parse(JSON.stringify(f.paraJSON())));
  assert.deepEqual(g.faixa(T0 + MIN), f.faixa(T0 + MIN));
});

test("TRAVA: estimativa não pode ser formatada como cotação", () => {
  const f = new FiltroKalman();
  f.medir({ fonte: "a", preco: 37.42, tsBolsa: T0 });
  const est = f.faixa(T0);
  assert.throws(() => formatarCotacao(est), /estimativa não pode/);
  assert.throws(() => formatarCotacao(37.42), /número solto/);
  assert.throws(() => formatarCotacao({ preco: 37.42 }), /incompleta/);
  assert.match(formatarFaixa(est, { moeda: "BRL" }), /^entre R\$\s?37,\d\d e R\$\s?37,\d\d \(95% de chance\)$/);
  assert.throws(() => formatarFaixa({ preco: 1 }, { moeda: "BRL" }), /só aceita estimativa/);
});

test("cotação do consenso é formatada com fonte e hora de Brasília", () => {
  const r = formatarCotacao({ preco: 37.42, fonte: "brapi", tsBolsa: Date.UTC(2026, 11, 14, 17, 2), moeda: "BRL", ref: "PETR4|brapi|app|1|0" });
  assert.match(r.texto, /^R\$\s?37,42, brapi, 14:02$/);
});

test("chance de tocar: mais longe, menor; mais tempo, maior", () => {
  const v = 0.02 / Math.sqrt(6.5 * 3600);
  assert.ok(chanceDeTocar(0.05, v, 3600) < chanceDeTocar(0.01, v, 3600));
  assert.ok(chanceDeTocar(0.01, v, 3600) > chanceDeTocar(0.01, v, 60));
  assert.equal(chanceDeTocar(0, v, 60), 1);
});

test("longe de alerta busca pouco; perto, busca muito", () => {
  const v = 0.02 / Math.sqrt(6.5 * 3600);
  assert.equal(intervaloIdeal({ distancia: Infinity, volPorSeg: v }), PADROES_AGENDA.maximoMs);
  assert.equal(intervaloIdeal({ distancia: 0.2, volPorSeg: v }), PADROES_AGENDA.maximoMs);
  assert.equal(intervaloIdeal({ distancia: 0.0005, volPorSeg: v }), PADROES_AGENDA.minimoMs);
  const meio = intervaloIdeal({ distancia: 0.005, volPorSeg: v });
  assert.ok(meio > PADROES_AGENDA.minimoMs && meio < PADROES_AGENDA.maximoMs);
  // alguém olhando a tela: no máximo 2 min
  assert.equal(intervaloIdeal({ distancia: Infinity, volPorSeg: v, observadores: 3 }), PADROES_AGENDA.atencaoMs);
});

test("o mais urgente vai primeiro e a cota estica os intervalos", () => {
  const v = 0.02 / Math.sqrt(6.5 * 3600);
  const ativos = [
    { ativo: "LONGE", ultimaBusca: T0 - 20 * MIN, distancia: 0.2, volPorSeg: v },
    { ativo: "PERTO", ultimaBusca: T0 - 20 * MIN, distancia: 0.002, volPorSeg: v },
    { ativo: "RECENTE", ultimaBusca: T0 - 5 * SEG, distancia: 0.002, volPorSeg: v },
  ];
  const semCota = planejar(ativos, { agora: T0 });
  assert.deepEqual(semCota.buscar.map((b) => b.ativo), ["PERTO", "LONGE"]);
  // cota de 47 chamadas para 6 h de pregão: não dá para buscar a cada 15 s
  const comCota = planejar(ativos, { agora: T0, cota: { restante: 47, fimDoPregao: T0 + 6 * 60 * MIN } });
  assert.ok(comCota.fator > 1);
  const acabou = planejar(ativos, { agora: T0, cota: { restante: 0, fimDoPregao: T0 + MIN } });
  assert.deepEqual(acabou.buscar, []);
});

test("busca adaptativa gasta muito menos que buscar a cada minuto (simulação de um pregão)", () => {
  const g = gerador(11);
  const v = 0.02 / Math.sqrt(6.5 * 3600);
  // 30 ativos, só 3 com alerta perto (1%); os outros sem alerta
  const precos = Array.from({ length: 30 }, () => 100);
  const alertas = precos.map((p, i) => (i < 3 ? p * 1.01 : Infinity));
  const ultima = precos.map(() => -Infinity);
  let buscas = 0, perdidos = 0;
  for (let t = 0; t < 6.5 * 3600 * SEG; t += 15 * SEG) {
    precos.forEach((p, i) => { precos[i] = p * Math.exp(v * Math.sqrt(15) * g.normal()); });
    const lista = precos.map((p, i) => ({ ativo: String(i), ultimaBusca: ultima[i],
      distancia: Number.isFinite(alertas[i]) ? Math.max(0, (alertas[i] - p) / p) : Infinity, volPorSeg: v }));
    for (const b of planejar(lista, { agora: t }).buscar) {
      const i = Number(b.ativo);
      ultima[i] = t;
      buscas++;
      if (precos[i] >= alertas[i]) alertas[i] = Infinity; // alerta visto: some
    }
    // alerta cruzado e não visto há mais de 5 min conta como perdido
    precos.forEach((p, i) => { if (p >= alertas[i] && t - ultima[i] > 5 * MIN) { perdidos++; alertas[i] = Infinity; } });
  }
  const aCadaMinuto = 30 * 6.5 * 60;
  console.log(`# buscas adaptativas: ${buscas}; a cada minuto seriam ${aCadaMinuto}`);
  assert.ok(buscas < aCadaMinuto / 5, `${buscas} buscas contra ${aCadaMinuto}`);
  assert.equal(perdidos, 0);
});
