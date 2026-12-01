import React, { useMemo } from "react";
import { Trophy, Ruler, Factory } from "lucide-react";
import { calcularMetrosPedido } from "@/lib/metrosHelper";

const fmt = (n) => (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 0 });
const fmtDec = (n) => (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 });

const MEDALHA = ["bg-amber-100 text-amber-800 border-amber-300", "bg-slate-100 text-slate-700 border-slate-300", "bg-orange-100 text-orange-800 border-orange-300"];

function tempoProducaoSeg(o) {
  const colagem = String(o?.maquina || "").toUpperCase() === "COLAGEM";
  const seg = colagem
    ? Number(o?.tempo_colagem_seg) || Number(o?.tempo_producao_seg) || 0
    : Number(o?.tempo_producao_seg) || Number(o?.tempo_colagem_seg) || 0;
  return seg;
}

/**
 * Raio-X por máquina: ranking de quem mais tirou telha (metros perfilados) no período.
 */
export default function RaioXMaquinasTelhas({ ordens = [], maquinas = [] }) {
  const ranking = useMemo(() => {
    const finalizados = (ordens || []).filter((o) => o?.status === "finalizado");
    const linhas = maquinas
      .filter((m) => m.id !== "COLAGEM")
      .map((m) => {
        const doMaquina = finalizados.filter((o) => String(o.maquina || "") === m.id);
        const metros = doMaquina.reduce((soma, o) => soma + calcularMetrosPedido(o), 0);
        const seg = doMaquina.reduce((soma, o) => soma + tempoProducaoSeg(o), 0);
        const horas = seg / 3600;
        return {
          ...m,
          metros,
          pedidos: doMaquina.length,
          horas,
          metrosPorHora: horas > 0 ? metros / horas : 0,
        };
      })
      .sort((a, b) => b.metros - a.metros);
    const total = linhas.reduce((soma, l) => soma + l.metros, 0);
    return { linhas, total, maior: linhas[0]?.metros || 0 };
  }, [ordens, maquinas]);

  if (ranking.total <= 0) return null;

  return (
    <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <div className="w-9 h-9 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600">
            <Factory className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base font-black text-slate-900 tracking-tight">Raio-X por Máquina</h2>
            <p className="text-[11px] text-slate-500 font-medium">
              Quem mais tirou telha no período selecionado
            </p>
          </div>
        </div>
        <div className="text-right">
          <p className="text-lg font-black text-slate-800 leading-tight">{fmt(ranking.total)} m</p>
          <p className="text-[11px] text-slate-500 font-medium flex items-center gap-1 justify-end">
            <Ruler className="w-3 h-3" /> total tirado nas perfiladeiras
          </p>
        </div>
      </div>

      <div className="divide-y divide-slate-100">
        {ranking.linhas.map((m, i) => {
          const pct = ranking.total > 0 ? (m.metros / ranking.total) * 100 : 0;
          const largura = ranking.maior > 0 ? (m.metros / ranking.maior) * 100 : 0;
          const lider = i === 0 && m.metros > 0;
          return (
            <div key={m.id} className={`px-4 sm:px-5 py-3 ${lider ? "bg-amber-50/40" : ""}`}>
              <div className="flex items-center gap-3">
                <span
                  className={`w-7 h-7 shrink-0 rounded-lg border flex items-center justify-center text-[11px] font-black ${
                    MEDALHA[i] || "bg-white text-slate-400 border-slate-200"
                  }`}
                >
                  {i + 1}º
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm font-bold text-slate-800 truncate">{m.label}</p>
                    {lider && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-black uppercase tracking-wide text-amber-800 bg-amber-100 border border-amber-200 rounded-full px-2 py-0.5">
                        <Trophy className="w-3 h-3" /> Mais tirou telha
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{ width: `${Math.max(largura, m.metros > 0 ? 3 : 0)}%`, backgroundColor: m.hex }}
                    />
                  </div>
                </div>
                <div className="text-right shrink-0 w-32">
                  <p className="text-sm font-black text-slate-800 leading-tight">{fmt(m.metros)} m</p>
                  <p className="text-[11px] font-semibold text-slate-500">{fmtDec(pct)}% do total</p>
                </div>
                <div className="hidden sm:block text-right shrink-0 w-36">
                  <p className="text-[11px] font-bold text-slate-600">{m.pedidos} pedidos</p>
                  <p className="text-[11px] font-medium text-slate-400">
                    {m.metrosPorHora > 0 ? `${fmtDec(m.metrosPorHora)} m/h` : "sem tempo apontado"}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}