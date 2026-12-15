import { TIPOS as NOME_RF } from "./renda-fixa.js";
// Calendário único: as datas que mexem com o dinheiro da pessoa, num lugar só.
// Junta o que o motor já calcula (DARF, renda fixa, proventos da agenda) e o prazo da declaração.
// Não busca nada sozinho e não sugere comprar nem vender: só datas, com o que acontece nelas.

const DIA = 86400000;

// Prazos da declaração anual, como a Receita publica (uma Instrução Normativa por ano).
// Ano sem prazo publicado fica de fora: o calendário diz que ainda não saiu.
export const PRAZOS_IRPF = {
  2026: { de: "2026-03-23", ate: "2026-05-29", fonte: "https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/prazo" },
};

const NOME_TIPO = { dividendo: "Dividendo", jcp: "JCP", rendimento: "Rendimento", juros: "Juros", outro: "Provento" };

/**
 * @param {{darfs?: Array, rendaFixa?: Array, proventos?: Array, hoje: string, dias?: number, prazos?: object}} e
 * @returns {{eventos: Array<{data: string, tipo: string, titulo: string, detalhe: string, valor: number|null, atrasado?: boolean, chave: string}>, notas: string[], ate: string}}
 */
export function montarCalendario({ darfs = [], rendaFixa = [], proventos = [], hoje, dias = 120, prazos = PRAZOS_IRPF }) {
  const ate = new Date(Date.parse(hoje) + dias * DIA).toISOString().slice(0, 10);
  const dentro = (d) => d && d >= hoje && d <= ate;
  const eventos = [], notas = [];

  for (const d of darfs) {
    // DARF atrasado fica no topo, com a data em que venceu.
    if (!d.vencido && !dentro(d.vence)) continue;
    eventos.push({
      data: d.vence, tipo: "darf", atrasado: !!d.vencido, valor: d.valor,
      titulo: "DARF " + d.codigo + " de " + mesNome(d.mes),
      detalhe: d.vencido ? "Venceu. O Sicalc da Receita calcula multa e juros." : "Imposto de " + d.oQue + ", pelos seus lançamentos.",
      chave: "darf-" + d.mes + "-" + d.codigo,
    });
  }

  for (const t of rendaFixa) {
    if (t.venceu || !dentro(t.vencimento)) continue;
    eventos.push({
      data: t.vencimento, tipo: "renda-fixa", valor: t.liquido ?? null,
      titulo: (t.nome || NOME_RF[t.tipo] || "Título") + " vence",
      detalhe: "Vale hoje " + reais(t.liquido) + " líquido; o dinheiro volta para a conta da corretora ou do banco.",
      chave: "rf-" + t.id + "-" + t.vencimento,
    });
  }

  for (const p of proventos) {
    const nome = NOME_TIPO[p.tipo] ?? "Provento";
    if (p.dataCom && dentro(p.dataCom)) {
      eventos.push({
        data: p.dataCom, tipo: "data-com", valor: null,
        titulo: "Data-com de " + p.ativo,
        detalhe: nome + " anunciado: recebe quem tiver " + p.ativo + " no fim deste dia.",
        chave: "com-" + p.ativo + "-" + p.tipo + "-" + p.dataCom,
      });
    }
    if (p.pagamento && dentro(p.pagamento)) {
      eventos.push({
        data: p.pagamento, tipo: "provento", valor: p.liquido ?? null,
        titulo: nome + " de " + p.ativo + " cai na conta",
        detalhe: (p.seMantiverAteADataCom ? "Se você ainda tiver as " : "Pelas ") + fmtQtd(p.quantidade) + " " + p.ativo + (p.seMantiverAteADataCom ? " na data-com" : " que tinha na data-com") + "; valor líquido estimado.",
        chave: "pag-" + p.ativo + "-" + p.tipo + "-" + p.pagamento,
      });
    }
  }

  // Declaração anual: a do ano que vem, se a Receita já publicou o prazo.
  const anoDecl = Number(hoje.slice(0, 4)) + (hoje.slice(5) > "06-30" ? 1 : 0);
  const prazo = prazos[anoDecl];
  if (prazo) {
    if (dentro(prazo.de)) eventos.push({ data: prazo.de, tipo: "declaracao", valor: null, titulo: "Começa a declaração do IR " + anoDecl, detalhe: "A Receita abre a entrega. O Koiward monta a ficha de bens e de rendimentos na Carteira.", chave: "irpf-de-" + anoDecl });
    if (dentro(prazo.ate)) eventos.push({ data: prazo.ate, tipo: "declaracao", valor: null, titulo: "Último dia da declaração do IR " + anoDecl, detalhe: "Prazo de entrega da Receita.", chave: "irpf-ate-" + anoDecl });
  } else {
    const anterior = prazos[anoDecl - 1];
    notas.push("A Receita ainda não publicou o prazo da declaração do IR " + anoDecl + "." +
      (anterior ? " Em " + (anoDecl - 1) + ", foi de " + dataBr(anterior.de) + " a " + dataBr(anterior.ate) + "." : ""));
  }

  eventos.sort((a, b) => (!!a.atrasado === !!b.atrasado ? a.data.localeCompare(b.data) : a.atrasado ? -1 : 1) || ordem(a) - ordem(b));
  return { eventos, notas, ate };
}

