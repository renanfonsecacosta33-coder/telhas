import { comPrioridade } from "@/lib/rateLimiter";
import { classGrupo } from "@/lib/pedidoOdooHelper";
import { pedidoNaoDistribuido, pedidoDistribuidoNaMaquina, pedidoComProducaoIniciada } from "@/lib/filtroStatusPcp";
import { verificarEstoquePedido } from "@/lib/estoqueMaterialHelper";
import { getPesoOrdenacaoPrioridade } from "@/lib/prioridadeHelper";

export function montarConsultaPcp({ filtro, lojaSelecionada, busca, tipoBusca, filtroSetor, filtroDataCampo, filtroDataInicio, filtroDataFim, filtroDataPreset }) {
  const query = {};
  if (lojaSelecionada !== "todas") query.unidade = lojaSelecionada;
  if (["ativos", "produzindo_agora", "aguardando_maquina", "producao_iniciada"].includes(filtro)) query.status_pcp = { $nin: ["concluido", "cancelado"] };
  else if (filtro !== "todos") query.status_pcp = filtro;
  if (filtroSetor === "telhas") query.itens_telha_count = { $gt: 0 };
  if (filtroSetor === "corte_dobra") query.itens_cd_count = { $gt: 0 };
  const inicio = filtroDataInicio;
  const fim = filtroDataFim;
  if (inicio || fim) {
    const campo = filtroDataCampo || "data_entrega";
    query[campo] = inicio && fim ? { $gte: `${inicio < fim ? inicio : fim}`, $lt: `${inicio < fim ? fim : inicio}T23:59:59.999` }
      : inicio ? { $gte: inicio, $lt: `${inicio}T23:59:59.999` } : { [filtroDataPreset === "atrasados" ? "$lt" : "$lte"]: fim };
  }
  const termo = String(busca || "").trim();
  if (termo) {
    const escaped = termo.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // Explicit character classes preserve case-insensitive matching without unsupported regex flags.
    const regex = escaped.replace(/[a-zA-Z]/g, c => `[${c.toLowerCase()}${c.toUpperCase()}]`);
    const campos = tipoBusca === "cliente" ? ["cliente_nome"] : tipoBusca === "vendedor" ? ["vendedor_nome"]
      : tipoBusca === "numero_pedido" ? ["numero_pedido", "numero_oc", "of_nome", "of_odoo_id", "odoo_id"]
      : tipoBusca === "modelo" ? ["itens_json", "descricao", "identificacao_1", "identificacao_2"]
      : ["numero_pedido", "numero_oc", "of_nome", "of_odoo_id", "cliente_nome", "vendedor_nome", "itens_json", "descricao", "identificacao_1", "identificacao_2"];
    query.$or = campos.map(campo => ({ [campo]: { $regex: regex } }));
  }
  return query;
}

/**
 * Assinatura curta e estável de uma lista de pedidos.
 * Usar a lista inteira de ids como chave de cache obrigava a biblioteca de dados
 * a hashear milhares de caracteres em cada render — cada clique ficava pesado.
 */
export function assinaturaIds(lista = []) {
  let hash = 5381;
  for (const item of lista) {
    const s = item?.id || "";
    for (let i = 0; i < s.length; i++) hash = ((hash * 33) ^ s.charCodeAt(i)) >>> 0;
  }
  return `${lista.length}-${hash.toString(36)}`;
}

