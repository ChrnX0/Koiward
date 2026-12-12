// Teste de caos: um pregão inteiro simulado com fontes que atrasam, mentem,
// caem, congelam e estouram a cota. Confere as promessas do motor.
import { test } from "node:test";
import assert from "node:assert/strict";
import { criarSqlDeTeste } from "./apoio/sqlite-do.js";
import { caminhoDePreco, fonteSimulada } from "./apoio/simulador.js";
import { Mercado } from "../src/motor/mercado.js";

const T0 = Date.UTC(2026, 11, 14, 13, 0);
const SEG = 1000;

async function pregao({ defeitos, segundos = 2 * 3600, passoS = 15, alerta = null, semente = 3 }) {
  const precos = caminhoDePreco({ segundos, semente });
  const fontes = Object.entries(defeitos).map(([id, d], i) => fonteSimulada(id, precos, T0, d, 20 + i));
  const sql = criarSqlDeTeste();
  const m = new Mercado(sql, { fontes: fontes.map((f) => f.fonte), aleatorio: () => 1, opcoesKalman: { volDiariaInicial: 0.02 } });
  if (alerta) m.alertas.salvar({ id: "al", uid: "u", ativo: "SIM3", ...alerta });
  const porId = Object.fromEntries(fontes.map((f) => [f.fonte.id, f.executar]));
  const log = [];
  let t = T0;
  const relogio = () => t;
  for (let s = 0; s < segundos; s += passoS) {
    t = T0 + s * SEG;
    // pede às duas melhores fontes; o roteador escolhe quais
    const { resultado } = await m.buscar("SIM3", { executar: (f) => porId[f.id](t), relogio });
    if (resultado) log.push({ s, verdade: precos[s], ...resultado });
  }
  m.origem.descarregar(t, { tudo: true });
  return { m, log, precos, sql };
}

test("fonte que mente: nunca vira cotação confirmada e perde a nota", async () => {
  const { m, log } = await pregao({
    defeitos: { a: { ruido: 0.0002 }, b: { ruido: 0.0002 }, mentirosa: { mente: 0.03 } },
  });
  // Pede 2 por vez: a mentirosa entra quando a exploração ou uma queda abre espaço.
  // Garantia: nenhuma cotação confirmada fica a mais de 0,5% da verdade.
  const confirmados = log.filter((l) => l.estado === "confirmado");
  assert.ok(confirmados.length > 100);
  for (const l of confirmados) {
    assert.ok(Math.abs(l.mostrar.preco / l.verdade - 1) < 0.005, `segundo ${l.s}: ${l.mostrar.preco} contra ${l.verdade}`);
  }
  assert.ok(m.roteador.saude("mentirosa").acerto() <= 0.5);
});

test("só duas fontes e uma mente: em dúvida, mostrando o último confirmado; nenhum alerta falso", async () => {
  const { log } = await pregao({
    defeitos: { a: { ruido: 0.0002 }, b: { ruido: 0.0002, mente: 0, congela: undefined } },
    segundos: 1800,
  });
  assert.ok(log.every((l) => l.estado === "confirmado" || l.estado === "fonte_unica"));

  const { log: log2 } = await pregao({
    defeitos: { a: { ruido: 0.0002 }, mentirosa: { mente: 0.05 } },
    segundos: 1800,
    alerta: { lado: "acima", limite: 104 }, // só a mentirosa passa de 104
  });
  assert.ok(log2.some((l) => l.estado === "em_duvida"));
  assert.ok(log2.every((l) => l.disparados.length === 0), "alerta disparou com dado em dúvida");
  for (const l of log2.filter((x) => x.estado === "em_duvida")) {
    assert.ok(l.mostrar === null || Math.abs(l.mostrar.preco / l.verdade - 1) < 0.01);
  }
});

