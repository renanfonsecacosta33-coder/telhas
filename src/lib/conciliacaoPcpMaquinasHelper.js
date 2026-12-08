import { base44 } from "@/api/base44Client";
import { isLocalArmazenagemPinhais } from "@/lib/roteamentoPCP";
import { getItens, classGrupo } from "@/lib/pedidoOdooHelper";
import { fecharPedidosProduzidos } from "@/lib/reconciliacaoProducaoFinalizada";
import { normalizarNumeroPedido } from "@/lib/normalizacaoPedidoHelper";
import { normalizarPrioridadeNivelNumerico } from "@/lib/prioridadeHelper";

export { normalizarNumeroPedido } from "@/lib/normalizacaoPedidoHelper";

// Um vínculo explícito com uma OF nunca pode cair no status de outra OF da mesma venda.
export function encontrarPedidoVinculado(op, mapa) {
  if (op.pedido_odoo_id) return mapa.get(`ID_${op.pedido_odoo_id}`) || null;
  if (op.of_odoo_id) return mapa.get(`OF_${String(op.of_odoo_id).trim().toUpperCase()}`) || null;
  if (op.of_nome) return mapa.get(`OFN_${String(op.of_nome).trim().toUpperCase()}`) || null;
  const numero = normalizarNumeroPedido(op.numero_pedido);
  return numero ? mapa.get(`NUM_${numero}`) || null : null;
}

/**
 * Uma venda (numero_pedido) pode ter várias OFs irmãs no Odoo (ex: S01387 → PG/MO/00528 e PG/MO/00847).
 * Toda ação destrutiva (cancelar/baixar OPs) ou de vínculo casando apenas pelo número da venda
 * atinge a produção de uma OF irmã. Este filtro devolve SOMENTE as OPs que pertencem
 * comprovadamente a uma das OFs informadas:
 * - OP com vínculo explícito (pedido_odoo_id / of_odoo_id / of_nome) → exige correspondência exata;
 * - OP legada sem nenhum vínculo de OF → aceita pelo numero_pedido (não há como distinguir, e nunca teve OF).
 */
export function filtrarOpsDasOfsExatas(ops, pedidos) {
  const lista = (pedidos || []).filter(Boolean);
  const ids = new Set(lista.map(p => String(p.id || "")).filter(Boolean));
  const ofIds = new Set(lista.map(p => String(p.of_odoo_id || "").trim().toUpperCase()).filter(Boolean));
  const ofNomes = new Set(lista.map(p => String(p.of_nome || "").trim().toUpperCase()).filter(Boolean));
  const numeros = new Set(lista.map(p => String(p.numero_pedido || "").trim()).filter(Boolean));
  return (ops || []).filter(op => {
    if (!op || String(op.status || "").toLowerCase() === "cancelado") return false;
    if (op.pedido_odoo_id) return ids.has(String(op.pedido_odoo_id));
    if (op.of_odoo_id) return ofIds.has(String(op.of_odoo_id).trim().toUpperCase());
    if (op.of_nome) return ofNomes.has(String(op.of_nome).trim().toUpperCase());
    return numeros.has(String(op.numero_pedido || "").trim());
  });
}

/**
 * Cancela SOMENTE as OPs das OFs informadas, em todas as máquinas (Telhas, C&D, Desbobinadeira).
 * Blindagem contra o cancelamento em cascata de OFs irmãs da mesma venda —
 * e a produção já finalizada nunca é tocada.
 */
// Retentativa resistente a erros transitórios (429 de limite de tráfego).
// SEMPRE respeita o "Retry after Ns" devolvido pelo servidor (com folga de 2s):
// retentar antes do tempo queimava as tentativas e jogava o erro na tela do gestor.
// Em caso de falha definitiva o erro PROPAGA: quem chamou NÃO deve resetar o
// pedido no PCP deixando OPs vivas nas máquinas (OPs "fantasmas" na fábrica).
export const comRetryLimite = async (fn, tentativas = 3) => {
  let ultimoErro;
  for (let i = 0; i < tentativas; i++) {
    try {
      return await fn();
    } catch (e) {
      ultimoErro = e;
      const msg = String(e?.message || e?.detail || e || "");
      const m = msg.match(/Retry after (\d+) seconds/i);
      const espera = m ? Math.min(Number(m[1]) * 1000 + 2000, 45000) : 1500 * (i + 1);
      await new Promise((r) => setTimeout(r, espera));
    }
  }
  throw ultimoErro;
};

