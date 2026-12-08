/**
 * Trava Definitiva Anti-Regressão e Auto-Cura de Finalização de OPs (Fábrica de Telhas e Máquinas)
 * 
 * Garante que quando um operador finaliza uma OP ou etapa na máquina:
 * 1. A finalização é imediatamente registrada de forma síncrona no localStorage (sobrevivendo a reloads e deploys de código).
 * 2. Qualquer refetch ou reload que traga a OP com status desatualizado ("em_producao" ou com "inicio_producao_ts") é barrado.
 * 3. O cronômetro é congelado imediatamente, impedindo contagens absurdas de tempo.
 * 4. Uma auto-cura é acionada em background para garantir a persistência no Base44 se o reload tiver interrompido o request.
 */

import { base44 } from "@/api/base44Client";
import { sincronizarStatusOpPcp } from "@/lib/sincronizarOpPcpSeguro";
import { podeAutoCurarOpNoPainel } from "@/lib/isolamentoMaquinaHelper";

const STORAGE_KEY = "ajl_trava_ops_finalizadas_v1";
const SETE_DIAS_MS = 7 * 24 * 60 * 60 * 1000;

function normMaq(m) {
  return String(m || "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
}

/**
 * Obtém o mapa de OPs finalizadas do localStorage
 */
export function getMapaFinalizacoesLocais() {
  if (typeof window === "undefined" || !window.localStorage) return {};
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    const agora = Date.now();
    // Limpeza de registros com mais de 7 dias
    const limpo = {};
    for (const [id, info] of Object.entries(parsed)) {
      if (info && agora - (info.timestamp || 0) < SETE_DIAS_MS) {
        limpo[id] = info;
      }
    }
    return limpo;
  } catch (e) {
    console.warn("Erro ao ler trava local de finalizações:", e);
    return {};
  }
}

/**
 * Registra a finalização de uma OP localmente de forma síncrona (antes de chamadas de rede)
 */
export function registrarFinalizacaoLocal(pedidoId, dados = {}) {
  if (!pedidoId || typeof window === "undefined" || !window.localStorage) return;
  try {
    const mapa = getMapaFinalizacoesLocais();
    mapa[String(pedidoId)] = {
      id: String(pedidoId),
      numero_pedido: dados.numero_pedido || "",
      maquina: dados.maquina || "",
      maquina_norm: normMaq(dados.maquina),
      status: dados.status || "finalizado",
      data_finalizacao: dados.data_finalizacao || new Date().toISOString().slice(0, 10),
      fim_producao_ts: dados.fim_producao_ts || new Date().toISOString(),
      tempo_producao_seg: dados.tempo_producao_seg || 0,
      metragem_utilizada: dados.metragem_utilizada || null,
      operador: dados.operador || "",
      timestamp: Date.now()
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(mapa));
  } catch (e) {
    console.warn("Erro ao salvar trava local de finalização:", e);
  }
}

/**
 * Remove a trava local caso um gestor reabra a OP no PCP explicitamente
 */
export function removerTravaFinalizacaoLocal(pedidoId) {
  if (!pedidoId || typeof window === "undefined" || !window.localStorage) return;
  try {
    const mapa = getMapaFinalizacoesLocais();
    if (mapa[String(pedidoId)]) {
      delete mapa[String(pedidoId)];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(mapa));
    }
  } catch (e) {
    console.warn("Erro ao remover trava local de finalização:", e);
  }
}

/**
 * AUTO-CURA: reenvia ao servidor as finalizações registradas neste dispositivo
 * que não chegaram a ser gravadas (queda de rede, tablet fechado, reload).
 * Sem isso a OP some da fila do operador mas continua aberta no PCP.
 * Retorna quantas OPs foram recuperadas.
 */
