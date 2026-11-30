import React, { useState } from "react";
import { Calculator, ChevronDown, ChevronRight } from "lucide-react";

const fmt = (n) => (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 0 });
const fmtDec = (n) => (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 });

const dataBR = (iso) => {
  if (!iso) return "—";
  const [ano, mes, dia] = String(iso).slice(0, 10).split("-");
  return `${dia}/${mes}/${ano}`;
};

/** Abre a memória de cálculo: de onde vem cada m/h, cada m/dia e cada prazo. */
export default function CalculoProjecaoDetalhe({ maquinas = [], colagem = null, jornada = 7, inicioISO }) {
  const [aberto, setAberto] = useState(false);

  return (
    <div className="pt-2 border-t border-slate-100">
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 hover:text-indigo-700"
      >
        {aberto ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        <Calculator className="w-3.5 h-3.5 text-slate-400" /> Como a projeção é calculada
      </button>

      {aberto && (
        <div className="mt-2 space-y-2">
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <table className="w-full text-[11px]">
              <thead className="bg-slate-50 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="text-left px-2.5 py-1.5">Etapa</th>
                  <th className="text-right px-2.5 py-1.5">OPs com tempo</th>
                  <th className="text-right px-2.5 py-1.5">m/h rodando</th>
                  <th className="text-right px-2.5 py-1.5">× {jornada}h</th>
                  <th className="text-right px-2.5 py-1.5">Fila (m)</th>
                  <th className="text-right px-2.5 py-1.5">Dias úteis</th>
                  <th className="text-right px-2.5 py-1.5">Previsão</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {maquinas.map((m) => (
                  <tr key={m.nome} className="bg-white">
                    <td className="px-2.5 py-1.5 font-bold uppercase tracking-wide text-slate-700">{m.nome}</td>
                    <td className="px-2.5 py-1.5 text-right text-slate-500">
                      {m.amostras > 0 ? fmt(m.amostras) : "—"}
                    </td>
                    <td className="px-2.5 py-1.5 text-right text-slate-600">
                      {m.mHMedido > 0 ? fmtDec(m.mHMedido) : <span className="text-slate-400">média</span>}
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-bold text-slate-800">
                      {fmtDec(m.metrosPorDiaTrabalhado)} m/dia
                    </td>
                    <td className="px-2.5 py-1.5 text-right text-slate-600">{m.fila > 0 ? fmt(m.fila) : "—"}</td>
                    <td className="px-2.5 py-1.5 text-right font-bold text-indigo-700">
                      {m.dias === null ? "—" : fmt(m.dias)}
                    </td>
                    <td className="px-2.5 py-1.5 text-right text-slate-600">{dataBR(m.data)}</td>
                  </tr>
                ))}
                {colagem && (
                  <tr className="bg-rose-50/60">
                    <td className="px-2.5 py-1.5 font-bold uppercase tracking-wide text-rose-700">COLAGEM</td>
                    <td className="px-2.5 py-1.5 text-right text-slate-500">
                      {colagem.amostras > 0 ? fmt(colagem.amostras) : "—"}
                    </td>
                    <td className="px-2.5 py-1.5 text-right text-slate-600">
                      {colagem.mHMedido > 0 ? fmtDec(colagem.mHMedido) : <span className="text-slate-400">média</span>}
                    </td>
                    <td className="px-2.5 py-1.5 text-right font-bold text-slate-800">
                      {fmtDec(colagem.metrosPorDiaTrabalhado)} m/dia
                    </td>
                    <td className="px-2.5 py-1.5 text-right text-slate-600">{fmt(colagem.fila)}</td>
                    <td className="px-2.5 py-1.5 text-right font-bold text-rose-700">
                      {colagem.dias === null ? "—" : fmt(colagem.dias)}
                    </td>
                    <td className="px-2.5 py-1.5 text-right text-slate-600">{dataBR(colagem.data)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <ul className="text-[10px] text-slate-500 font-medium space-y-0.5 list-disc pl-4">
            <li>
              <strong>m/h rodando</strong>: metros das OPs finalizadas ÷ horas com a máquina rodando, desde{" "}
              {dataBR(inicioISO)}. Parada e setup não entram, por isso a máquina não fica "lenta" por falta de pedido.
            </li>
            <li>
              <strong>m/dia</strong>: m/h × {jornada}h de jornada (8h às 16h com 1h de almoço).
            </li>
            <li>
              <strong>Dias úteis</strong>: fila acumulada da máquina ÷ m/dia, arredondado para cima. As máquinas
              rodam em paralelo, então a perfilagem termina quando a mais carregada termina.
            </li>
            <li>
              <strong>Colagem</strong>: a fila é o que falta colar (perfilado + ainda a perfilar) e o prazo usa a
              velocidade da colagem rodando, porque a espera por material perfilado não é falta de capacidade dela.
            </li>
            <li>Máquina sem tempo registrado no período usa a média por dia trabalhado da fábrica.</li>
          </ul>
        </div>
      )}
    </div>
  );
}