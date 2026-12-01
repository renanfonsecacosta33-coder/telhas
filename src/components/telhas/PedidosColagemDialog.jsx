import React, { useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import VisualizadorPdfModal from "@/components/pcp/VisualizadorPdfModal";
import { Snowflake, MapPin, FileText, Clock, CheckCircle2 } from "lucide-react";

const fmt = (n) => (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 0 });

const dataBR = (iso) => {
  if (!iso) return "—";
  const [ano, mes, dia] = String(iso).slice(0, 10).split("-");
  return dia ? `${dia}/${mes}/${ano}` : "—";
};

const STATUS = {
  pendente: { label: "Pendente", cls: "bg-slate-100 text-slate-700 border-slate-200" },
  pendente_distribuicao: { label: "No PCP", cls: "bg-amber-50 text-amber-800 border-amber-200" },
  distribuido: { label: "Distribuído", cls: "bg-indigo-50 text-indigo-800 border-indigo-200" },
  em_producao: { label: "Em produção", cls: "bg-blue-50 text-blue-800 border-blue-200" },
  pausado: { label: "Pausado", cls: "bg-purple-50 text-purple-800 border-purple-200" },
  aguardando_colagem: { label: "Aguardando colagem", cls: "bg-emerald-50 text-emerald-800 border-emerald-200" },
  aguardando_material: { label: "Sem material", cls: "bg-rose-50 text-rose-700 border-rose-200" },
  finalizado: { label: "Finalizado", cls: "bg-slate-100 text-slate-600 border-slate-200" },
};

const STATUS_PADRAO = { label: "—", cls: "bg-slate-100 text-slate-600 border-slate-200" };

/** Lista os pedidos por trás de cada número do card "Falta Colar", com PDF, status e onde estão. */
export default function PedidosColagemDialog({ grupo, onClose }) {
  const [pdfAberto, setPdfAberto] = useState(null);
  const itens = useMemo(
    () => [...(grupo?.itens || [])].sort((a, b) => (Number(b.metros) || 0) - (Number(a.metros) || 0)),
    [grupo]
  );
  const total = itens.reduce((soma, i) => soma + (Number(i.metros) || 0), 0);
  const prontos = itens.reduce((soma, i) => soma + (i.pronto ? Number(i.metros) || 0 : 0), 0);

  return (
    <Dialog open={!!grupo} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-3xl max-h-[88vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="w-9 h-9 rounded-xl bg-rose-50 border border-rose-100 flex items-center justify-center text-rose-600">
              <Snowflake className="w-4 h-4" />
            </span>
            {grupo?.titulo || "Falta Colar"}
          </DialogTitle>
          <DialogDescription>
            {itens.length} pedido(s) · <strong className="text-slate-700">{fmt(total)} m</strong> em aberto ·{" "}
            {fmt(prontos)} m já perfilados
          </DialogDescription>
        </DialogHeader>

        <div className="overflow-y-auto -mx-2 px-2">
          {itens.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">Nenhum pedido em aberto neste grupo.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {itens.map((item) => {
                const status = STATUS[item.status] || STATUS_PADRAO;
                return (
                  <div key={item.id} className="py-2.5 flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-slate-800 truncate">
                        #{item.numero_pedido || "—"}
                        <span className="ml-2 text-[10px] font-bold uppercase text-slate-400">{item.modelo}</span>
                      </p>
                      <p className="text-[11px] text-slate-500 font-medium truncate">
                        {item.cliente || "Cliente"} · {item.produto || "—"}
                      </p>
                      <p className="text-[10px] text-slate-400 font-semibold truncate flex items-center gap-1">
                        <MapPin className="w-3 h-3 shrink-0" />
                        {item.local || "—"}
                        {item.unidade ? ` · ${item.unidade}` : ""}
                        {item.data_prevista ? ` · entrega ${dataBR(item.data_prevista)}` : ""}
                      </p>
                    </div>

                    <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border shrink-0 ${status.cls}`}>
                      {status.label}
                    </span>

                    {item.pdf_url ? (
                      <button
                        type="button"
                        onClick={() => setPdfAberto({ url: item.pdf_url, numero: item.numero_pedido })}
                        title="Abrir o PDF do pedido (Central PCP)"
                        className="shrink-0 inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-1 rounded border border-slate-200 bg-white text-slate-600 hover:border-rose-300 hover:text-rose-700 transition-colors"
                      >
                        <FileText className="w-3.5 h-3.5" /> PDF
                      </button>
                    ) : (
                      <span className="shrink-0 text-[10px] font-bold uppercase px-2 py-1 rounded border border-slate-100 text-slate-300">
                        Sem PDF
                      </span>
                    )}

                    <div className="shrink-0 w-24 text-right">
                      <p className="text-sm font-black text-slate-800">{fmt(item.metros)} m</p>
                      {item.pronto ? (
                        <p className="text-[10px] font-bold uppercase text-emerald-600 flex items-center justify-end gap-1">
                          <CheckCircle2 className="w-3 h-3" /> Perfilado
                        </p>
                      ) : (
                        <p className="text-[10px] font-bold uppercase text-amber-600 flex items-center justify-end gap-1">
                          <Clock className="w-3 h-3" /> Na fila
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] font-bold">
          <span className="text-slate-500">
            {itens.length} pedido(s) · {fmt(total)} m para colar
          </span>
          <span className="flex items-center gap-1.5 text-emerald-600">
            <CheckCircle2 className="w-3.5 h-3.5" /> {fmt(prontos)} m já perfilados
          </span>
        </div>
      </DialogContent>

      <VisualizadorPdfModal
        open={!!pdfAberto}
        onOpenChange={(v) => !v && setPdfAberto(null)}
        pdfUrl={pdfAberto?.url || ""}
        numeroPedido={pdfAberto?.numero || ""}
      />
    </Dialog>
  );
}