export async function buscarOpsDasOfs(base44, entidade, pedidos) {
  const ids = pedidos.map(p => p.id).filter(Boolean);
  if (!ids.length) return [];
  const ofOdooIds = pedidos.map(p => p.of_odoo_id).filter(Boolean);
  const ofNomes = pedidos.map(p => p.of_nome).filter(Boolean);
  const numerosPedidos = Array.from(new Set(pedidos.flatMap(p => {
    const raw = String(p.numero_pedido || "").trim();
    if (!raw) return [];
    const limpo = raw.replace(/^#/, "");
    return [raw, limpo, `#${limpo}`];
  })));

  let query;
  if (entidade === "Pedido") {
    query = {
      $or: [
        { pedido_odoo_id: { $in: ids } },
        ...(ofOdooIds.length ? [{ of_odoo_id: { $in: ofOdooIds } }] : []),
        ...(ofNomes.length ? [{ of_nome: { $in: ofNomes } }] : [])
      ],
      status: { $ne: "cancelado" }
    };
  } else {
    // OrdemMaquinaCD ou OrdemDesbobinadeira
    query = {
      $or: [
        { numero_pedido: { $in: numerosPedidos } },
        { pedido_odoo_id: { $in: ids } },
        ...(ofOdooIds.length ? [{ of_odoo_id: { $in: ofOdooIds } }] : [])
      ],
      status: { $ne: "cancelado" }
    };
  }

  const records = [];
  let cursor;
  let paginas = 0;
  do {
    const page = await comPrioridade(() =>
      base44.entities[entidade].filter(query, { limit: 1000, ...(cursor ? { cursor } : {}) })
    );
    records.push(...page.items);
    cursor = page.has_more ? page.next_cursor : null;
    paginas++;
    // Trava de segurança ampla: a fila do PCP tem milhares de OFs e cada uma pode ter
    // várias OPs. Com um limite baixo, OPs ficavam de fora da lista e o PCP exibia a
    // máquina programada no item (ex.: BANDEJA) em vez da máquina onde a OP realmente
    // está (ex.: TP - 40). Até 6 páginas de 1000 = 6000 registros (antes eram até
    // 20 páginas de 250; a mesma cobertura com 4x menos requisições, o que travava
    // a fila global de requisições e fazia os cliques parecerem mortos).
    if (paginas >= 6) break;
  } while (cursor);
  return records;
}

const pedidoEntregue = (p) => Boolean(p?.entregue || p?.status_pcp === "entregue");
const pedidoConcluido = (p) => p?.status_pcp === "concluido" && !pedidoEntregue(p);

/**
 * Filtros + busca + ordenação da fila do PCP.
 *
 * Vive fora da página para poder ser memoizado: antes rodava a cada render
 * (e a cada clique), refiltrando e reordenando a fila inteira e derrubando
 * o cache dos agrupamentos abaixo.
 */
export function filtrarPedidosPcp({
  pedidos = [],
  filtro,
  filtroPrioridade,
  filtroVendedor,
  filtroSetor,
  filtroMaterial,
  busca,
  tipoBusca,
  mapaExecucaoPorId,
  numerosComAmbosSetores,
  estoqueContext
}) {
  return pedidos.filter(p => {
    const entregue = pedidoEntregue(p);
    const concluido = pedidoConcluido(p);
    const diag = mapaExecucaoPorId.get(p.id);

    if (filtro === "entregue") {
      if (!entregue) return false;
    } else if (filtro === "ativos") {
      if (concluido || entregue) return false;
    } else if (filtro === "concluido") {
      if (!concluido || entregue) return false;
    } else if (filtro === "produzindo_agora") {
      if (concluido || entregue || !diag?.produzindoAgora) return false;
    } else if (filtro === "aguardando_maquina") {
      if (concluido || entregue || !diag?.aguardandoInicio) return false;
    } else if (filtro === "pendente_distribuicao") {
      if (concluido || entregue || !pedidoNaoDistribuido(p, diag)) return false;
    } else if (filtro === "distribuido") {
      if (concluido || entregue || !pedidoDistribuidoNaMaquina(p, diag)) return false;
    } else if (filtro === "producao_iniciada") {
      if (concluido || entregue || !pedidoComProducaoIniciada(p, diag)) return false;
    } else if (filtro === "em_producao") {
      if (concluido || entregue || p.status_pcp !== "em_producao") return false;
    } else if (filtro !== "todos") {
      if (p.status_pcp !== filtro) return false;
    }

    // Filtro por Prioridade e Rota Logística
    if (filtroPrioridade !== "todos") {
      const isRetira = Boolean(p.cliente_retira_agora || p.cliente_retira || p.prioridade_tipo === "RETIRA_AGORA");
      const isRota = Boolean(p.carga_rota || p.prioridade_tipo === "ROTA");
      const isAlta = Boolean(p.prioridade || (p.prioridade_nivel && Number(p.prioridade_nivel) <= 2));
      if (filtroPrioridade === "retira_agora" && !isRetira) return false;
      if (filtroPrioridade === "rota" && !isRota) return false;
      if (filtroPrioridade === "alta" && !isAlta) return false;
    }

    // Filtro por Vendedor
    if (filtroVendedor !== "todos") {
      const vNome = (p.vendedor_nome || "").trim();
      if (filtroVendedor === "Sem Vendedor Definido") {
        if (vNome) return false;
      } else if (vNome !== filtroVendedor) {
        return false;
      }
    }

    // Filtro por Setor Industrial (Telhas / Corte e Dobra / Frisadas / Ambos)
    if (filtroSetor !== "todos") {
      const g = classGrupo(p);
      const temTelha = (p.itens_telha_count || 0) > 0 || g === "telha";
      const temCD = (p.itens_cd_count || 0) > 0 || g === "cd";
      const temFrisada = (p.itens_frisada_count || 0) > 0 || String(p.itens_json || "").toLowerCase().includes("frisad");
      const numPed = p.numero_pedido || `AVULSO_${p.id}`;
      const ehMisto = numerosComAmbosSetores.has(numPed);

      if (filtroSetor === "telhas" && !temTelha) return false;
      if (filtroSetor === "corte_dobra" && !temCD) return false;
      if (filtroSetor === "frisadas" && !temFrisada) return false;
      if (filtroSetor === "ambos" && !ehMisto) return false;
    }

    // Filtro por Matéria-Prima em Estoque
    if (filtroMaterial !== "todos") {
      const diag = verificarEstoquePedido(p, estoqueContext);
      const temMaterial = diag.statusGeral === "ok" || diag.statusGeral === "desbobinar";
      if (filtroMaterial === "com_material" && !temMaterial) return false;
      if (filtroMaterial === "sem_material" && temMaterial) return false;
    }

    if (!busca || !busca.trim()) return true;
    const q = busca.toLowerCase().trim();

    if (tipoBusca === "cliente") {
      return String(p.cliente_nome || "").toLowerCase().includes(q);
    }

    if (tipoBusca === "vendedor") {
      return String(p.vendedor_nome || "").toLowerCase().includes(q);
    }

    if (tipoBusca === "numero_pedido") {
      return (
        String(p.numero_pedido || "").toLowerCase().includes(q) ||
        String(p.numero_oc || "").toLowerCase().includes(q) ||
        String(p.of_nome || "").toLowerCase().includes(q) ||
        String(p.of_odoo_id || "").toLowerCase().includes(q) ||
        String(p.odoo_id || "").toLowerCase().includes(q)
      );
    }

    const itensTexto = (() => {
      try {
        const arr = typeof p.itens_json === "string" ? JSON.parse(p.itens_json || "[]") : (p.itens || []);
        return arr.map(i => `${i.produto || ""} ${i.descricao || ""} ${i.modelo || ""} ${i.tipo || ""} ${i.maquina || ""}`).join(" ");
      } catch { return ""; }
    })();

    if (tipoBusca === "modelo") {
      return (
        String(p.descricao || "").toLowerCase().includes(q) ||
        String(p.identificacao_1 || "").toLowerCase().includes(q) ||
        String(p.identificacao_2 || "").toLowerCase().includes(q) ||
        itensTexto.toLowerCase().includes(q)
      );
    }

    // tipoBusca === "todos"
    return (
      String(p.numero_pedido || "").toLowerCase().includes(q) ||
      String(p.numero_oc || "").toLowerCase().includes(q) ||
      String(p.of_nome || "").toLowerCase().includes(q) ||
      String(p.of_odoo_id || "").toLowerCase().includes(q) ||
      String(p.odoo_id || "").toLowerCase().includes(q) ||
      String(p.identificacao_1 || "").toLowerCase().includes(q) ||
      String(p.identificacao_2 || "").toLowerCase().includes(q) ||
      String(p.descricao || "").toLowerCase().includes(q) ||
      String(p.cliente_nome || "").toLowerCase().includes(q) ||
      String(p.vendedor_nome || "").toLowerCase().includes(q) ||
      itensTexto.toLowerCase().includes(q)
    );
  }).sort((a, b) => {
    if (filtro === "concluido" || filtro === "entregue") {
      return new Date(b.data_recebimento || 0).getTime() - new Date(a.data_recebimento || 0).getTime();
    }
    // 1º: Prioridade 1 a 5 (P1 é a mais urgente absoluta!)
    const priDiff = getPesoOrdenacaoPrioridade(a) - getPesoOrdenacaoPrioridade(b);
    if (priDiff !== 0) return priDiff;

    // 2º: FIFO por data_recebimento (mais antigo primeiro)
    const da = new Date(a.data_recebimento || 0).getTime();
    const db = new Date(b.data_recebimento || 0).getTime();
    return da - db;
  });
}