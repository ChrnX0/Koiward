// Modo guardião: uma pessoa de confiança acompanha a carteira de outra, só lendo.
//
// Caminho, em quatro passos, e quem pode dar cada um:
// 1. A dona da carteira cria um convite (código KG-XXXX-XXXX, vale 48 horas, serve uma vez).
// 2. A pessoa de confiança, com login próprio, digita o código: vira "aceito". Ainda não vê nada.
// 3. A dona vê quem aceitou (nome e e-mail do login) e o que será mostrado, e só então libera.
// 4. Liberado, a pessoa de confiança lê um retrato: posições (ativo e quantidade), o total da
//    última foto da carteira, os DARFs em aberto e os vencimentos da renda fixa.
// Qualquer uma das duas encerra quando quiser, e encerrado não volta (precisa de convite novo).
//
// Nunca sai daqui: chaves, lançamentos, preço médio, razões anotadas, conversa com a IA,
// parte social, alertas. O retrato não tem nenhum botão que mude a carteira.
//
// O código não é guardado: só o hash dele com o segredo do cofre, aqui (dona) e no índice
// do objeto compartilhado (hash -> uid da dona), que é como o Worker acha a dona.

const HORA = 60 * 60 * 1000;
export const VALIDADE_CONVITE = 48 * HORA;
export const MAX_GUARDIOES = 3; // ativos (convidado, aceito ou liberado) por carteira
export const MAX_ACOMPANHA = 10; // carteiras que uma pessoa acompanha
export const MAX_TENTATIVAS = 10; // códigos errados por hora, por pessoa
const LETRAS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // sem 0/O, 1/I/L

export function novoCodigo(aleatorio = (n) => crypto.getRandomValues(new Uint8Array(n))) {
  const bytes = aleatorio(16), letras = [];
  for (const b of bytes) {
    if (b >= 248) continue; // 248 = 8 × 31: sem viés no resto
    letras.push(LETRAS[b % 31]);
    if (letras.length === 8) break;
  }
  if (letras.length < 8) return novoCodigo(aleatorio);
  return "KG-" + letras.slice(0, 4).join("") + "-" + letras.slice(4).join("");
}

/** Aceita "kg xxxx xxxx", com ou sem traços e espaços; devolve null se não tem o formato. */
export function normalizarCodigo(v) {
  const s = String(v ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const m = s.match(/^KG([A-Z0-9]{8})$/);
  if (!m || [...m[1]].some((c) => !LETRAS.includes(c))) return null;
  return "KG-" + m[1].slice(0, 4) + "-" + m[1].slice(4);
}

export async function hashCodigo(codigo, segredo) {
  if (!segredo) throw new Error("segredo do cofre ausente");
  const dados = new TextEncoder().encode("koiward-guardiao:" + segredo + ":" + codigo);
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", dados));
  return [...h].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Nome que uma pessoa escolhe para aparecer: uma linha, até 40 letras. */
export function limparNome(v) {
  if (typeof v !== "string") return null;
  const t = v.replace(/[\u0000-\u001f\u007f<>]+/g, " ").replace(/\s+/g, " ").trim();
  return t ? [...t].slice(0, 40).join("") : null;
}

export const TABELAS_GUARDIAO = `
  CREATE TABLE IF NOT EXISTS guardioes (id INTEGER PRIMARY KEY, codigo_hash TEXT, nome_dono TEXT NOT NULL, estado TEXT NOT NULL,
    guardiao_uid TEXT, guardiao_nome TEXT, guardiao_email TEXT, criado INTEGER NOT NULL, expira INTEGER NOT NULL,
    aceito INTEGER, liberado INTEGER, ultimo_acesso INTEGER, encerrado INTEGER, encerrado_por TEXT);
  CREATE TABLE IF NOT EXISTS acompanho (id INTEGER PRIMARY KEY, dono_uid TEXT NOT NULL UNIQUE, nome_dono TEXT NOT NULL, desde INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS tentativas_guardiao (ts INTEGER NOT NULL);
`;
