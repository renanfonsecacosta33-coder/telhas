import React from "react";
import { ArrowRight } from "lucide-react";

const fmt = (n) => (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 0 });
const fmtDec = (n) => (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const dataBR = (iso) => {
  if (!iso) return "sem base";
  const [ano, mes, dia] = String(iso).slice(0, 10).split("-");
  return `${dia}/${mes}/${ano}`;
};

const TONS = {
  blue: {
    icone: "bg-blue-50 border-blue-100 text-blue-600",
    linha: "border-blue-300",
    ponto: "bg-blue-500",
  },
  rose: {
    icone: "bg-rose-50 border-rose-100 text-rose-600",
    linha: "border-rose-300",
    ponto: "bg-rose-500",
  },
};

export default function ProjecaoTrilha({
  titulo,
  icone: Icone,
  tom = "blue",
  metros = 0,
  ritmoDia = 0,
  opsDia = 0,
  dias = null,
  data = null,
  extra = "",
  detalhe = "",
}) {
  const cores = TONS[tom] || TONS.blue;

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${cores.icone}`}>
            <Icone className="w-4 h-4" />
          </span>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">{titulo}</p>
            <p className="text-lg font-black text-slate-800 leading-tight">{fmt(metros)} m</p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-base font-black text-slate-800 leading-tight">
            {dias === null ? "—" : fmt(dias)} dias úteis
          </p>
          <p className="text-[11px] font-bold text-slate-500">{dataBR(data)}</p>
        </div>
      </div>

      <div className="mt-3 flex items-center gap-2">
        <span className="w-2 h-2 rounded-full bg-slate-400 shrink-0" />
        <span className="text-[9px] font-bold uppercase tracking-wide text-slate-400">hoje</span>
        <div className={`flex-1 border-t-2 border-dashed ${cores.linha}`} />
        <ArrowRight className="w-3 h-3 text-slate-400" />
        <span className={`w-2 h-2 rounded-full shrink-0 ${cores.ponto}`} />
        <span className="text-[9px] font-bold uppercase tracking-wide text-slate-400">previsão</span>
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-semibold text-slate-600">
        <span>{fmtDec(ritmoDia)} m/dia útil</span>
        <span className="text-slate-300">•</span>
        <span>{fmtDec(opsDia)} OPs/dia</span>
        {extra && (
          <>
            <span className="text-slate-300">•</span>
            <span className="text-emerald-700">{extra}</span>
          </>
        )}
      </div>

      {detalhe && <p className="text-[10px] text-slate-400 mt-1 font-medium">{detalhe}</p>}
    </div>
  );
}