export async function cancelarOpsDasOfsExatas({ pedidos = [], todayIso = new Date().toISOString().slice(0, 10) } = {}) {
  const lista = (pedidos || []).filter(Boolean);
  const numeros = [...new Set(lista.map(p => String(p.numero_pedido || "").trim()).filter(Boolean))];
  const resumo = { telhas: 0, cd: 0, desbobinadeira: 0 };
  if (!numeros.length) return resumo;

  const comRetryLocal = comRetryLimite;

  const cancelar = async (entidade) => {
    const ops = await comRetryLocal(() =>
      base44.entities[entidade].filter({ numero_pedido: { $in: numeros }, status: { $ne: "cancelado" } })
    );
    const alvo = filtrarOpsDasOfsExatas(ops, lista).filter(o => o && o.id && o.status !== "finalizado");
    for (let i = 0; i < alvo.length; i += 500) {
      await comRetryLocal(() =>
        base44.entities[entidade].bulkUpdate(
          alvo.slice(i, i + 500).map(o => ({ id: o.id, status: "cancelado", data_finalizacao: todayIso }))
        )
      );
    }
    return alvo.length;
  };

  resumo.telhas = await cancelar("Pedido");
  resumo.cd = await cancelar("OrdemMaquinaCD");
  resumo.desbobinadeira = await cancelar("OrdemDesbobinadeira");
  return resumo;
}

/**
 * Verifica se dois números de pedidos são equivalentes
 */
export function numerosSaoEquivalentes(numA, numB) {
  if (!numA || !numB) return false;
  const strA = String(numA).trim().toUpperCase();
  const strB = String(numB).trim().toUpperCase();
  if (strA === strB) return true;
  const normA = normalizarNumeroPedido(strA);
  const normB = normalizarNumeroPedido(strB);
  if (normA && normB && normA === normB) return true;
  return false;
}

/**
 * Verifica se uma OP de máquina (Pedido ou OrdemMaquinaCD) pertence a um PedidoOdoo
 */
export function opPertenceAoPedido(op, pedido) {
  if (!op || !pedido) return false;

  // A chave mais forte decide tanto a correspondência quanto a não correspondência.
  if (op.pedido_odoo_id) return String(op.pedido_odoo_id) === String(pedido.id || "");
  if (op.of_odoo_id) {
    return String(op.of_odoo_id).trim().toUpperCase() === String(pedido.of_odoo_id || "").trim().toUpperCase();
  }
  if (op.of_nome) {
    return String(op.of_nome).trim().toUpperCase() === String(pedido.of_nome || "").trim().toUpperCase();
  }

  // 5. Comparação normalizada por número de pedido de venda (SO)
  if (pedido.numero_pedido && op.numero_pedido) {
    if (numerosSaoEquivalentes(op.numero_pedido, pedido.numero_pedido)) {
      return true;
    }
  }

  // 6. Comparação por número de OC
  if (pedido.numero_oc && op.numero_oc) {
    if (numerosSaoEquivalentes(op.numero_oc, pedido.numero_oc)) {
      return true;
    }
  }

  return false;
}

/**
 * Finaliza imediatamente todas as OPs locais vinculadas ao pedido (Telhas, C&D e Desbobinador)
 */
