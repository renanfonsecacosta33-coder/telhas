/**
 * Regras puras de isolamento estrito por máquina no chão de fábrica (Telhas).
 *
 * Princípio de segurança industrial:
 * - Cada painel (TP-40, TP-25, ONDULADA, COLONIAL, BANDEJA, COLAGEM, CUMEEIRA, DESBOBINADOR)
 *   só pode exibir cronômetro ativo, pausar, finalizar ou auto-curar OPs cuja máquina ATUAL
 *   seja aquela própria máquina.
 * - OPs que já avançaram para a próxima etapa (ex.: TP-40 → BANDEJA ou TP-40 → COLAGEM)
 *   permanecem 100% somente leitura na máquina anterior (mesmo mantendo maquina_origem).
 */

export function normalizarMaquinaIsolamento(m) {
  return String(m || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9]/g, "")
    .toUpperCase();
}

/**
 * Retorna true SOMENTE se a OP pertence ativamente à máquina do painel atual.
 * Nunca retorna true para OPs que já avançaram para BANDEJA, COLAGEM ou CUMEEIRA
 * quando visualizadas a partir da perfiladeira anterior.
 */
export function opPertenceAtivamenteAoPainel(pedido, maquinaPainel) {
  if (!pedido) return false;
  const mPainelNorm = normalizarMaquinaIsolamento(maquinaPainel);
  if (!mPainelNorm) return true;

  const mAtualNorm = normalizarMaquinaIsolamento(pedido.maquina);
  const statusNorm = String(pedido.status || "").trim().toLowerCase();

  // Na tela da COLAGEM: aceita OPs cuja máquina atual é COLAGEM ou com status aguardando_colagem
  if (mPainelNorm === "COLAGEM") {
    return mAtualNorm === "COLAGEM" || statusNorm === "aguardando_colagem";
  }

  // Em perfiladeiras / BANDEJA / CUMEEIRA / DESBOBINADOR:
  // Se o status já é aguardando_colagem, a OP não pertence mais à perfiladeira
  if (statusNorm === "aguardando_colagem") {
    return false;
  }

  // Se a OP tem máquina atual definida, ela precisa bater exatamente com o painel
  if (mAtualNorm) {
    return mAtualNorm === mPainelNorm;
  }

  return true;
}

/**
 * Verifica se o histórico da OP comprova uma finalização TERMINAL (não apenas etapa intermediária)
 * especificamente na máquina do painel atual.
 */
export function temFinalizacaoTerminalNoHistoricoNaMaquina(pedido, maquinaPainel) {
  if (!pedido || !pedido.historico_alteracoes) return false;
  let hist = [];
  try {
    hist = typeof pedido.historico_alteracoes === "string"
      ? JSON.parse(pedido.historico_alteracoes)
      : pedido.historico_alteracoes;
  } catch {
    return false;
  }
  if (!Array.isArray(hist) || hist.length === 0) return false;

  const mPainelNorm = normalizarMaquinaIsolamento(maquinaPainel);

  return hist.some((h) => {
    if (!h) return false;
    const acao = String(h.acao || "").trim().toLowerCase();
    const label = String(h.acao_label || "").trim().toLowerCase();
    // Etapa intermediária (perfilação -> colagem ou telha superior -> bandeja) NUNCA é finalização terminal
    if (
      acao === "etapa_concluida" ||
      label.includes("concluiu perfilação") ||
      label.includes("concluiu perfilacao") ||
      label.includes("enviou para bandeja") ||
      label.includes("enviou para colagem")
    ) {
      return false;
    }

    const ehTerminal =
      acao === "finalizacao" ||
      acao === "finalizado" ||
      label.includes("finalizou a produção") ||
      label.includes("finalizou a producao") ||
      label.includes("finalizou a colagem") ||
      label.includes("finalizou pedido") ||
      label.includes("atendido pelo estoque");

    if (!ehTerminal) return false;
    if (!mPainelNorm) return true;

    const hMaqNorm = normalizarMaquinaIsolamento(h.maquina);
    return !hMaqNorm || hMaqNorm === mPainelNorm;
  });
}

/**
 * Decide com segurança se a Auto-Cura do painel atual pode consolidar a OP como "finalizado".
 *
 * Regra estrita:
 * 1. A OP precisa pertencer ATIVAMENTE à máquina do painel atual (nunca cura OP de outra máquina!).
 * 2. O status atual no banco precisa ser apenas "em_producao" ou "pausado" (NUNCA sobrescreve "aguardando_colagem" nem "pendente").
 * 3. Precisa haver prova inequívoca de FINALIZAÇÃO TERMINAL naquela mesma máquina:
 *    - Trava local no dispositivo com status === "finalizado" E mesma máquina; OU
 *    - Marca de conclusão (data_finalizacao + foto_finalizacao_url); OU
 *    - Entrada terminal no historico_alteracoes da mesma máquina (nunca "etapa_concluida").
 */
export function podeAutoCurarOpNoPainel(pedido, maquinaPainel, infoLocal = null) {
  if (!pedido || !pedido.id) return false;

  // 1. Isolamento estrito: só atua em OPs que ainda estão nesta máquina
  if (!opPertenceAtivamenteAoPainel(pedido, maquinaPainel)) {
    return false;
  }

  // 2. Só recupera regressão de "em_producao" ou "pausado" (jamais sobrescreve aguardando_colagem / pendente)
  const statusAtual = String(pedido.status || "").trim().toLowerCase();
  if (statusAtual !== "em_producao" && statusAtual !== "pausado") {
    return false;
  }

  const mPainelNorm = normalizarMaquinaIsolamento(maquinaPainel);

  // 3a. Prova via trava local: só se foi marcada como FINALIZADO nesta mesma máquina
  if (infoLocal && String(infoLocal.status || "").trim().toLowerCase() === "finalizado") {
    const infoMaqNorm = normalizarMaquinaIsolamento(infoLocal.maquina_norm || infoLocal.maquina);
    if (!mPainelNorm || !infoMaqNorm || infoMaqNorm === mPainelNorm) {
      return true;
    }
  }

  // 3b. Prova via campos de finalização terminal já gravados
  if (pedido.data_finalizacao && pedido.foto_finalizacao_url) {
    return true;
  }

  // 3c. Prova via histórico terminal na mesma máquina
  if (temFinalizacaoTerminalNoHistoricoNaMaquina(pedido, maquinaPainel)) {
    return true;
  }

  return false;
}
