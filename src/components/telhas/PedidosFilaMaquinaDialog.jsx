import React, { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import VisualizadorPdfModal from "@/components/pcp/VisualizadorPdfModal";
import { Factory, Gauge, FileText, Clock } from "lucide-react";

const fmt = (n) => (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 0 });
const fmtDec = (n) => (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 });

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
  aguardando_material: { label: "Sem material", cls: "bg-rose-50 text-rose-700 border-rose-200" },
};

/** Lista os pedidos pendentes de uma máquina ou modelo clicado na Projeção de Conclusão. */
export default function PedidosFilaMaquinaDialog({ grupo, onClose }) {
  const [pdfAberto, setPdfAberto] = useState(null);
  const itens = grupo?.itens || [];
  const total = itens.reduce((soma, i) => soma + (Number(i.metros) || 0), 0);
  const Icone = grupo?.origem === "modelo" ? Gauge : Factory;

  return (
    <Dialog open={!!grupo} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="w-9 h-9 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
              <Icone className="w-4 h-4" />
            </span>
            {grupo?.titulo || "Fila de Produção"}
          </DialogTitle>
          <DialogDescription>
            {itens.length} item(ns) · <strong className="text-slate-700">{fmt(total)} m</strong> na fila
            {grupo?.mHMedido > 0 && (
              <>
                {" "}· velocidade saneada <strong className="text-slate-700">{fmtDec(grupo.mHMedido)} m/h</strong>
                {grupo?.horasEstimadas !== null && grupo?.horasEstimadas !== undefined && (
                  <> (~{fmtDec(grupo.horasEstimadas)}h de operação)</>
                )}
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        <div className="overflow-y-auto -mx-2 px-2">
          {itens.length === 0 ? (
            <p className="text-sm text-slate-500 py-8 text-center">Nenhum pedido pendente nesta fila.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {itens.map((item) => {
                const status = STATUS[item.status] || {
                  label: item.status || "—",
                  cls: "bg-slate-100 text-slate-600 border-slate-200",
                };
                return (
                  <div key={item.id} className="py-2.5 flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-slate-800 truncate">
                        #{item.numero_pedido || "—"}
                        <span className="ml-2 text-[11px] font-semibold text-slate-400 uppercase">{item.modelo}</span>
                        {item.maquina && (
                          <span className="ml-1.5 text-[10px] font-bold text-indigo-600 uppercase">{item.maquina}</span>
                        )}
                      </p>
                      <p className="text-[11px] text-slate-500 font-medium truncate">
                        {item.cliente || "Cliente"} · {item.produto || "—"}
                      </p>
                      <p className="text-[10px] text-slate-400 font-semibold truncate">
                        {item.unidade || "—"} · entrega {dataBR(item.data_prevista)}
                      </p>
                    </div>
                    {item.pdf_url ? (
                      <button
                        type="button"
                        onClick={() => setPdfAberto({ url: item.pdf_url, numero: item.numero_pedido })}
                        title="Abrir o PDF do pedido (Central PCP)"
                        className="shrink-0 inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-1 rounded border border-slate-200 bg-white text-slate-600 hover:border-indigo-300 hover:text-indigo-700 transition-colors cursor-pointer"
                      >
                        <FileText className="w-3.5 h-3.5" /> PDF
                      </button>
                    ) : (
                      <span className="shrink-0 text-[10px] font-bold uppercase px-2 py-1 rounded border border-slate-100 text-slate-300">
                        Sem PDF
                      </span>
                    )}
                    <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded border shrink-0 ${status.cls}`}>
                      {status.label}
                    </span>
                    <p className="text-sm font-black text-slate-800 w-20 text-right shrink-0">{fmt(item.metros)} m</p>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] font-bold">
          <span className="text-slate-500">
            {itens.length} item(ns) · {fmt(total)} m pendentes
          </span>
          {grupo?.horasEstimadas !== null && grupo?.horasEstimadas !== undefined && (
            <span className="flex items-center gap-1.5 text-indigo-700">
              <Clock className="w-3.5 h-3.5" /> ~{fmtDec(grupo.horasEstimadas)}h (~{fmtDec(grupo.turnosEstimados)} turnos de 8h)
            </span>
          )}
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