export async function finalizarOpsDoPedido({ pedido, todayIso = new Date().toISOString().slice(0, 10), usuario = "Central PCP" }) {
  if (!pedido) return { telhas: 0, cd: 0 };
  let countTelhas = 0;
  let countCD = 0;

  try {
    const numRaw = pedido.numero_pedido;
    const numNorm = normalizarNumeroPedido(numRaw);
    const pedId = pedido.id;

    // Busca ampla de OPs ativas de Telhas
    const filtroTelhas = { status: { $ne: "finalizado" } };
    const todasTelhas = await base44.entities.Pedido.filter(filtroTelhas, "-data", 1000).catch(() => []);
    const telhasDoPedido = todasTelhas.filter(op => op.status !== "cancelado" && opPertenceAoPedido(op, pedido));

    for (const op of telhasDoPedido) {
      try {
        const hist = (() => { try { return JSON.parse(op.historico_alteracoes || "[]"); } catch { return []; } })();
        hist.push({
          data: new Date().toISOString(),
          usuario,
          acao: "finalizado",
          acao_label: "Finalizado via Central PCP",
          detalhes: `Baixa automática disparada pela conclusão do Pedido #${pedido.numero_pedido || pedido.id} no PCP.`
        });

        const nivelNorm = normalizarPrioridadeNivelNumerico(
          op.prioridade_nivel,
          op.tipo_prioridade || (op.is_rota ? "ROTA" : op.cliente_retira_agora ? "RETIRA_AGORA" : null)
        );

        await base44.entities.Pedido.update(op.id, {
          status: "finalizado",
          data_finalizacao: todayIso,
          historico_alteracoes: JSON.stringify(hist),
          ...(typeof nivelNorm === "number" && !isNaN(nivelNorm) ? { prioridade_nivel: nivelNorm } : {})
        });
        // Baixa automática idempotente de bobina ao finalizar 100% no PCP
        base44.functions.invoke("descontarEstoquePedido", {
          pedido_id: op.id,
          etapa: "completa",
        }).catch(() => {});
        countTelhas++;
      } catch (err) {
        console.warn("[Conciliacao] Erro ao finalizar OP Telha:", op.id, err);
      }
    }

    // Busca ampla de OPs ativas de Corte e Dobra
    const todasCD = await base44.entities.OrdemMaquinaCD.filter({ status: { $ne: "finalizado" } }, "-data", 1000).catch(() => []);
    const cdDoPedido = todasCD.filter(op => op.status !== "cancelado" && opPertenceAoPedido(op, pedido));

    for (const op of cdDoPedido) {
      try {
        const nivelNormCD = normalizarPrioridadeNivelNumerico(
          op.prioridade_nivel,
          op.tipo_prioridade || (op.is_rota ? "ROTA" : op.cliente_retira_agora ? "RETIRA_AGORA" : null)
        );
        await base44.entities.OrdemMaquinaCD.update(op.id, {
          status: "finalizado",
          data_finalizacao: todayIso,
          ...(typeof nivelNormCD === "number" && !isNaN(nivelNormCD) ? { prioridade_nivel: nivelNormCD } : {})
        });
        base44.functions.invoke("descontarEstoqueMaquinaCD", {
          ordem_id: op.id,
        }).catch(() => {});
        countCD++;
      } catch (err) {
        console.warn("[Conciliacao] Erro ao finalizar OP CD:", op.id, err);
      }
    }

    // Desbobinadeira
    if (base44.entities.OrdemDesbobinadeira) {
      const todasDesb = await base44.entities.OrdemDesbobinadeira.filter({ status: { $ne: "finalizado" } }, "-data", 500).catch(() => []);
      const desbDoPedido = todasDesb.filter(op => op.status !== "cancelado" && opPertenceAoPedido(op, pedido));
      for (const op of desbDoPedido) {
        const nivelNormDesb = normalizarPrioridadeNivelNumerico(
          op.prioridade_nivel,
          op.tipo_prioridade || (op.is_rota ? "ROTA" : op.cliente_retira_agora ? "RETIRA_AGORA" : null)
        );
        await base44.entities.OrdemDesbobinadeira.update(op.id, {
          status: "finalizado",
          data_finalizacao: todayIso,
          ...(typeof nivelNormDesb === "number" && !isNaN(nivelNormDesb) ? { prioridade_nivel: nivelNormDesb } : {})
        }).catch(() => {});
        base44.functions.invoke("descontarEstoqueDesbobinadeira", {
          ordem_id: op.id,
        }).catch(() => {});
      }
    }
  } catch (errGeral) {
    console.error("[Conciliacao] Erro em finalizarOpsDoPedido:", errGeral);
  }

  return { telhas: countTelhas, cd: countCD };
}

