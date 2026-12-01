import React, { useState } from "react";
import { Calculator, ChevronDown, ChevronRight } from "lucide-react";

const fmt = (n) => (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 0 });
const fmtDec = (n) => (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 });

const dataBR = (iso) => {
  if (!iso) return "—";
  const [ano, mes, dia] = String(iso).slice(0, 10).split("-");
  return `${dia}/${mes}/${ano}`;
};

/** Abre a memória de cálculo: base real das datas (filial) e velocidade saneada por máquina. */
export default function CalculoProjecaoDetalhe({
  geral = null,
  maquinas = [],
  colagemVel = null,
  jornada = 8,
  inicioISO,
}) {
  const [aberto, setAberto] = useState(false);

  return (
    <div className="pt-2 border-t border-slate-100">
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-600 hover:text-indigo-700 cursor-pointer"
      >
        {aberto ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
        <Calculator className="w-3.5 h-3.5 text-slate-400" /> Como a projeção é calculada
      </button>

      {aberto && (
        <div className="mt-2 space-y-3">
          {/* Tabela 1: Base das Datas (Ritmo Real da Filial) */}
          {geral && (
            <div className="overflow-x-auto rounded-xl border border-slate-200">
              <div className="px-2.5 py-1.5 bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wide text-slate-600">
                1. Base das datas (ritmo real entregue pela filial · seg–sex, {jornada}h/dia)
              </div>
              <table className="w-full text-[11px]">
                <thead className="bg-slate-50/70 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="text-left px-2.5 py-1.5">Etapa</th>
                    <th className="text-right px-2.5 py-1.5">Fila (m)</th>
                    <th className="text-right px-2.5 py-1.5">Ritmo real</th>
                    <th className="text-right px-2.5 py-1.5">Dias c/ registro</th>
                    <th className="text-right px-2.5 py-1.5">Dias úteis</th>
                    <th className="text-right px-2.5 py-1.5">Previsão</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr className="bg-white">
                    <td className="px-2.5 py-1.5 font-bold uppercase tracking-wide text-blue-700">PERFILAGEM</td>
                    <td className="px-2.5 py-1.5 text-right text-slate-700 font-semibold">{fmt(geral.perfilagem?.fila)}</td>
                    <td className="px-2.5 py-1.5 text-right font-bold text-slate-800">
                      {fmtDec(geral.perfilagem?.ritmoDia)} m/dia
                    </td>
                    <td className="px-2.5 py-1.5 text-right text-slate-500">{fmt(geral.perfilagem?.diasRegistro)}</td>
                    <td className="px-2.5 py-1.5 text-right font-bold text-indigo-700">
                      {geral.perfilagem?.dias === null ? "—" : fmt(geral.perfilagem?.dias)}
                    </td>
                    <td className="px-2.5 py-1.5 text-right text-slate-700 font-semibold">{dataBR(geral.perfilagem?.data)}</td>
                  </tr>
                  <tr className="bg-rose-50/50">
                    <td className="px-2.5 py-1.5 font-bold uppercase tracking-wide text-rose-700">COLAGEM</td>
                    <td className="px-2.5 py-1.5 text-right text-slate-700 font-semibold">{fmt(geral.colagem?.fila)}</td>
                    <td className="px-2.5 py-1.5 text-right font-bold text-slate-800">
                      {fmtDec(geral.colagem?.ritmoDia)} m/dia
                    </td>
                    <td className="px-2.5 py-1.5 text-right text-slate-500">{fmt(geral.colagem?.diasRegistro)}</td>
                    <td className="px-2.5 py-1.5 text-right font-bold text-rose-700">
                      {geral.colagem?.dias === null ? "—" : fmt(geral.colagem?.dias)}
                    </td>
                    <td className="px-2.5 py-1.5 text-right text-slate-700 font-semibold">{dataBR(geral.colagem?.data)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          )}

          {/* Tabela 2: Velocidade Saneada e Carga por Máquina */}
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <div className="px-2.5 py-1.5 bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wide text-slate-600">
              2. Carga e velocidade saneada por máquina (Σ metros ÷ Σ horas rodando · sem outliers)
            </div>
            <table className="w-full text-[11px]">
              <thead className="bg-slate-50/70 text-[10px] font-bold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="text-left px-2.5 py-1.5">Máquina</th>
                  <th className="text-right px-2.5 py-1.5">OPs válidas</th>
                  <th className="text-right px-2.5 py-1.5">m/h rodando</th>
                  <th className="text-right px-2.5 py-1.5">Fila (m)</th>
                  <th className="text-right px-2.5 py-1.5">Horas est.</th>
                  <th className="text-right px-2.5 py-1.5">Turnos ({jornada}h)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {maquinas.map((m) => (
                  <tr key={`${m.nome}-${m.tipo}`} className="bg-white">
                    <td className="px-2.5 py-1.5 font-bold uppercase tracking-wide text-slate-700">
                      {m.nome}
                      {m.tipo === "acabamento" && (
                        <span className="ml-1.5 text-[9px] font-bold text-amber-700 bg-amber-100 px-1 py-0.5 rounded">
                          Acabamento
                        </span>
                      )}
                    </td>
                    <td className="px-2.5 py-1.5 text-right text-slate-500">
                      {m.amostras > 0 ? fmt(m.amostras) : "—"}
                    </td>
                    <td className="px-2.5 py-1.5 text-right text-slate-700 font-semibold">
                      {m.mHMedido > 0 ? fmtDec(m.mHMedido) : <span className="text-slate-400">—</span>}
                    </td>
                    <td className="px-2.5 py-1.5 text-right text-slate-600">{m.fila > 0 ? fmt(m.fila) : "—"}</td>
                    <td className="px-2.5 py-1.5 text-right font-bold text-indigo-700">
                      {m.horasEstimadas !== null ? `${fmtDec(m.horasEstimadas)}h` : "—"}
                    </td>
                    <td className="px-2.5 py-1.5 text-right text-slate-600">
                      {m.turnosEstimados !== null ? fmtDec(m.turnosEstimados) : "—"}
                    </td>
                  </tr>
                ))}
                {colagemVel && (
                  <tr className="bg-rose-50/50">
                    <td className="px-2.5 py-1.5 font-bold uppercase tracking-wide text-rose-700">COLAGEM</td>
                    <td className="px-2.5 py-1.5 text-right text-slate-500">
                      {colagemVel.amostras > 0 ? fmt(colagemVel.amostras) : "—"}
                    </td>
                    <td className="px-2.5 py-1.5 text-right text-slate-700 font-semibold">
                      {colagemVel.mHMedido > 0 ? fmtDec(colagemVel.mHMedido) : <span className="text-slate-400">—</span>}
                    </td>
                    <td className="px-2.5 py-1.5 text-right text-slate-600">{fmt(colagemVel.fila)}</td>
                    <td className="px-2.5 py-1.5 text-right font-bold text-rose-700">
                      {colagemVel.horasEstimadas !== null ? `${fmtDec(colagemVel.horasEstimadas)}h` : "—"}
                    </td>
                    <td className="px-2.5 py-1.5 text-right text-slate-600">
                      {colagemVel.turnosEstimados !== null ? fmtDec(colagemVel.turnosEstimados) : "—"}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <ul className="text-[10px] text-slate-500 font-medium space-y-0.5 list-disc pl-4">
            <li>
              <strong>Ritmo real (m/dia útil)</strong>: metros efetivamente entregues ÷ dias úteis com apontamento desde{" "}
              {dataBR(inicioISO)} (seg–sex, excluindo sábados, domingos e feriados). Já embute setups, trocas de bobina e
              revezamento de operadores.
            </li>
            <li>
              <strong>Colagem</strong>: a simulação dia a dia garante que a colagem só consome o que já está perfilado ou
              vai entrando da perfilagem na proporção real pendente.
            </li>
            <li>
              <strong>m/h rodando (por máquina)</strong>: total de metros válidos ÷ total de horas válidas com a máquina
              rodando (descarta apontamentos &lt; 1 min, &gt; 12h ou velocidades fisicamente impossíveis).
            </li>
            <li>
              <strong>Dupla/tripla contagem eliminada</strong>: telhas já perfiladas não entram na perfilagem, tríades de
              Bandeja contam 1x na colagem e Cumeeiras já perfiladas aparecem apenas no acabamento da máquina CUMEEIRA.
            </li>
          </ul>
        </div>
      )}
    </div>
  );
}
