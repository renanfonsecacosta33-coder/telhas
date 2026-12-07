import { base44 } from "@/api/base44Client";
import { getItens, buildItensJson, calcularProgressoRealPedido } from "@/lib/pedidoOdooHelper";
import { indicesDaOp, opDaMesmaOf } from "@/lib/opVinculoSeguro";
import { notificarStatus } from "@/lib/biNotificador";
import { normalizarPrioridadeNivelNumerico } from "@/lib/prioridadeHelper";
import { anexarLogAuditoriaPcp, obterLoginUsuarioAtual } from "@/lib/auditoriaHistoricoPcpHelper";

export async function localizarOfDaOp(op) {
  if (op.pedido_odoo_id) return base44.entities.PedidoOdoo.get(op.pedido_odoo_id);
  const query = op.of_odoo_id ? { of_odoo_id: op.of_odoo_id } : op.of_nome ? { of_nome: op.of_nome }
    : op.numero_pedido ? { numero_pedido: op.numero_pedido } : null;
  if (!query) return null;
  const page = await base44.entities.PedidoOdoo.filter(query, { limit: 2 });
  if (page.items.length !== 1 || page.has_more) throw new Error("Vínculo da OF ambíguo. A OP foi salva, mas o PCP precisa revisar o vínculo; nenhuma OF irmã foi alterada.");
  return page.items[0];
}

export async function sincronizarStatusOpPcp(op, usuario = "Operador", opcoes = {}) {
  const { maquinaPainel = "" } = opcoes || {};
  const pedido = await localizarOfDaOp(op);
  if (!pedido) return;
  const itens = getItens(pedido);
  let indices = indicesDaOp(op);
  if (!indices.length && itens.length === 1) indices = [0];
  if (!indices.length || indices.some(idx => !itens[idx])) throw new Error("OP salva, mas sem índices de item válidos para sincronizar com o PCP.");
  const status = op.status === "finalizado" ? "concluido" : op.status === "pendente" ? "distribuido" : op.status;
  let varsOp = [];
  try { varsOp = JSON.parse(op.variacoes_telhas || "[]"); } catch { varsOp = []; }

  for (let i = 0; i < indices.length; i++) {
    const idx = indices[i];
    if (itens[idx].concluido && status !== "concluido") continue;
    const fotoVar = varsOp[i]?.foto_item_url || varsOp[i]?.foto_etapa1_url;
    const fotoFinal = fotoVar || op.foto_finalizacao_url || op.foto_etapa1_url || itens[idx].foto_url;
    itens[idx] = {
      ...itens[idx],
      status,
      concluido: status === "concluido",
      distribuido: true,
      maquina: op.maquina,
      iniciada: ["em_producao", "pausado"].includes(status),
      ...(fotoFinal ? { foto_url: fotoFinal } : {})
    };
  }
  const fontes = [];
  let cursor;
  do {
    const page = await base44.entities.Pedido.filter({ pedido_odoo_id: pedido.id, status: { $ne: "cancelado" } }, { limit: 100, ...(cursor ? { cursor } : {}) });
    fontes.push(...page.items);
    cursor = page.has_more ? page.next_cursor : null;
  } while (cursor);
  if (!fontes.some(o => o.id === op.id)) fontes.push(op);
  const valido = fontes.filter(o => opDaMesmaOf(o, pedido) || o.id === op.id);
  const atualizadoPedido = { ...pedido, itens_json: buildItensJson(itens) };
  let percentual = calcularProgressoRealPedido(atualizadoPedido, valido);
  // Trava anti-fechamento prematuro: se a OP recém-salva ainda aguarda etapa seguinte (ex.: Colagem/Bandeja)
  // ou há qualquer OP válida desta OF ainda aberta, o pedido NÃO pode fechar em 100% concluído.
  const opAindaTemEtapaSeguinte = ["aguardando_colagem", "pendente", "em_producao", "pausado"].includes(
    String(op.status || "").toLowerCase()
  );
  if (opAindaTemEtapaSeguinte && percentual >= 100) {
    percentual = String(op.status || "").toLowerCase() === "aguardando_colagem" ? 85 : 95;
  }
  const statusPcp =
    !opAindaTemEtapaSeguinte && percentual >= 100
      ? "concluido"
      : valido.some(o => ["em_producao", "pausado", "aguardando_colagem"].includes(o.status))
        ? "em_producao"
        : "distribuido";
  const fotoGeralOp = op.foto_finalizacao_url || op.foto_etapa1_url || (Array.isArray(varsOp) ? varsOp.find(v => v.foto_item_url)?.foto_item_url : null);
  const nivelPrioridadeNumerico = normalizarPrioridadeNivelNumerico(
    pedido.prioridade_nivel,
    pedido.tipo_prioridade || (pedido.is_rota ? "ROTA" : pedido.cliente_retira_agora ? "RETIRA_AGORA" : null)
  );

  const agoraIso = new Date().toISOString();
  const operadorInformado = op.operador_fim || op.operador_finalizacao || op.operador || usuario;
  const { label: loginReal } = await obterLoginUsuarioAtual(null, operadorInformado);
  const maqRealPainel = String(maquinaPainel || op.maquina || "").trim();
  const origemMaquina = maqRealPainel ? `Máquina ${maqRealPainel}` : "Chão de Fábrica";
  const detalheMaquina =
    maquinaPainel && op.maquina && String(maquinaPainel).toUpperCase() !== String(op.maquina).toUpperCase()
      ? `Pedido concluído 100% no painel ${maquinaPainel} (OP em ${op.maquina}).`
      : `Pedido concluído 100% ao finalizar OP na ${origemMaquina}.`;

  const extraConclusao =
    statusPcp === "concluido" && pedido.status_pcp !== "concluido"
      ? {
          data_conclusao: agoraIso,
          finalizado_por: loginReal,
          finalizado_origem: origemMaquina,
          historico_log: anexarLogAuditoriaPcp(pedido.historico_log, {
            data: agoraIso,
            acao: "conclusao_maquina",
            usuario: loginReal,
            origem: origemMaquina,
            detalhes: detalheMaquina,
          }),
        }
      : {};

  const atualizado = await base44.entities.PedidoOdoo.update(pedido.id, {
    itens_json: buildItensJson(itens),
    percentual_concluido: percentual,
    status_pcp: statusPcp,
    ...extraConclusao,
    ...(typeof nivelPrioridadeNumerico === "number" && !isNaN(nivelPrioridadeNumerico) ? { prioridade_nivel: nivelPrioridadeNumerico } : {}),
    ...(fotoGeralOp ? { foto_finalizacao_url: fotoGeralOp } : {})
  });
  await notificarStatus(atualizado, statusPcp === "concluido" ? "concluido" : op.status === "em_producao" ? "maquina_inicio" : "etapa_concluida", {
    maquina_atual: op.maquina, item_nome: op.item_produto || op.produto, usuario: loginReal, status_novo: statusPcp, percentual_concluido: percentual
  });
}