/**
 * Cancela imediatamente todas as OPs locais vinculadas ao pedido (Telhas, C&D e Desbobinador)
 */
export async function cancelarOpsDoPedido({ pedido, todayIso = new Date().toISOString().slice(0, 10), usuario = "Central PCP", motivo = "" }) {
  if (!pedido) return { telhas: 0, cd: 0 };
  let countTelhas = 0;
  let countCD = 0;

  try {
    // 1. Telhas
    const todasTelhas = await base44.entities.Pedido.filter({ status: { $ne: "cancelado" } }, "-data", 1000).catch(() => []);
    const telhasDoPedido = todasTelhas.filter(op => opPertenceAoPedido(op, pedido));

    for (const op of telhasDoPedido) {
      try {
        const hist = (() => { try { return JSON.parse(op.historico_alteracoes || "[]"); } catch { return []; } })();
        hist.push({
          data: new Date().toISOString(),
          usuario,
          acao: "cancelado",
          acao_label: "Cancelado via Central PCP",
          detalhes: motivo ? `Motivo: ${motivo}` : `Cancelamento sincronizado do Pedido #${pedido.numero_pedido || pedido.id} no PCP.`
        });

        const alertaObj = {
          ativo: true,
          numero_pedido: op.numero_pedido || pedido.numero_pedido,
          cliente: op.cliente || pedido.cliente_nome,
          produto: op.produto,
          maquina: op.maquina,
          motivo: motivo || "Exclusão efetuada pela Central PCP",
          usuario,
          data: new Date().toISOString()
        };

        await base44.entities.Pedido.update(op.id, {
          status: "cancelado",
          data_finalizacao: todayIso,
          historico_alteracoes: JSON.stringify(hist),
          alerta_cancelamento_pcp: JSON.stringify(alertaObj)
        });
        countTelhas++;
      } catch (err) {
        console.warn("[Conciliacao] Erro ao cancelar OP Telha:", op.id, err);
      }
    }

    // 2. Corte e Dobra
    const todasCD = await base44.entities.OrdemMaquinaCD.filter({ status: { $ne: "cancelado" } }, "-data", 1000).catch(() => []);
    const cdDoPedido = todasCD.filter(op => opPertenceAoPedido(op, pedido));

    for (const op of cdDoPedido) {
      try {
        const alertaObj = {
          ativo: true,
          numero_pedido: op.numero_pedido || pedido.numero_pedido,
          cliente: op.cliente || pedido.cliente_nome,
          produto: op.produto,
          maquina: op.maquina,
          motivo: motivo || "Exclusão efetuada pela Central PCP",
          usuario,
          data: new Date().toISOString()
        };

        await base44.entities.OrdemMaquinaCD.update(op.id, {
          status: "cancelado",
          data_finalizacao: todayIso,
          alerta_cancelamento_pcp: JSON.stringify(alertaObj)
        });
        countCD++;
      } catch (err) {
        console.warn("[Conciliacao] Erro ao cancelar OP CD:", op.id, err);
      }
    }

    // 3. Desbobinadeira
    if (base44.entities.OrdemDesbobinadeira) {
      const todasDesb = await base44.entities.OrdemDesbobinadeira.filter({ status: { $ne: "cancelado" } }, "-data", 500).catch(() => []);
      const desbDoPedido = todasDesb.filter(op => opPertenceAoPedido(op, pedido));
      for (const op of desbDoPedido) {
        await base44.entities.OrdemDesbobinadeira.update(op.id, {
          status: "cancelado",
          data_finalizacao: todayIso,
          alerta_cancelamento_pcp: JSON.stringify({
            ativo: true,
            numero_pedido: op.numero_pedido || pedido.numero_pedido,
            motivo: motivo || "Exclusão efetuada pela Central PCP",
            usuario,
            data: new Date().toISOString()
          })
        }).catch(() => {});
      }
    }
  } catch (errGeral) {
    console.error("[Conciliacao] Erro em cancelarOpsDoPedido:", errGeral);
  }

  return { telhas: countTelhas, cd: countCD };
}

