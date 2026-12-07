/**
 * Status operacionais da fila da Central PCP.
 *
 * "Produção Iniciada" = pedido que já começou a ser fabricado, mesmo que já
 * tenha avançado para outras etapas (basta uma OP vinculada ter rodado).
 */

const STATUS_OP_INICIADA = ["finalizado", "em_producao", "executando", "pausado"];

export function pedidoComProducaoIniciada(pedido, diag) {
  if (pedido?.status_pcp === "em_producao") return true;
  if (!diag) return false;
  if (diag.produzindoAgora || diag.statusChave === "pausado") return true;
  return (diag.opsVinculadas || []).some((op) => STATUS_OP_INICIADA.includes(op.status));
}

/** Pedido ainda na mesa do PCP, sem nenhuma OP viva na máquina. */
export function pedidoNaoDistribuido(pedido, diag) {
  if (pedidoComProducaoIniciada(pedido, diag)) return false;
  return pedido?.status_pcp === "pendente_distribuicao" && (!diag || diag.statusChave === "pendente_distribuicao");
}

/** Pedido já distribuído e aguardando na máquina (produção ainda não iniciada). */
export function pedidoDistribuidoNaMaquina(pedido, diag) {
  return !pedidoComProducaoIniciada(pedido, diag) && !pedidoNaoDistribuido(pedido, diag);
}

/** Opções do filtro de mês de chegada no PCP: 11 meses atrás até o mês atual. */
export const OPCOES_MES = (() => {
  const hoje = new Date();
  const lista = [{ id: "todos", label: "Todos os meses" }];
  for (let i = -11; i <= 0; i++) {
    const d = new Date(hoje.getFullYear(), hoje.getMonth() + i, 1);
    const id = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    const rotulo = d.toLocaleDateString("pt-BR", { month: "short", year: "numeric" }).replace(".", "");
    lista.push({ id, label: rotulo.charAt(0).toUpperCase() + rotulo.slice(1) });
  }
  return lista;
})();