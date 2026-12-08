import { base44 } from "@/api/base44Client";
import { normalizarNumeroPedido } from "@/lib/normalizacaoPedidoHelper";

/**
 * 🔒 Finalizado no PCP = finalizado nas máquinas.
 *
 * Quando a Central PCP conclui uma OF (status_pcp = concluido / 100%), nenhuma OP
 * daquela OF pode continuar aparecendo como pendente para o operador — mesmo que a
 * gravação de status na máquina tenha ficado para trás. Este helper identifica, a
 * partir das OPs carregadas na tela, quais já estão concluídas no PCP.
 */

const comoLista = (res) => {
  if (!res) return [];
  if (Array.isArray(res)) return res;
  return Array.isArray(res.items) ? res.items : [];
};

export function pedidoPcpConcluido(pedido) {
  if (!pedido) return false;
  if (String(pedido.status_pcp || "") === "concluido") return true;
  return Number(pedido.percentual_concluido || 0) >= 100;
}

/** Busca, para as OPs informadas, as OFs já concluídas na Central PCP. */
export async function buscarPedidosConcluidosPcp(ops = []) {
  const numeros = new Set();
  const ofs = new Set();

  for (const op of ops || []) {
    if (!op) continue;
    const num = String(op.numero_pedido || "").trim();
    if (num) {
      const semHash = num.replace(/^#/, "");
      numeros.add(num);
      numeros.add(semHash);
      numeros.add(`#${semHash}`);
      numeros.add(semHash.toUpperCase());
    }
    if (op.of_odoo_id) ofs.add(String(op.of_odoo_id).trim());
  }

  if (!numeros.size && !ofs.size) return [];

  const consultas = [];
  if (numeros.size) {
    consultas.push(
      base44.entities.PedidoOdoo.filter(
        { numero_pedido: { $in: [...numeros] } },
        { sort: "-created_date", limit: 1000 }
      )
    );
  }
  if (ofs.size) {
    consultas.push(
      base44.entities.PedidoOdoo.filter(
        { of_odoo_id: { $in: [...ofs] } },
        { sort: "-created_date", limit: 1000 }
      )
    );
  }

  const resultados = await Promise.all(consultas.map((c) => c.catch(() => [])));
  const mapa = new Map();
  resultados.flatMap(comoLista).forEach((pd) => {
    if (pd?.id) mapa.set(pd.id, pd);
  });

  return [...mapa.values()].filter(comoPedidoConcluido);
}

function comoPedidoConcluido(pd) {
  return pd && (String(pd.status_pcp || "") === "concluido" || Number(pd.percentual_concluido || 0) >= 100);
}

/**
 * A OP pertence a uma OF concluída no PCP?
 * Prioriza a chave de produção (of_odoo_id / of_nome) e só cai para o número do
 * pedido quando a OP não tem nenhum vínculo de OF (evita fechar OFs irmãs da mesma venda).
 */
export function opFinalizadaNoPcp(op, pedidosConcluidos = []) {
  if (!op || !pedidosConcluidos?.length) return false;

  const opPedidoId = String(op.pedido_odoo_id || "").trim();
  const opOf = String(op.of_odoo_id || "").trim().toUpperCase();
  const opOfNome = String(op.of_nome || "").trim().toUpperCase();
  const opNum = normalizarNumeroPedido(op.numero_pedido);

  return pedidosConcluidos.some((pd) => {
    if (!pd) return false;
    if (opOf && String(pd.of_odoo_id || "").trim().toUpperCase() === opOf) return true;
    if (opOfNome && String(pd.of_nome || "").trim().toUpperCase() === opOfNome) return true;
    if (opPedidoId && String(pd.id) === opPedidoId) return true;
    if (!opOf && !opOfNome && !opPedidoId && opNum) {
      return normalizarNumeroPedido(pd.numero_pedido) === opNum;
    }
    return false;
  });
}

/** Devolve as OPs marcadas com _finalizadoPcp quando a OF correspondente já fechou no PCP. */
export function enriquecerOpsComStatusPcp(ops = [], pedidosConcluidos = []) {
  if (!pedidosConcluidos?.length) return ops;
  return (ops || []).map((op) =>
    op._finalizadoPcp || !opFinalizadaNoPcp(op, pedidosConcluidos) ? op : { ...op, _finalizadoPcp: true }
  );
}