test("fonte que cai no meio do pregão: o roteador troca e volta quando ela se recupera", async () => {
  const { m, log } = await pregao({
    defeitos: { principal: { ruido: 0.0001 }, reserva: { ruido: 0.0001, atrasoS: 60 }, terceira: { ruido: 0.0001, atrasoS: 120 } },
  });
  void m; void log;
  const { m: m2, log: log2 } = await pregao({
    defeitos: { principal: { ruido: 0.0001, cai: [1800, 3600] }, reserva: { ruido: 0.0001, atrasoS: 60 }, terceira: { ruido: 0.0001, atrasoS: 120 } },
  });
  // durante a queda continua havendo cotação confirmada. A última observação
  // da principal ainda vale por 10 min (folga do "velho"); depois, sai.
  const naQueda = log2.filter((l) => l.s >= 1800 + 11 * 60 && l.s < 3500);
  assert.ok(naQueda.filter((l) => l.estado === "confirmado").length > naQueda.length * 0.8);
  assert.ok(naQueda.every((l) => !l.concordantes.includes("principal")));
  // depois da queda, a principal volta ao consenso
  const depois = log2.filter((l) => l.s > 4500);
  assert.ok(depois.some((l) => l.concordantes.includes("principal")));
  assert.equal(m2.roteador.saude("principal").estado, "fechado");
});

test("fonte que congela vira velha e sai do consenso", async () => {
  const { log } = await pregao({
    defeitos: { a: { ruido: 0.0001, congela: [600, 7200] }, b: { ruido: 0.0001 }, c: { ruido: 0.0001, atrasoS: 30 } },
  });
  const tarde = log.filter((l) => l.s > 600 + 15 * 60);
  assert.ok(tarde.every((l) => !l.concordantes.includes("a")), "fonte congelada continuou confirmando");
});

test("cota estourada e mudança de formato: a fonte sai e o resto segue", async () => {
  const { m, log } = await pregao({
    defeitos: { cota: { ruido: 0.0001, cota: 50 }, formato: { ruido: 0.0001, mudaFormato: 1200 }, boa: { ruido: 0.0001, atrasoS: 30 }, boa2: { ruido: 0.0001, atrasoS: 45 } },
  });
  const fim = log.filter((l) => l.s > 3600);
  assert.ok(fim.filter((l) => l.estado === "confirmado").length > fim.length * 0.8);
  // passada a folga de 10 min da última observação boa, as duas saem do consenso
  assert.ok(log.filter((l) => l.s > 1200 + 11 * 60).every((l) => !l.concordantes.includes("formato")));
  assert.ok(log.filter((l) => l.s > 2400).every((l) => !l.concordantes.includes("cota")));
  assert.ok(m.roteador.saude("formato").taxaErro > 0);
});

test("alerta verdadeiro dispara uma vez, com preço confirmado", async () => {
  const precos = caminhoDePreco({ segundos: 7200, semente: 3 });
  const min = Math.min(...precos);
  const limite = Math.round(((precos[0] + min) / 2) * 100) / 100; // cruzado de verdade (na descida)
  const { log } = await pregao({
    defeitos: { a: { ruido: 0.0001 }, b: { ruido: 0.0001 } },
    alerta: { lado: "abaixo", limite, margem: 0.5 },
  });
  const disparos = log.flatMap((l) => l.disparados.map((d) => ({ ...d, estadoDoPreco: l.estado })));
  assert.equal(disparos.length, 1);
  assert.equal(disparos[0].estadoDoPreco, "confirmado");
});

test("o registro de origem cabe na cota grátis de linhas", async () => {
  const { sql } = await pregao({ defeitos: { a: { ruido: 0.0002 }, b: { ruido: 0.0002 } }, segundos: 3600 });
  // 1 h de pregão, 2 fontes, buscando a cada 15 s: o registro grava em blocos
  const blocos = sql.exec("SELECT COUNT(*) n FROM blocos").one().n;
  assert.ok(blocos <= 2 * 13, `${blocos} blocos`);
});
