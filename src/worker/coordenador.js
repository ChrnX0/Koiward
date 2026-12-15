// Coordenador: um Durable Object por pessoa (docs/arquitetura.md, seção 14).
// Guarda as fontes e chaves dela (cifradas), alertas, carteira, notas, pedidos
// do MCP e avisos, e roda o motor com as fontes dela.
//
// É uma classe simples com fetch() e alarm(): a Cloudflare aceita esse formato
// de Durable Object, e assim os testes rodam no Node sem nada da Cloudflare.
// O Worker (koiward.js) só fala com o Coordenador depois de conferir o login,
// e manda o uid no cabeçalho interno x-koiward-uid.

import { Mercado } from "../motor/mercado.js";
import { validarFicha, executarFicha, fichaDaPessoa } from "../motor/adaptadores.js";
import { cifrar, decifrar } from "../motor/cofre.js";
import { ClienteMcp, autenticacaoDaFicha } from "../motor/cliente-mcp.js";
import { inscricaoValida, enviarAviso } from "./push.js";
import { planejar } from "../motor/agendador.js";
import { criarFerramentas } from "../conversa/ferramentas.js";
import { responder } from "../conversa/conversa.js";
import { provedorAnthropic, provedorCompativel, provedorWorkersAI, PROVEDORES_COMPATIVEIS } from "../conversa/provedores.js";
import { criarServidorMcp, PedidosPendentes, ESCRITA } from "../mcp/servidor.js";
import { CATALOGO, mercadoDoAtivo } from "./catalogo.js";
import { apurarIR, CLASSES } from "../motor/ir.js";
import { simular, acumulada, mesesAte } from "../motor/metas.js";
import { risco } from "../motor/risco.js";
import { pendentes as darfsPendentes, isencaoDoMes, lembretes as lembretesDarf, acrescimos as acrescimosDarf } from "../motor/darf.js";
import { eventosDaBrapi, agenda as agendaDoAtivo } from "../motor/agenda-proventos.js";
import { bensEDireitos, rendimentos, rendaFixaNaDeclaracao, custoEmReais } from "../motor/declaracao.js";
import { validarBem, resumoBens } from "../motor/bens.js";
import { TIPOS as TIPOS_RF, INDEXADORES, indexadorPadrao, isentoPadrao, avaliar as avaliarRF, fgc } from "../motor/renda-fixa.js";
import { fluxosDosLancamentos, ptaxDe, comparar, twr, periodos, tir, twrAnual, disciplinado, indiceDoCdi, precoEmDegraus } from "../motor/rentabilidade.js";
import { simularVenda } from "../motor/simular-venda.js";
import { taxasPagas, custodiaTesouro, projecao as projecaoTaxas } from "../motor/taxas.js";
import { montarCalendario, ics as calendarioIcs } from "../motor/calendario.js";
import { TABELAS_GUARDIAO, novoCodigo, hashCodigo, limparNome, VALIDADE_CONVITE, MAX_GUARDIOES, MAX_ACOMPANHA, PRAZO_LIBERAR, GUARDA_ENCERRADOS } from "./guardiao.js";
import { assinaturaDaFerramenta, hostPermitido, listaDeDominios, mascarar } from "../motor/seguranca-mcp.js";

const SEG = 1000;
const DIA = 24 * 60 * 60 * SEG;
// Janelas do gráfico de preço. Plano grátis da brapi: até 3 meses de histórico diário (brapi.dev/pricing, lido em 15/12/2026);
// CoinGecko Demo: até 365 dias. Janela maior que o plano volta como "fora do plano", e o app diz isso.
const PERIODOS_PRECO = { "1m": { brapi: "1mo", intervalo: "1d", dias: 30 }, "3m": { brapi: "3mo", intervalo: "1d", dias: 90 },
  "1a": { brapi: "1y", intervalo: "1d", dias: 365 }, "5a": { brapi: "5y", intervalo: "1wk", dias: 1825 } };
const ATIVO = /^[A-Z0-9.\-^=_]{1,24}$/;
const TIPOS_PROVENTO = ["dividendo", "jcp", "rendimento", "juros", "outro"];

