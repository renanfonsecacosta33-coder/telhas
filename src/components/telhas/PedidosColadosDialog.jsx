import React, { useMemo } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Snowflake } from "lucide-react";
import { calcularMetrosPedido } from "@/lib/metrosHelper";
import { modeloColagem } from "@/lib/colagemResumoHelper";
import { contabilizaNaColagem } from "@/lib/regrasEtapasTelhas";

const fmt = (n) => (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const dataBR = (iso) => {
  if (!iso) return "—";
  const [ano, mes, dia] = String(iso).slice(0, 10).split("-");
  return `${dia}/${mes}/${ano}`;
};

/**
 * Lista os pedidos que passaram pela colagem no período (telhas com EPS, manta e bandeja).
 * Deduplica a tríade de Telha Bandeja via contabilizaNaColagem.
 */
export default function PedidosColadosDialog({ open, onClose, ordens = [] }) {
  const { pedidos, total } = useMemo(() => {
    const lista = (ordens || [])
      .filter((o) => o?.status === "finalizado" && modeloColagem(o) && contabilizaNaColagem(o))
      .map((o) => ({ ...o, metrosColados: calcularMetrosPedido(o) }))
      .sort((a, b) => b.metrosColados - a.metrosColados);
    return { pedidos: lista, total: lista.reduce((soma, o) => soma + o.metrosColados, 0) };
  }, [ordens]);

  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-100 flex items-center justify-center text-rose-600">
              <Snowflake className="w-4 h-4" />
            </span>
            Pedidos Colados no Período
          </DialogTitle>
          <DialogDescription>
            {pedidos.length} pedidos · <strong className="text-slate-700">{fmt(total)} m colados</strong>
          </DialogDescription>
        </DialogHeader>

        <div className="overflow-y-auto -mx-2 px-2">
          {pedidos.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">Nenhum pedido colado no período selecionado.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {pedidos.map((o) => (
                <div key={o.id} className="py-2.5 flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-slate-800 truncate">
                      #{o.numero_pedido || o.numero_oc || o.id}
                      <span className="ml-2 text-[11px] font-semibold text-slate-400 uppercase">{o.produto || o.modelo || "—"}</span>
                    </p>
                    <p className="text-[11px] text-slate-500 font-medium truncate">
                      {o.cliente || "Cliente"} · {dataBR(o.data_finalizacao || o.data)}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-black text-rose-600">{fmt(o.metrosColados)} m</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}