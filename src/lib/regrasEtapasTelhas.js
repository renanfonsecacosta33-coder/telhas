/**
 * Regras compartilhadas de etapas do fluxo industrial de telhas.
 * Fonte única de verdade para:
 * - resumirTelhasAProduzir (Telhas a Produzir)
 * - resumirColagem (Falta Colar)
 * - projecaoTelhas (Projeção de Conclusão)
 * - RaioXMaquinasTelhas e Total de Metros Colados
 */

export const normTexto = (v) =>
  String(v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .trim();

/** Padroniza o nome da máquina (ex: "TP-40" -> "TP - 40"). */
export function normalizarNomeMaquina(nome) {
  const n = normTexto(nome);
  if (!n) return "";
  if (/^TP\s*-?\s*40$/.test(n)) return "TP - 40";
  if (/^TP\s*-?\s*25$/.test(n)) return "TP - 25";
  if (n.includes("ONDUL")) return "ONDULADA";
  if (n.includes("COLON")) return "COLONIAL";
  if (n.includes("BANDEJ")) return "BANDEJA";
  if (n.includes("DESBOBIN") || n.includes("BOBININHA")) return "DESBOBINADOR";
  if (n.includes("CUMEEIRA")) return "CUMEEIRA";
  if (n.includes("COLAGEM")) return "COLAGEM";
  return n;
}

/** Mapeia o rótulo do modelo para o nome oficial da máquina perfiladeira. */
export function maquinaDoModeloTelha(label) {
  const l = normTexto(label);
  if (l.includes("40")) return "TP - 40";
  if (l.includes("25")) return "TP - 25";
  if (l.includes("ONDUL")) return "ONDULADA";
  if (l.includes("COLON")) return "COLONIAL";
  if (l.includes("BANDEJA")) return "BANDEJA";
  if (l.includes("CUMEEIRA")) return "CUMEEIRA";
  if (l.includes("BOBININHA") || l.includes("DESBOBIN")) return "DESBOBINADOR";
  return null;
}

/** Verifica se a OP refere-se a Cumeeira (novo fluxo integrado: perfiladeira -> máquina CUMEEIRA). */
export function ehOrdemCumeeira(p) {
  if (!p) return false;
  if (normTexto(p.produto) === "CUMEEIRA") return true;
  return /\bCUMEEIRA\b/.test(normTexto(`${p.item_produto || ""} ${p.modelo || ""}`));
}

/**
 * Indica se a OP já concluiu a etapa de perfilagem (portanto não consome mais bobina
 * nem ocupa fila de perfiladeira).
 */
export function jaPerfilada(p) {
  if (!p) return false;
  const maq = normalizarNomeMaquina(p.maquina);
  if (p.tipo_componente_bandeja === "colagem_final") return true;
  if (p.status === "aguardando_colagem") return true;
  if (p.perfilacao_concluida === true) return true;
  if (maq === "COLAGEM") return true;
  // Fluxo integrado de cumeeira (5db57c1): só entra na máquina CUMEEIRA após perfilada.
  if (ehOrdemCumeeira(p) && maq === "CUMEEIRA") return true;
  return false;
}

/**
 * Cumeeira já perfilada na máquina de telha e aguardando apenas dobra/acabamento na máquina CUMEEIRA.
 */
export function ehCumeeiraAguardandoAcabamento(p) {
  if (!p || p.status === "finalizado" || p.status === "cancelado") return false;
  if (!ehOrdemCumeeira(p)) return false;
  return p.perfilacao_concluida === true || normalizarNomeMaquina(p.maquina) === "CUMEEIRA";
}

/**
 * No fluxo paralelo da Telha Bandeja (tríade), são criadas 3 OPs:
 * - telha_superior (perfilagem na máquina da telha)
 * - bandeja_inferior (perfilagem na máquina BANDEJA)
 * - colagem_final (colagem na máquina COLAGEM)
 *
 * Para evitar dupla/tripla contagem:
 * - Na COLAGEM: ignora telha_superior e bandeja_inferior (conta só colagem_final ou OP única legada).
 * - Na PERFILAGEM: ignora colagem_final (conta só as OPs que realmente puxam chapa).
 */
export function contabilizaNaColagem(p) {
  if (!p) return false;
  const tipo = String(p.tipo_componente_bandeja || "").trim().toLowerCase();
  if (tipo === "telha_superior" || tipo === "bandeja_inferior") return false;
  return true;
}

export function contabilizaNaPerfilagem(p) {
  if (!p) return false;
  const tipo = String(p.tipo_componente_bandeja || "").trim().toLowerCase();
  if (tipo === "colagem_final") return false;
  return true;
}

/**
 * Indica se uma OP de colagem já está fisicamente pronta (perfilada e liberada) para entrar na colagem.
 * Uma colagem_final de Bandeja nasce com bloqueado_colagem = true enquanto as metades perfilam.
 */
export function estaProntaParaColar(p) {
  if (!p) return false;
  if (p.bloqueado_colagem === true) return false;
  return p.status === "aguardando_colagem" || p.perfilacao_concluida === true;
}

/**
 * Identifica a máquina perfiladeira onde a OP será (ou foi) perfilada.
 */
export function maquinaPerfilagemDaOp(p, modeloFallback = "") {
  if (!p) return maquinaDoModeloTelha(modeloFallback) || "OUTRAS";
  const maq = normalizarNomeMaquina(p.maquina);
  const orig = normalizarNomeMaquina(p.maquina_origem);

  if (maq && maq !== "COLAGEM" && maq !== "CUMEEIRA") return maq;
  if (orig && orig !== "COLAGEM" && orig !== "CUMEEIRA") return orig;
  if (maq === "CUMEEIRA") return "CUMEEIRA";
  return maquinaDoModeloTelha(modeloFallback) || "OUTRAS";
}

/**
 * Filtro anti-outlier físico para medições de cronômetro (m/h rodando).
 * - Descarta apontamentos < 60s (clique rápido iniciar/finalizar) ou > 12h (cronômetro esquecido ligado).
 * - Descarta velocidades fisicamente impossíveis (< 5 m/h ou > 350 m/h em perfiladeiras / > 200 m/h na colagem).
 */
export function velocidadeAmostraValida(metros, seg, ehColagem = false) {
  const m = Number(metros) || 0;
  const s = Number(seg) || 0;
  if (!(m > 0) || s < 60 || s > 43200) return false;
  const mh = m / (s / 3600);
  const limiteSuperior = ehColagem ? 200 : 350;
  return mh >= 5 && mh <= limiteSuperior;
}
