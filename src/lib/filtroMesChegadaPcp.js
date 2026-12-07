/**
 * Mês em que a OF chegou na Central PCP ("YYYY-MM").
 * Usa o recebimento do webhook do Odoo e, quando ausente, a data de criação do registro.
 */
export function mesChegadaPcp(pedido) {
  const valor = pedido?.data_recebimento || pedido?.created_date;
  if (!valor) return "";
  const d = new Date(valor);
  if (isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}