export async function autoCurarFinalizacoesPendentes(pedidos = [], maquinaPainel = "") {
  const mapa = getMapaFinalizacoesLocais();
  const pendentes = (pedidos || []).filter((p) => {
    if (!p || !p.id) return false;
    const info = mapa[String(p.id)];
    if (!info || String(info.status) !== "finalizado") return false;
    // Isolamento estrito: só recupera OPs que ainda pertencem ativamente a este painel
    // e que estão em em_producao/pausado (nunca pula aguardando_colagem nem outra máquina!)
    return podeAutoCurarOpNoPainel(p, maquinaPainel || info.maquina || p.maquina, info);
  });
  if (!pendentes.length) return 0;

  let curadas = 0;
  for (const pedido of pendentes) {
    const info = mapa[String(pedido.id)];
    try {
      let hist = [];
      try { hist = JSON.parse(pedido.historico_alteracoes || "[]"); } catch { hist = []; }
      hist.push({
        data: new Date().toISOString(),
        usuario: info.operador || "Operador",
        operador: info.operador || "Operador",
        acao: "finalizacao",
        acao_label: "Finalizou Pedido",
        detalhes: `Finalização recuperada automaticamente (${maquinaPainel || info.maquina || pedido.maquina || "máquina"})`,
        maquina: maquinaPainel || info.maquina || pedido.maquina || "",
      });
      const salvo = await base44.entities.Pedido.update(pedido.id, {
        status: "finalizado",
        data_finalizacao: info.data_finalizacao || new Date().toISOString().slice(0, 10),
        fim_producao_ts: info.fim_producao_ts || new Date().toISOString(),
        tempo_producao_seg: info.tempo_producao_seg || pedido.tempo_producao_seg || 0,
        inicio_producao_ts: null,
        operador_fim: info.operador || pedido.operador || "",
        ...(info.metragem_utilizada ? { metragem_utilizada: info.metragem_utilizada } : {}),
        historico_alteracoes: JSON.stringify(hist),
      });
      curadas++;
      // Dispara baixa idempotente no servidor para a OP recuperada pela Auto-Cura
      if (typeof base44?.functions?.invoke === "function") {
        Promise.resolve(
          base44.functions.invoke("descontarEstoquePedido", { pedido_id: pedido.id, etapa: "completa" })
        ).catch(() => {});
      }
      try {
        await sincronizarStatusOpPcp(
          salvo || { ...pedido, status: "finalizado" },
          info.operador || "Auto-cura",
          { maquinaPainel: maquinaPainel || info.maquina || pedido.maquina }
        );
      } catch (e) {
        console.warn("[Auto-cura] OP finalizada; sincronização com o PCP pendente:", e);
      }
    } catch (e) {
      console.warn("[Auto-cura] Não foi possível recuperar a finalização da OP", pedido.id, e);
    }
  }
  return curadas;
}

/**
 * Verifica se a OP possui histórico inequívoco de finalização registrado
 */
export function verificarSeOpTemFinalizacaoNoHistorico(pedido, maquinaAtual) {
  if (!pedido) return false;
  try {
    const rawHist = pedido.historico_alteracoes;
    if (!rawHist) return false;
    const hist = typeof rawHist === "string" ? JSON.parse(rawHist) : rawHist;
    if (!Array.isArray(hist) || hist.length === 0) return false;

    const mTargetNorm = normMaq(maquinaAtual);

    return hist.some(h => {
      if (!h) return false;
      const acao = String(h.acao || "").toLowerCase();
      const label = String(h.acao_label || "").toLowerCase();
      const detalhes = String(h.detalhes || "").toLowerCase();

      // Finalização geral do pedido
      if (acao === "finalizacao" || acao === "finalizado" || label.includes("finalizou a produção") || label.includes("finalizou pedido") || label.includes("atendido pelo estoque")) {
        return true;
      }

      // Etapa concluída: só comprova conclusão NA MÁQUINA em que foi apontada.
      // "Finalizou Telha Superior" na TP-40 NÃO conclui a OP na Bandeja,
      // na Colagem ou no pedido inteiro — apenas libera a etapa seguinte.
      if (acao === "etapa_concluida" || label.includes("concluiu perfilação") || label.includes("finalizou telha superior") || label.includes("finalizou bandeja inferior")) {
        if (!mTargetNorm) return false;
        const hMaqNorm = normMaq(h.maquina);
        return Boolean((hMaqNorm && hMaqNorm === mTargetNorm) || detalhes.includes(mTargetNorm));
      }

      return false;
    });
  } catch {
    return false;
  }
}

/**
 * Retorna true se a OP foi comprovadamente finalizada nesta máquina (por trava local, banco ou histórico)
 */
export function isOpFinalizadaComprovada(pedido, maquinaAtual) {
  if (!pedido) return false;

  // 1. Já está formalmente finalizado no banco
  if (pedido.status === "finalizado" || pedido.status === "concluido" || pedido.status === "expedido" || pedido.status === "entregue") {
    return true;
  }

  // 2. Trava no localStorage deste dispositivo (escopada à máquina onde foi concluída)
  const mapa = getMapaFinalizacoesLocais();
  const infoLocal = mapa[String(pedido.id)];
  if (infoLocal) {
    const mPainelNorm = normMaq(maquinaAtual);
    const infoMaqNorm = normMaq(infoLocal.maquina_norm || infoLocal.maquina);
    if (infoLocal.status === "finalizado") {
      if (!mPainelNorm || !infoMaqNorm || infoMaqNorm === mPainelNorm) {
        return true;
      }
    } else if (mPainelNorm && infoMaqNorm && infoMaqNorm === mPainelNorm) {
      // Etapa intermediária concluída (ex.: TP-40 -> BANDEJA ou TP-40 -> COLAGEM):
      // só marca como concluída na máquina de origem, nunca na próxima máquina!
      return true;
    }
  }

  // 3. Tem data_finalizacao e foto_finalizacao_url preenchidas (marca de conclusão)
  if (pedido.data_finalizacao && pedido.foto_finalizacao_url) {
    return true;
  }

  // 4. Histórico inequívoco de finalização
  if (verificarSeOpTemFinalizacaoNoHistorico(pedido, maquinaAtual)) {
    return true;
  }

  return false;
}