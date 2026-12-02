import { base44 } from "@/api/base44Client";

const TIMEZONE_BRASILIA = "America/Sao_Paulo";

let cacheMePromise = null;
let cacheMeTs = 0;
const CACHE_ME_TTL_MS = 60_000;

/**
 * Converte string de data/hora para Date respeitando UTC quando a string vem sem fuso
 * (ex.: campos `updated_date` / `created_date` do Base44 em UTC sem sufixo "Z").
 *
 * Retorna `{ date: Date | null, somenteData: boolean }`.
 */
export function parseDataHoraUtcSegura(valor) {
  if (!valor) return { date: null, somenteData: false };
  if (valor instanceof Date) {
    return { date: isNaN(valor.getTime()) ? null : valor, somenteData: false };
  }

  const s = String(valor).trim();
  if (!s) return { date: null, somenteData: false };

  // Apenas data YYYY-MM-DD (sem horário): não inventa hora!
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(`${s}T12:00:00-03:00`);
    return { date: isNaN(d.getTime()) ? null : d, somenteData: true };
  }

  // ISO sem timezone (ex.: "2026-12-01T19:17:00" ou "2026-12-01 19:17:00.123")
  // O servidor Base44 armazena timestamps em UTC; anexar "Z" evita deslocamento de +3h em Brasília.
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) {
    const isoUtc = `${s.replace(" ", "T")}Z`;
    const d = new Date(isoUtc);
    return { date: isNaN(d.getTime()) ? null : d, somenteData: false };
  }

  const d = new Date(s);
  return { date: isNaN(d.getTime()) ? null : d, somenteData: false };
}

/**
 * Formata timestamp no horário oficial de Brasília (America/Sao_Paulo, UTC-3).
 * - Para strings sem hora (`YYYY-MM-DD`), exibe apenas `dd/MM/yyyy`.
 * - Para valores vazios, exibe `"Horário não registrado"`.
 */
export function formatarDataHoraBrasilia(valor, fallback = "Horário não registrado") {
  if (!valor) return fallback;
  const { date, somenteData } = parseDataHoraUtcSegura(valor);
  if (!date) return String(valor);

  try {
    if (somenteData) {
      return new Intl.DateTimeFormat("pt-BR", {
        timeZone: TIMEZONE_BRASILIA,
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
      }).format(date);
    }

    const partes = new Intl.DateTimeFormat("pt-BR", {
      timeZone: TIMEZONE_BRASILIA,
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(date);

    const get = (tipo) => partes.find((p) => p.type === tipo)?.value || "";
    const hora = get("hour") === "24" ? "00" : get("hour");
    return `${get("day")}/${get("month")}/${get("year")} às ${hora}:${get("minute")}`;
  } catch {
    return String(valor);
  }
}

/**
 * Retorna timestamp em ms para ordenação da linha do tempo (eventos sem data ficam por último).
 */
export function timestampOrdenacao(valor) {
  const { date } = parseDataHoraUtcSegura(valor);
  return date ? date.getTime() : 0;
}

const LABELS_GENERICOS = new Set([
  "",
  "pcp",
  "gestor pcp",
  "central pcp",
  "fábrica / pcp",
  "fabrica / pcp",
  "sistema pcp",
  "operador",
  "chão de fábrica",
  "chao de fabrica",
]);

export function ehLabelGenericoUsuario(valor) {
  return LABELS_GENERICOS.has(String(valor || "").trim().toLowerCase());
}

/**
 * Formata objeto de usuário autenticado em `"Nome Completo (email)"`.
 */
export function formatarLoginUsuario(user, fallback = "Usuário não identificado") {
  if (!user) return fallback;
  if (typeof user === "string") {
    const s = user.trim();
    return s || fallback;
  }

  const nome = String(user.full_name || user.name || user.nome || "").trim();
  const email = String(user.email || user.login || user.username || "").trim();

  if (nome && email && nome.toLowerCase() !== email.toLowerCase()) {
    return `${nome} (${email})`;
  }
  if (nome) return nome;
  if (email) return email;
  return fallback;
}

/**
 * Combina o nome de um operador informado na máquina com o login autenticado do terminal,
 * para rastreabilidade completa (ex.: "João Silva · Login: tablet.tp40@ajl.com").
 */
export function formatarOperadorComLogin(operadorNome, userObj) {
  const op = String(operadorNome || "").trim();
  const login = formatarLoginUsuario(userObj, "");
  const opValido = op && !ehLabelGenericoUsuario(op);

  if (opValido && login) {
    if (login.toLowerCase().includes(op.toLowerCase())) return login;
    return `${op} · Login: ${login}`;
  }
  if (login) return login;
  if (opValido) return op;
  return "Usuário não identificado";
}

/**
 * Obtém o login autenticado atual via `userProp` ou `base44.auth.me()` (com cache de 60s).
 */
export async function obterLoginUsuarioAtual(userProp = null, operadorExtra = "") {
  let userObj = userProp && typeof userProp === "object" ? userProp : null;

  if (!userObj) {
    const agora = Date.now();
    if (!cacheMePromise || agora - cacheMeTs > CACHE_ME_TTL_MS) {
      cacheMeTs = agora;
      cacheMePromise = base44.auth.me().catch(() => null);
    }
    userObj = await cacheMePromise;
  }

  const label = operadorExtra
    ? formatarOperadorComLogin(operadorExtra, userObj)
    : formatarLoginUsuario(userObj, typeof userProp === "string" && userProp.trim() ? userProp.trim() : "Usuário não identificado");

  return {
    label,
    nome: String(userObj?.full_name || userObj?.name || userObj?.nome || "").trim(),
    email: String(userObj?.email || userObj?.login || "").trim(),
    user: userObj,
  };
}

/**
 * Faz parse seguro de `historico_log` e anexa um novo evento de auditoria estruturado.
 */
export function anexarLogAuditoriaPcp(historicoLogAtual, { acao, usuario, origem = "", detalhes = "", data = null }) {
  let lista = [];
  try {
    const parsed = typeof historicoLogAtual === "string"
      ? JSON.parse(historicoLogAtual || "[]")
      : (Array.isArray(historicoLogAtual) ? historicoLogAtual : []);
    if (Array.isArray(parsed)) lista = parsed;
  } catch {
    lista = [];
  }

  const entrada = {
    data: data || new Date().toISOString(),
    usuario: usuario || "Usuário não identificado",
    ...(origem ? { origem } : {}),
    acao: acao || "evento_pcp",
    detalhes: detalhes || "",
  };

  return JSON.stringify([...lista, entrada]);
}