/**
 * Varredura completa e conciliação em lote:
 * Compara todos os pedidos da Central PCP com as tabelas das máquinas (Pedido e OrdemMaquinaCD).
 * Baixa qualquer OP que já esteja 100% concluída ou cancelada no PCP!
 */
export async function executarVarreduraEConciliacaoGeral({ pedidosPcp = [], queryClient = null, usuario = "Auditoria Automática PCP" }) {
  const resultado = {
    telhasFinalizadas: 0,
    telhasCanceladas: 0,
    cdFinalizadas: 0,
    cdCanceladas: 0,
    pinhaisMigrados: 0,
    pedidosFechados: 0,
    totalProcessadas: 0
  };

  try {
    const todayIso = new Date().toISOString().slice(0, 10);

    // Carrega a base atual do PCP se não foi fornecida (últimos 800 pedidos)
    const listaPcp = pedidosPcp && pedidosPcp.length > 0
      ? pedidosPcp
      : await base44.entities.PedidoOdoo.list("-data_recebimento", 800).catch(() => []);

    if (!listaPcp || listaPcp.length === 0) return resultado;

    // ── 0. RECONCILIAÇÃO INVERSA: MÁQUINAS → PCP ──
    // Pedido cujas OPs já foram todas finalizadas é concluído no PCP.
    // (Antes só existia o caminho PCP → máquinas, então pedido pronto continuava na fila.)
    const { fechados } = await fecharPedidosProduzidos({ pedidos: listaPcp, usuario }).catch(() => ({ fechados: [] }));
    if (fechados.length) {
      resultado.pedidosFechados = fechados.length;
      const idsFechados = new Set(fechados.map((p) => p.id));
      for (const p of listaPcp) {
        if (idsFechados.has(p.id)) {
          p.status_pcp = "concluido";
          p.percentual_concluido = 100;
        }
      }
    }

    // ── 0.1 REVISÃO RETROATIVA DE ROTEAMENTO PINHAIS ──
    // Se o pedido tem armazenagem Pinhais e é exclusivamente de telhas (sem C&D e sem frisada),
    // deve ser alocado na fila de Pinhais
    for (const p of listaPcp) {
      if (!p || !p.id) continue;
      const isPendente = p.status_pcp === "pendente_distribuicao" || p.status_pcp === "em_producao";
      const isConc = p.status_pcp === "concluido" || (p.percentual_concluido != null && p.percentual_concluido >= 100);
      const isCanc = p.status_pcp === "cancelado" || String(p.status || "").toLowerCase() === "cancelado";
      if (!isPendente || isConc || isCanc) continue;
      if (p.unidade === "Pinhais") continue;

      const temEstoquePinhais = isLocalArmazenagemPinhais(p.local_armazenagem || p.loja_estoque || p.armazem) ||
        getItens(p).some(it => isLocalArmazenagemPinhais(it.local_armazenagem || it.loja_estoque || it.armazem || it.warehouse_id || it.location_id));

      if (temEstoquePinhais) {
        const itensP = getItens(p);
        const temFrisada = itensP.some(it => classGrupo(it) === "frisada") || classGrupo(p) === "frisada";
        const temCd = itensP.some(it => classGrupo(it) === "cd") || classGrupo(p) === "cd";
        const temTelha = itensP.some(it => classGrupo(it) === "telha") || classGrupo(p) === "telha";

        // Regra AJL: Pinhais perfila telhas, mas NÃO possui corte e dobra nem frisadas
        if (temTelha && !temFrisada && !temCd) {
          try {
            await base44.entities.PedidoOdoo.update(p.id, {
              unidade: "Pinhais",
              motivo_transferencia: "Roteamento Automático: Telhas com local de armazenagem em Pinhais"
            });
            p.unidade = "Pinhais";
            resultado.pinhaisMigrados++;
          } catch (e) {
            console.warn("[Varredura Pinhais] Erro ao re-rotear pedido para Pinhais:", p.id, e);
          }
        }
      }
    }

    // Mapas rápidos de consulta para PCP
    const pcpConcluidos = new Map();
    const pcpCancelados = new Map();

    for (const p of listaPcp) {
      const isConc = p.status_pcp === "concluido" || (p.percentual_concluido != null && p.percentual_concluido >= 100);
      const isCanc = p.status_pcp === "cancelado" || String(p.status || "").toLowerCase() === "cancelado";

      if (isConc) {
        if (p.id) pcpConcluidos.set(`ID_${p.id}`, p);
        if (p.of_odoo_id) pcpConcluidos.set(`OF_${String(p.of_odoo_id).trim().toUpperCase()}`, p);
        if (p.of_nome) pcpConcluidos.set(`OFN_${String(p.of_nome).trim().toUpperCase()}`, p);
        const norm = normalizarNumeroPedido(p.numero_pedido);
        if (norm) pcpConcluidos.set(`NUM_${norm}`, p);
      } else if (isCanc) {
        if (p.id) pcpCancelados.set(`ID_${p.id}`, p);
        if (p.of_odoo_id) pcpCancelados.set(`OF_${String(p.of_odoo_id).trim().toUpperCase()}`, p);
        if (p.of_nome) pcpCancelados.set(`OFN_${String(p.of_nome).trim().toUpperCase()}`, p);
        const norm = normalizarNumeroPedido(p.numero_pedido);
        if (norm) pcpCancelados.set(`NUM_${norm}`, p);
      }
    }

    // ── 1. VARREDURA EM FÁBRICA DE TELHAS (Entidade: Pedido) ──
    let todasOpsTelhas = await base44.entities.Pedido.filter({ status: { $nin: ["finalizado", "cancelado"] } }, "-data", 800).catch(() => []);
    if (!todasOpsTelhas || todasOpsTelhas.length === 0) {
      todasOpsTelhas = await base44.entities.Pedido.list("-data", 300).catch(() => []);
    }
    const promessasTelhas = [];

    for (const op of todasOpsTelhas) {
      if (!op || op.status === "finalizado" || op.status === "cancelado") continue;

      const normOp = normalizarNumeroPedido(op.numero_pedido);
      const ofIdOp = String(op.of_odoo_id || "").trim().toUpperCase();
      const ofNomeOp = String(op.of_nome || "").trim().toUpperCase();
      const pedIdOp = op.pedido_odoo_id ? `ID_${op.pedido_odoo_id}` : null;

      // Checa se está concluído no PCP
      const pedPcpConcluido = encontrarPedidoVinculado(op, pcpConcluidos);

      if (pedPcpConcluido) {
        promessasTelhas.push(
          (async () => {
            try {
              const hist = (() => { try { return JSON.parse(op.historico_alteracoes || "[]"); } catch { return []; } })();
              hist.push({
                data: new Date().toISOString(),
                usuario,
                acao: "finalizado",
                acao_label: "Conciliação Automática PCP",
                detalhes: `Baixa automática: Pedido #${pedPcpConcluido.numero_pedido || op.numero_pedido} já está 100% concluído na Central PCP.`
              });
              await base44.entities.Pedido.update(op.id, {
                status: "finalizado",
                data_finalizacao: todayIso,
                historico_alteracoes: JSON.stringify(hist)
              });
              resultado.telhasFinalizadas++;
            } catch (e) {
              console.warn("[Varredura Telhas] Erro ao finalizar OP:", op.id, e);
            }
          })()
        );
        continue;
      }

      // Checa se está cancelado no PCP
      const pedPcpCancelado = encontrarPedidoVinculado(op, pcpCancelados);

      if (pedPcpCancelado) {
        promessasTelhas.push(
          (async () => {
            try {
              const hist = (() => { try { return JSON.parse(op.historico_alteracoes || "[]"); } catch { return []; } })();
              hist.push({
                data: new Date().toISOString(),
                usuario,
                acao: "cancelado",
                acao_label: "Conciliação Automática PCP",
                detalhes: `Cancelamento automático: Pedido #${pedPcpCancelado.numero_pedido || op.numero_pedido} cancelado na Central PCP.`
              });
              await base44.entities.Pedido.update(op.id, {
                status: "cancelado",
                data_finalizacao: todayIso,
                historico_alteracoes: JSON.stringify(hist)
              });
              resultado.telhasCanceladas++;
            } catch (e) {
              console.warn("[Varredura Telhas] Erro ao cancelar OP:", op.id, e);
            }
          })()
        );
      }
    }

    // ── 2. VARREDURA EM CORTE E DOBRA (Entidade: OrdemMaquinaCD) ──
    let todasOpsCD = await base44.entities.OrdemMaquinaCD.filter({ status: { $nin: ["finalizado", "cancelado"] } }, "-data", 800).catch(() => []);
    if (!todasOpsCD || todasOpsCD.length === 0) {
      todasOpsCD = await base44.entities.OrdemMaquinaCD.list("-data", 300).catch(() => []);
    }
    const promessasCD = [];

    for (const op of todasOpsCD) {
      if (!op || op.status === "finalizado" || op.status === "cancelado") continue;

      const normOp = normalizarNumeroPedido(op.numero_pedido);
      const ofIdOp = String(op.of_odoo_id || "").trim().toUpperCase();
      const ofNomeOp = String(op.of_nome || "").trim().toUpperCase();
      const pedIdOp = op.pedido_odoo_id ? `ID_${op.pedido_odoo_id}` : null;

      // Checa se está concluído no PCP
      const pedPcpConcluido = encontrarPedidoVinculado(op, pcpConcluidos);

      if (pedPcpConcluido) {
        promessasCD.push(
          (async () => {
            try {
              await base44.entities.OrdemMaquinaCD.update(op.id, {
                status: "finalizado",
                data_finalizacao: todayIso
              });
              resultado.cdFinalizadas++;
            } catch (e) {
              console.warn("[Varredura CD] Erro ao finalizar OP:", op.id, e);
            }
          })()
        );
        continue;
      }

      // Checa se está cancelado no PCP
      const pedPcpCancelado = encontrarPedidoVinculado(op, pcpCancelados);

      if (pedPcpCancelado) {
        promessasCD.push(
          (async () => {
            try {
              await base44.entities.OrdemMaquinaCD.update(op.id, {
                status: "cancelado",
                data_finalizacao: todayIso
              });
              resultado.cdCanceladas++;
            } catch (e) {
              console.warn("[Varredura CD] Erro ao cancelar OP:", op.id, e);
            }
          })()
        );
      }
    }

    // Aguarda execução em lotes
    await Promise.allSettled([...promessasTelhas, ...promessasCD]);
    resultado.totalProcessadas = resultado.telhasFinalizadas + resultado.telhasCanceladas + resultado.cdFinalizadas + resultado.cdCanceladas + (resultado.pinhaisMigrados || 0);

    if (queryClient && resultado.totalProcessadas > 0) {
      queryClient.invalidateQueries({ queryKey: ["pedidos"] });
      queryClient.invalidateQueries({ queryKey: ["pedidos-producao-todos"] });
      queryClient.invalidateQueries({ queryKey: ["ordens-cd-todos"] });
      queryClient.invalidateQueries({ queryKey: ["ordens-maquinas-cd"] });
      queryClient.invalidateQueries({ queryKey: ["pedidos-odoo-pcp"] });
    }
  } catch (err) {
    console.error("[Varredura Conciliação Geral] Falha:", err);
  }

  return resultado;
}