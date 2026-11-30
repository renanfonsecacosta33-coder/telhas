import { base44 } from "@/api/base44Client";

/**
 * Baixa dos consumíveis da colagem (isopor, manta e cola).
 *
 * Roda em segundo plano, disparada junto com a gravação da OP: antes eram três
 * consultas em série antes de finalizar, e o operador ficava esperando na tela.
 */
export async function descontarConsumiveisColagem(p) {
  if (!p) return;

  if (p.eps && p.isopor_utilizado > 0) {
    const isopores = await base44.entities.Isopor.list().catch(() => []);
    const isoporItem = isopores.find((i) => i.tipo === p.eps);
    if (isoporItem) {
      const novaQtd = Math.max(0, (isoporItem.quantidade || 0) - p.isopor_utilizado);
      await base44.entities.Isopor.update(isoporItem.id, { quantidade: novaQtd });
    }
  }

  if (p.produto === "TELHA + EPS + MANTA" && Number(p.metros) > 0) {
    const mantas = await base44.entities.Produto.filter({ categoria: "Consumivel", nome: "Manta" }).catch(() => []);
    if (mantas && mantas.length > 0) {
      const manta = mantas[0];
      const novaQtd = Math.max(0, (manta.quantidade || 0) - Number(p.metros));
      await base44.entities.Produto.update(manta.id, { quantidade: +novaQtd.toFixed(1) });
    }
  }

  if (Number(p.metros) > 0) {
    const colas = await base44.entities.Produto.filter({ categoria: "Cola" }).catch(() => []);
    if (colas && colas.length > 0) {
      const cola = colas[0];
      const kgCola = +(Number(p.metros) * 0.05).toFixed(2);
      const novaQtd = Math.max(0, (cola.quantidade || 0) - kgCola);
      await base44.entities.Produto.update(cola.id, { quantidade: +novaQtd.toFixed(2) });
    }
  }
}