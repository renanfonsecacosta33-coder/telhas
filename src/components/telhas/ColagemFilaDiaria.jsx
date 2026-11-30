import React from "react";
import { Snowflake } from "lucide-react";

const fmt = (n) => (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 0 });

const diaSemana = (iso) => {
  const [ano, mes, dia] = String(iso || "").slice(0, 10).split("-").map(Number);
  if (!ano) return "";
  return new Date(ano, (mes || 1) - 1, dia || 1, 12)
    .toLocaleDateString("pt-BR", { weekday: "short" })
    .replace(".", "");
};

const dataCurta = (iso) => {
  const [, mes, dia] = String(iso || "").slice(0, 10).split("-");
  return `${dia}/${mes}`;
};

/** Mostra, dia a dia, quantos metros estão esperando para colar. */
export default function ColagemFilaDiaria({ dias = [], prontos = 0, total = 0 }) {
  if (!dias.length) return null;
  const pico = Math.max(...dias.map((d) => Number(d.fila) || 0), 1);
  const anterior = (i) => (i > 0 ? Number(dias[i - 1].fila) || 0 : Number(dias[0].fila) || 0);

  return (
    <div className="pt-2 border-t border-slate-100">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
          <Snowflake className="w-3.5 h-3.5 text-rose-400" /> Fila de colagem por dia
        </span>
        <span className="text-[10px] font-semibold text-slate-400">
          hoje: {fmt(prontos)} m já perfilados esperando colar · {fmt(total)} m no total
        </span>
      </div>

      <div className="rounded-xl border border-slate-200 overflow-hidden">
        <div className="grid grid-cols-[92px_74px_74px_1fr_86px] gap-2 px-3 py-1.5 bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
          <span>Dia</span>
          <span className="text-right">Perfilado</span>
          <span className="text-right">Colado</span>
          <span>Fila</span>
          <span className="text-right">Esperando</span>
        </div>
        <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
          {dias.map((d, i) => {
            const fila = Number(d.fila) || 0;
            const crescendo = i > 0 && fila > anterior(i);
            return (
              <div
                key={`${d.data}-${i}`}
                className={`grid grid-cols-[92px_74px_74px_1fr_86px] gap-2 px-3 py-1.5 items-center text-[11px] ${
                  d.hoje ? "bg-rose-50/60" : "bg-white"
                }`}
              >
                <span className="font-bold text-slate-600">
                  {d.hoje ? (
                    <span className="text-rose-700">hoje</span>
                  ) : (
                    <>
                      <span className="text-slate-400 capitalize">{diaSemana(d.data)}</span> {dataCurta(d.data)}
                    </>
                  )}
                </span>
                <span className="text-right font-semibold text-blue-700">{d.hoje ? "—" : fmt(d.entrada)}</span>
                <span className="text-right font-semibold text-emerald-700">{d.hoje ? "—" : fmt(d.saida)}</span>
                <span className="h-2 rounded-full bg-slate-100 overflow-hidden">
                  <span
                    className={`block h-full rounded-full ${crescendo ? "bg-rose-400" : "bg-slate-400"}`}
                    style={{ width: `${Math.max(2, (fila / pico) * 100)}%` }}
                  />
                </span>
                <span className={`text-right font-black ${crescendo ? "text-rose-700" : "text-slate-800"}`}>
                  {fmt(fila)} m
                </span>
              </div>
            );
          })}
        </div>
      </div>
      <p className="text-[10px] text-slate-400 font-medium mt-1">
        Entra o que a perfilagem tira por dia (só a parte que passa pela colagem) e sai o que a colagem cola por dia.
        Fila em rosa = dia em que a espera cresce.
      </p>
    </div>
  );
}