export class Coordenador {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.sql = ctx.storage.sql;
    this.agora = env.__relogio ?? Date.now; // nos testes, um relógio falso
    this.fetchExterno = env.__fetch ?? ((...a) => fetch(...a));
    this.iniciar();
  }

  /** Cria as tabelas (vazias, se ainda não existem). Roda ao nascer e depois de apagar a conta. */
  iniciar() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS dono (uid TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS fontes_pessoa (id TEXT PRIMARY KEY, ficha TEXT NOT NULL, chave TEXT);
      CREATE TABLE IF NOT EXISTS listas (id TEXT PRIMARY KEY, nome TEXT NOT NULL, cor TEXT NOT NULL, ordem INTEGER NOT NULL, itens TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS listas_versao (id INTEGER PRIMARY KEY CHECK (id = 1), versao INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS ia_pessoa (id INTEGER PRIMARY KEY CHECK (id = 1), provedor TEXT NOT NULL, modelo TEXT NOT NULL, chave TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS posicoes (ativo TEXT PRIMARY KEY, quantidade REAL NOT NULL, preco_medio REAL NOT NULL, moeda TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS lancamentos (id INTEGER PRIMARY KEY, ativo TEXT NOT NULL, tipo TEXT NOT NULL, quantidade REAL NOT NULL,
        preco REAL NOT NULL, data TEXT NOT NULL, taxas REAL NOT NULL DEFAULT 0, moeda TEXT NOT NULL, origem TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS notas (id INTEGER PRIMARY KEY, ativo TEXT NOT NULL, texto TEXT NOT NULL, data TEXT, origem TEXT NOT NULL, criado_em INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS avisos (id INTEGER PRIMARY KEY, ts INTEGER NOT NULL, texto TEXT NOT NULL, lido INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS buscas (ativo TEXT PRIMARY KEY, ultima INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS uso_ia (dia INTEGER PRIMARY KEY, perguntas INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS concessoes (id TEXT PRIMARY KEY, cliente TEXT NOT NULL, nome TEXT NOT NULL,
        criada INTEGER NOT NULL, versao INTEGER NOT NULL DEFAULT 1, usada INTEGER);
      CREATE TABLE IF NOT EXISTS codigos_usados (jti TEXT PRIMARY KEY, ate INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS inscricoes_push (endpoint TEXT PRIMARY KEY, p256dh TEXT NOT NULL, auth TEXT NOT NULL, criada INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS mcp_aprovadas (fonte TEXT PRIMARY KEY, ferramenta TEXT NOT NULL, assinatura TEXT NOT NULL, aprovada INTEGER NOT NULL, congelada INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS contaminacao (sessao TEXT PRIMARY KEY, ate INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS classes_ativo (ativo TEXT PRIMARY KEY, classe TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS proventos (id INTEGER PRIMARY KEY, ativo TEXT NOT NULL, tipo TEXT NOT NULL, data TEXT NOT NULL,
        valor REAL NOT NULL, quantidade REAL, moeda TEXT NOT NULL, origem TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS carteiras (id TEXT PRIMARY KEY, nome TEXT NOT NULL, instituicao TEXT, criada INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS metas (id INTEGER PRIMARY KEY, nome TEXT NOT NULL, alvo REAL NOT NULL, prazo TEXT NOT NULL, aporte REAL NOT NULL, inicial REAL, criada INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS renda_fixa (id INTEGER PRIMARY KEY, nome TEXT NOT NULL, tipo TEXT NOT NULL, emissor TEXT, indexador TEXT NOT NULL,
        taxa REAL NOT NULL, aplicado REAL NOT NULL, data TEXT NOT NULL, vencimento TEXT, isento INTEGER NOT NULL, carteira TEXT NOT NULL DEFAULT 'principal', criada INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS bens (id INTEGER PRIMARY KEY, nome TEXT NOT NULL, tipo TEXT NOT NULL, valor REAL NOT NULL, data TEXT NOT NULL, criado INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS darf_pagos (chave TEXT PRIMARY KEY, valor REAL NOT NULL, pago_em INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS custos_anuais (ativo TEXT PRIMARY KEY, pct REAL NOT NULL);
      CREATE TABLE IF NOT EXISTS darf_lembretes (chave TEXT PRIMARY KEY, quando INTEGER NOT NULL, titulo TEXT NOT NULL, ate INTEGER NOT NULL, enviado INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS cache_externo (chave TEXT PRIMARY KEY, valor TEXT NOT NULL, buscado INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS historico (data TEXT PRIMARY KEY, valor REAL NOT NULL, investido REAL NOT NULL, atualizado INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS zonas (ativo TEXT PRIMARY KEY, de REAL, ate REAL NOT NULL, alerta TEXT, criada INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS alvos (tipo TEXT NOT NULL, chave TEXT NOT NULL, alvo REAL NOT NULL, tol REAL, PRIMARY KEY (tipo, chave));
      CREATE TABLE IF NOT EXISTS desdobramentos (id INTEGER PRIMARY KEY, ativo TEXT NOT NULL, de INTEGER NOT NULL, para INTEGER NOT NULL, data TEXT NOT NULL, originais TEXT NOT NULL, criado INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS resumo_aviso (id INTEGER PRIMARY KEY CHECK (id = 1), frequencia TEXT NOT NULL, proximo INTEGER);
      CREATE TABLE IF NOT EXISTS simuladas (id INTEGER PRIMARY KEY, nome TEXT NOT NULL, criada INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS sim_itens (id INTEGER PRIMARY KEY, simulada INTEGER NOT NULL, ativo TEXT NOT NULL, quantidade REAL NOT NULL,
        preco REAL NOT NULL, moeda TEXT NOT NULL, data TEXT NOT NULL, criada INTEGER NOT NULL);
    `);
    // Carteiras (e contas de corretora ou banco) marcam cada lançamento e provento.
    // O preço médio do imposto continua somando tudo (a Receita junta todas as corretoras).
    for (const t of ["lancamentos", "proventos"]) {
      try { this.sql.exec(`SELECT carteira FROM ${t} LIMIT 0`); }
      catch { this.sql.exec(`ALTER TABLE ${t} ADD COLUMN carteira TEXT NOT NULL DEFAULT 'principal'`); } // só falta em banco antigo
    }
    this.sql.exec(TABELAS_GUARDIAO);
    this.retratos = new Map(); // guardião -> { ate, dados }: leitura repetida em minutos não refaz a conta
    // Notas (a razão de cada compra ou venda) ganharam revisão: "continua valendo" ou "mudou".
    // Coluna a coluna: se uma migração parar no meio, a próxima abertura completa o que faltou.
    for (const [col, def] of [["estado", "TEXT NOT NULL DEFAULT 'ativa'"], ["revista", "TEXT"], ["tipo", "TEXT"], ["lancamento", "INTEGER"]]) {
      try { this.sql.exec(`SELECT ${col} FROM notas LIMIT 0`); }
      catch { this.sql.exec(`ALTER TABLE notas ADD COLUMN ${col} ${def}`); }
    }
    // LCD e LH passaram a ser isentas por padrão em 15/12/2026; corrige as cadastradas antes disso.
    this.sql.exec("UPDATE renda_fixa SET isento = 1 WHERE tipo IN ('lcd', 'lh') AND isento = 0 AND criada < ?", Date.UTC(2026, 11, 15, 6));
    this.uid = this.sql.exec("SELECT uid FROM dono").toArray()[0]?.uid ?? null;
    this.limparGuardioes();
    this.pedidos = new PedidosPendentes(this.sql);
  }

  // --- quem é a pessoa ------------------------------------------------------------

  conferirDono(uid) {
    if (!uid) throw erro(401, "sem pessoa");
    if (this.uid === null) {
      this.sql.exec("INSERT INTO dono (uid) VALUES (?)", uid);
      this.uid = uid;
    }
    if (this.uid !== uid) throw erro(403, "este cofre é de outra pessoa"); // nunca deveria acontecer
  }

  /**
   * O motor, montado com as fontes abertas do catálogo (as que permitem
   * redistribuir) e as fontes da pessoa, com a chave dela.
   * MODO_PAGO="1" no Worker desliga sozinho as fontes que só valem para app sem fins comerciais.
   */
  motor() {
    if (this.mercado) return this.mercado;
    this.mercado = new Mercado(this.sql, { dono: this.uid, modoPago: this.env.MODO_PAGO === "1" });
    for (const ficha of CATALOGO.values()) {
      if (ficha.licenca?.escopo === "app" && ficha.licenca.redistribuir === true) this.mercado.adicionarFonte(ficha);
    }
    for (const l of this.sql.exec("SELECT * FROM fontes_pessoa").toArray()) {
      const ficha = fichaDaPessoa(JSON.parse(l.ficha), this.uid);
      this.mercado.adicionarFonte({ ...ficha, quarentena: !CATALOGO.has(ficha.id) });
    }
    return this.mercado;
  }

  /** Um cliente MCP por fonte, guardado enquanto o motor vive (a sessão com o servidor é reaproveitada). */
  clienteMcp(fonte, chave) {
    this.clientesMcp ??= new Map();
    if (!this.clientesMcp.has(fonte.id)) {
      this.clientesMcp.set(fonte.id, new ClienteMcp({
        fetch: this.fetchExterno, autenticar: autenticacaoDaFicha(fonte, chave),
        conferirDefinicao: (servidor, ferramenta, def) => this.conferirDefinicaoMcp(fonte.id, ferramenta, def),
      }));
    }
    return this.clientesMcp.get(fonte.id);
  }

  /**
   * A definição da ferramenta MCP que a pessoa ligou fica "assinada" na primeira
   * chamada. Se o servidor trocar a definição depois (descrição, esquema,
   * anotações), a fonte congela até a pessoa salvar a fonte de novo no app.
   */
  async conferirDefinicaoMcp(fonteId, ferramenta, def) {
    const assinatura = await assinaturaDaFerramenta(def);
    const l = this.sql.exec("SELECT * FROM mcp_aprovadas WHERE fonte = ?", fonteId).toArray()[0];
    if (!l) {
      this.sql.exec("INSERT INTO mcp_aprovadas (fonte, ferramenta, assinatura, aprovada) VALUES (?, ?, ?, ?)", fonteId, ferramenta, assinatura, this.agora());
      return;
    }
    if (l.ferramenta === ferramenta && l.assinatura === assinatura && !l.congelada) return;
    if (!l.congelada) {
      this.sql.exec("UPDATE mcp_aprovadas SET congelada = 1 WHERE fonte = ?", fonteId);
      this.sql.exec("INSERT INTO avisos (ts, texto) VALUES (?, ?)", this.agora(),
        `A fonte MCP ${fonteId} mudou a definição da ferramenta ${ferramenta} depois que você a ligou. Ela ficou parada até você salvar a fonte de novo.`);
    }
    throw erro(409, `fonte MCP ${fonteId} congelada: a definição da ferramenta mudou desde a aprovação`);
  }

  async chave(id) {
    const l = this.sql.exec("SELECT chave FROM fontes_pessoa WHERE id = ?", id).toArray()[0];
    if (!l?.chave) return undefined;
    return decifrar(l.chave, { segredoDoWorker: this.env.SEGREDO_COFRE, uid: this.uid, contexto: `fonte:${id}` });
  }

  // --- entrada HTTP ---------------------------------------------------------------

  async fetch(request) {
    try {
      const url = new URL(request.url);
      // Cofre apagado (ou que nunca existiu) não renasce porque alguém tentou ler como guardião.
      if (this.uid === null && /^\/interno\/guardiao\/(aceitar|leitura|sair|esquecer-dona)$/.test(url.pathname.replace(/\/+$/, ""))) return Response.json({ erro: "não encontrado" }, { status: 404 });
      this.conferirDono(request.headers.get("x-koiward-uid"));
      const corpo = ["POST", "PUT", "PATCH", "DELETE"].includes(request.method) ? await lerJson(request) : null;
      // Pedido do MCP com token OAuth: a concessão precisa existir (a pessoa pode ter revogado).
      this.concessao = request.headers.get("x-koiward-concessao");
      if (this.concessao) this.conferirConcessao(this.concessao);
      const r = await this.rota(request.method, url.pathname, corpo, url);
      return Response.json(r);
    } catch (e) {
      return Response.json({ erro: mascarar(e.message) }, { status: e.status ?? 400 });
    }
  }

  async rota(metodo, caminho, corpo, url) {
    const p = caminho.replace(/\/+$/, "");
    let m;
    if (metodo === "POST" && p === "/mcp") return this.mcp(corpo);
    if (metodo === "DELETE" && p === "/api/conta") {
      if (this.concessao) throw erro(403, "a conta só pode ser apagada pelo próprio app");
      return this.apagarConta(corpo);
    }
    if (metodo === "GET" && (m = p.match(/^\/api\/cotacao\/([^/]+)$/))) return this.cotacao(decodeURIComponent(m[1]).toUpperCase());
    if (metodo === "POST" && p === "/api/fontes") return this.salvarFonte(corpo);
    if (metodo === "GET" && p === "/api/fontes") return this.listarFontes();
    if (metodo === "POST" && p === "/api/fontes/testar") return this.testarFonte(corpo);
    if (metodo === "DELETE" && (m = p.match(/^\/api\/fontes\/([a-z0-9-]{1,60})$/))) return this.tirarFonte(m[1]);
    if (metodo === "POST" && p === "/api/ia") return this.salvarIA(corpo);
    if (metodo === "GET" && p === "/api/ia") return this.estadoIA();
    if (metodo === "DELETE" && p === "/api/ia") return this.tirarIA();
    if (metodo === "GET" && p === "/api/alertas") return { alertas: this.listarAlertas() };
    if (metodo === "POST" && p === "/api/alertas") return this.criarAlerta(corpo);
    if (metodo === "DELETE" && (m = p.match(/^\/api\/alertas\/([^/]+)$/))) { this.motor().alertas.apagar(decodeURIComponent(m[1])); return { ok: true }; }
    if (metodo === "GET" && p === "/api/posicoes") return this.posicoesComCusto(url.searchParams.get("carteira"));
    if (metodo === "GET" && p === "/api/carteiras") return { carteiras: this.listarCarteiras() };
    if (metodo === "GET" && p === "/api/listas") return { listas: this.listarListas(), versao: this.versaoListas() };
    if (metodo === "PUT" && p === "/api/listas") return this.guardarListas(corpo);
    if (metodo === "GET" && p === "/api/exportar") return this.exportar();
    if (metodo === "GET" && p === "/api/espelho") return this.espelho();
    if (metodo === "GET" && p === "/api/disciplina") return this.disciplina(url.searchParams.get("alvos"));
    if (metodo === "GET" && p === "/api/busca") return this.buscarAtivos(url.searchParams.get("q"));
    if (metodo === "GET" && p === "/api/precos") return this.precosDoAtivo(url.searchParams.get("ativo"), url.searchParams.get("periodo"), url.searchParams.get("moeda"));
    if (metodo === "GET" && p === "/api/metas") return this.metas();
    if (metodo === "POST" && p === "/api/metas") return this.criarMeta(corpo);
    if (metodo === "DELETE" && (m = p.match(/^\/api\/metas\/(\d{1,12})$/))) { this.sql.exec("DELETE FROM metas WHERE id = ?", Number(m[1])); return { ok: true }; }
    if (metodo === "GET" && p === "/api/bens") return this.listarBens();
    if (metodo === "POST" && p === "/api/bens") return this.salvarBem(null, corpo);
    if (metodo === "PUT" && (m = p.match(/^\/api\/bens\/(\d{1,12})$/))) return this.salvarBem(Number(m[1]), corpo);
    if (metodo === "DELETE" && (m = p.match(/^\/api\/bens\/(\d{1,12})$/))) { this.sql.exec("DELETE FROM bens WHERE id = ?", Number(m[1])); return { ok: true, ...this.listarBens() }; }
    if (metodo === "GET" && p === "/api/renda-fixa") return this.rendaFixa();
    if (metodo === "POST" && p === "/api/renda-fixa") return this.criarRendaFixa(corpo);
    if (metodo === "DELETE" && (m = p.match(/^\/api\/renda-fixa\/(\d{1,12})$/))) { this.sql.exec("DELETE FROM renda_fixa WHERE id = ?", Number(m[1])); return { ok: true }; }
    if (metodo === "GET" && p === "/api/resumo") return await this.resumo(url.searchParams.get("periodo"));
    if (metodo === "POST" && p === "/api/resumo/aviso") return this.avisoDoResumo(corpo);
    if (metodo === "GET" && p === "/api/simuladas") return { simuladas: this.listarSimuladas() };
    if (metodo === "POST" && p === "/api/simuladas") return this.criarSimulada(corpo);
    if (metodo === "PATCH" && (m = p.match(/^\/api\/simuladas\/(\d{1,12})$/))) return this.renomearSimulada(Number(m[1]), corpo);
    if (metodo === "DELETE" && (m = p.match(/^\/api\/simuladas\/(\d{1,12})$/))) return this.apagarSimulada(Number(m[1]));
    if (metodo === "POST" && (m = p.match(/^\/api\/simuladas\/(\d{1,12})\/itens$/))) return this.simularCompra(Number(m[1]), corpo);
    if (metodo === "DELETE" && (m = p.match(/^\/api\/simuladas\/(\d{1,12})\/itens\/(\d{1,12})$/))) return this.tirarItemSimulado(Number(m[1]), Number(m[2]));
    if (metodo === "POST" && p === "/api/carteiras") return this.criarCarteira(corpo);
    if (metodo === "PATCH" && (m = p.match(/^\/api\/carteiras\/([a-z0-9-]{1,40})$/))) return this.renomearCarteira(m[1], corpo);
    if (metodo === "DELETE" && (m = p.match(/^\/api\/carteiras\/([a-z0-9-]{1,40})$/))) return this.apagarCarteira(m[1]);
    if (metodo === "POST" && p === "/api/lancamentos") return this.eDepois(await this.lancar(corpo, "app"));
    if (metodo === "GET" && p === "/api/ir") return this.imposto();
    if (metodo === "POST" && p === "/api/darf/pago") return this.marcarDarf(corpo);
    if (metodo === "POST" && p === "/api/simular-venda") return this.simular(corpo);
    if (metodo === "GET" && p === "/api/guardiao") return { guardioes: this.listarGuardioes() };
    if (metodo === "POST" && p === "/api/guardiao/convite") return this.criarConviteGuardiao(corpo);
    if (metodo === "POST" && (m = p.match(/^\/api\/guardiao\/(\d{1,12})\/liberar$/))) return this.liberarGuardiao(Number(m[1]));
    if (metodo === "DELETE" && (m = p.match(/^\/api\/guardiao\/(\d{1,12})$/))) return this.encerrarGuardiao(Number(m[1]));
    if (metodo === "GET" && p === "/api/notas") return { notas: this.listarNotas(url.searchParams.get("ativo")) };
    if (metodo === "POST" && p === "/api/notas") return this.criarNota(corpo);
    if (metodo === "PATCH" && (m = p.match(/^\/api\/notas\/(\d{1,12})$/))) return this.reverNota(Number(m[1]), corpo);
    if (metodo === "DELETE" && (m = p.match(/^\/api\/notas\/(\d{1,12})$/))) { this.sql.exec("DELETE FROM notas WHERE id = ?", Number(m[1])); return { ok: true }; }
    if (metodo === "GET" && p === "/api/calendario") return this.calendario();
    if (metodo === "GET" && p === "/api/taxas") return this.taxas(url.searchParams.get("valores"));
    if (metodo === "POST" && p === "/api/taxas/anual") return this.custoAnual(corpo);
    if (metodo === "GET" && p === "/api/declaracao") return this.declaracao(url.searchParams.get("ano"));
    if (metodo === "GET" && p === "/api/proventos") return this.listarProventos();
    if (metodo === "GET" && p === "/api/proventos/agenda") return this.agendaProventos();
    if (metodo === "POST" && p === "/api/proventos") return this.lancarProventos([corpo], "app", corpo?.carteira);
    if (metodo === "POST" && p === "/api/proventos/lote") return this.lancarProventos(corpo?.proventos, corpo?.origem ?? "importacao", corpo?.carteira);
    if (metodo === "DELETE" && (m = p.match(/^\/api\/proventos\/(\d{1,12})$/))) return this.apagarProvento(Number(m[1]));
    if (metodo === "POST" && p === "/api/proventos/apagar") return this.apagarProventos(corpo?.ids);
    if (metodo === "POST" && p === "/api/historico") return this.fotografar(corpo);
    if (metodo === "GET" && p === "/api/historico") return this.historico();
    if (metodo === "POST" && p === "/api/ir/classe") return this.eDepois(await this.salvarClasse(corpo));
    if (metodo === "POST" && p === "/api/alertas/ajustar") return await this.ajustarAlertas(corpo);
    if (metodo === "POST" && p === "/api/lancamentos/desfazer-lote") return this.eDepois(this.desfazerLote(corpo));
    if (metodo === "POST" && p === "/api/lancamentos/lote") return this.eDepois(await this.importarLancamentos(corpo));
    if (metodo === "POST" && p === "/api/lancamentos/desdobramento") return this.eDepois(this.desdobrar(corpo));
    if (metodo === "DELETE" && (m = p.match(/^\/api\/lancamentos\/desdobramento\/(\d{1,12})$/))) return this.eDepois(this.desfazerDesdobramento(Number(m[1])));
    if (metodo === "GET" && p === "/api/alvos") return this.lerAlvos();
    if (metodo === "PUT" && p === "/api/alvos") return this.guardarAlvos(corpo);
    if (metodo === "GET" && p === "/api/zonas") return { zonas: this.sql.exec("SELECT ativo, de, ate, alerta FROM zonas").toArray() };
    if (metodo === "PUT" && (m = p.match(/^\/api\/zonas\/([A-Za-z0-9.\-]{1,20})$/))) return this.guardarZona(m[1], corpo);
    if (metodo === "DELETE" && (m = p.match(/^\/api\/zonas\/([A-Za-z0-9.\-]{1,20})$/))) return this.apagarZona(m[1]);
    if (metodo === "GET" && p === "/api/lancamentos") return { lancamentos: this.listarLancamentos(url.searchParams.get("ativo")) };
    if (metodo === "DELETE" && (m = p.match(/^\/api\/lancamentos\/(\d{1,12})$/))) return this.eDepois(await this.apagarLancamento(Number(m[1])));
    if (metodo === "PATCH" && (m = p.match(/^\/api\/lancamentos\/(\d{1,12})$/))) return this.eDepois(await this.corrigirLancamento(Number(m[1]), corpo));
    if (metodo === "POST" && p === "/api/conversa") return this.conversa(corpo);
    if (metodo === "GET" && p === "/api/pedidos") return { pedidos: this.pedidos.pendentes(this.uid, this.agora()) };
    if (metodo === "POST" && (m = p.match(/^\/api\/pedidos\/([^/]+)$/))) return this.decidirPedido(decodeURIComponent(m[1]), corpo);
    if (metodo === "POST" && p === "/api/push") return this.inscreverPush(corpo);
    if (metodo === "GET" && p === "/api/push") return { inscricoes: this.sql.exec("SELECT COUNT(*) AS n FROM inscricoes_push").toArray()[0].n };
    if (metodo === "DELETE" && p === "/api/push") { this.sql.exec("DELETE FROM inscricoes_push WHERE endpoint = ?", String(corpo?.endpoint ?? "")); return { ok: true }; }
    if (metodo === "GET" && p === "/api/concessoes") return { concessoes: this.listarConcessoes() };
    if (metodo === "DELETE" && (m = p.match(/^\/api\/concessoes\/([^/]+)$/))) {
      this.sql.exec("DELETE FROM concessoes WHERE id = ?", decodeURIComponent(m[1]));
      return { ok: true };
    }
    // Rotas internas: o Worker só repassa /api/* e /mcp vindos de fora, então estas só vêm dele mesmo.
    if (metodo === "POST" && p === "/interno/concessao") return this.criarConcessao(corpo);
    if (metodo === "POST" && p === "/interno/guardiao/aceitar") return this.aceitarGuardiao(corpo);
    if (metodo === "POST" && p === "/interno/guardiao/leitura") return this.leituraGuardiao(corpo);
    if (metodo === "POST" && p === "/interno/guardiao/sair") return this.sairGuardiao(corpo);
    if (metodo === "POST" && p === "/interno/guardiao/vaga") {
      if (this.sql.exec("SELECT COUNT(*) AS n FROM acompanho").one().n >= MAX_ACOMPANHA) throw erro(400, `até ${MAX_ACOMPANHA} carteiras acompanhadas`);
      return { ok: true };
    }
    if (metodo === "POST" && p === "/interno/guardiao/esquecer-dona") { this.sql.exec("DELETE FROM acompanho WHERE dono_uid = ?", String(corpo?.dono)); return { ok: true }; }
    if (metodo === "POST" && p === "/interno/guardiao/acompanhar") return this.acompanhar(corpo);
    if (metodo === "POST" && p === "/interno/guardiao/lista") return { lista: this.sql.exec("SELECT id, dono_uid AS dono, nome_dono AS nomeDono, desde FROM acompanho ORDER BY id").toArray() };
    if (metodo === "POST" && p === "/interno/guardiao/esquecer") {
      const r = this.sql.exec("SELECT dono_uid AS dono FROM acompanho WHERE id = ?", Number(corpo?.id)).toArray()[0];
      this.sql.exec("DELETE FROM acompanho WHERE id = ?", Number(corpo?.id));
      return { dono: r?.dono ?? null };
    }
    if (metodo === "POST" && p === "/interno/codigo") return this.usarCodigo(corpo);
    if (metodo === "POST" && p === "/interno/renovar") return this.renovarConcessao(corpo);
    if (metodo === "POST" && p === "/interno/aviso-social") {
      // Vem só do objeto Social (às 18h05). O texto não leva ativo nem opinião: só quantas novidades e em quais círculos.
      const texto = String(corpo?.texto ?? "").slice(0, 200);
      if (!texto) throw erro(400, "sem texto");
      // Não entra na tabela de avisos: ela é a dos alertas de preço, e a tela inicial diria
      // "um alerta seu disparou". A novidade já está nos Círculos; aqui é só o toque no celular.
      await this.mandarPush({ titulo: texto, corpo: "Toque para abrir os Círculos.", url: "/#social" });
      return { ok: true };
    }
    if (metodo === "GET" && p === "/api/avisos") return { avisos: this.sql.exec("SELECT * FROM avisos ORDER BY ts DESC LIMIT 100").toArray() };
    throw erro(404, `rota não existe: ${metodo} ${p}`);
  }

  // --- fontes e chaves ---------------------------------------------------------------

  async salvarFonte({ ficha, catalogo, chave } = {}) {
    const base = catalogo ? CATALOGO.get(catalogo) : ficha;
    if (!base) throw erro(400, "ficha ou id do catálogo obrigatório");
    const f = fichaDaPessoa(base, this.uid);
    const erros = validarFicha(f);
    if (erros.length) throw erro(400, `ficha inválida: ${erros.join("; ")}`);
    // Lista de domínios permitidos para servidores MCP de fora (vazia = qualquer domínio público).
    if (f.tipo === "mcp" && !CATALOGO.has(f.id) && !hostPermitido(new URL(f.mcp.servidor).hostname, listaDeDominios(this.env.MCP_DOMINIOS))) {
      throw erro(400, "este servidor MCP não está na lista de domínios permitidos do Koiward");
    }
    const cifrada = chave ? await cifrar(String(chave), { segredoDoWorker: this.env.SEGREDO_COFRE, uid: this.uid, contexto: `fonte:${f.id}` }) : null;
    this.sql.exec("INSERT INTO fontes_pessoa (id, ficha, chave) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET ficha = excluded.ficha, chave = COALESCE(excluded.chave, fontes_pessoa.chave)",
      f.id, JSON.stringify(f), cifrada);
    this.mercado = null; // remonta o motor com a fonte nova
    this.ultimoTeste?.delete(f.id); // chave nova: o teste logo depois de guardar sempre vale
    this.esquecerPrecos(); // chave ou plano novo: "fora do plano" e erros guardados não valem mais
    this.memoFimDoDia = null;
    this.clientesMcp = null; // e abre de novo as conversas MCP (a chave pode ter mudado)
    this.sql.exec("DELETE FROM mcp_aprovadas WHERE fonte = ?", f.id); // salvar de novo = aprovar a definição atual
    return { ok: true, id: f.id, quarentena: !CATALOGO.has(f.id) };
  }

  /**
   * Testa a fonte da pessoa com o ativo de teste da ficha (o "canário"), sem passar pelo
   * roteador nem pelo cache: gasta uma consulta da cota dela e diz se a chave funciona.
   */
  async testarFonte({ id } = {}) {
    if (this.concessao) throw erro(403, "as fontes só são testadas pelo próprio app");
    const l = this.sql.exec("SELECT ficha FROM fontes_pessoa WHERE id = ?", String(id ?? "")).toArray()[0];
    if (!l) throw erro(404, "fonte não ligada");
    const ficha = fichaDaPessoa(JSON.parse(l.ficha), this.uid);
    const ativo = ficha.canario?.[0];
    if (!ativo || ficha.tipo !== "http") return { ok: false, erro: "esta fonte não tem ativo de teste" };
    // Um teste por fonte a cada 20 s: cada teste gasta uma consulta da cota grátis da pessoa.
    this.ultimoTeste ??= new Map();
    const espera = 20_000 - (this.agora() - (this.ultimoTeste.get(ficha.id) ?? -Infinity));
    if (espera > 0) return { ok: false, ativo, erro: "espere", esperarMs: espera };
    this.ultimoTeste.set(ficha.id, this.agora());
    const chave = await this.chave(ficha.id);
    try {
      const r = await executarFicha(ficha, ativo, { chave, fetch: this.fetchExterno, agora: this.agora() });
      return { ok: true, ativo, preco: r.preco, moeda: r.moeda ?? null, hora: r.tsBolsa ? new Date(r.tsBolsa).toISOString() : null };
    } catch (e) {
      return { ok: false, ativo, erro: mascarar(e.message, chave ? [chave] : []) };
    }
  }

  /** Tira a fonte e apaga a chave dela. Fontes do catálogo podem ser ligadas de novo a qualquer hora. */
  tirarFonte(id) {
    if (this.concessao) throw erro(403, "as fontes só são tiradas pelo próprio app");
    const existia = this.sql.exec("SELECT id FROM fontes_pessoa WHERE id = ?", id).toArray().length > 0;
    this.sql.exec("DELETE FROM fontes_pessoa WHERE id = ?", id);
    this.ultimoTeste?.delete(id);
    this.esquecerPrecos();
    this.sql.exec("DELETE FROM mcp_aprovadas WHERE fonte = ?", id);
    this.mercado = null;
    this.clientesMcp = null;
    return { ok: true, existia };
  }

  listarFontes() {
    const m = this.motor();
    return { fontes: this.sql.exec("SELECT id, chave IS NOT NULL AS tem_chave FROM fontes_pessoa").toArray().map((l) => ({
      id: l.id, temChave: !!l.tem_chave, estado: m.roteador.saude(l.id)?.estado ?? "fechado",
      acerto: m.roteador.saude(l.id)?.acerto() ?? null, quarentena: m.quarentena.emQuarentena(l.id),
    })) }; // a chave nunca sai daqui
  }

  async salvarIA({ provedor, modelo, chave } = {}) {
    if (this.concessao) throw erro(403, "a chave de IA só é trocada pelo próprio app");
    if (provedor !== "anthropic" && !PROVEDORES_COMPATIVEIS[provedor]) throw erro(400, "provedor não aceito");
    const k = String(chave ?? "").trim();
    if (!modelo || !k) throw erro(400, "modelo e chave obrigatórios");
    if (!/^[A-Za-z0-9._:\/-]{1,80}$/.test(String(modelo))) throw erro(400, "nome de modelo inválido");
    if (k.length > 400 || /\s/.test(k)) throw erro(400, "chave inválida");
    const cifrada = await cifrar(k, { segredoDoWorker: this.env.SEGREDO_COFRE, uid: this.uid, contexto: "ia" });
    this.sql.exec("INSERT INTO ia_pessoa (id, provedor, modelo, chave) VALUES (1, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET provedor = excluded.provedor, modelo = excluded.modelo, chave = excluded.chave",
      provedor, String(modelo), cifrada);
    return { ok: true };
  }

  /** Qual IA a pessoa ligou, sem a chave (ela nunca volta para a tela). */
  estadoIA() {
    const l = this.sql.exec("SELECT provedor, modelo FROM ia_pessoa WHERE id = 1").toArray()[0];
    return { ia: l ? { provedor: l.provedor, modelo: l.modelo } : null, reserva: !!(this.env.AI && this.env.MODELO_RESERVA) };
  }

  tirarIA() {
    if (this.concessao) throw erro(403, "a chave de IA só é tirada pelo próprio app");
    this.sql.exec("DELETE FROM ia_pessoa WHERE id = 1");
    return { ok: true };
  }

  // --- cotações e alertas -------------------------------------------------------------

  async buscar(ativo) {
    const m = this.motor();
    const { resultado, tentativas } = await m.buscar(ativo, {
      mercado: mercadoDoAtivo(ativo), uid: this.uid, relogio: this.agora,
      executar: async (fonte) => {
        // Fonte do catálogo servida pelo cofre compartilhado (uma busca para o app inteiro).
        // Só vale para ficha do catálogo: uma ficha da pessoa não consegue pedir isso.
        const compartilhado = CATALOGO.get(fonte.id)?.compartilhado;
        if (compartilhado) return this.doCompartilhado(compartilhado);
        // Fonte de fim do dia (atraso declarado de 1 dia ou mais): o número muda uma vez por dia,
        // então a mesma resposta vale por 1 hora. Poupa a cota da pessoa (Massive grátis: 5 por minuto).
        const memo = fonte.atrasoDeclaradoMs >= DIA && fonte.licenca?.escopo === "usuario" && fonte.cota?.porMinuto ? (this.memoFimDoDia ??= new Map()) : null;
        const k = fonte.id + ":" + ativo, guardada = memo?.get(k);
        if (guardada && this.agora() - guardada.em < 60 * 60 * SEG) return guardada.r;
        const chave = await this.chave(fonte.id);
        const r = await executarFicha(fonte, ativo, {
          chave, fetch: this.fetchExterno, agora: this.agora(),
          chamarMcp: fonte.tipo === "mcp" ? (srv, ferr, args) => this.clienteMcp(fonte, chave).chamar(srv, ferr, args) : undefined,
        });
        memo?.set(k, { r, em: this.agora() });
        return r;
      },
    });
    this.sql.exec("INSERT INTO buscas (ativo, ultima) VALUES (?, ?) ON CONFLICT(ativo) DO UPDATE SET ultima = excluded.ultima", ativo, this.agora());
    if (resultado?.disparados?.length) await this.avisar(resultado.disparados);
    return { resultado, tentativas };
  }

  async doCompartilhado(dado) {
    const ns = this.env.COMPARTILHADO;
    if (!ns) throw new Error("cofre compartilhado não ligado");
    const r = await ns.get(ns.idFromName("compartilhado")).fetch(new Request(`https://compartilhado/${dado}`));
    const j = await r.json();
    if (!r.ok) throw new Error(j.erro ?? `cofre compartilhado respondeu ${r.status}`);
    if (!(j.preco > 0) || !Number.isFinite(j.hora)) throw new Error("cofre compartilhado sem preço");
    return { preco: j.preco, tsBolsa: j.hora, moeda: "BRL" };
  }

  async cotacao(ativo) {
    if (!ATIVO.test(ativo)) throw erro(400, "código de ativo inválido");
    const m = this.motor();
    let r = m.estado.anterior(ativo);
    const ultima = this.sql.exec("SELECT ultima FROM buscas WHERE ativo = ?", ativo).toArray()[0]?.ultima ?? 0;
    if (!r || this.agora() - ultima > 60 * SEG) {
      const b = await this.buscar(ativo);
      r = b.resultado ?? r ?? { estado: "sem_dados", mostrar: null, tentativas: b.tentativas };
    }
    // Motivo de falha de uma fonte pode trazer eco da chave (erro do servidor de fora).
    if (Array.isArray(r?.tentativas)) r = { ...r, tentativas: r.tentativas.map((t) => (t.erro ? { ...t, erro: mascarar(t.erro) } : t)) };
    // Crédito que a licença da fonte exige (ex.: "Powered by Coinpaprika"), para o app mostrar.
    const atribuicao = r?.mostrar?.fonte ? m.roteador.fontes.get(r.mostrar.fonte)?.licenca?.atribuicao ?? null : null;
    return { ativo, ...r, atribuicao, faixa: m.kalman.get(ativo)?.faixa(this.agora()) ?? null };
  }

  listarAlertas() {
    return [...this.motor().alertas.indice.porId.values()].map(({ id, ativo, lado, limite, armado, aceitaDuvida }) => ({ id, ativo, lado, limite, armado, aceitaDuvida }));
  }

  async criarAlerta({ ativo, lado, limite, aceitaDuvida = false } = {}) {
    ativo = String(ativo ?? "").toUpperCase();
    if (!ATIVO.test(ativo)) throw erro(400, "código de ativo inválido");
    const id = `al-${this.agora().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    this.motor().alertas.salvar({ id, uid: this.uid, ativo, lado, limite: Number(limite), aceitaDuvida: !!aceitaDuvida });
    await this.agendar();
    return { ok: true, id };
  }

  async avisar(disparados) {
    for (const d of disparados) {
      const texto = `${d.ativo} ${d.lado === "acima" ? "passou de" : "caiu abaixo de"} ${d.limite} (preço ${d.preco}, ${d.estado})`;
      this.sql.exec("INSERT INTO avisos (ts, texto) VALUES (?, ?)", this.agora(), texto);
      await this.mandarPush({ titulo: texto, corpo: "Toque para abrir o Koiward.", url: "/" });
    }
  }

  // --- avisos no celular (Web Push, src/worker/push.js) ------------------------------

  inscreverPush({ inscricao } = {}) {
    if (!inscricaoValida(inscricao)) throw erro(400, "inscrição de push inválida ou de serviço desconhecido");
    if (this.sql.exec("SELECT COUNT(*) AS n FROM inscricoes_push").toArray()[0].n >= 10) throw erro(400, "no máximo 10 aparelhos");
    this.sql.exec("INSERT INTO inscricoes_push (endpoint, p256dh, auth, criada) VALUES (?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET p256dh = excluded.p256dh, auth = excluded.auth",
      inscricao.endpoint, inscricao.keys.p256dh, inscricao.keys.auth, this.agora());
    return { ok: true };
  }

  /** Manda para todos os aparelhos inscritos. Falha de um não impede os outros; aparelho que desligou sai da lista. */
  async mandarPush(dados) {
    const e = this.env;
    if (!e.VAPID_PUBLICA || !e.VAPID_PRIVADA_JWK) return; // avisos no celular ainda não configurados no Worker
    for (const l of this.sql.exec("SELECT * FROM inscricoes_push").toArray()) {
      const inscricao = { endpoint: l.endpoint, keys: { p256dh: l.p256dh, auth: l.auth } };
      try {
        const r = await enviarAviso(inscricao, dados, {
          publica: e.VAPID_PUBLICA, privadaJwk: e.VAPID_PRIVADA_JWK, sujeito: e.VAPID_SUJEITO ?? "https://koiward.com",
          fetch: this.fetchExterno, agora: this.agora(),
        });
        if (r === "sumiu") this.sql.exec("DELETE FROM inscricoes_push WHERE endpoint = ?", l.endpoint);
      } catch { /* alertas de preço continuam em /api/avisos; o aviso social está nos Círculos */ }
    }
  }

  /** Marca o próximo alarme pelo agendador. Sem alertas armados, não marca nenhum. */
  async agendar() {
    const plano = this.planoDeBuscas();
    const darf = this.sql.exec("SELECT MIN(quando) AS q FROM darf_lembretes WHERE enviado = 0").toArray()[0]?.q ?? null;
    const resumo = this.sql.exec("SELECT proximo FROM resumo_aviso WHERE id = 1 AND frequencia != 'desligado'").toArray()[0]?.proximo ?? null;
    const lembrete = darf == null ? resumo : resumo == null ? darf : Math.min(darf, resumo);
    if (!plano.ativos.length && lembrete == null) { await this.ctx.storage.deleteAlarm?.(); return null; }
    const proximo = Math.min(...plano.ativos.map((a) => (a.ultimaBusca ?? 0) + a.intervalo), lembrete ?? Infinity);
    const quando = Math.max(this.agora() + 15 * SEG, proximo);
    await this.ctx.storage.setAlarm(quando);
    return quando;
  }

  planoDeBuscas() {
    const m = this.motor();
    const comAlerta = [...m.alertas.indice.porAtivo].filter(([a]) => m.alertas.indice.armados(a) > 0).map(([a]) => a);
    const ativos = comAlerta.map((ativo) => {
      const preco = m.estado.anterior(ativo)?.mostrar?.preco;
      return {
        ativo, ultimaBusca: this.sql.exec("SELECT ultima FROM buscas WHERE ativo = ?", ativo).toArray()[0]?.ultima,
        distancia: preco ? m.alertas.indice.distanciaMaisProxima(ativo, preco) : 0,
        volPorSeg: m.filtro(ativo).volPorSeg,
      };
    });
    const { buscar } = planejar(ativos, { agora: this.agora(), maxPorRodada: 10 });
    return { ativos: ativos.map((a) => ({ ...a, intervalo: buscar.find((b) => b.ativo === a.ativo)?.intervalo ?? 15 * SEG })), buscar };
  }

  /** Alarme: busca os ativos que o agendador mandar e marca o próximo alarme. */
  async alarm() {
    if (!this.uid) return;
    await this.lembrarDarfs();
    await this.lembrarResumo();
    const { buscar } = this.planoDeBuscas();
    for (const { ativo } of buscar) {
      try { await this.buscar(ativo); } catch { /* falha de fonte já entra na saúde dela */ }
    }
    this.motor().origem.descarregar(this.agora());
    await this.agendar();
  }

  // --- carteira ---------------------------------------------------------------------------

  /** Tudo o que a pessoa guardou no Koiward, para levar embora (planilha ou CSV). Chaves e segredos ficam de fora. */
  // --- listas de acompanhamento ----------------------------------------------------------
  // Ativos que a pessoa segue sem ter. Guardadas aqui para aparecerem em todo aparelho dela.

  listarListas() {
    return this.sql.exec("SELECT id, nome, cor, itens FROM listas ORDER BY ordem").toArray().map((l) => ({ ...l, itens: JSON.parse(l.itens) }));
  }

  versaoListas() {
    return this.sql.exec("SELECT versao FROM listas_versao WHERE id = 1").toArray()[0]?.versao ?? 0;
  }

  /**
   * Troca todas as listas de uma vez (o app manda o estado inteiro depois de cada mudança).
   * "base" é a versão que o aparelho leu: se outro aparelho mudou as listas depois, responde
   * 409 e o aparelho relê, em vez de apagar o que o outro fez.
   */
  guardarListas({ listas, base } = {}) {
    if (!Array.isArray(listas) || listas.length > 20) throw erro(400, "mande de 0 a 20 listas");
    if (!Number.isInteger(base)) throw erro(400, "falta a versão das listas que o aparelho leu");
    if (base !== this.versaoListas()) throw erro(409, "as listas mudaram em outro aparelho");
    const CORES = new Set(["var(--sig)", "var(--c1)", "var(--c2)", "var(--c3)", "var(--c4)", "var(--dn)"]);
    const vistas = new Set();
    const limpas = listas.map((l, i) => {
      const id = String(l?.id ?? "");
      if (!/^(fav|acomp|comprar|l-[a-z0-9]{4,20})$/.test(id) || vistas.has(id)) throw erro(400, "lista com id inválido ou repetido");
      vistas.add(id);
      const nome = String(l.nome ?? "").replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 40);
      if (!nome) throw erro(400, "lista sem nome");
      if (!Array.isArray(l.itens) || l.itens.length > 300) throw erro(400, "cada lista vai até 300 ativos");
      // Código que o motor não cota fica de fora sozinho; a lista não é recusada por um item.
      const itens = [...new Set(l.itens.map((t) => String(t).toUpperCase()).filter((t) => /^[A-Z0-9.\-^=_]{1,24}$/.test(t)))];
      return { id, nome, cor: CORES.has(l.cor) ? l.cor : "var(--c2)", ordem: i, itens };
    });
    const versao = base + 1;
    this.sql.exec("DELETE FROM listas");
    for (const l of limpas) this.sql.exec("INSERT INTO listas (id, nome, cor, ordem, itens) VALUES (?, ?, ?, ?, ?)", l.id, l.nome, l.cor, l.ordem, JSON.stringify(l.itens));
    this.sql.exec("INSERT INTO listas_versao (id, versao) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET versao = excluded.versao", versao);
    return { ok: true, versao, listas: this.listarListas() };
  }

  exportar() {
    return {
      geradoEm: new Date(this.agora()).toISOString(),
      lancamentos: this.listarLancamentos(),
      posicoes: this.listarPosicoes(),
      proventos: this.sql.exec("SELECT data, ativo, tipo, valor, quantidade, moeda, carteira, origem FROM proventos ORDER BY data, id").toArray(),
      rendaFixa: this.sql.exec("SELECT nome, tipo, emissor, indexador, taxa, aplicado, data, vencimento, isento, carteira FROM renda_fixa ORDER BY data, id").toArray(),
      carteiras: this.listarCarteiras(),
      bens: this.sql.exec("SELECT nome, tipo, valor, data FROM bens ORDER BY id").toArray(),
      simuladas: this.listarSimuladas(),
      historico: this.sql.exec("SELECT data, valor, investido FROM historico ORDER BY data").toArray(),
      alertas: this.listarAlertas(),
      listas: this.listarListas(),
      taxasAnuais: this.sql.exec("SELECT ativo, pct FROM custos_anuais ORDER BY ativo").toArray(),
      notas: this.listarNotas(),
      guardioes: this.listarGuardioes().map((g) => ({ nome: g.nome, email: g.email, estado: g.estado, liberado: g.liberado, ultimoAcesso: g.ultimoAcesso, encerrado: g.encerrado })),
      acompanho: this.sql.exec("SELECT nome_dono AS nomeDono, desde FROM acompanho ORDER BY id").toArray(),
    };
  }

  // ---------- modo guardião (ver guardiao.js) ----------
  async compartilhadoGuardiao(acao, corpo) {
    const ns = this.env.COMPARTILHADO;
    if (!ns) throw erro(503, "modo guardião desligado");
    const r = await ns.get(ns.idFromName("compartilhado")).fetch(new Request("https://compartilhado/guardiao/" + acao, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) }));
    const j = await r.json();
    if (!r.ok || j.erro) throw erro(502, j.erro ?? "índice de convites indisponível");
    return j;
  }

  /** A dona convida: devolve o código uma vez só; aqui fica só o hash. */
  async criarConviteGuardiao(corpo) {
    const nome = limparNome(corpo?.nome);
    if (!nome) throw erro(400, "diga como você quer aparecer para quem vai acompanhar");
    const agora = this.agora();
    this.sql.exec("UPDATE guardioes SET estado = 'encerrado', encerrado = ?, encerrado_por = 'prazo' WHERE estado = 'convidado' AND expira < ?", agora, agora);
    const ativos = this.sql.exec("SELECT COUNT(*) AS n FROM guardioes WHERE estado IN ('convidado', 'aceito', 'liberado')").one().n;
    if (ativos >= MAX_GUARDIOES) throw erro(400, `até ${MAX_GUARDIOES} pessoas por carteira, contando convites em aberto`);
    // A linha entra antes de qualquer espera: dois pedidos juntos não passam os dois pela contagem.
    const codigo = novoCodigo(), expira = agora + VALIDADE_CONVITE;
    this.sql.exec("INSERT INTO guardioes (nome_dono, estado, criado, expira) VALUES (?, 'convidado', ?, ?)", nome, agora, expira);
    const id = this.sql.exec("SELECT last_insert_rowid() AS id").one().id;
    try {
      const hash = await hashCodigo(codigo, this.env.SEGREDO_COFRE);
      this.sql.exec("UPDATE guardioes SET codigo_hash = ? WHERE id = ?", hash, id);
      await this.compartilhadoGuardiao("registrar", { hash, dono: this.uid, expira });
    } catch (e) { this.sql.exec("DELETE FROM guardioes WHERE id = ?", id); throw e; }
    return { ok: true, codigo, expira: new Date(expira).toISOString() };
  }

  /** Prazos: aceito sem liberar por 7 dias encerra; encerrado some depois de 30 dias, com nome e e-mail. Roda a cada abertura do cofre. */
  limparGuardioes() {
    const agora = this.agora();
    this.sql.exec("UPDATE guardioes SET estado = 'encerrado', encerrado = ?, encerrado_por = 'prazo' WHERE estado = 'aceito' AND aceito < ?", agora, agora - PRAZO_LIBERAR);
    this.sql.exec("DELETE FROM guardioes WHERE (estado = 'encerrado' AND encerrado < ?) OR (estado = 'convidado' AND expira < ?)", agora - GUARDA_ENCERRADOS, agora - 7 * 24 * 3600000);
  }

  listarGuardioes() {
    const agora = this.agora();
    this.limparGuardioes();
    // Quem ainda pode ler aparece sempre; o resto, só os 20 mais novos.
    return this.sql.exec(`SELECT id, nome_dono, estado, guardiao_nome, guardiao_email, criado, expira, aceito, liberado, ultimo_acesso, encerrado, encerrado_por FROM guardioes
      WHERE estado IN ('aceito', 'liberado') OR id IN (SELECT id FROM guardioes WHERE estado NOT IN ('aceito', 'liberado') ORDER BY id DESC LIMIT 20) ORDER BY id DESC`)
      .toArray().map((g) => ({
        id: g.id, estado: g.estado === "convidado" && g.expira < agora ? "expirou" : g.estado, nomeDono: g.nome_dono,
        nome: g.guardiao_nome, email: g.guardiao_email, criado: g.criado, expira: g.expira, aceito: g.aceito,
        liberado: g.liberado, ultimoAcesso: g.ultimo_acesso, encerrado: g.encerrado, encerradoPor: g.encerrado_por,
      }));
  }

  liberarGuardiao(id) {
    const g = this.sql.exec("SELECT estado FROM guardioes WHERE id = ?", id).toArray()[0];
    if (!g) throw erro(404, "não encontrado");
    if (g.estado !== "aceito") throw erro(400, g.estado === "liberado" ? "já está liberado" : "só dá para liberar depois que a pessoa aceitar");
    this.sql.exec("UPDATE guardioes SET estado = 'liberado', liberado = ? WHERE id = ?", this.agora(), id);
    return { ok: true };
  }

  async encerrarGuardiao(id, por = "voce") {
    const g = this.sql.exec("SELECT estado, codigo_hash FROM guardioes WHERE id = ?", id).toArray()[0];
    if (!g) throw erro(404, "não encontrado");
    if (g.estado === "encerrado") return { ok: true };
    this.sql.exec("UPDATE guardioes SET estado = 'encerrado', encerrado = ?, encerrado_por = ?, codigo_hash = NULL WHERE id = ?", this.agora(), por, id);
    this.retratos.clear();
    if (g.estado === "convidado" && g.codigo_hash) await this.compartilhadoGuardiao("apagar", { hash: g.codigo_hash }).catch(() => {}); // expira sozinho em 48 h
    return { ok: true };
  }

  /** Interno: quem tem o código aceita. A dona ainda precisa liberar. */
  async aceitarGuardiao({ hash, guardiaoUid, nome, email } = {}) {
    const agora = this.agora();
    const g = this.sql.exec("SELECT id, nome_dono, expira FROM guardioes WHERE codigo_hash = ? AND estado = 'convidado'", String(hash)).toArray()[0];
    if (!g || g.expira < agora) throw erro(404, "código não encontrado ou vencido");
    if (!guardiaoUid || guardiaoUid === this.uid) throw erro(400, "você não pode ser guardião da sua própria carteira");
    if (this.sql.exec("SELECT 1 FROM guardioes WHERE guardiao_uid = ? AND estado IN ('aceito', 'liberado')", guardiaoUid).toArray().length) throw erro(400, "você já acompanha esta carteira");
    this.sql.exec("UPDATE guardioes SET estado = 'aceito', aceito = ?, guardiao_uid = ?, guardiao_nome = ?, guardiao_email = ?, codigo_hash = NULL WHERE id = ?",
      agora, guardiaoUid, limparNome(nome) ?? "Sem nome", typeof email === "string" ? email.slice(0, 120) : null, g.id);
    // Quem convidou fica sabendo para liberar. Sem nome nem e-mail no aviso: ele aparece na tela travada.
    try { await this.mandarPush({ titulo: "Seu convite de guardião foi aceito", corpo: "Confira quem é e libere em Dados > Modo guardião.", url: "/#dados" }); } catch { /* o aceite vale mesmo sem o aviso */ }
    return { ok: true, nomeDono: g.nome_dono };
  }

  /** Interno: o retrato que a pessoa de confiança lê. Só leitura, sem nada que mude a carteira. */
  async leituraGuardiao({ guardiaoUid } = {}) {
    const g = this.sql.exec("SELECT id, nome_dono, estado, liberado FROM guardioes WHERE guardiao_uid = ? AND estado IN ('aceito', 'liberado')", String(guardiaoUid)).toArray()[0];
    if (!g) return { estado: "encerrado" };
    if (g.estado === "aceito") return { estado: "aguardando", nomeDono: g.nome_dono };
    const agora = this.agora();
    this.sql.exec("UPDATE guardioes SET ultimo_acesso = ? WHERE id = ?", agora, g.id);
    const guardado = this.retratos.get(guardiaoUid);
    if (guardado && guardado.ate > agora) return guardado.dados;
    // Tudo o que é síncrono antes da única espera (o dólar dos DARFs); depois, confere de novo se ainda vale.
    const hoje = this.hojeBr(), avisos = [];
    const foto = this.sql.exec("SELECT data, valor FROM historico ORDER BY data DESC LIMIT 1").toArray()[0] ?? null;
    const posicoes = this.listarPosicoes().map((p) => ({ ativo: p.ativo, quantidade: p.quantidade }));
    // Da renda fixa, só o tipo e o vencimento: o nome é texto livre da dona.
    const rendaFixa = this.sql.exec("SELECT tipo, vencimento FROM renda_fixa WHERE vencimento IS NOT NULL AND vencimento >= ? ORDER BY vencimento LIMIT 10", hoje).toArray()
      .map((r) => ({ tipo: TIPOS_RF[r.tipo] ?? "Renda fixa", vencimento: r.vencimento }));
    const lancamentos = this.listarLancamentos(), pagos = this.darfsPagos(), classes = this.classesSalvas();
    let darfs = null;
    try {
      const apuracao = apurarIR(lancamentos, { classes, ptax: await this.ptaxDas(lancamentos) });
      darfs = darfsPendentes(apuracao, pagos, hoje).map((d) => ({ mes: d.mes, valor: d.valor, vence: d.vence, vencido: d.vencido, oQue: d.oQue }));
    } catch { avisos.push("Não consegui calcular os DARFs agora."); }
    const ainda = this.sql.exec("SELECT 1 FROM guardioes WHERE id = ? AND estado = 'liberado' AND guardiao_uid = ?", g.id, String(guardiaoUid)).toArray().length;
    if (!ainda) return { estado: "encerrado" };
    const dados = { estado: "liberado", nomeDono: g.nome_dono, desde: g.liberado, lidoEm: agora, posicoes, foto, darfs, rendaFixa, avisos };
    this.retratos.set(guardiaoUid, { ate: agora + 5 * 60 * 1000, dados });
    return dados;
  }

  /** Interno: a pessoa de confiança deixa de acompanhar. */
  sairGuardiao({ guardiaoUid, apagou } = {}) {
    const uid = String(guardiaoUid);
    this.sql.exec("UPDATE guardioes SET estado = 'encerrado', encerrado = ?, encerrado_por = 'guardiao' WHERE guardiao_uid = ? AND estado IN ('aceito', 'liberado')", this.agora(), uid);
    // Conta apagada: some também quem era, aqui no cofre da dona.
    if (apagou) this.sql.exec("UPDATE guardioes SET guardiao_uid = NULL, guardiao_nome = 'Conta apagada', guardiao_email = NULL WHERE guardiao_uid = ?", uid);
    this.retratos.delete(uid);
    return { ok: true };
  }

  acompanhar({ dono, nomeDono } = {}) {
    if (typeof dono !== "string" || !dono) throw erro(400, "sem dona");
    if (this.sql.exec("SELECT COUNT(*) AS n FROM acompanho").one().n >= MAX_ACOMPANHA) throw erro(400, `até ${MAX_ACOMPANHA} carteiras acompanhadas`);
    this.sql.exec("INSERT INTO acompanho (dono_uid, nome_dono, desde) VALUES (?, ?, ?) ON CONFLICT(dono_uid) DO UPDATE SET nome_dono = excluded.nome_dono", dono, limparNome(nomeDono) ?? "Sem nome", this.agora());
    return { ok: true };
  }

  // ---------- razões (notas do ativo) ----------
  /** As razões que a pessoa anotou, da mais nova para a mais antiga. */
  listarNotas(ativo) {
    // "data" é a da operação (ou a que o app conectado disse); "anotadaEm" é o dia em que a razão foi
    // escrita, que conta os 90 dias da revisão. O limite de 2.000 notas vale na criação.
    const campos = "SELECT id, ativo, texto, data, origem, criado_em AS criadaEm, estado, revista, tipo FROM notas";
    const lista = ativo
      ? this.sql.exec(campos + " WHERE ativo = ? ORDER BY criado_em DESC, id DESC", String(ativo).toUpperCase()).toArray()
      : this.sql.exec(campos + " ORDER BY criado_em DESC, id DESC").toArray();
    const diaBr = (ms) => new Date(ms - 3 * 60 * 60 * SEG).toISOString().slice(0, 10);
    // A origem de um app conectado não vai para a tela pelo nome que o app escolheu.
    return lista.map((n) => ({ ...n, anotadaEm: diaBr(n.criadaEm), origem: String(n.origem).startsWith("mcp:") ? "app conectado" : n.origem }));
  }

  cabeNota() {
    return this.sql.exec("SELECT COUNT(*) AS n FROM notas").one().n < 2000;
  }

  criarNota(corpo) {
    const ativo = String(corpo?.ativo ?? "").trim().toUpperCase(), texto = limparRazao(corpo?.texto);
    if (!ATIVO.test(ativo)) throw erro(400, "ativo inválido");
    if (!texto) throw erro(400, "escreva a razão");
    if (typeof corpo.texto === "string" && [...corpo.texto.trim()].length > 280) throw erro(400, "a razão passa de 280 letras");
    if (!this.cabeNota()) throw erro(400, "limite de 2.000 notas");
    this.sql.exec("INSERT INTO notas (ativo, texto, data, origem, criado_em) VALUES (?, ?, ?, ?, ?)", ativo, texto, this.hojeBr(), "app", this.agora());
    return { ok: true, id: this.sql.exec("SELECT last_insert_rowid() AS id").one().id };
  }

  /** "Continua valendo" marca a revisão de hoje (a próxima é daqui a 90 dias); "mudou" encerra a razão. */
  reverNota(id, corpo) {
    const estado = corpo?.estado;
    if (!["ativa", "mudou"].includes(estado)) throw erro(400, "estado deve ser ativa ou mudou");
    if (!this.sql.exec("SELECT 1 FROM notas WHERE id = ?", id).toArray().length) throw erro(404, "nota não encontrada");
    this.sql.exec("UPDATE notas SET estado = ?, revista = ? WHERE id = ?", estado, this.hojeBr(), id);
    return { ok: true };
  }

  // ---------- espelho das decisões ----------
  /**
   * O que as próprias decisões custaram ou renderam, sem sugerir compra:
   * - cada ativo vendido: quanto e por quanto (o app compara com a cotação de hoje);
   * - TIR (pesa as datas em que o dinheiro entrou e saiu) contra o TWR (só os ativos),
   *   a partir de 30 dias de fotos da carteira.
   */
  async espelho() {
    const lancs = this.listarLancamentos();
    const vendas = new Map();
    for (const l of lancs) {
      if (l.tipo !== "venda") continue;
      const v = vendas.get(l.ativo) ?? { ativo: l.ativo, moeda: l.moeda, quantidade: 0, recebido: 0, primeira: l.data, ultima: l.data, vezes: 0 };
      v.quantidade += l.quantidade; v.recebido += l.quantidade * l.preco - (l.taxas ?? 0); v.ultima = l.data; v.vezes++;
      vendas.set(l.ativo, v);
    }
    const fotos = this.sql.exec("SELECT data, valor FROM historico ORDER BY data").toArray();
    let ritmo = null;
    if (fotos.length >= 2) {
      const ind = await this.indices(lancs[0]?.data ?? fotos[0].data, this.hojeBr());
      const { fluxos } = fluxosDosLancamentos(lancs, ptaxDe(ind.dolar ?? {}));
      // TIR só no trecho com fotos: o valor da primeira foto conta como dinheiro posto naquele dia.
      const trecho = new Map([[fotos[0].data, fotos[0].valor]]);
      for (const [d, v] of fluxos) if (d > fotos[0].data) trecho.set(d, (trecho.get(d) ?? 0) + v);
      const t = twrAnual(twr(fotos, fluxos)), m = tir(trecho, fotos.at(-1));
      if (t != null && m != null) ritmo = { twr: Math.round(t * 1e4) / 1e2, tir: Math.round(m * 1e4) / 1e2, desde: fotos[0].data };
    }
    return { vendas: [...vendas.values()].map((v) => ({ ...v, recebido: Math.round(v.recebido * 100) / 100 })), ritmo };
  }

  /**
   * "Eu disciplinado": os mesmos aportes, nas mesmas datas, divididos pelos alvos por classe.
   * Ações BR seguem o Ibovespa, buscado com a chave da brapi da própria pessoa (a brapi
   * confirmou por e-mail em 12/12/2026 que o uso com a chave de cada um é permitido).
   * Caixa segue o CDI; EUA e cripto seguem o dólar (o Koiward ainda não tem índice
   * americano nem de cripto). Sem chave da brapi, a parte de ações fica de fora e a
   * resposta diz isso. O Ibovespa do Ipeadata não é usado (origem B3).
   */
  async disciplina(texto) {
    const alvos = {};
    for (const parte of String(texto ?? "").split(",")) {
      const [c, v] = parte.split(":");
      if (!["acoes", "eua", "cripto", "caixa"].includes(c)) continue;
      const n = Number(v);
      if (n >= 0 && n <= 100) alvos[c] = n;
    }
    if (!Object.values(alvos).some((v) => v > 0)) throw erro(400, "alvos por classe: acoes, eua, cripto e caixa, de 0 a 100");
    const lancs = this.listarLancamentos();
    const hoje = this.hojeBr();
    if (!lancs.length) return { pontos: [], valor: null, usadas: [], faltam: [], avisos: [] };
    const ind = await this.indices(lancs[0].data, hoje);
    const recebidos = this.sql.exec("SELECT ativo, data, valor, moeda FROM proventos WHERE data <= ?", hoje).toArray()
      .map((x) => ({ ativo: x.ativo, tipo: "venda", quantidade: 1, preco: x.valor, taxas: 0, data: x.data, moeda: x.moeda }));
    const { fluxos, avisos } = fluxosDosLancamentos([...lancs, ...recebidos], ptaxDe(ind.dolar ?? {}));
    const dolar = Object.keys(ind.dolar ?? {}).length ? precoEmDegraus(ind.dolar) : null;
    const precos = { caixa: Object.keys(ind.cdi ?? {}).length ? indiceDoCdi(ind.cdi) : null, eua: dolar, cripto: dolar, acoes: null };
    let ibov = null;
    try { ibov = await this.ibovespa(lancs[0].data); }
    catch (e) { avisos.push("Ibovespa pela brapi: " + mascarar(e.message)); }
    if (ibov && ibov.desde > lancs[0].data) {
      avisos.push(`O Ibovespa que a sua brapi libera começa em ${ibov.desde.split("-").reverse().join("/")}, depois do seu primeiro lançamento; a parte de ações ficou de fora.`);
      ibov = null;
    }
    if (ibov) precos.acoes = precoEmDegraus(ibov.serie);
    else if (alvos.acoes > 0 && !avisos.some((a) => a.startsWith("Ibovespa"))) avisos.push("Falta o índice de ações: com a sua chave da brapi, a parte de ações segue o Ibovespa.");
    const r = disciplinado(fluxos, alvos, precos, hoje);
    return { ...r, ibovespa: ibov && { desde: ibov.desde, intervalo: ibov.intervalo }, avisos: [...avisos, ...(ind.avisos ?? [])] };
  }

  /** Histórico do Ibovespa pela chave da brapi da pessoa, guardado por 24 horas (poupa a cota dela). */
  async ibovespa(desde) {
    const chave = await this.chave("brapi-cotacao").catch(() => undefined);
    if (!chave) return null;
    const guardado = this.sql.exec("SELECT valor, buscado FROM cache_externo WHERE chave = 'ibovespa'").toArray()[0];
    if (guardado && this.agora() - guardado.buscado < DIA) {
      const g = JSON.parse(guardado.valor);
      if (g.desde <= desde || g.completo) return g;
    }
    const anos = (Date.parse(this.hojeBr()) - Date.parse(desde)) / (365 * DIA);
    const janelas = ["1y", "2y", "5y", "10y", "max"].filter((_, i) => [1, 2, 5, 10, Infinity][i] >= anos);
    // Tenta da janela que cobre tudo para as menores: o plano de cada pessoa limita a janela.
    let ultimoErro = null;
    for (const range of janelas.slice(0, 1).concat(["5y", "1y"].filter((x) => x !== janelas[0]))) {
      const intervalo = range === "1y" ? "1d" : "1mo";
      const r = await this.fetchExterno(`https://brapi.dev/api/quote/%5EBVSP?range=${range}&interval=${intervalo}&token=${encodeURIComponent(chave)}`,
        { headers: { accept: "application/json" }, redirect: "manual" });
      if (r.status === 400 || r.status === 403) { ultimoErro = `o plano não aceita a janela ${range}`; continue; }
      if (!r.ok) throw new Error(`respondeu HTTP ${r.status}`);
      const j = await r.json();
      const h = j?.results?.[0]?.historicalDataPrice;
      if (!Array.isArray(h) || !h.length) throw new Error("sem histórico na resposta");
      const serie = {};
      for (const p of h) {
        const v = Number(p?.adjustedClose ?? p?.close);
        if (Number.isFinite(p?.date) && v > 0) serie[new Date(p.date * 1000).toISOString().slice(0, 10)] = v;
      }
      const datas = Object.keys(serie).sort();
      if (!datas.length) throw new Error("histórico vazio");
      const g = { serie, desde: datas[0], intervalo, completo: range === "max" };
      this.sql.exec("INSERT INTO cache_externo (chave, valor, buscado) VALUES ('ibovespa', ?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, buscado = excluded.buscado",
        JSON.stringify(g), this.agora());
      return g;
    }
    throw new Error(ultimoErro ?? "sem histórico");
  }

  // ---------- gráfico de preço de um ativo ----------
  esquecerPrecos() { this.sql.exec("DELETE FROM cache_externo WHERE chave LIKE 'precos:%'"); }
  /**
   * Fechamentos diários de um ativo, pela chave da própria pessoa: B3 pela brapi, cripto pelo CoinGecko.
   * Guardado por 6 horas por ativo e período (cada busca gasta a cota da pessoa); recusa do plano, por 24 horas.
   * Os preços ficam com a pessoa: não vão para outra conta nem para o Social.
   */
  precosDoAtivo(ativoBruto, periodoBruto, moedaBruta) {
    let ativo = String(ativoBruto ?? "").trim().toUpperCase();
    if (/^[A-Z]{4}\d{1,2}F$/.test(ativo)) ativo = ativo.slice(0, -1); // fracionário: o gráfico é o do lote
    const periodo = String(periodoBruto ?? "3m");
    const moeda = moedaBruta === "USD" ? "USD" : "BRL";
    if (!PERIODOS_PRECO[periodo]) throw erro(400, "período inválido (1m, 3m, 1a ou 5a)");
    if (!/^[A-Z0-9.]{1,12}$/.test(ativo)) throw erro(400, "código de ativo inválido");
    const k = `precos:${ativo}:${periodo}:${moeda}`;
    this.precosEmCurso ??= new Map();
    if (!this.precosEmCurso.has(k)) this.precosEmCurso.set(k, this.buscarPrecos(ativo, periodo, moeda, k).finally(() => this.precosEmCurso.delete(k)));
    return this.precosEmCurso.get(k);
  }

  async buscarPrecos(ativo, periodo, moeda, k) {
    const b3 = /^[A-Z]{4}\d{1,2}$/.test(ativo);
    const idGecko = CATALOGO.get("coingecko-usd")?.ativos?.[ativo + "-USD"];
    const eua = !b3 && !idGecko && mercadoDoAtivo(ativo) === "EUA";
    if (!b3 && !idGecko && !eua) return { ativo, periodo, pontos: [], semFonte: true };
    const fonte = b3 ? "brapi" : eua ? "massive" : "coingecko";
    const chave = await this.chave(b3 ? "brapi-cotacao" : eua ? "massive-eua" : "coingecko-usd").catch(() => undefined);
    if (!chave) return { ativo, periodo, fonte, pontos: [], semChave: true };
    const guardado = this.sql.exec("SELECT valor, buscado FROM cache_externo WHERE chave = ?", k).toArray()[0];
    if (guardado) {
      const g = JSON.parse(guardado.valor);
      if (this.agora() - guardado.buscado < (g.foraDoPlano ? DIA : 6 * 60 * 60 * SEG)) return g;
    }
    const p = PERIODOS_PRECO[periodo];
    // O CoinGecko Demo responde 401 (como chave recusada) a janela acima de 365 dias, e o Massive grátis guarda 2 anos: nem pergunta.
    if ((!b3 && !eua && p.dias > 365) || (eua && p.dias > 730)) return { ativo, periodo, fonte, pontos: [], foraDoPlano: true };
    const hojeIso = this.hojeBr(), deIso = new Date(Date.parse(hojeIso) - p.dias * DIA).toISOString().slice(0, 10);
    const url = b3
      ? `https://brapi.dev/api/quote/${ativo}?range=${p.brapi}&interval=${p.intervalo}&token=${encodeURIComponent(chave)}`
      : eua ? `https://api.massive.com/v2/aggs/ticker/${encodeURIComponent(ativo)}/range/1/day/${deIso}/${hojeIso}?adjusted=false&sort=asc&limit=5000&apiKey=${encodeURIComponent(chave)}`
      : `https://api.coingecko.com/api/v3/coins/${idGecko}/market_chart?vs_currency=${moeda.toLowerCase()}&days=${p.dias}&interval=daily`;
    const nomeFonte = b3 ? "brapi" : eua ? "Massive" : "CoinGecko";
    let r;
    try {
      r = await this.fetchExterno(url, { headers: { accept: "application/json", ...(b3 || eua ? {} : { "x-cg-demo-api-key": chave }) }, redirect: "manual", signal: AbortSignal.timeout(8000) });
    } catch { throw erro(502, `a ${nomeFonte} não respondeu a tempo`); } // a mensagem crua poderia levar a URL com a chave
    let g;
    if (r.status === 401) throw erro(502, `a ${nomeFonte} recusou a sua chave`);
    if (r.status === 400 || r.status === 403 || (!b3 && r.status === 422)) {
      g = { ativo, periodo, fonte, pontos: [], foraDoPlano: true };
    } else if (r.status === 429) throw erro(429, `a ${nomeFonte} pediu um intervalo: o limite do seu plano foi atingido por agora`);
    else if (!r.ok) throw erro(502, `a ${nomeFonte} respondeu HTTP ${r.status}`);
    else {
      const j = await r.json().catch(() => { throw erro(502, `a ${nomeFonte} mandou uma resposta que não entendi`); });
      const porDia = new Map();
      if (b3) {
        for (const x of j?.results?.[0]?.historicalDataPrice ?? []) {
          const v = Number(x?.close);
          if (Number.isFinite(x?.date) && v > 0) porDia.set(new Date((x.date - 3 * 3600) * 1000).toISOString().slice(0, 10), v);
        }
      } else if (eua) {
        // Barra diária do Massive: "t" é o início da barra (meia-noite ou 21h da véspera em Nova York, conforme a época);
        // somar 7 horas cai sempre dentro do dia do pregão, em UTC.
        for (const x of j?.results ?? []) {
          const v = Number(x?.c);
          if (Number.isFinite(x?.t) && v > 0) porDia.set(new Date(x.t + 7 * 3600 * SEG).toISOString().slice(0, 10), v);
        }
      } else {
        for (const x of j?.prices ?? []) {
          const v = Number(x?.[1]);
          if (Number.isFinite(x?.[0]) && v > 0) porDia.set(new Date(x[0] - 3 * 3600 * SEG).toISOString().slice(0, 10), v);
        }
      }
      const pontos = [...porDia].sort((a, b) => a[0].localeCompare(b[0]));
      g = { ativo, periodo, fonte, moeda: b3 ? "BRL" : eua ? "USD" : moeda, pontos, atribuicao: b3 || eua ? null : "Powered by CoinGecko" };
    }
    g.buscado = this.agora();
    this.sql.exec("INSERT INTO cache_externo (chave, valor, buscado) VALUES (?, ?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, buscado = excluded.buscado",
      k, JSON.stringify(g), this.agora());
    return g;
  }

  // ---------- agenda de proventos ----------
  /**
   * Próximos proventos, os já pagos que faltam lançar e o que os últimos 12 meses pagariam,
   * para os ativos da B3 em reais. Só com a chave da brapi da pessoa (os dados ficam com ela);
   * cada ativo é buscado no máximo uma vez por dia.
   */
  /** Agenda de proventos. Pedidos ao mesmo tempo (quadro da agenda e calendário) dividem a mesma busca. */
  agendaProventos() {
    if (!this.agendaEmCurso) this.agendaEmCurso = this.buscarAgendaProventos().finally(() => { this.agendaEmCurso = null; });
    return this.agendaEmCurso;
  }

  async buscarAgendaProventos() {
    const lancamentos = this.listarLancamentos().filter((l) => l.moeda === "BRL");
    const posicoes = Object.fromEntries(this.listarPosicoes().map((p) => [p.ativo, p]));
    // Posições de hoje primeiro; depois as vendidas, mais recentes primeiro (o corte de 40 pega as que importam).
    const ultimaData = {};
    for (const l of lancamentos) ultimaData[l.ativo] = l.data;
    const ativos = Object.keys(ultimaData).filter((a) => /^[A-Z]{4}\d{1,2}F?$/.test(a))
      .sort((a, b) => (posicoes[b] ? 1 : 0) - (posicoes[a] ? 1 : 0) || ultimaData[b].localeCompare(ultimaData[a]));
    if (!ativos.length) return { proximos: [], faltando: [], doze: [], avisos: [] };
    const chave = await this.chave("brapi-cotacao").catch(() => undefined);
    if (!chave) return { proximos: [], faltando: [], doze: [], avisos: [], semChave: true };
    const proventos = this.sql.exec("SELECT ativo, tipo, data FROM proventos").toArray();
    const hoje = this.hojeBr(), avisos = [];
    const proximos = [], faltando = [], doze = [];
    let buscados = 0;
    // Chave recusada ou limite do plano: não insiste por 6 horas (cada tentativa gasta a cota da pessoa).
    const bloqueio = this.sql.exec("SELECT valor, buscado FROM cache_externo WHERE chave = 'div:bloqueio'").toArray()[0];
    let parar = bloqueio && this.agora() - bloqueio.buscado < 6 * 60 * 60 * SEG ? bloqueio.valor : null;
    if (parar) avisos.push(parar);
    for (const ativo of ativos.slice(0, 40)) {
      const guardado = this.sql.exec("SELECT valor, buscado FROM cache_externo WHERE chave = ?", "div:" + ativo).toArray()[0];
      let eventos;
      // Ativo que falhou há menos de 6 horas (404, erro da brapi): não gasta a cota de novo.
      const falhou = this.sql.exec("SELECT buscado FROM cache_externo WHERE chave = ?", "divfalha:" + ativo).toArray()[0];
      const esperar = falhou && this.agora() - falhou.buscado < 6 * 60 * 60 * SEG;
      if (guardado && (this.agora() - guardado.buscado < DIA || parar || esperar)) eventos = JSON.parse(guardado.valor);
      else if (parar || esperar) continue;
      else {
        try {
          const r = await this.fetchExterno(`https://brapi.dev/api/quote/${ativo}?dividends=true&token=${encodeURIComponent(chave)}`,
            { headers: { accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(8000) });
          buscados++;
          const res = r.ok ? (await r.json())?.results?.[0] : null;
          if ([401, 402, 403, 429].includes(r.status) || (r.ok && !res?.dividendsData)) {
            parar = r.status === 429 ? "A brapi pediu para esperar (limite do plano). A agenda volta a buscar daqui a algumas horas."
              : r.ok ? "A brapi respondeu sem os proventos (o plano da sua chave pode não incluir). A agenda tenta de novo daqui a 6 horas."
              : `A brapi recusou a chave ou o plano não inclui proventos (HTTP ${r.status}). A agenda tenta de novo daqui a 6 horas.`;
            this.sql.exec("INSERT INTO cache_externo (chave, valor, buscado) VALUES ('div:bloqueio', ?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, buscado = excluded.buscado", parar, this.agora());
            avisos.push(parar);
            if (!guardado) continue;
            eventos = JSON.parse(guardado.valor);
          } else {
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            eventos = eventosDaBrapi(res);
            this.sql.exec("INSERT INTO cache_externo (chave, valor, buscado) VALUES (?, ?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, buscado = excluded.buscado",
              "div:" + ativo, JSON.stringify(eventos), this.agora());
          }
        } catch (e) {
          this.sql.exec("INSERT INTO cache_externo (chave, valor, buscado) VALUES (?, '', ?) ON CONFLICT(chave) DO UPDATE SET buscado = excluded.buscado", "divfalha:" + ativo, this.agora());
          avisos.push(`${ativo}: a brapi não respondeu (${mascarar(e.message, [chave])}).`);
          if (!guardado) continue;
          eventos = JSON.parse(guardado.valor); // o de ontem serve
        }
      }
      const pos = posicoes[ativo];
      const a = agendaDoAtivo({ ativo, eventos, lancamentos: lancamentos.filter((l) => l.ativo === ativo),
        lancados: proventos.filter((p) => p.ativo === ativo), custo: pos ? pos.quantidade * pos.precoMedio : 0, hoje });
      proximos.push(...a.proximos); faltando.push(...a.faltando);
      if (a.doze) doze.push({ ativo, ...a.doze });
    }
    if (ativos.length > 40) avisos.push("Só os 40 primeiros ativos entram na agenda.");
    proximos.sort((x, y) => (x.pagamento ?? "9999").localeCompare(y.pagamento ?? "9999"));
    faltando.sort((x, y) => x.pagamento.localeCompare(y.pagamento));
    return { proximos, faltando, doze, avisos, buscados, fonte: "brapi (com a sua chave)" };
  }

  // ---------- busca de ativos ----------
  /**
   * Procura ativos pelo nome ou código. Sem chave: só o que o Koiward conhece
   * (catálogo e carteira). Com a chave da brapi da pessoa: ações, FIIs e ETFs da
   * B3 (nome, setor, último fechamento). Com a chave CoinGecko: criptomoedas.
   * Os dados vêm pela chave da própria pessoa e voltam só para ela.
   */
  async buscarAtivos(q) {
    q = String(q ?? "").trim();
    if (q.length < 2 || q.length > 40 || !/^[\p{L}\p{N} .&-]+$/u.test(q)) throw erro(400, "busca de 2 a 40 letras ou números");
    const Q = q.toUpperCase();
    const resultados = [], avisos = [], vistos = new Set();
    const por = (r) => { if (!vistos.has(r.ativo)) { vistos.add(r.ativo); resultados.push(r); } };
    for (const p of this.listarPosicoes()) if (p.ativo.includes(Q)) por({ ativo: p.ativo, nome: "Na sua carteira", mercado: mercadoDoAtivo(p.ativo), fonte: "koiward" });
    for (const f of CATALOGO.values()) for (const a of Object.keys(f.ativos ?? {})) {
      const curto = a.replace(/-USD$/, "");
      if (curto.includes(Q)) por({ ativo: curto, nome: null, mercado: f.mercados[0], fonte: "koiward" });
    }
    const ler = async (url, headers) => {
      const r = await this.fetchExterno(url, { headers: { accept: "application/json", ...headers }, redirect: "manual" });
      if (!r.ok) throw new Error(`respondeu HTTP ${r.status}`);
      return r.json();
    };
    const brapi = await this.chave("brapi-cotacao").catch(() => undefined);
    if (brapi) {
      try {
        const j = await ler(`https://brapi.dev/api/quote/list?search=${encodeURIComponent(q)}&limit=10&token=${encodeURIComponent(brapi)}`);
        for (const x of (j.stocks ?? []).slice(0, 10)) {
          if (!/^[A-Z0-9]{4,12}$/.test(String(x?.stock))) continue;
          por({ ativo: x.stock, nome: String(x.name ?? "").slice(0, 80) || null, mercado: "B3", setor: x.sector ?? null,
            tipo: x.type ?? null, fechamento: Number.isFinite(x.close) ? x.close : null, fonte: "brapi" });
        }
      } catch (e) { avisos.push("brapi: " + mascarar(e.message)); }
    } else avisos.push("Com a sua chave da brapi, a busca acha ações, FIIs e ETFs da B3.");
    const gecko = await this.chave("coingecko-usd").catch(() => undefined);
    if (gecko) {
      try {
        const j = await ler(`https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(q)}`, { "x-cg-demo-api-key": gecko });
        const conhecidas = CATALOGO.get("coingecko-usd")?.ativos ?? {};
        for (const c of (j.coins ?? []).slice(0, 8)) {
          const sym = String(c?.symbol ?? "").toUpperCase();
          if (!/^[A-Z0-9]{1,12}$/.test(sym)) continue;
          por({ ativo: sym, nome: String(c.name ?? "").slice(0, 80) || null, mercado: "Cripto", ranking: c.market_cap_rank ?? null,
            cotavel: Object.hasOwn(conhecidas, sym + "-USD"), fonte: "coingecko" });
        }
      } catch (e) { avisos.push("CoinGecko: " + mascarar(e.message)); }
    } else avisos.push("Com a sua chave do CoinGecko, a busca acha criptomoedas.");
    return { resultados: resultados.slice(0, 25), avisos, atribuicao: gecko ? "Powered by CoinGecko" : null };
  }

  // ---------- metas ----------
  criarMeta(corpo = {}) {
    const nome = String(corpo.nome ?? "").trim().slice(0, 60);
    const alvo = Number(corpo.alvo), aporte = Number(corpo.aporte ?? 0);
    const inicial = corpo.inicial == null || corpo.inicial === "" ? null : Number(corpo.inicial);
    const prazo = String(corpo.prazo ?? "");
    if (!nome) throw erro(400, "dê um nome à meta");
    if (!(alvo > 0) || alvo > 1e12) throw erro(400, "valor da meta inválido");
    if (!(aporte >= 0) || aporte > 1e10) throw erro(400, "aporte inválido");
    if (inicial != null && !(inicial >= 0)) throw erro(400, "valor inicial inválido");
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(prazo)) throw erro(400, "prazo deve ser AAAA-MM");
    const meses = mesesAte(this.hojeBr(), prazo);
    if (meses < 1 || meses > 1200) throw erro(400, "o prazo deve estar entre o mês que vem e 100 anos");
    if (this.sql.exec("SELECT COUNT(*) AS n FROM metas").toArray()[0].n >= 30) throw erro(400, "no máximo 30 metas");
    this.sql.exec("INSERT INTO metas (nome, alvo, prazo, aporte, inicial, criada) VALUES (?, ?, ?, ?, ?, ?)", nome, alvo, prazo, aporte, inicial, this.agora());
    return { ok: true };
  }

  /** Cada meta com a simulação: CDI e IPCA dos últimos 12 meses (do cofre compartilhado). */
  async metas() {
    const lista = this.sql.exec("SELECT id, nome, alvo, prazo, aporte, inicial FROM metas ORDER BY prazo, id").toArray();
    if (!lista.length) return { metas: [], taxas: null };
    const hoje = this.hojeBr();
    const ind = await this.indices(new Date(Date.parse(hoje) - 365 * DIA).toISOString().slice(0, 10), hoje);
    const mesesIpca = Object.keys(ind.ipca ?? {}).sort().slice(-12);
    const cdi = acumulada(ind.cdi ?? {}), ipca = mesesIpca.length === 12 ? acumulada(Object.fromEntries(mesesIpca.map((m) => [m, ind.ipca[m]]))) : null;
    const diasCdi = Object.keys(ind.cdi ?? {}).length;
    const foto = this.sql.exec("SELECT valor FROM historico ORDER BY data DESC LIMIT 1").toArray()[0];
    if (diasCdi < 200) return { metas: lista.map((x) => ({ ...x, simulacao: null })), taxas: null, aviso: "Sem o CDI dos últimos 12 meses agora; a simulação volta quando o índice carregar." };
    return {
      metas: lista.map((x) => {
        const atual = x.inicial ?? foto?.valor ?? 0;
        return { ...x, atual, meses: mesesAte(hoje, x.prazo),
          simulacao: simular({ atual, aporte: x.aporte, alvo: x.alvo, meses: mesesAte(hoje, x.prazo), taxaAnual: cdi, inflacaoAnual: ipca ?? 0 }) };
      }),
      taxas: { cdi12m: Math.round(cdi * 1e4) / 1e2, ipca12m: ipca == null ? null : Math.round(ipca * 1e4) / 1e2, diasCdi },
      fonte: ind.fonte ?? null,
    };
  }

  // ---------- renda fixa ----------
  criarRendaFixa(corpo = {}) {
    const tipo = String(corpo.tipo ?? "");
    if (!Object.hasOwn(TIPOS_RF, tipo)) throw erro(400, "tipo de renda fixa desconhecido");
    const indexador = String(corpo.indexador ?? indexadorPadrao(tipo));
    if (!INDEXADORES.includes(indexador)) throw erro(400, "indexador deve ser cdi, ipca, pre ou poupanca");
    const nome = String(corpo.nome ?? "").trim().slice(0, 60) || TIPOS_RF[tipo];
    const emissor = String(corpo.emissor ?? "").trim().slice(0, 60) || null;
    const taxa = indexador === "poupanca" ? 0 : Number(corpo.taxa);
    const aplicado = Number(corpo.aplicado);
    const data = String(corpo.data ?? ""), vencimento = corpo.vencimento ? String(corpo.vencimento) : null;
    if (!Number.isFinite(taxa) || (indexador === "cdi" ? !(taxa > 0 && taxa <= 300) : !(taxa > -10 && taxa <= 100))) throw erro(400, "taxa inválida");
    if (!(aplicado > 0) || aplicado > 1e10) throw erro(400, "valor aplicado inválido");
    const dataReal = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d; // barra 31/02
    if (!dataReal(data) || data > this.hojeBr() || data < "2015-01-01") throw erro(400, "data da aplicação inválida (desde 2015, até hoje)");
    if (vencimento && (!dataReal(vencimento) || vencimento <= data)) throw erro(400, "vencimento deve ser depois da aplicação");
    const isento = corpo.isento == null ? isentoPadrao(tipo) : corpo.isento === true;
    const carteira = this.carteiraValida(corpo.carteira);
    if (this.sql.exec("SELECT COUNT(*) AS n FROM renda_fixa").toArray()[0].n >= 300) throw erro(400, "no máximo 300 títulos");
    this.sql.exec("INSERT INTO renda_fixa (nome, tipo, emissor, indexador, taxa, aplicado, data, vencimento, isento, carteira, criada) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      nome, tipo, emissor, indexador, taxa, aplicado, data, vencimento, isento ? 1 : 0, carteira, this.agora());
    return { ok: true };
  }

  // ---------- patrimônio fora da bolsa (ver motor/bens.js) ----------
  listarBens() {
    const bens = this.sql.exec("SELECT id, nome, tipo, valor, data FROM bens ORDER BY tipo = 'divida', valor DESC, id").toArray();
    return { bens, totais: resumoBens(bens, this.hojeBr()) };
  }
  salvarBem(id, corpo = {}) {
    let b;
    try { b = validarBem(corpo, this.hojeBr()); } catch (e) { throw erro(400, e.message); }
    if (id == null) {
      if (this.sql.exec("SELECT COUNT(*) AS n FROM bens").toArray()[0].n >= 200) throw erro(400, "no máximo 200 bens");
      this.sql.exec("INSERT INTO bens (nome, tipo, valor, data, criado) VALUES (?, ?, ?, ?, ?)", b.nome, b.tipo, b.valor, b.data, this.agora());
    } else {
      if (!this.sql.exec("SELECT COUNT(*) AS n FROM bens WHERE id = ?", id).toArray()[0].n) throw erro(404, "bem não encontrado");
      this.sql.exec("UPDATE bens SET nome = ?, tipo = ?, valor = ?, data = ? WHERE id = ?", b.nome, b.tipo, b.valor, b.data, id);
    }
    return { ok: true, ...this.listarBens() };
  }

  /** Títulos na curva (CDI e IPCA do cofre compartilhado), o total e a cobertura do FGC por instituição. */
  async rendaFixa() {
    const lista = this.sql.exec("SELECT id, nome, tipo, emissor, indexador, taxa, aplicado, data, vencimento, isento, carteira FROM renda_fixa ORDER BY data, id").toArray()
      .map((t) => ({ ...t, isento: !!t.isento }));
    if (!lista.length) return { titulos: [], totais: null, fgc: null, avisos: [] };
    const hoje = this.hojeBr();
    // IPCA desde 4 meses antes: o mês da aplicação pode ainda não ter sido divulgado.
    const ind = await this.indices(new Date(Date.parse(lista[0].data) - 120 * DIA).toISOString().slice(0, 10), hoje);
    const titulos = lista.map((t) => avaliarRF(t, ind, hoje));
    const soma = (k) => Math.round(titulos.filter((t) => !t.venceu).reduce((s, t) => s + t[k], 0) * 100) / 100;
    const avisos = [...new Set(titulos.flatMap((t) => t.avisos))];
    for (const a of ind.avisos ?? []) avisos.push("Índice indisponível agora (" + mascarar(a) + ")");
    return {
      titulos,
      totais: { aplicado: soma("aplicado"), bruto: soma("bruto"), liquido: soma("liquido"), ir: soma("ir"), vencidos: titulos.filter((t) => t.venceu).length },
      fgc: fgc(titulos),
      avisos,
      fonte: ind.fonte ?? null,
    };
  }

  // ---------- carteiras simuladas ----------
  // Compras de mentira para acompanhar uma ideia sem pôr dinheiro. Ficam em tabelas próprias,
  // longe dos lançamentos: não entram em posições, imposto, metas, histórico, social nem guardião.
  listarSimuladas() {
    const itens = this.sql.exec("SELECT id, simulada, ativo, quantidade, preco, moeda, data FROM sim_itens ORDER BY data, id").toArray();
    return this.sql.exec("SELECT id, nome, criada FROM simuladas ORDER BY criada, id").toArray()
      .map((c) => ({ ...c, itens: itens.filter((i) => i.simulada === c.id).map(({ simulada, ...i }) => i) }));
  }
  simuladaValida(id) {
    if (!this.sql.exec("SELECT id FROM simuladas WHERE id = ?", id).toArray().length) throw erro(404, "carteira simulada não existe");
    return id;
  }
  /** Cria uma carteira simulada; com itens (até 100), é o Desfazer de quem apagou uma. */
  criarSimulada(corpo = {}) {
    const nome = nomeSimulada(corpo.nome);
    if (this.sql.exec("SELECT COUNT(*) AS n FROM simuladas").one().n >= MAX_SIMULADAS) throw erro(400, `no máximo ${MAX_SIMULADAS} carteiras simuladas`);
    const itens = corpo.itens == null ? [] : corpo.itens;
    if (!Array.isArray(itens) || itens.length > MAX_ITENS_SIMULADA) throw erro(400, `até ${MAX_ITENS_SIMULADA} compras por carteira simulada`);
    const limpos = itens.map((i) => itemSimulado(i, this.hojeBr()));
    this.sql.exec("INSERT INTO simuladas (nome, criada) VALUES (?, ?)", nome, this.agora());
    const id = this.sql.exec("SELECT last_insert_rowid() AS id").one().id;
    for (const i of limpos) this.sql.exec("INSERT INTO sim_itens (simulada, ativo, quantidade, preco, moeda, data, criada) VALUES (?, ?, ?, ?, ?, ?, ?)", id, i.ativo, i.quantidade, i.preco, i.moeda, i.data, this.agora());
    return { id };
  }
  renomearSimulada(id, corpo = {}) {
    this.simuladaValida(id);
    this.sql.exec("UPDATE simuladas SET nome = ? WHERE id = ?", nomeSimulada(corpo.nome), id);
    return { ok: true };
  }
  apagarSimulada(id) {
    this.simuladaValida(id);
    this.sql.exec("DELETE FROM sim_itens WHERE simulada = ?", id);
    this.sql.exec("DELETE FROM simuladas WHERE id = ?", id);
    return { ok: true };
  }
  simularCompra(id, corpo = {}) {
    this.simuladaValida(id);
    if (this.sql.exec("SELECT COUNT(*) AS n FROM sim_itens WHERE simulada = ?", id).one().n >= MAX_ITENS_SIMULADA) throw erro(400, `até ${MAX_ITENS_SIMULADA} compras por carteira simulada`);
    const i = itemSimulado(corpo, this.hojeBr());
    this.sql.exec("INSERT INTO sim_itens (simulada, ativo, quantidade, preco, moeda, data, criada) VALUES (?, ?, ?, ?, ?, ?, ?)", id, i.ativo, i.quantidade, i.preco, i.moeda, i.data, this.agora());
    return { id: this.sql.exec("SELECT last_insert_rowid() AS id").one().id };
  }
  tirarItemSimulado(id, item) {
    this.simuladaValida(id);
    this.sql.exec("DELETE FROM sim_itens WHERE id = ? AND simulada = ?", item, id);
    return { ok: true };
  }

  // ---------- carteiras ----------
  listarCarteiras() {
    const cont = (t) => Object.fromEntries(this.sql.exec(`SELECT carteira, COUNT(*) AS n FROM ${t} GROUP BY carteira`).toArray().map((l) => [l.carteira, l.n]));
    const lanc = cont("lancamentos"), prov = cont("proventos");
    const lista = [{ id: "principal", nome: "Principal", instituicao: null }, ...this.sql.exec("SELECT id, nome, instituicao FROM carteiras ORDER BY criada").toArray()];
    return lista.map((c) => ({ ...c, lancamentos: lanc[c.id] ?? 0, proventos: prov[c.id] ?? 0 }));
  }

  carteiraValida(id) {
    id = String(id ?? "principal");
    if (id === "principal") return id;
    if (!/^[a-z0-9-]{1,40}$/.test(id) || !this.sql.exec("SELECT id FROM carteiras WHERE id = ?", id).toArray().length) throw erro(400, "carteira não existe");
    return id;
  }

  criarCarteira(corpo = {}) {
    const nome = String(corpo.nome ?? "").trim().slice(0, 60);
    if (!nome) throw erro(400, "dê um nome à carteira");
    const instituicao = corpo.instituicao ? String(corpo.instituicao).trim().slice(0, 80) : null;
    if (this.sql.exec("SELECT COUNT(*) AS n FROM carteiras").toArray()[0].n >= 50) throw erro(400, "no máximo 50 carteiras");
    const base = nome.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 30) || "carteira";
    let id = base === "principal" ? "principal-2" : base;
    for (let i = 2; this.sql.exec("SELECT id FROM carteiras WHERE id = ?", id).toArray().length; i++) id = `${base}-${i}`;
    this.sql.exec("INSERT INTO carteiras (id, nome, instituicao, criada) VALUES (?, ?, ?, ?)", id, nome, instituicao, this.agora());
    return { ok: true, id, nome, instituicao };
  }

  /** A carteira de uma corretora ou banco do extrato; cria na primeira vez. */
  carteiraDaInstituicao(inst) {
    const achada = this.sql.exec("SELECT id FROM carteiras WHERE instituicao = ?", inst).toArray()[0];
    return achada ? achada.id : this.criarCarteira({ nome: inst, instituicao: inst }).id;
  }

  renomearCarteira(id, corpo = {}) {
    if (id === "principal") throw erro(400, "a Principal não muda de nome");
    this.carteiraValida(id);
    const nome = String(corpo.nome ?? "").trim().slice(0, 60);
    if (!nome) throw erro(400, "dê um nome à carteira");
    this.sql.exec("UPDATE carteiras SET nome = ? WHERE id = ?", nome, id);
    return { ok: true };
  }

  /** Apagar só carteira vazia: os lançamentos dela teriam de ir para outra antes. */
  apagarCarteira(id) {
    if (id === "principal") throw erro(400, "a Principal não pode ser apagada");
    this.carteiraValida(id);
    const c = this.listarCarteiras().find((x) => x.id === id);
    if (c.lancamentos || c.proventos) throw erro(409, "a carteira tem lançamentos ou proventos; mova-os antes de apagar");
    if (this.sql.exec("SELECT COUNT(*) AS n FROM renda_fixa WHERE carteira = ?", id).toArray()[0].n) throw erro(409, "a carteira tem títulos de renda fixa; apague-os antes");
    this.sql.exec("DELETE FROM carteiras WHERE id = ?", id);
    return { ok: true };
  }

  /** Posições de todas as carteiras juntas ou de uma só (refeitas dos lançamentos dela). */
  posicoesDa(carteira) {
    if (!carteira || carteira === "todas") return { posicoes: this.listarPosicoes() };
    carteira = this.carteiraValida(carteira);
    const porAtivo = new Map();
    for (const l of this.listarLancamentos()) if (l.carteira === carteira) { if (!porAtivo.has(l.ativo)) porAtivo.set(l.ativo, []); porAtivo.get(l.ativo).push(l); }
    const posicoes = [], avisos = [];
    for (const [ativo, ls] of porAtivo) {
      try {
        const p = this.refazerPosicao(ls);
        if (p.quantidade > 0) posicoes.push({ ativo, quantidade: p.quantidade, precoMedio: p.precoMedio, moeda: p.moeda });
      } catch {
        avisos.push(`${ativo}: nesta carteira há venda maior que as compras (a compra deve estar em outra carteira)`);
      }
    }
    posicoes.sort((a, b) => (a.ativo < b.ativo ? -1 : 1));
    return { posicoes, avisos };
  }

  /**
   * Posições + custo em reais das posições em dólar, pelo dólar (PTAX) de cada compra,
   * pelo mesmo cálculo de Bens e Direitos. Sem o dólar de alguma data, o ativo fica de
   * fora de custoReais e o app usa o dólar de hoje (e diz isso).
   */
  async posicoesComCusto(carteira) {
    const r = this.posicoesDa(carteira);
    const emDolar = new Map(r.posicoes.filter((x) => x.moeda !== "BRL").map((x) => [x.ativo, x.quantidade]));
    if (!emDolar.size) return { ...r, custoReais: {} };
    const todas = !carteira || carteira === "todas";
    const cid = todas ? null : this.carteiraValida(carteira);
    const porAtivo = new Map();
    for (const l of this.listarLancamentos()) {
      if (!emDolar.has(l.ativo) || (cid && l.carteira !== cid)) continue;
      (porAtivo.get(l.ativo) ?? porAtivo.set(l.ativo, []).get(l.ativo)).push(l);
    }
    // O dólar das datas passadas não muda: guarda a busca por 6 horas neste objeto, para
    // não pedir ao objeto compartilhado a cada abertura do app.
    const lancs = [...porAtivo.values()].flat(), datas = lancs.filter((l) => l.moeda !== "BRL").map((l) => l.data).sort();
    const chave = datas.length ? `${datas[0]}|${datas.at(-1)}` : "";
    const agora = Date.now();
    if (!this.ptaxGuardado || this.ptaxGuardado.chave !== chave || agora - this.ptaxGuardado.em > 6 * 3600e3) {
      this.ptaxGuardado = { chave, em: agora, fn: await this.ptaxDas(lancs) };
    }
    return { ...r, custoReais: custoEmReais(porAtivo, emDolar, this.ptaxGuardado.fn) };
  }

  listarPosicoes() {
    return this.sql.exec("SELECT ativo, quantidade, preco_medio AS precoMedio, moeda FROM posicoes WHERE quantidade > 0 ORDER BY ativo").toArray();
  }

  /** Lança uma operação já feita e recalcula a posição (preço médio ponderado). */
  lancar({ ativo, tipo, quantidade, preco, data, taxas = 0, moeda = "BRL", carteira = "principal", razao } = {}, origem) {
    ativo = String(ativo ?? "").toUpperCase();
    carteira = this.carteiraValida(carteira);
    if (!ATIVO.test(ativo)) throw erro(400, "código de ativo inválido");
    if (!["compra", "venda"].includes(tipo)) throw erro(400, "tipo deve ser compra ou venda");
    if (!(quantidade > 0) || !(preco > 0) || !(taxas >= 0)) throw erro(400, "quantidade, preço e taxas inválidos");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(data))) throw erro(400, "data deve ser AAAA-MM-DD");
    const atual = this.sql.exec("SELECT * FROM posicoes WHERE ativo = ?", ativo).toArray()[0] ?? { quantidade: 0, preco_medio: 0, moeda };
    if (atual.quantidade > 0 && atual.moeda !== moeda) throw erro(400, "moeda diferente da posição");
    let q = atual.quantidade, pm = atual.preco_medio;
    if (tipo === "compra") { pm = (q * pm + quantidade * preco + taxas) / (q + quantidade); q += quantidade; }
    else { if (quantidade > q) throw erro(400, "venda maior que a posição"); q -= quantidade; } // venda não muda o preço médio
    this.sql.exec("INSERT INTO lancamentos (ativo, tipo, quantidade, preco, data, taxas, moeda, origem, carteira) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)", ativo, tipo, quantidade, preco, data, taxas, moeda, origem, carteira);
    // O id volta para o app poder oferecer "Desfazer" (apaga este lançamento e refaz a posição).
    const id = this.sql.exec("SELECT last_insert_rowid() AS id").toArray()[0]?.id;
    // O "Por quê?" da folha de lançar vira uma nota do ativo, que volta na revisão de 90 dias e no freio da venda.
    const texto = limparRazao(razao);
    if (texto && this.cabeNota()) this.sql.exec("INSERT INTO notas (ativo, texto, data, origem, criado_em, tipo, lancamento) VALUES (?, ?, ?, ?, ?, ?, ?)", ativo, texto, data, origem, this.agora(), tipo, id);
    this.sql.exec("INSERT INTO posicoes (ativo, quantidade, preco_medio, moeda) VALUES (?, ?, ?, ?) ON CONFLICT(ativo) DO UPDATE SET quantidade = excluded.quantidade, preco_medio = excluded.preco_medio, moeda = excluded.moeda", ativo, q, pm, moeda);
    return { ok: true, id, ativo, quantidade: q, precoMedio: pm };
  }

  listarLancamentos(ativo) {
    if (ativo) {
      ativo = String(ativo).toUpperCase();
      if (!ATIVO.test(ativo)) throw erro(400, "código de ativo inválido");
      return this.sql.exec("SELECT id, ativo, tipo, quantidade, preco, data, taxas, moeda, origem, carteira FROM lancamentos WHERE ativo = ? ORDER BY data, id", ativo).toArray();
    }
    return this.sql.exec("SELECT id, ativo, tipo, quantidade, preco, data, taxas, moeda, origem, carteira FROM lancamentos ORDER BY data, id").toArray();
  }

  /**
   * Refaz a posição de um ativo a partir de todos os lançamentos, em ordem de data.
   * Recusa (sem mudar nada) se, em algum momento, uma venda passar do que havia.
   */
  /**
   * Desdobramento (de 1 para 2: cada ação vira duas) ou grupamento (de 10 para 1). Os lançamentos do ativo
   * antes da data passam a contar na quantidade nova: quantidade × para/de e preço × de/para. O custo total
   * de cada lançamento não muda, então o preço médio e o imposto continuam certos. Para desfazer, o mesmo com
   * de e para trocados.
   */
desdobrar(corpo = {}) {
    const ativo = String(corpo.ativo ?? "").trim().toUpperCase();
    if (!ATIVO.test(ativo)) throw erro(400, "ativo inválido");
    const de = Number(corpo.de), para = Number(corpo.para);
    if (!Number.isInteger(de) || !Number.isInteger(para) || de < 1 || para < 1 || de > 1000 || para > 1000) throw erro(400, "a proporção vai de 1 a 1.000, em números inteiros");
    if (de === para) throw erro(400, "de e para iguais não mudam nada");
    const data = String(corpo.data ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) throw erro(400, "data deve ser AAAA-MM-DD");
    if (data > this.hojeBr()) throw erro(400, "a data ex ainda não chegou");
    const todos = this.listarLancamentos(ativo);
    const antes = todos.filter((l) => l.data < data);
    if (!antes.length) throw erro(400, `nenhum lançamento de ${ativo} antes de ${data.split("-").reverse().join("/")}`);
    // Sem arredondar linha a linha: a soma das partes tem que fechar com as vendas.
    const novos = todos.map((l) => (l.data < data ? { ...l, quantidade: (l.quantidade * para) / de, preco: (l.preco * de) / para } : l));
    const pos = this.refazerPosicao(novos); // confere antes de gravar
    for (const l of novos) if (l.data < data) this.sql.exec("UPDATE lancamentos SET quantidade = ?, preco = ? WHERE id = ?", l.quantidade, l.preco, l.id);
    // Guarda os valores de antes, linha a linha, para desfazer exato e para ajustar extratos importados depois.
    const originais = JSON.stringify(antes.map((l) => [l.id, l.quantidade, l.preco]));
    this.sql.exec("INSERT INTO desdobramentos (ativo, de, para, data, originais, criado) VALUES (?, ?, ?, ?, ?, ?)", ativo, de, para, data, originais, this.agora());
    const id = this.sql.exec("SELECT last_insert_rowid() AS id").one().id;
    this.gravarPosicao(ativo, pos);
    return { ok: true, id, ativo, ajustados: antes.length, quantidade: pos.quantidade, precoMedio: pos.precoMedio };
  }

  /**
   * Depois de um desdobramento, ajusta os alertas de preço que a pessoa escolheu: limite × de/para
   * (cada 1 que virou 2: o preço cai pela metade, e o alerta também). A zona de compra do ativo
   * acompanha o alerta dela. Para desfazer, o mesmo com de e para trocados.
   */
  async ajustarAlertas(corpo = {}) {
    const ativo = String(corpo.ativo ?? "").trim().toUpperCase();
    if (!ATIVO.test(ativo)) throw erro(400, "ativo inválido");
    const idx = this.motor().alertas.indice.porId;
    const doAtivo = (a) => a && (a.ativo === ativo || a.ativo === ativo + "-USD") && (a.lado === "abaixo" || a.lado === "acima");
    const arred = (v) => Math.round(v * 1e8) / 1e8;
    const z = this.sql.exec("SELECT de, ate, alerta FROM zonas WHERE ativo = ?", ativo).toArray()[0];
    let novos, zonaNova = null;
    if (Array.isArray(corpo.restaurar)) {
      // Desfazer: volta aos valores exatos de antes (recalcular com a proporção trocada perde centavos em 1:3).
      novos = corpo.restaurar.slice(0, 200).map((x) => ({ a: idx.get(String(x && x.id)), limite: Number(x && x.limite) }));
      if (corpo.zona && z) zonaNova = { de: corpo.zona.de == null ? null : Number(corpo.zona.de), ate: Number(corpo.zona.ate) };
    } else {
      const de = Number(corpo.de), para = Number(corpo.para);
      if (!Number.isInteger(de) || !Number.isInteger(para) || de < 1 || para < 1 || de > 1000 || para > 1000 || de === para) throw erro(400, "a proporção vai de 1 a 1.000, em números inteiros");
      const ids = Array.isArray(corpo.ids) ? [...new Set(corpo.ids.map(String))].slice(0, 200) : [];
      if (!ids.length) throw erro(400, "ids: os alertas a ajustar");
      novos = ids.map((id) => { const a = idx.get(id); return { a, limite: a ? arred((a.limite * de) / para) : NaN }; });
      if (z && ids.includes(String(z.alerta))) zonaNova = { de: z.de == null ? null : arred((z.de * de) / para), ate: arred((z.ate * de) / para) };
    }
    // Confere tudo antes de gravar o primeiro.
    if (!novos.length || !novos.every((x) => doAtivo(x.a) && x.limite > 0 && x.limite < 1e12)) throw erro(400, "algum alerta não existe, não é de preço de " + ativo + " ou ficaria sem valor");
    if (zonaNova && !(zonaNova.ate > 0 && (zonaNova.de == null || (zonaNova.de > 0 && zonaNova.de <= zonaNova.ate)))) throw erro(400, "a zona de compra ficaria inválida");
    const feitos = novos.map(({ a, limite }) => ({ id: a.id, antes: a.limite, depois: limite }));
    for (const { a, limite } of novos) this.motor().alertas.salvar({ ...a, limite });
    const zonaAntes = zonaNova ? { de: z.de, ate: z.ate } : null;
    if (zonaNova) this.sql.exec("UPDATE zonas SET de = ?, ate = ? WHERE ativo = ?", zonaNova.de, zonaNova.ate, ativo);
    await this.agendar(); // o alerta pode ter ficado mais perto do preço
    return { ok: true, ajustados: feitos, zonaAntes };
  }

  /** Desfaz um desdobramento: as linhas voltam aos valores guardados (as que ainda existem). */
  desfazerDesdobramento(id) {
    const d = this.sql.exec("SELECT * FROM desdobramentos WHERE id = ?", id).toArray()[0];
    if (!d) throw erro(404, "desdobramento não encontrado");
    const volta = new Map(JSON.parse(d.originais).map(([i, q, p]) => [i, [q, p]]));
    const novos = this.listarLancamentos(d.ativo).map((l) => (volta.has(l.id) ? { ...l, quantidade: volta.get(l.id)[0], preco: volta.get(l.id)[1] } : l));
    const pos = this.refazerPosicao(novos);
    for (const l of novos) if (volta.has(l.id)) this.sql.exec("UPDATE lancamentos SET quantidade = ?, preco = ? WHERE id = ?", l.quantidade, l.preco, l.id);
    this.sql.exec("DELETE FROM desdobramentos WHERE id = ?", id);
    this.gravarPosicao(d.ativo, pos);
    return { ok: true, ativo: d.ativo, quantidade: pos.quantidade };
  }

  /** Zona de compra: guardada na conta, com o alerta do topo da faixa. Trocar a faixa troca o alerta. */
  async guardarZona(ativo, corpo = {}) {
    ativo = String(ativo).toUpperCase();
    if (!ATIVO.test(ativo)) throw erro(400, "ativo inválido");
    const ate = Number(corpo.ate), de = corpo.de == null || corpo.de === "" ? null : Number(corpo.de);
    if (!(ate > 0) || ate > 1e10) throw erro(400, "o fim da faixa precisa ser um preço");
    if (de != null && (!(de > 0) || de > ate)) throw erro(400, "o começo da faixa precisa ser menor que o fim");
    const velha = this.sql.exec("SELECT alerta FROM zonas WHERE ativo = ?", ativo).toArray()[0];
    if (velha && velha.alerta) this.motor().alertas.apagar(velha.alerta);
    const codigo = String(corpo.codigoAlerta ?? ativo).toUpperCase();
    if (!ATIVO.test(codigo)) throw erro(400, "código do alerta inválido");
    const { id } = await this.criarAlerta({ ativo: codigo, lado: "abaixo", limite: ate });
    this.sql.exec("INSERT INTO zonas (ativo, de, ate, alerta, criada) VALUES (?, ?, ?, ?, ?) ON CONFLICT(ativo) DO UPDATE SET de = excluded.de, ate = excluded.ate, alerta = excluded.alerta, criada = excluded.criada",
      ativo, de, ate, id, this.agora());
    return { ok: true, ativo, de, ate, alerta: id };
  }

  /** Peso alvo da pessoa: por classe (somando 100%) e, se quiser, por ativo com faixa de tolerância. Fica na conta. */
  lerAlvos() {
    const linhas = this.sql.exec("SELECT tipo, chave, alvo, tol FROM alvos").toArray();
    const classes = {}, ativos = {};
    for (const l of linhas) {
      if (l.tipo === "classe") classes[l.chave] = l.alvo;
      else ativos[l.chave] = { alvo: l.alvo, tol: l.tol ?? 0 };
    }
    return { classes: Object.keys(classes).length ? classes : null, ativos };
  }

  guardarAlvos(corpo = {}) {
    const CLASSES = ["Ações BR", "FIIs", "EUA", "Cripto", "Caixa"];
    const classes = corpo.classes == null ? null : corpo.classes;
    const linhas = [];
    if (classes != null) {
      if (typeof classes !== "object" || Array.isArray(classes)) throw erro(400, "classes: um objeto com o % de cada classe");
      let soma = 0;
      for (const [k, v] of Object.entries(classes)) {
        if (!CLASSES.includes(k)) throw erro(400, `classe desconhecida: ${String(k).slice(0, 20)}`);
        const n = Number(v);
        if (!(n >= 0 && n <= 100)) throw erro(400, `o alvo de ${k} vai de 0 a 100`);
        soma += n; linhas.push(["classe", k, n, null]);
      }
      if (Math.abs(soma - 100) > 0.01) throw erro(400, "os alvos por classe precisam somar 100%");
    }
    const ativos = corpo.ativos ?? {};
    if (typeof ativos !== "object" || Array.isArray(ativos)) throw erro(400, "ativos: um objeto por código");
    const lista = Object.entries(ativos);
    if (lista.length > 200) throw erro(400, "no máximo 200 ativos com alvo");
    let somaAtivos = 0;
    const vistos = new Set();
    for (const [k, v] of lista) {
      const t = String(k).toUpperCase();
      if (!ATIVO.test(t)) throw erro(400, "código de ativo inválido");
      if (vistos.has(t)) throw erro(400, `${t} aparece duas vezes`);
      vistos.add(t);
      const alvo = Number(v && v.alvo), tol = Number((v && v.tol) ?? 0);
      if (!(alvo > 0 && alvo <= 100)) throw erro(400, `o alvo de ${t} vai de 0 a 100`);
      if (!(tol >= 0 && tol <= 50)) throw erro(400, `a tolerância de ${t} vai de 0 a 50 pontos`);
      somaAtivos += alvo; linhas.push(["ativo", t, alvo, tol]);
    }
    if (somaAtivos > 100.01) throw erro(400, "os alvos por ativo passam de 100% somados");
    this.sql.exec("DELETE FROM alvos");
    for (const l of linhas) this.sql.exec("INSERT INTO alvos (tipo, chave, alvo, tol) VALUES (?, ?, ?, ?)", ...l);
    return { ok: true, ...this.lerAlvos() };
  }

  apagarZona(ativo) {
    ativo = String(ativo).toUpperCase();
    const z = this.sql.exec("SELECT alerta FROM zonas WHERE ativo = ?", ativo).toArray()[0];
    if (z && z.alerta) this.motor().alertas.apagar(z.alerta);
    this.sql.exec("DELETE FROM zonas WHERE ativo = ?", ativo);
    return { ok: true };
  }

    refazerPosicao(lancamentos) {
    let q = 0, pm = 0, moeda = null;
    for (const l of lancamentos) {
      if (moeda && l.moeda !== moeda) throw erro(409, "lançamentos deste ativo em moedas diferentes");
      moeda = l.moeda;
      if (l.tipo === "compra") { pm = (q * pm + l.quantidade * l.preco + (l.taxas ?? 0)) / (q + l.quantidade); q += l.quantidade; }
      else {
        if (l.quantidade > q + 1e-12) throw erro(409, `a venda de ${l.data} passaria a ser maior que a posição`);
        q -= l.quantidade;
        if (q < 1e-12) { q = 0; pm = 0; } // zerou: a próxima compra começa um preço médio novo
      }
    }
    return { quantidade: q, precoMedio: pm, moeda };
  }

  gravarPosicao(ativo, { quantidade, precoMedio, moeda }) {
    if (!moeda) { this.sql.exec("DELETE FROM posicoes WHERE ativo = ?", ativo); return; }
    this.sql.exec("INSERT INTO posicoes (ativo, quantidade, preco_medio, moeda) VALUES (?, ?, ?, ?) ON CONFLICT(ativo) DO UPDATE SET quantidade = excluded.quantidade, preco_medio = excluded.preco_medio, moeda = excluded.moeda",
      ativo, quantidade, precoMedio, moeda);
  }

  lancamento(id) {
    const l = this.sql.exec("SELECT * FROM lancamentos WHERE id = ?", id).toArray()[0];
    if (!l) throw erro(404, "lançamento não existe");
    return l;
  }

  // --- imposto de renda (estimativa, src/motor/ir.js) --------------------------------------

  salvarClasse({ ativo, classe } = {}) {
    ativo = String(ativo ?? "").toUpperCase();
    if (!ATIVO.test(ativo)) throw erro(400, "código de ativo inválido");
    if (!CLASSES.includes(classe)) throw erro(400, `classe deve ser ${CLASSES.join(", ")}`);
    this.sql.exec("INSERT INTO classes_ativo (ativo, classe) VALUES (?, ?) ON CONFLICT(ativo) DO UPDATE SET classe = excluded.classe", ativo, classe);
    return { ok: true };
  }

  /**
   * Proventos (dividendos, JCP, rendimentos de FII, juros): um ou vários de uma vez.
   * O valor é o que caiu na conta (o JCP já vem com o imposto retido). Repetido
   * (mesmo ativo, tipo, data e valor) não entra de novo.
   */
  lancarProventos(lista, origem, carteira = "principal") {
    carteira = this.carteiraValida(carteira);
    if (!Array.isArray(lista) || !lista.length) throw erro(400, "nenhum provento");
    if (lista.length > 5000) throw erro(400, "no máximo 5.000 proventos por vez");
    if (!/^[a-z0-9:-]{1,40}$/.test(String(origem))) throw erro(400, "origem inválida");
    const novos = lista.map((x, i) => {
      const ativo = String(x?.ativo ?? "").toUpperCase();
      const valor = Number(x?.valor), quantidade = x?.quantidade == null ? null : Number(x.quantidade);
      const moeda = String(x?.moeda ?? "BRL");
      if (!ATIVO.test(ativo)) throw erro(400, `item ${i + 1}: código de ativo inválido`);
      if (!TIPOS_PROVENTO.includes(x?.tipo)) throw erro(400, `item ${i + 1}: tipo deve ser ${TIPOS_PROVENTO.join(", ")}`);
      if (!(valor > 0) || valor > 1e10) throw erro(400, `item ${i + 1}: valor inválido`);
      if (quantidade != null && !(quantidade > 0)) throw erro(400, `item ${i + 1}: quantidade inválida`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(x?.data))) throw erro(400, `item ${i + 1}: data deve ser AAAA-MM-DD`);
      if (!/^[A-Z]{3}$/.test(moeda)) throw erro(400, `item ${i + 1}: moeda inválida`);
      // Um item pode trazer a própria carteira (um provento dividido entre as carteiras que tinham o ativo).
      const suaCarteira = x?.carteira == null ? null : this.carteiraValida(x.carteira);
      return { ativo, tipo: x.tipo, data: String(x.data), valor: Math.round(valor * 100) / 100, quantidade, moeda, carteira: suaCarteira };
    });
    // Repetido: o mesmo provento em qualquer carteira; para um item com carteira própria, só na mesma carteira
    // (duas carteiras com a mesma quantidade recebem partes iguais, e as duas valem).
    const chave = (x) => [x.ativo, x.tipo, x.data, x.valor.toFixed(2)].join("|");
    const chaveNaCarteira = (x, c) => chave(x) + "|" + c;
    const linhas = this.sql.exec("SELECT ativo, tipo, data, valor, carteira FROM proventos").toArray();
    const existentes = new Set(linhas.map(chave));
    const existentesNaCarteira = new Set(linhas.map((x) => chaveNaCarteira(x, x.carteira)));
    let entraram = 0, repetidos = 0;
    const ids = []; // para o app poder desfazer exatamente o que entrou
    for (const x of novos) {
      const c = x.carteira || carteira;
      if (x.carteira ? existentesNaCarteira.has(chaveNaCarteira(x, c)) : existentes.has(chave(x))) { repetidos++; continue; }
      existentes.add(chave(x)); existentesNaCarteira.add(chaveNaCarteira(x, c));
      this.sql.exec("INSERT INTO proventos (ativo, tipo, data, valor, quantidade, moeda, origem, carteira) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        x.ativo, x.tipo, x.data, x.valor, x.quantidade, x.moeda, origem, c);
      ids.push(this.sql.exec("SELECT last_insert_rowid() AS id").one().id);
      entraram++;
    }
    return { ok: true, importados: entraram, repetidos, ids };
  }

  apagarProvento(id) {
    if (!this.sql.exec("SELECT id FROM proventos WHERE id = ?", id).toArray().length) throw erro(404, "provento não encontrado");
    this.sql.exec("DELETE FROM proventos WHERE id = ?", id);
    return { ok: true };
  }

  /** Desfazer de um lote: apaga de uma vez os ids que o lote devolveu (os que já saíram são contados à parte). */
  apagarProventos(ids) {
    if (!Array.isArray(ids) || !ids.length || ids.length > 5000 || !ids.every((x) => Number.isInteger(x) && x > 0)) throw erro(400, "ids: a lista de proventos lançados");
    // Tudo síncrono numa só chamada: o Durable Object grava junto, sem outra requisição no meio.
    let apagados = 0;
    for (const id of new Set(ids)) {
      if (!this.sql.exec("SELECT id FROM proventos WHERE id = ?", id).toArray().length) continue;
      this.sql.exec("DELETE FROM proventos WHERE id = ?", id); apagados++;
    }
    return { ok: true, apagados, jaTinhamSaido: new Set(ids).size - apagados };
  }

  /** Proventos recebidos e a receber, com totais por mês e por ativo (em cada moeda). */
  listarProventos() {
    const lista = this.sql.exec("SELECT id, ativo, tipo, data, valor, quantidade, moeda, origem, carteira FROM proventos ORDER BY data, id").toArray();
    const hoje = this.hojeBr();
    const recebidos = lista.filter((x) => x.data <= hoje), proximos = lista.filter((x) => x.data > hoje);
    const somar = (alvo, k, x) => { alvo[x.moeda] ??= {}; alvo[x.moeda][k] = Math.round(((alvo[x.moeda][k] ?? 0) + x.valor) * 100) / 100; };
    const porMes = {}, porAtivo = {}, ultimos12 = {};
    const corte = new Date(Date.parse(hoje) - 365 * DIA).toISOString().slice(0, 10);
    for (const x of recebidos) {
      somar(porMes, x.data.slice(0, 7), x);
      somar(porAtivo, x.ativo, x);
      if (x.data > corte) somar(ultimos12, "total", x);
    }
    return { proventos: lista, proximos, resumo: { porMes, porAtivo, ultimos12 } };
  }

  /** Dia de hoje em Brasília (a carteira fecha o dia no fuso da pessoa, não no UTC). */
  hojeBr() {
    return new Date(this.agora() - 3 * 60 * 60 * SEG).toISOString().slice(0, 10);
  }

  /**
   * Foto do dia: quanto a carteira vale e quanto custou, mandada pelo app depois
   * de cotar tudo. Uma por dia (a última do dia vale). Só hoje: o passado não se reescreve.
   */
  fotografar(corpo) {
    const valor = Number(corpo?.valor), investido = Number(corpo?.investido);
    if (!Number.isFinite(valor) || valor < 0 || valor > 1e12) throw erro(400, "valor inválido");
    if (!Number.isFinite(investido) || investido < 0 || investido > 1e12) throw erro(400, "investido inválido");
    const data = this.hojeBr();
    this.sql.exec("INSERT INTO historico (data, valor, investido, atualizado) VALUES (?, ?, ?, ?) ON CONFLICT(data) DO UPDATE SET valor = excluded.valor, investido = excluded.investido, atualizado = excluded.atualizado",
      data, Math.round(valor * 100) / 100, Math.round(investido * 100) / 100, this.agora());
    return { ok: true, data };
  }

  /** Índices do cofre compartilhado (CDI, IPCA e dólar) entre duas datas. */
  async indices(de, ate) {
    const ns = this.env.COMPARTILHADO;
    if (!ns) return { cdi: {}, ipca: {}, dolar: {}, avisos: ["cofre compartilhado não ligado"] };
    try {
      const r = await ns.get(ns.idFromName("compartilhado")).fetch(new Request(`https://compartilhado/indices?de=${de}&ate=${ate}`));
      const j = await r.json();
      if (!r.ok) return { cdi: {}, ipca: {}, dolar: {}, avisos: [j.erro ?? "índices indisponíveis"] };
      return j;
    } catch (e) {
      return { cdi: {}, ipca: {}, dolar: {}, avisos: [e.message] };
    }
  }

  /** Fotos da carteira, rentabilidade por tempo e a comparação dos mesmos aportes com CDI, IPCA e dólar. */
  async historico() {
    const fotos = this.sql.exec("SELECT data, valor, investido FROM historico ORDER BY data").toArray();
    const lancamentos = this.listarLancamentos();
    const hoje = this.hojeBr();
    const primeiro = [lancamentos[0]?.data, fotos[0]?.data].filter(Boolean).sort()[0] ?? hoje;
    const ind = await this.indices(primeiro, hoje);
    // Provento recebido é dinheiro que saiu da carteira (para a conta): entra como venda.
    const recebidos = this.sql.exec("SELECT ativo, data, valor, moeda FROM proventos WHERE data <= ?", hoje).toArray()
      .map((x) => ({ ativo: x.ativo, tipo: "venda", quantidade: 1, preco: x.valor, taxas: 0, data: x.data, moeda: x.moeda }));
    const { fluxos, avisos } = fluxosDosLancamentos([...lancamentos, ...recebidos], ptaxDe(ind.dolar ?? {}));
    const indiceTwr = twr(fotos, fluxos);
    return {
      fotos,
      twr: indiceTwr,
      risco: (() => { const s = indiceTwr.filter((x) => x.indice > 0); return risco(s, cdiAnualEntre(ind.cdi ?? {}, s[0]?.data, s.at(-1)?.data)); })(),
      periodos: periodos(fotos, fluxos, hoje),
      comparacao: comparar(fluxos, ind, hoje),
      avisos: [...avisos, ...(ind.avisos ?? []).map((a) => "Índice indisponível agora (" + mascarar(a) + ")")],
      fonte: ind.fonte ?? null,
    };
  }

  async imposto({ comAcrescimos = true } = {}) {
    const lancamentos = this.listarLancamentos();
    const classes = this.classesSalvas();
    const ptax = await this.ptaxDas(lancamentos);
    const apuracao = apurarIR(lancamentos, { classes, ptax });
    const hoje = this.hojeBr();
    const darfs = darfsPendentes(apuracao, this.darfsPagos(), hoje);
    await this.guardarLembretes(darfs);
    const selicAviso = comAcrescimos ? await this.acrescimosDosVencidos(darfs, hoje) : null;
    return { ...apuracao, darfs, isencaoDoMes: isencaoDoMes(apuracao, hoje), ...(selicAviso ? { avisoSelic: selicAviso } : {}),
      aviso: "Estimativa do Koiward a partir dos seus lançamentos. Confira antes de pagar qualquer DARF." };
  }

  /**
   * DARF vencido: multa e juros se pagar hoje, com a Selic do cofre compartilhado (Ipeadata).
   * Um mês só entra nos juros depois de fechado na fonte: a série foi buscada dois dias ou mais
   * depois do fim dele. Sem a Selic, o DARF segue sem os acréscimos e a resposta diz o porquê.
   */
  async acrescimosDosVencidos(darfs, hoje) {
    const vencidos = darfs.filter((d) => d.vencido);
    if (!vencidos.length) return null;
    let selic = null, buscado = null, aviso = null;
    try {
      if (this.env.__selic) ({ mensal: selic, buscado } = this.env.__selic()); // testes e palco: a série sem rede
      else {
      const ns = this.env.COMPARTILHADO;
      if (!ns) throw new Error("cofre compartilhado não ligado");
      const r = await ns.get(ns.idFromName("compartilhado")).fetch(new Request("https://compartilhado/selic"));
      const j = await r.json();
      if (!r.ok) throw new Error(j.erro ?? `HTTP ${r.status}`);
      selic = j.mensal; buscado = j.buscado;
      }
    } catch (e) { aviso = "Sem a Selic agora (" + mascarar(e.message) + ")."; }
    const fechado = (m) => {
      const [a, b] = m.split("-").map(Number);
      const fim = Date.UTC(b === 12 ? a + 1 : a, b === 12 ? 0 : b, 1, 3); // meia-noite de Brasília do mês seguinte
      return buscado != null && buscado >= fim + 2 * DIA;
    };
    for (const d of vencidos) {
      const a = acrescimosDarf({ valor: d.valor, vence: d.vence, pagamento: hoje, selic: selic ?? {}, fechado });
      d.seForPagoHoje = { ...a, pagamento: hoje, ...(selic ? {} : { semSelic: true }) };
    }
    // Só avisa quando algum juro ficou de fora (pago no mês do vencimento, não há juros a calcular).
    if (!vencidos.some((d) => d.seForPagoHoje.faltam.length)) return null;
    for (const d of vencidos) if (!d.seForPagoHoje.faltam.length) delete d.seForPagoHoje.semSelic;
    return aviso ? aviso + " Os juros do DARF vencido não foram calculados." : "A Selic de algum mês ainda não fechou na fonte: os juros aparecem quando fechar.";
  }

  /**
   * Raio-X de taxas. `valores` traz o valor de hoje (em reais, calculado no aparelho) dos ativos
   * que têm taxa anual declarada: "IVVB11:12000,VOO:8000". O motor não guarda preço.
   */
  async taxas(valores) {
    const hoje = this.hojeBr(), avisos = [];
    const lancamentos = this.listarLancamentos();
    const ptax = await this.ptaxDas(lancamentos);
    const pagas = taxasPagas(lancamentos, ptax, hoje);
    if (pagas.semDolar.length) avisos.push(`Sem o dólar de alguma data de ${pagas.semDolar.join(", ")}: essas taxas ficaram de fora.`);
    let rf = null;
    try { rf = await this.rendaFixa(); } catch { avisos.push("Não consegui ler a renda fixa agora; a custódia do Tesouro ficou de fora."); }
    const tesouro = custodiaTesouro(rf?.titulos ?? []);
    // O valor do Tesouro vem da marcação na curva: se faltou índice lá, a custódia herda o aviso.
    if (tesouro.anual > 0) for (const a of rf?.avisos ?? []) avisos.push("Renda fixa: " + a);
    const valorDe = new Map();
    for (const par of String(valores ?? "").split(",").slice(0, 200)) {
      const [a, v] = par.split(":");
      const ativo = String(a ?? "").trim().toUpperCase(), txt = String(v ?? "").trim();
      if (!/^\d+(\.\d+)?$/.test(txt)) continue; // "IVVB11:" ou lixo: sem valor, não zero
      const num = Number(txt);
      if (ATIVO.test(ativo) && num < 1e13) valorDe.set(ativo, num);
    }
    const anuais = this.sql.exec("SELECT ativo, pct FROM custos_anuais ORDER BY ativo").toArray().map((c) => ({ ...c, valor: valorDe.get(c.ativo) ?? null }));
    let cdiAnual = null;
    try {
      const desde = new Date(Date.parse(hoje) - 365 * DIA).toISOString().slice(0, 10);
      cdiAnual = cdiAnualEntre((await this.indices(desde, hoje)).cdi ?? {}, desde, hoje);
    } catch { /* sem CDI: projeção sem rendimento, com aviso */ }
    if (cdiAnual == null) avisos.push("Sem o CDI agora: a projeção conta as taxas sem o rendimento que o dinheiro teria.");
    const porAno = pagas.ultimos12.taxas + tesouro.anual;
    const proj = projecaoTaxas({ porAno, percentuais: anuais.filter((c) => c.valor > 0).map((c) => ({ nome: c.ativo, valor: c.valor, pct: c.pct })), r: cdiAnual ?? 0, anos: 10 });
    return { pagas, tesouro, anuais, cdiAnual, porAno: Math.round(porAno * 100) / 100, projecao: proj, avisos };
  }

  /** Taxa anual que a pessoa diz que um ETF ou fundo cobra (0 apaga). */
  custoAnual(corpo) {
    const ativo = String(corpo?.ativo ?? "").trim().toUpperCase(), pct = corpo?.pct;
    if (!ATIVO.test(ativo)) throw erro(400, "ativo inválido");
    if (typeof pct !== "number" || !Number.isFinite(pct) || pct < 0 || pct > 5) throw erro(400, "a taxa anual vai de 0% a 5%");
    if (pct === 0) this.sql.exec("DELETE FROM custos_anuais WHERE ativo = ?", ativo);
    else {
      const ja = this.sql.exec("SELECT 1 FROM custos_anuais WHERE ativo = ?", ativo).toArray().length;
      if (!ja && this.sql.exec("SELECT COUNT(*) AS n FROM custos_anuais").one().n >= 200) throw erro(400, "limite de 200 taxas anuais");
      this.sql.exec("INSERT INTO custos_anuais (ativo, pct) VALUES (?, ?) ON CONFLICT(ativo) DO UPDATE SET pct = excluded.pct", ativo, pct);
    }
    return { ok: true };
  }

  /** As datas que mexem com o dinheiro da pessoa nos próximos 120 dias, e o .ics para o celular. */
  async calendario() {
    const hoje = this.hojeBr(), notas = [];
    const parte = async (nome, f) => { try { return await f(); } catch { notas.push(`Não consegui ler ${nome} agora; o resto do calendário está certo. Tente de novo mais tarde.`); return null; } };
    // A agenda depende da brapi: espera no máximo 4 s; depois disso, os proventos entram na próxima abertura.
    let atrasou = false;
    const agendaComPrazo = () => {
      let relogio;
      const prazo = new Promise((r) => { relogio = setTimeout(() => { atrasou = true; r(null); }, 4000); });
      return Promise.race([this.agendaProventos(), prazo]).finally(() => clearTimeout(relogio));
    };
    const [ir, rf, ag] = await Promise.all([
      parte("o imposto", () => this.imposto()),
      parte("a renda fixa", () => this.rendaFixa()),
      parte("os proventos", agendaComPrazo),
    ]);
    const cal = montarCalendario({ hoje, darfs: ir?.darfs ?? [], rendaFixa: rf?.titulos ?? [], proventos: ag?.proximos ?? [] });
    if (ag?.semChave) notas.push("Com a sua chave grátis da brapi, as datas-com e os pagamentos de proventos das suas ações e FIIs entram aqui.");
    if (atrasou) notas.push("Os proventos ainda estão chegando da brapi. Abra a Carteira de novo daqui a pouco para vê-los aqui.");
    if (cal.eventos.some((e) => e.tipo === "renda-fixa")) for (const a of rf?.avisos ?? []) notas.push(a);
    const sufixo = this.uid ? [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("koiward-cal:" + this.uid)))].slice(0, 4).map((b) => b.toString(16).padStart(2, "0")).join("") : "";
    return { ...cal, notas: [...cal.notas, ...notas], sufixo, ics: calendarioIcs(cal.eventos, { agora: new Date(this.agora()), sufixo }) };
  }

  /** O que muda no imposto se a pessoa vender hoje. Não grava nada. */
  async simular(corpo) {
    const ativo = String(corpo?.ativo ?? "").trim().toUpperCase();
    if (!ATIVO.test(ativo)) throw erro(400, "ativo inválido");
    // A folha Lançar manda a data escolhida (uma venda de ontem cai no mês de ontem); sem data ou no futuro, vale hoje.
    const hoje = /^\d{4}-\d{2}-\d{2}$/.test(String(corpo?.data ?? "")) && String(corpo.data) <= this.hojeBr() ? String(corpo.data) : this.hojeBr();
    const lancamentos = this.listarLancamentos();
    const venda = { ativo, quantidade: Number(corpo.quantidade), preco: Number(corpo.preco), taxas: corpo.taxas == null ? 0 : Number(corpo.taxas), data: hoje };
    const ptax = await this.ptaxDas([...lancamentos, { moeda: lancamentos.find((l) => l.ativo === ativo)?.moeda ?? "BRL", data: hoje }]);
    const r = simularVenda(lancamentos, venda, { classes: this.classesSalvas(), ptax });
    if (r.erro) throw erro(400, r.erro);
    return r;
  }

  /** Depois de mudar lançamentos ou classes: refaz os DARFs e os lembretes, e só então responde. */
  async eDepois(resposta) {
    await this.atualizarDarfs();
    return resposta;
  }

  darfsPagos() { return new Map(this.sql.exec("SELECT chave, valor FROM darf_pagos").toArray().map((l) => [l.chave, l.valor])); }

  /** Refaz a apuração e os lembretes depois de qualquer mudança nos lançamentos ou nas classes. */
  async atualizarDarfs() {
    try { await this.imposto({ comAcrescimos: false }); } catch { /* sem índice ou sem dólar: os lembretes ficam como estavam */ }
  }

  /** A pessoa marca um DARF como pago (ou desfaz). O Koiward não paga nem emite DARF. */
  async marcarDarf({ mes, codigo, pago = true } = {}) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(mes)) || !["6015", "4600"].includes(String(codigo))) throw erro(400, "mês (AAAA-MM) ou código de DARF inválido");
    const chave = `${mes}|${codigo}`;
    if (pago === true) {
      // Guarda o valor do DARF desse mês como está agora: se a apuração subir depois, a diferença volta.
      const atual = (await this.imposto({ comAcrescimos: false })).meses.find((m) => m.mes === mes);
      const valor = codigo === "6015" ? atual?.darf6015?.valor : atual?.cripto?.darf4600?.valor;
      if (!(valor > 0)) throw erro(400, "não há DARF a pagar nesse mês");
      this.sql.exec("INSERT INTO darf_pagos (chave, valor, pago_em) VALUES (?, ?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor, pago_em = excluded.pago_em", chave, valor, this.agora());
    } else this.sql.exec("DELETE FROM darf_pagos WHERE chave = ?", chave);
    await this.atualizarDarfs();
    return { ok: true };
  }

  /** Guarda os lembretes dos DARFs pendentes (3 dias antes e no dia), sem repetir os já enviados. */
  async guardarLembretes(darfs) {
    const novos = lembretesDarf(darfs).filter((l) => l.ate > this.agora());
    const chaves = new Set(novos.map((l) => l.chave));
    // Os já enviados ficam até passar a hora, para não sair de novo se o DARF sumir e voltar.
    for (const l of this.sql.exec("SELECT chave FROM darf_lembretes WHERE enviado = 0").toArray()) if (!chaves.has(l.chave)) this.sql.exec("DELETE FROM darf_lembretes WHERE chave = ?", l.chave);
    for (const l of novos) this.sql.exec("INSERT INTO darf_lembretes (chave, quando, titulo, ate) VALUES (?, ?, ?, ?) ON CONFLICT(chave) DO UPDATE SET quando = excluded.quando, titulo = excluded.titulo, ate = excluded.ate",
      l.chave, l.quando, l.titulo, l.ate);
    await this.agendar();
  }

  // ---------- resumo da semana e do mês ----------
  /**
   * Como a carteira foi nos últimos 7 ou 30 dias, pelas fotos diárias (o app tira uma por dia aberto):
   * valor no começo e no fim, quanto entrou ou saiu (pelo custo) e o que sobra, que é a variação de mercado.
   * Mais proventos recebidos, operações lançadas e avisos de alerta no período.
   */
  async resumo(periodo) {
    const dias = periodo === "mes" ? 30 : 7;
    const hoje = this.hojeBr();
    const menos = (d, n) => new Date(Date.parse(d) - n * DIA).toISOString().slice(0, 10);
    const inicio = menos(hoje, dias);
    // A foto do começo: a última até o início, mas no máximo 3 dias antes dele (senão o "7 dias" viraria meses);
    // sem ela, a primeira foto depois do início, e o resumo diz que conta a partir dela.
    const antes = this.sql.exec("SELECT data, valor, investido FROM historico WHERE data <= ? AND data >= ? ORDER BY data DESC LIMIT 1", inicio, menos(inicio, 3)).toArray()[0];
    const depois = this.sql.exec("SELECT data, valor, investido FROM historico WHERE data > ? AND data <= ? ORDER BY data LIMIT 1", inicio, hoje).toArray()[0];
    const ini = antes ?? depois;
    const fim = this.sql.exec("SELECT data, valor, investido FROM historico WHERE data <= ? ORDER BY data DESC LIMIT 1", hoje).toArray()[0];
    const r2 = (v) => Math.round(v * 100) / 100;
    const ok = ini && fim && ini.data < fim.data;
    // Tudo no mesmo intervalo: depois do dia da foto do começo até o dia da foto do fim (sem fotos, a janela pedida).
    const de = ok ? ini.data : inicio, ate = ok ? fim.data : hoje;
    const proventos = {};
    for (const x of this.sql.exec("SELECT valor, moeda FROM proventos WHERE data > ? AND data <= ?", de, ate).toArray()) proventos[x.moeda] = r2((proventos[x.moeda] ?? 0) + x.valor);
    const lancs = this.sql.exec("SELECT tipo, quantidade, preco, taxas, moeda, data FROM lancamentos WHERE data > ? AND data <= ? ORDER BY data", de, ate).toArray();
    const desde = Date.parse(de + "T03:00:00Z") + DIA, ateTs = Date.parse(ate + "T03:00:00Z") + DIA; // dias inteiros de Brasília
    // Só os avisos de alerta de preço (os outros são lembretes do próprio app).
    const alertas = this.sql.exec("SELECT COUNT(*) AS n FROM avisos WHERE ts >= ? AND ts < ? AND (texto LIKE '% passou de %' OR texto LIKE '% caiu abaixo de %')", desde, ateTs).one().n;
    const base = { periodo: dias === 30 ? "mes" : "semana", dias, inicio, hoje, proventos, operacoes: lancs.length, alertas, aviso: this.estadoAvisoResumo() };
    if (!ok) return { ...base, semFotos: true, fotos: fim ? 1 : 0 };
    // Dinheiro que entrou ou saiu da carteira: compras pelo que custaram, vendas pelo que renderam (com as taxas),
    // em dólar pela PTAX do dia. Vender no lucro não vira "queda de mercado".
    const ptax = await this.ptaxDas(lancs);
    const total = Math.max(1, (Date.parse(fim.data) - Date.parse(ini.data)) / DIA);
    let fluxo = 0, pesado = 0, semDolar = 0;
    for (const l of lancs) {
      const bruto = l.quantidade * l.preco, cx = l.tipo === "venda" ? -(bruto - (l.taxas || 0)) : bruto + (l.taxas || 0);
      const taxa = l.moeda === "BRL" ? 1 : ptax(l.data);
      if (!taxa) { semDolar++; continue; }
      const v = cx * taxa;
      fluxo += v;
      pesado += v * ((Date.parse(fim.data) - Date.parse(l.data)) / DIA) / total; // dinheiro que ficou menos dias pesa menos
    }
    const aportes = r2(fluxo), mercado = r2(fim.valor - ini.valor - fluxo);
    // Base de Dietz modificado: o valor do começo mais o dinheiro novo pelo tempo que ficou.
    const baseDietz = ini.valor + pesado;
    const pct = baseDietz > 0 && baseDietz >= 0.05 * Math.max(ini.valor, Math.abs(fluxo)) ? Math.round((mercado / baseDietz) * 10000) / 100 : null;
    return { ...base, de: ini.data, ate: fim.data, valorInicio: ini.valor, valorFim: fim.valor, aportes, mercado, pct, comecoDepois: !antes, semDolar };
  }
  /** Próximo aviso do resumo: segunda às 8h (Brasília) ou dia 1 às 8h. */
  proximoResumo(frequencia) {
    const agoraBr = new Date(this.agora() - 3 * 3600e3); // relógio de Brasília (sem horário de verão)
    let d = new Date(Date.UTC(agoraBr.getUTCFullYear(), agoraBr.getUTCMonth(), agoraBr.getUTCDate(), 8));
    if (frequencia === "semanal") { d.setUTCDate(d.getUTCDate() + ((8 - d.getUTCDay()) % 7)); if (d <= agoraBr) d.setUTCDate(d.getUTCDate() + 7); }
    else { d = new Date(Date.UTC(agoraBr.getUTCFullYear(), agoraBr.getUTCMonth(), 1, 8)); if (d <= agoraBr) d.setUTCMonth(d.getUTCMonth() + 1); }
    return d.getTime() + 3 * 3600e3;
  }
  async avisoDoResumo({ frequencia } = {}) {
    if (!["semanal", "mensal", "desligado"].includes(frequencia)) throw erro(400, "frequência precisa ser semanal, mensal ou desligado");
    const proximo = frequencia === "desligado" ? null : this.proximoResumo(frequencia);
    this.sql.exec("INSERT INTO resumo_aviso (id, frequencia, proximo) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET frequencia = excluded.frequencia, proximo = excluded.proximo", frequencia, proximo);
    await this.agendar();
    return { ok: true, frequencia, proximo };
  }
  estadoAvisoResumo() {
    const l = this.sql.exec("SELECT frequencia, proximo FROM resumo_aviso WHERE id = 1").toArray()[0];
    return l ? { frequencia: l.frequencia, proximo: l.proximo } : { frequencia: "desligado", proximo: null };
  }
  /** No alarme: se passou da hora do resumo, avisa (sem valores no aviso: a tela travada mostra o texto) e marca o próximo. */
  async lembrarResumo() {
    const l = this.sql.exec("SELECT frequencia, proximo FROM resumo_aviso WHERE id = 1 AND frequencia != 'desligado'").toArray()[0];
    if (!l || l.proximo == null || l.proximo > this.agora()) return;
    this.sql.exec("UPDATE resumo_aviso SET proximo = ? WHERE id = 1", this.proximoResumo(l.frequencia));
    if (this.agora() - l.proximo > 12 * 3600e3) return; // atrasou mais de 12 horas: não manda velho
    const titulo = l.frequencia === "semanal" ? "Seu resumo da semana está pronto" : "Seu resumo do mês está pronto";
    this.sql.exec("INSERT INTO avisos (ts, texto) VALUES (?, ?)", this.agora(), titulo);
    await this.mandarPush({ titulo, corpo: "Toque para ver como foi a carteira.", url: "/" });
  }

  /** No alarme: manda os lembretes de DARF que chegaram na hora e ainda não foram enviados. */
  async lembrarDarfs() {
    const agora = this.agora();
    if (!this.sql.exec("SELECT 1 FROM darf_lembretes WHERE enviado = 0 AND quando <= ? LIMIT 1", agora).toArray().length) return;
    await this.atualizarDarfs(); // confere se o DARF ainda está pendente antes de avisar
    for (const l of this.sql.exec("SELECT chave, titulo, ate FROM darf_lembretes WHERE enviado = 0 AND quando <= ?", agora).toArray()) {
      this.sql.exec("UPDATE darf_lembretes SET enviado = 1 WHERE chave = ?", l.chave);
      if (l.ate < agora) continue; // passou da hora: não manda atrasado
      this.sql.exec("INSERT INTO avisos (ts, texto) VALUES (?, ?)", agora, l.titulo);
      await this.mandarPush({ titulo: l.titulo, corpo: "O valor é estimado pelos seus lançamentos. O DARF é emitido no site da Receita.", url: "/#carteira" });
    }
    this.sql.exec("DELETE FROM darf_lembretes WHERE ate < ?", agora);
  }

  classesSalvas() {
    return Object.fromEntries(this.sql.exec("SELECT ativo, classe FROM classes_ativo").toArray().map((l) => [l.ativo, l.classe]));
  }

  /** Dólar (PTAX) das datas das operações em dólar; em fim de semana e feriado, o do dia útil anterior (até 7 dias). */
  async ptaxDas(lancamentos) {
    let valores = {};
    const emDolar = lancamentos.filter((l) => l.moeda !== "BRL");
    if (emDolar.length && this.env.COMPARTILHADO) {
      const datas = emDolar.map((l) => l.data).sort();
      const de = new Date(Date.parse(datas[0]) - 10 * DIA).toISOString().slice(0, 10);
      try {
        const ns = this.env.COMPARTILHADO;
        const r = await ns.get(ns.idFromName("compartilhado")).fetch(new Request(`https://compartilhado/ptax?de=${de}&ate=${datas.at(-1)}`));
        if (r.ok) valores = (await r.json()).valores ?? {};
      } catch { /* sem dólar: as operações em dólar ficam de fora, com aviso */ }
    }
    return (data) => {
      let t = Date.parse(data);
      for (let i = 0; i < 8; i++, t -= DIA) { const v = valores[new Date(t).toISOString().slice(0, 10)]; if (v > 0) return v; }
      return null;
    };
  }

  /** Rascunho da declaração anual: Bens e Direitos, rendimentos de proventos e renda fixa em 31/12. */
  async declaracao(anoTexto) {
    const hoje = this.hojeBr(), anoAtual = Number(hoje.slice(0, 4));
    const ano = anoTexto ? Number(anoTexto) : anoAtual - (hoje.slice(5) >= "12-01" ? 0 : 1);
    if (!Number.isInteger(ano) || ano < 2015 || ano > anoAtual) throw erro(400, "ano inválido");
    const lancamentos = this.listarLancamentos(), classes = this.classesSalvas();
    const ptax = await this.ptaxDas(lancamentos.filter((l) => l.data <= `${ano}-12-31`));
    // Instituição de cada ativo, pelas carteiras com corretora ou banco.
    const inst = Object.fromEntries(this.sql.exec("SELECT id, instituicao FROM carteiras WHERE instituicao IS NOT NULL").toArray().map((c) => [c.id, c.instituicao]));
    const instituicoes = {};
    for (const l of lancamentos) if (inst[l.carteira]) (instituicoes[l.ativo] ??= new Set()).add(inst[l.carteira]);
    const bd = bensEDireitos(lancamentos, { ano, classes, ptax, desdobramentos: this.sql.exec("SELECT ativo, de, para, data FROM desdobramentos").toArray(), instituicoes: Object.fromEntries(Object.entries(instituicoes).map(([a, c]) => [a, [...c].join(", ")])) });
    const rd = rendimentos(this.sql.exec("SELECT ativo, tipo, data, valor, moeda FROM proventos").toArray(), { ano, classes });
    const titulos = this.sql.exec("SELECT id, nome, tipo, emissor, indexador, taxa, aplicado, data, vencimento, isento FROM renda_fixa WHERE data <= ?", `${ano}-12-31`).toArray().map((t) => ({ ...t, isento: !!t.isento }));
    let rf = [];
    if (titulos.length) {
      const ate = `${ano}-12-31` < hoje ? `${ano + 1}-01-01` : hoje;
      const ind = await this.indices(new Date(Date.parse(titulos.map((t) => t.data).sort()[0]) - 120 * DIA).toISOString().slice(0, 10), ate);
      rf = rendaFixaNaDeclaracao(titulos, ind, ano, hoje);
    }
    const anos = [...new Set(lancamentos.map((l) => Number(l.data.slice(0, 4))))].sort();
    return {
      ano, declaracaoDe: ano + 1, anosComLancamentos: anos,
      previa: `${ano}-12-31` >= hoje,
      bens: bd.bens, rendimentos: rd.rendimentos, rendaFixa: rf,
      avisos: [...bd.avisos, ...rd.avisos,
        ...(rf.length ? ["Renda fixa: saldo estimado na curva. Na declaração, use o saldo do informe de rendimentos do banco ou da corretora, que é o que eles mandam à Receita."] : [])],
      aviso: "Rascunho do Koiward a partir dos seus lançamentos. Confira com os informes da corretora e do banco antes de declarar. Os CNPJs estão nos informes.",
    };
  }

  /**
   * Importa vários lançamentos de uma vez (ex.: extrato de Negociação da B3).
   * Pula os que já existem iguais (ativo, tipo, data, quantidade e preço) e
   * refaz cada posição em ordem de data. Se a conta de algum ativo não fecha,
   * nada é gravado.
   */
  importarLancamentos({ lancamentos, origem = "importacao", carteira = "principal", porInstituicao = false, jaNasUnidadesDeHoje = false } = {}) {
    carteira = this.carteiraValida(carteira);
    if (!Array.isArray(lancamentos) || !lancamentos.length) throw erro(400, "nenhum lançamento para importar");
    if (lancamentos.length > 5000) throw erro(400, "no máximo 5.000 lançamentos por vez");
    if (!/^[a-z0-9:-]{1,40}$/.test(String(origem))) throw erro(400, "origem inválida");
    const desd = this.sql.exec("SELECT ativo, de, para, data FROM desdobramentos ORDER BY id").toArray();
    const novos = lancamentos.map((l, i) => {
      const ativo = String(l?.ativo ?? "").toUpperCase();
      const quantidade = Number(l?.quantidade), preco = Number(l?.preco), taxas = Number(l?.taxas ?? 0);
      if (!ATIVO.test(ativo)) throw erro(400, `linha ${i + 1}: código de ativo inválido`);
      if (!["compra", "venda"].includes(l?.tipo)) throw erro(400, `linha ${i + 1}: tipo deve ser compra ou venda`);
      if (!(quantidade > 0) || !(preco > 0) || !(taxas >= 0)) throw erro(400, `linha ${i + 1}: quantidade, preço e taxas inválidos`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(l?.data))) throw erro(400, `linha ${i + 1}: data deve ser AAAA-MM-DD`);
      const moeda = String(l?.moeda ?? "BRL");
      if (!/^[A-Z]{3}$/.test(moeda)) throw erro(400, `linha ${i + 1}: moeda inválida`);
      const inst = porInstituicao ? String(l?.instituicao ?? "").trim().slice(0, 80) : "";
      // Extrato de antes de um desdobramento vem nas unidades antigas: passa às de hoje, como as linhas guardadas.
      let q = quantidade, pr = preco;
      if (!jaNasUnidadesDeHoje) for (const d of desd) if (d.ativo === ativo && String(l.data) < d.data) { q = (q * d.para) / d.de; pr = (pr * d.de) / d.para; }
      return { id: Number.MAX_SAFE_INTEGER - lancamentos.length + i, ativo, tipo: l.tipo, quantidade: q, preco: pr, data: String(l.data), taxas, moeda, inst };
    });
    const chave = (l) => [l.ativo, l.tipo, l.data, l.quantidade, l.preco].join("|");
    const existentes = new Map();
    for (const l of this.listarLancamentos()) existentes.set(chave(l), (existentes.get(chave(l)) ?? 0) + 1);
    const entram = [];
    let repetidos = 0;
    for (const l of novos) {
      const k = chave(l), n = existentes.get(k) ?? 0;
      if (n > 0) { existentes.set(k, n - 1); repetidos++; } else entram.push(l);
    }
    // Confere todas as posições antes de gravar qualquer coisa.
    const ordem = (a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.id - b.id);
    const posicoes = new Map();
    for (const ativo of new Set(entram.map((l) => l.ativo))) {
      const todos = [...this.listarLancamentos(ativo), ...entram.filter((l) => l.ativo === ativo)].sort(ordem);
      try { posicoes.set(ativo, this.refazerPosicao(todos)); }
      catch (e) { throw erro(409, `${ativo}: ${e.message}`); }
    }
    // Separar por corretora: cada instituição do extrato vira (ou reusa) uma carteira.
    const daInst = new Map(), ids = [], carteirasNovas = [];
    for (const l of entram) {
      let c = carteira;
      if (l.inst) {
        if (!daInst.has(l.inst)) {
          const ja = this.sql.exec("SELECT id FROM carteiras WHERE instituicao = ?", l.inst).toArray()[0];
          daInst.set(l.inst, this.carteiraDaInstituicao(l.inst));
          if (!ja) carteirasNovas.push(daInst.get(l.inst));
        }
        c = daInst.get(l.inst);
      }
      this.sql.exec("INSERT INTO lancamentos (ativo, tipo, quantidade, preco, data, taxas, moeda, origem, carteira) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        l.ativo, l.tipo, l.quantidade, l.preco, l.data, l.taxas, l.moeda, origem, c);
      ids.push(this.sql.exec("SELECT last_insert_rowid() AS id").one().id);
    }
    for (const [ativo, pos] of posicoes) this.gravarPosicao(ativo, pos);
    // Os ids voltam para o app oferecer "Desfazer" da importação inteira.
    return { ok: true, importados: entram.length, repetidos, ativos: [...posicoes.keys()].sort(), ids, carteirasNovas };
  }

  /** Desfaz uma importação: apaga estes lançamentos e refaz as posições. Tudo ou nada. */
  desfazerLote({ ids, carteiras = [] } = {}) {
    if (!Array.isArray(ids) || !ids.length || ids.length > 5000 || !ids.every((x) => Number.isInteger(x) && x > 0)) throw erro(400, "ids: a lista de lançamentos importados");
    const fora = new Set(ids);
    const linhas = [];
    for (const id of fora) { const l = this.sql.exec("SELECT id, ativo FROM lancamentos WHERE id = ?", id).toArray()[0]; if (l) linhas.push(l); }
    const ativos = [...new Set(linhas.map((l) => l.ativo))];
    const posicoes = new Map();
    for (const ativo of ativos) {
      try { posicoes.set(ativo, this.refazerPosicao(this.listarLancamentos(ativo).filter((x) => !fora.has(x.id)))); }
      catch (e) { throw erro(409, `${ativo}: ${e.message}`); } // uma venda lançada depois depende destas compras
    }
    for (const l of linhas) { this.sql.exec("DELETE FROM lancamentos WHERE id = ?", l.id); this.sql.exec("DELETE FROM notas WHERE lancamento = ?", l.id); }
    for (const [ativo, pos] of posicoes) this.gravarPosicao(ativo, pos);
    // Carteiras que a importação criou (uma por corretora) e ficaram vazias saem junto.
    const apagadas = [];
    for (const c of Array.isArray(carteiras) ? carteiras.slice(0, 50) : []) {
      if (typeof c !== "string" || c === "principal") continue;
      try { this.apagarCarteira(c); apagadas.push(c); } catch { /* tem outra coisa nela, ou não existe: fica */ }
    }
    return { ok: true, apagados: linhas.length, ativos, carteiras: apagadas };
  }

  /** Apaga um lançamento e refaz a posição. Se a conta não fecha sem ele, nada muda. */
  apagarLancamento(id) {
    const l = this.lancamento(id);
    const resto = this.listarLancamentos(l.ativo).filter((x) => x.id !== id);
    const pos = this.refazerPosicao(resto); // confere antes de apagar
    this.sql.exec("DELETE FROM lancamentos WHERE id = ?", id);
    this.sql.exec("DELETE FROM notas WHERE lancamento = ?", id); // a razão escrita junto sai com ele
    this.gravarPosicao(l.ativo, pos);
    return { ok: true, ativo: l.ativo, quantidade: pos.quantidade, precoMedio: pos.precoMedio };
  }

  /** Corrige quantidade, preço, data, taxas ou tipo de um lançamento e refaz a posição. */
  corrigirLancamento(id, corpo = {}) {
    const l = this.lancamento(id);
    const novo = { ...l };
    if (corpo.tipo !== undefined) { if (!["compra", "venda"].includes(corpo.tipo)) throw erro(400, "tipo deve ser compra ou venda"); novo.tipo = corpo.tipo; }
    for (const k of ["quantidade", "preco"]) if (corpo[k] !== undefined) { if (!(Number(corpo[k]) > 0)) throw erro(400, `${k} inválido`); novo[k] = Number(corpo[k]); }
    if (corpo.taxas !== undefined) { if (!(Number(corpo.taxas) >= 0)) throw erro(400, "taxas inválidas"); novo.taxas = Number(corpo.taxas); }
    if (corpo.data !== undefined) { if (!/^\d{4}-\d{2}-\d{2}$/.test(String(corpo.data))) throw erro(400, "data deve ser AAAA-MM-DD"); novo.data = String(corpo.data); }
    if (corpo.carteira !== undefined) novo.carteira = this.carteiraValida(corpo.carteira);
    const todos = this.listarLancamentos(l.ativo).map((x) => (x.id === id ? novo : x))
      .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.id - b.id));
    const pos = this.refazerPosicao(todos); // confere antes de gravar
    this.sql.exec("UPDATE lancamentos SET tipo = ?, quantidade = ?, preco = ?, data = ?, taxas = ?, carteira = ? WHERE id = ?", novo.tipo, novo.quantidade, novo.preco, novo.data, novo.taxas, novo.carteira, id);
    this.sql.exec("UPDATE notas SET tipo = ?, data = ? WHERE lancamento = ?", novo.tipo, novo.data, id);
    this.gravarPosicao(l.ativo, pos);
    return { ok: true, ativo: l.ativo, quantidade: pos.quantidade, precoMedio: pos.precoMedio };
  }

  // --- conversa e MCP ------------------------------------------------------------------------

  /** Fonte de dados que é um servidor MCP de fora, ligado pela pessoa (não do catálogo). */
  ehMcpDeFora(fonteId) {
    const f = this.motor().roteador.fontes.get(fonteId);
    return !!f && f.tipo === "mcp" && !CATALOGO.has(fonteId);
  }

  ferramentas() {
    const m = this.motor();
    return criarFerramentas({
      cotacao: async (ativo) => {
        const r = await this.cotacao(ativo);
        if (r?.mostrar?.fonte && this.ehMcpDeFora(r.mostrar.fonte)) this.leuMcpDeFora = true;
        return r;
      },
      posicoes: async () => this.listarPosicoes(),
      alertas: async () => this.listarAlertas(),
      origem: async (ref) => m.origem.localizar(ref),
      fontes: async () => this.listarFontes().fontes,
    });
  }

  async provedorDeIA() {
    const l = this.sql.exec("SELECT * FROM ia_pessoa WHERE id = 1").toArray()[0];
    if (l) {
      const chave = await decifrar(l.chave, { segredoDoWorker: this.env.SEGREDO_COFRE, uid: this.uid, contexto: "ia" });
      return l.provedor === "anthropic"
        ? provedorAnthropic({ chave, modelo: l.modelo, fetch: this.fetchExterno })
        : provedorCompativel({ provedor: l.provedor, chave, modelo: l.modelo, fetch: this.fetchExterno });
    }
    // Reserva grátis da Cloudflare: só se configurada, com limite por pessoa por dia.
    if (!this.env.AI || !this.env.MODELO_RESERVA) return null;
    const limite = Number(this.env.PERGUNTAS_RESERVA_POR_DIA ?? 5);
    const dia = Math.floor(this.agora() / DIA);
    const usadas = this.sql.exec("SELECT perguntas FROM uso_ia WHERE dia = ?", dia).toArray()[0]?.perguntas ?? 0;
    if (usadas >= limite) return null;
    this.sql.exec("INSERT INTO uso_ia (dia, perguntas) VALUES (?, 1) ON CONFLICT(dia) DO UPDATE SET perguntas = perguntas + 1", dia);
    return provedorWorkersAI({ ai: this.env.AI, modelo: this.env.MODELO_RESERVA });
  }

  async conversa({ pergunta, idioma = "pt-BR" } = {}) {
    if (typeof pergunta !== "string" || !pergunta.trim() || pergunta.length > 2000) throw erro(400, "pergunta inválida");
    const ativosConhecidos = [...this.listarPosicoes().map((p) => p.ativo), ...this.listarAlertas().map((a) => a.ativo)];
    // O reconhecedor responde primeiro; a IA só é montada (e contada) se ele não souber.
    const ferramentas = this.ferramentas();
    let r = await responder(pergunta, { ferramentas, ativosConhecidos, idioma });
    if (r.via === "nenhum") {
      const provedor = await this.provedorDeIA();
      if (provedor) r = await responder(pergunta, { ferramentas, ativosConhecidos, idioma, provedor });
    }
    return { texto: r.exibir, via: r.via, motivo: r.motivo ?? null };
  }

  // --- concessões do login OAuth do MCP (src/worker/oauth.js) -------------------------

  criarConcessao({ cliente, nome } = {}) {
    if (!cliente || !nome) throw erro(400, "cliente e nome obrigatórios");
    const id = `cc-${this.agora().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
    this.sql.exec("INSERT INTO concessoes (id, cliente, nome, criada) VALUES (?, ?, ?, ?)", id, String(cliente), String(nome).slice(0, 80), this.agora());
    return { gid: id };
  }

  conferirConcessao(gid) {
    const l = this.sql.exec("SELECT id FROM concessoes WHERE id = ?", gid).toArray()[0];
    if (!l) throw erro(401, "acesso revogado ou inexistente");
    this.sql.exec("UPDATE concessoes SET usada = ? WHERE id = ?", this.agora(), gid);
  }

  /** Código de autorização: vale uma vez só. */
  usarCodigo({ jti, gid, ate } = {}) {
    this.sql.exec("DELETE FROM codigos_usados WHERE ate < ?", this.agora()); // limpa os vencidos
    if (this.sql.exec("SELECT jti FROM codigos_usados WHERE jti = ?", String(jti)).toArray().length) {
      // Código usado duas vezes: alguém pode tê-lo copiado. Revoga a concessão (OAuth 2.1, seção 4.1.3).
      this.sql.exec("DELETE FROM concessoes WHERE id = ?", String(gid));
      throw erro(400, "código já usado");
    }
    this.sql.exec("INSERT INTO codigos_usados (jti, ate) VALUES (?, ?)", String(jti), Number(ate) || this.agora());
    const l = this.sql.exec("SELECT versao FROM concessoes WHERE id = ?", String(gid)).toArray()[0];
    if (!l) throw erro(400, "concessão não existe");
    return { ver: l.versao };
  }

  /** Token de renovação: cada um vale uma vez; o reuso de um antigo revoga tudo (rotação). */
  renovarConcessao({ gid, ver } = {}) {
    const l = this.sql.exec("SELECT versao FROM concessoes WHERE id = ?", String(gid)).toArray()[0];
    if (!l) throw erro(400, "acesso revogado");
    if (l.versao !== ver) {
      this.sql.exec("DELETE FROM concessoes WHERE id = ?", String(gid));
      throw erro(400, "token de renovação reusado: acesso revogado por segurança");
    }
    this.sql.exec("UPDATE concessoes SET versao = versao + 1 WHERE id = ?", String(gid));
    return { ver: l.versao + 1 };
  }

  listarConcessoes() {
    return this.sql.exec("SELECT id, nome, cliente, criada, usada FROM concessoes ORDER BY criada DESC").toArray();
  }

  async mcp(msg) {
    // Com token OAuth, o nome da IA que a pessoa aprovou aparece nos pedidos pendentes.
    const nomeCliente = this.concessao
      ? this.sql.exec("SELECT nome FROM concessoes WHERE id = ?", this.concessao).toArray()[0]?.nome ?? "mcp"
      : "mcp";
    // Sessão contaminada: depois de ler dado vindo de um MCP de fora, esta sessão
    // (a concessão da IA) não cria pedido de escrita por 1 hora. Um texto
    // plantado num MCP de fora não consegue, assim, mandar a IA pedir uma escrita.
    const sessao = this.concessao ?? "login-do-app";
    const contaminada = (this.sql.exec("SELECT ate FROM contaminacao WHERE sessao = ?", sessao).toArray()[0]?.ate ?? 0) > this.agora();
    if (contaminada && msg?.method === "tools/call" && ESCRITA.some((d) => d.name === msg.params?.name)) {
      return { jsonrpc: "2.0", id: msg.id, result: { isError: true, content: [{ type: "text",
        text: "Pedido de escrita bloqueado: esta sessão leu dados de um MCP de fora na última hora. A pessoa pode fazer isso direto no app do Koiward." }] } };
    }
    this.leuMcpDeFora = false;
    // Resumo dos círculos (parte social): texto de amigos é dado de terceiros, então
    // ler conta como "leu de fora" e a sessão fica sem pedidos de escrita por 1 hora.
    const social = this.env.SOCIAL ? async (dias) => {
      this.leuMcpDeFora = true;
      const ns = this.env.SOCIAL;
      const r = await ns.get(ns.idFromName("social")).fetch(new Request(`https://social/api/social/resumo?dias=${Number(dias) || 7}`, { headers: { "x-koiward-uid": this.uid } }));
      return r.json();
    } : null;
    const atender = criarServidorMcp({ uid: this.uid, ferramentas: this.ferramentas(), pedidos: this.pedidos, relogio: this.agora, nomeCliente, social });
    const resposta = await atender(msg);
    if (this.leuMcpDeFora) {
      this.sql.exec("INSERT INTO contaminacao (sessao, ate) VALUES (?, ?) ON CONFLICT(sessao) DO UPDATE SET ate = excluded.ate", sessao, this.agora() + 60 * 60 * SEG);
    }
    return resposta ?? {};
  }

  /**
   * Apaga a conta inteira (LGPD art. 18, VI): primeiro a parte social (perfil, círculos
   * criados, textos, amizades), depois tudo o que este Coordenador guarda (lançamentos,
   * chaves cifradas, alertas, avisos, conexões de IA, histórico). O login do Google é
   * apagado pelo app, logo depois, com o Firebase. Sem volta: pede confirmar "APAGAR".
   */
  async apagarConta({ confirmar } = {}) {
    if (confirmar !== "APAGAR") throw erro(400, 'para apagar a conta, mande confirmar: "APAGAR"');
    const uid = this.uid;
    if (this.env.SOCIAL) {
      const ns = this.env.SOCIAL;
      const r = await ns.get(ns.idFromName("social")).fetch(new Request("https://social/api/social/perfil", { method: "DELETE", headers: { "x-koiward-uid": uid } }));
      if (!r.ok) throw erro(502, "não consegui apagar a parte social; nada foi apagado, tente de novo");
    }
    // Modo guardião: convites em aberto saem do índice; as carteiras que esta pessoa acompanha
    // ficam sabendo que ela saiu. Melhor esforço: o convite expira sozinho e a leitura falha sem o cofre.
    for (const g of this.sql.exec("SELECT codigo_hash FROM guardioes WHERE estado = 'convidado' AND codigo_hash IS NOT NULL").toArray())
      await this.compartilhadoGuardiao("apagar", { hash: g.codigo_hash }).catch(() => {});
    for (const a of this.sql.exec("SELECT dono_uid FROM acompanho").toArray()) {
      const ns = this.env.COORDENADOR;
      if (ns) await ns.get(ns.idFromName(a.dono_uid)).fetch(new Request("https://interno/interno/guardiao/sair", {
        method: "POST", headers: { "x-koiward-uid": a.dono_uid, "content-type": "application/json" }, body: JSON.stringify({ guardiaoUid: uid, apagou: true }) })).catch(() => {});
    }
    for (const g of this.sql.exec("SELECT guardiao_uid FROM guardioes WHERE estado IN ('aceito', 'liberado') AND guardiao_uid IS NOT NULL").toArray()) {
      const ns = this.env.COORDENADOR;
      if (ns) await ns.get(ns.idFromName(g.guardiao_uid)).fetch(new Request("https://interno/interno/guardiao/esquecer-dona", {
        method: "POST", headers: { "x-koiward-uid": g.guardiao_uid, "content-type": "application/json" }, body: JSON.stringify({ dono: uid }) })).catch(() => {});
    }
    await this.ctx.storage.deleteAlarm?.();
    if (typeof this.ctx.storage.deleteAll === "function") await this.ctx.storage.deleteAll();
    else for (const t of this.sql.exec("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").toArray()) this.sql.exec(`DROP TABLE IF EXISTS "${t.name}"`);
    this.mercado = null;
    this.iniciar(); // cofre vazio: se a pessoa entrar de novo, começa do zero
    return { ok: true, apagado: true };
  }

  /** A pessoa confirma ou recusa no app um pedido que veio pelo MCP. */
  async decidirPedido(id, { confirmar } = {}) {
    const p = this.pedidos.decidir(id, this.uid, confirmar === true, this.agora());
    if (!p) return { ok: true, estado: "recusado" };
    const d = p.dados;
    if (p.tipo === "criar_alerta") return { ok: true, estado: "confirmado", ...(await this.criarAlerta(d)) };
    if (p.tipo === "anotar") {
      const texto = limparRazao(d.texto);
      if (!texto) throw erro(400, "nota vazia");
      if (!this.cabeNota()) throw erro(400, "limite de 2.000 notas");
      this.sql.exec("INSERT INTO notas (ativo, texto, data, origem, criado_em) VALUES (?, ?, ?, ?, ?)", String(d.ativo).toUpperCase(), texto, d.data ?? null, `mcp:${p.origem}`, this.agora());
      return { ok: true, estado: "confirmado" };
    }
    if (p.tipo === "lancar_operacao") return this.eDepois({ ok: true, estado: "confirmado", ...this.lancar(d, `mcp:${p.origem}`) });
    throw erro(400, "tipo de pedido desconhecido");
  }
}

/** Razão escrita pela pessoa: uma linha, sem espaços sobrando, até 280 letras. Vazia vira null. */
function limparRazao(v) {
  if (typeof v !== "string") return null;
  const t = v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return t ? [...t].slice(0, 280).join("") : null;
}

const MAX_SIMULADAS = 10, MAX_ITENS_SIMULADA = 100;
function nomeSimulada(nome) {
  const n = String(nome ?? "").replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 40);
  if (!n) throw erro(400, "dê um nome à carteira simulada");
  return n;
}
/** Uma compra de mentira: código como o motor aceita, quantidade e preço positivos, moeda BRL ou USD, data até hoje. */
function itemSimulado(i, hoje) {
  if (!i || typeof i !== "object") throw erro(400, "compra simulada inválida");
  const ativo = String(i.ativo ?? "").trim().toUpperCase().replace(/-USD$/, "");
  if (!/^[A-Z0-9.]{1,12}$/.test(ativo)) throw erro(400, "código de ativo inválido");
  const quantidade = Number(i.quantidade), preco = Number(i.preco);
  if (!(quantidade > 0 && quantidade <= 1e12)) throw erro(400, "a quantidade precisa ser maior que zero");
  if (!(preco > 0 && preco <= 1e12)) throw erro(400, "o preço precisa ser maior que zero");
  const moeda = String(i.moeda ?? "BRL").toUpperCase();
  if (moeda !== "BRL" && moeda !== "USD") throw erro(400, "moeda precisa ser BRL ou USD");
  const data = String(i.data ?? hoje);
  // A data volta igual de um Date: barra 31/02 (o Date.parse aceitaria e passaria para março).
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data) || Number.isNaN(Date.parse(data)) || new Date(data).toISOString().slice(0, 10) !== data || data < "2000-01-01") throw erro(400, "data inválida");
  if (data > hoje) throw erro(400, "a data não pode ser no futuro");
  return { ativo, quantidade, preco, moeda, data };
}

function erro(status, mensagem) {
  const e = new Error(mensagem);
  e.status = status;
  return e;
}

async function lerJson(request) {
  const texto = await request.text();
  if (texto.length > 100_000) throw erro(413, "pedido grande demais");
  if (!texto) return {};
  try { return JSON.parse(texto); } catch { throw erro(400, "JSON inválido"); }
}

/** CDI composto entre duas datas, anualizado por dias corridos (null se faltar a série). */
function cdiAnualEntre(cdi, de, ate) {
  if (!de || !ate || ate <= de) return null;
  const datas = Object.keys(cdi).filter((d) => d >= de && d < ate);
  if (datas.length < 10) return null;
  const f = datas.reduce((x, d) => x * (1 + cdi[d] / 100), 1);
  // Conta só até o último CDI publicado, para não diluir o índice nos dias que ainda não saíram.
  // A taxa de sexta rende até segunda: o fim é o próximo dia útil depois do último CDI.
  let prox = Date.parse(datas.sort().at(-1)) + DIA;
  while ([0, 6].includes(new Date(prox).getUTCDay())) prox += DIA;
  const fim = Math.min(Date.parse(ate), prox);
  return f ** (365 / ((fim - Date.parse(de)) / DIA)) - 1;
}
