import React, { useMemo, useState } from "react";
import { Ruler, Boxes, AlertTriangle, CheckCircle2, Palette, Globe2 } from "lucide-react";
import { resumirTelhasAProduzir } from "@/lib/telhaProducaoResumoHelper";
import PedidosPorGrupoTelhaDialog from "@/components/telhas/PedidosPorGrupoTelhaDialog";

const fmt = (n) => (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 0 });

const ORIGEM_COR = {
  Nacional: "bg-emerald-50 text-emerald-800 border-emerald-200",
  Importada: "bg-violet-50 text-violet-800 border-violet-200",
  "Pré Pintada": "bg-amber-50 text-amber-900 border-amber-200",
  "Qualquer origem": "bg-slate-50 text-slate-700 border-slate-200",
  "A definir": "bg-amber-50 text-amber-900 border-amber-200",
};

const COR_DOT = {
  NATURAL: "#b8bcc2",
  BRANCO: "#f8fafc",
  PRETO: "#111827",
  GRAFITE: "#4b5563",
  CINZA: "#9ca3af",
  VERMELHO: "#dc2626",
  AZUL: "#2563eb",
  VERDE: "#16a34a",
  AMARELO: "#facc15",
  CERAMICA: "#c2410c",
  MARROM: "#78350f",
  BEGE: "#e7d8b1",
  PALHA: "#e3c68b",
  TERRACOTA: "#b45309",
};

const dotDe = (cor) => COR_DOT[cor] || "#94a3b8";

export default function MetrosTelhaProducaoCard({ pedidos = [], pedidosOdoo = [], bobinas = [] }) {
  const resumo = useMemo(
    () => resumirTelhasAProduzir({ pedidos, pedidosOdoo, bobinas }),
    [pedidos, pedidosOdoo, bobinas]
  );
  const [grupo, setGrupo] = useState(null);

  return (
    <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
      <div className="p-4 sm:p-5 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center gap-4">
          <div className="flex items-center gap-4 lg:min-w-[260px]">
            <div className="w-12 h-12 rounded-2xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600 shrink-0">
              <Ruler className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Telhas a Produzir</p>
              <div className="flex items-baseline gap-1.5">
                <span className="text-3xl font-black text-blue-700 tracking-tight">{fmt(resumo.total)}</span>
                <span className="text-xs font-bold text-slate-400">metros</span>
              </div>
              <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                {resumo.qtd} item(ns) pendente(s) em {resumo.porModelo.length} modelo(s)
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 flex-1">
            {resumo.porModelo.map((m) => (
              <div key={m.label} className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 flex flex-col min-w-[110px]">
                <span className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{m.label}</span>
                <span className="text-base font-black text-slate-800 leading-tight">{fmt(m.metros)} m</span>
              </div>
            ))}
            {resumo.porModelo.length === 0 && (
              <p className="text-xs text-slate-400 font-medium">Nenhuma telha pendente de produção.</p>
            )}
          </div>

          <div className="flex flex-col gap-1.5 lg:items-end shrink-0">
            <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1">
              <Boxes className="w-3.5 h-3.5" />
              {fmt(resumo.estoqueMetros)} m disponíveis ({resumo.estoqueBobinas} bobinas)
            </div>
            {resumo.faltandoMetros > 0 ? (
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-rose-600">
                <AlertTriangle className="w-3.5 h-3.5" />
                Faltam {fmt(resumo.faltandoMetros)} m de bobina
              </div>
            ) : (
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-600">
                <CheckCircle2 className="w-3.5 h-3.5" /> Estoque cobre a produção
              </div>
            )}
          </div>
        </div>

        {resumo.porOrigem.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mr-1">
              <Globe2 className="w-3.5 h-3.5 text-slate-400" /> Por origem
            </span>
            {resumo.porOrigem.map((o) => (
              <button
                type="button"
                key={o.label}
                onClick={() => setGrupo({ tipo: "Origem", ...o })}
                title="Ver os pedidos desta origem"
                className={`px-3 py-1.5 rounded-xl border flex items-center gap-2 text-left transition-shadow hover:shadow-sm cursor-pointer ${ORIGEM_COR[o.label] || "bg-slate-50 text-slate-700 border-slate-200"}`}
              >
                <span className="text-[11px] font-bold uppercase tracking-wide">{o.label}</span>
                <span className="text-sm font-black leading-none">{fmt(o.metros)} m</span>
                <span className={`text-[11px] font-semibold ${o.estoque >= o.metros ? "opacity-80" : "text-rose-600"}`}>
                  estoque {fmt(o.estoque)} m / {o.bobinas} bob.
                </span>
              </button>
            ))}
          </div>
        )}

        {resumo.porCor.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mr-1">
              <Palette className="w-3.5 h-3.5 text-slate-400" /> Por cor
            </span>
            {resumo.porCor.map((c) => (
              <button
                type="button"
                key={c.label}
                onClick={() => setGrupo({ tipo: "Cor", ...c })}
                title="Ver os pedidos desta cor"
                className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white flex items-center gap-2 text-left transition-shadow hover:shadow-sm cursor-pointer"
              >
                <span
                  className="w-2.5 h-2.5 rounded-full border border-slate-300 shrink-0"
                  style={{ backgroundColor: dotDe(c.label) }}
                />
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-700">{c.label}</span>
                <span className="text-sm font-black leading-none text-slate-800">{fmt(c.metros)} m</span>
                <span className={`text-[11px] font-semibold ${c.estoque >= c.metros ? "text-emerald-700" : "text-rose-600"}`}>
                  estoque {fmt(c.estoque)} m / {c.bobinas} bob.
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <PedidosPorGrupoTelhaDialog grupo={grupo} onClose={() => setGrupo(null)} />
    </div>
  );
}