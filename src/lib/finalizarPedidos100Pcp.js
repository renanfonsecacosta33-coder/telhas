import { base44 } from "@/api/base44Client";
import { parseItensPedido } from "@/lib/regrasFabrica";
import { notificarStatus } from "@/lib/biNotificador";
import { normalizarPrioridadeNivelNumerico } from "@/lib/prioridadeHelper";
import { finalizarOpsDoPedido } from "@/lib/conciliacaoPcpMaquinasHelper";
import { anexarLogAuditoriaPcp } from "@/lib/auditoriaHistoricoPcpHelper";

/**
 * Finaliza pedidos em 100% na Central PCP: conclui os itens, fecha o status do
 * PCP, notifica o Odoo e encerra as OPs locais das máquinas.
 * Aceita um pedido ou uma lista (finalização em massa). Retorna quantos foram finalizados.
 */
export async function finalizarPedidos100Pcp(lista, { usuario, origem = "Central PCP (100%)" } = {}) {
  const pedidos = (Array.isArray(lista) ? lista : [lista]).filter(Boolean);
  if (!pedidos.length) return 0;

  const agoraIso = new Date().toISOString();
  const loginReal = usuario || "Central PCP";

  await Promise.all(pedidos.map(async (pedido) => {
    const itens = parseItensPedido(pedido.itens_json).map(i => ({
      ...i,
      concluido: true,
      status: "concluido",
      status_detalhado: "Concluído"
    }));

    const nivelNum = normalizarPrioridadeNivelNumerico(
      pedido.prioridade_nivel,
      pedido.tipo_prioridade || (pedido.is_rota ? "ROTA" : pedido.cliente_retira_agora ? "RETIRA_AGORA" : null)
    );

    const historicoAtualizado = anexarLogAuditoriaPcp(pedido.historico_log, {
      data: agoraIso,
      acao: "conclusao_manual_pcp",
      usuario: loginReal,
      origem,
      detalhes: "Pedido finalizado 100% manualmente pela Central PCP.",
    });

    const atualizado = await base44.entities.PedidoOdoo.update(pedido.id, {
      ...(itens.length ? { itens_json: JSON.stringify(itens) } : {}),
      percentual_concluido: 100,
      status_pcp: "concluido",
      data_conclusao: agoraIso,
      finalizado_por: loginReal,
      finalizado_origem: origem,
      historico_log: historicoAtualizado,
      ...(typeof nivelNum === "number" && !isNaN(nivelNum) ? { prioridade_nivel: nivelNum } : {})
    });

    try {
      await notificarStatus(
        {
          ...pedido,
          ...atualizado,
          percentual_concluido: 100,
          status_pcp: "concluido",
          itens_json: JSON.stringify(itens)
        },
        "concluido",
        {
          percentual_concluido: 100,
          status_novo: "concluido",
          usuario: loginReal,
          item_nome: `Pedido #${pedido.numero_pedido}`
        }
      );
    } catch (notifErr) {
      console.warn("[CentralPCP] Falha ao notificar Odoo em finalizar 100%:", notifErr);
    }

    try {
      await finalizarOpsDoPedido({ pedido, usuario: loginReal });
    } catch (opErr) {
      console.warn("[CentralPCP] Falha ao finalizar OPs locais:", opErr);
    }

    return atualizado;
  }));

  return pedidos.length;
}