const ORDEM = { darf: 0, "renda-fixa": 1, "data-com": 2, provento: 3, declaracao: 4 };
const ordem = (e) => ORDEM[e.tipo] ?? 9;
const NOME_MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const mesNome = (aaaamm) => NOME_MES[+aaaamm.slice(5, 7) - 1] + " de " + aaaamm.slice(0, 4);
const dataBr = (iso) => iso.split("-").reverse().join("/");
const reais = (v) => "R$ " + Number(v ?? 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtQtd = (q) => Number(q).toLocaleString("pt-BR", { maximumFractionDigits: 8 });

/**
 * Arquivo .ics (iCalendar, RFC 5545) com os eventos como dias inteiros, para abrir no calendário do celular.
 * O UID é estável: importar de novo atualiza em vez de duplicar, nos apps que respeitam o UID.
 */
export function ics(eventos, { agora = new Date() } = {}) {
  const carimbo = agora.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
  // Linhas de até 75 octetos, continuadas com um espaço (RFC 5545, 3.1).
  const dobrar = (linha) => {
    const bytes = new TextEncoder().encode(linha);
    if (bytes.length <= 75) return linha;
    const partes = [];
    let atual = "", tam = 0;
    for (const ch of linha) {
      const n = new TextEncoder().encode(ch).length;
      if (tam + n > (partes.length ? 74 : 75)) { partes.push(atual); atual = ""; tam = 0; }
      atual += ch; tam += n;
    }
    partes.push(atual);
    return partes.join("\r\n ");
  };
  const linhas = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Koiward//Calendario//PT-BR", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:Koiward"];
  for (const e of eventos) {
    const d = e.data.replace(/-/g, "");
    const fim = new Date(Date.parse(e.data) + DIA).toISOString().slice(0, 10).replace(/-/g, "");
    const valor = e.valor != null ? " (" + reais(e.valor) + ")" : "";
    linhas.push("BEGIN:VEVENT", "UID:" + e.chave + "@koiward.com", "DTSTAMP:" + carimbo, "DTSTART;VALUE=DATE:" + d, "DTEND;VALUE=DATE:" + fim,
      "SUMMARY:" + esc(e.titulo + valor), "DESCRIPTION:" + esc(e.detalhe), "TRANSP:TRANSPARENT", "END:VEVENT");
  }
  linhas.push("END:VCALENDAR");
  return linhas.map(dobrar).join("\r\n") + "\r\n";
}
