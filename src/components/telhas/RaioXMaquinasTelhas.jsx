import React, { useMemo } from "react";
import { Trophy, Ruler, Factory } from "lucide-react";
import { calcularMetrosPedido } from "@/lib/metrosHelper";
import {
  contabilizaNaPerfilagem,
  jaPerfilada,
  maquinaPerfilagemDaOp,
  normalizarNomeMaquina,
  velocidadeAmostraValida,
} from "@/lib/regrasEtapasTelhas";

const fmt = (n) => (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 0 });
const fmtDec = (n) => (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 });

const MEDALHA = ["bg-amber-100 text-amber-800 border-amber-300", "bg-slate-100 text-slate-700 border-slate-300", "bg-orange-100 text-orange-800 border-orange-300"];

const norm = (v) => normalizarNomeMaquina(v) || String(v || "").trim().toUpperCase();

/**
 * Raio-X por máquina: ranking de quem mais tirou telha (metros perfilados) no período.
 * - Exclui `colagem_final` de Bandeja para não contar a chapa superior 2x.
 * - Inclui OPs já perfiladas no período (finalizadas ou em aguardando_colagem / CUMEEIRA).
 * - Calcula m/h apenas com amostras válidas de tempo de perfilagem (sem outliers).
 */
export default function RaioXMaquinasTelhas({ ordens = [], maquinas = [] }) {
  const ranking = useMemo(() => {
    const perfiladas = (ordens || []).filter(
      (o) =>
        o &&
        o.status !== "cancelado" &&
        contabilizaNaPerfilagem(o) &&
        (o.status === "finalizado" || jaPerfilada(o))
    );
    const perfiladeiras = maquinas.filter((m) => m.id !== "COLAGEM");
    const ids = new Set(perfiladeiras.map((m) => norm(m.id)));

    const perfiladeiraDoPedido = (o) => {
      const maq = norm(maquinaPerfilagemDaOp(o));
      return ids.has(maq) ? maq : null;
    };

    const acumulado = {};
    perfiladas.forEach((o) => {
      const metros = calcularMetrosPedido(o);
      if (!(metros > 0)) return;
      const chave = perfiladeiraDoPedido(o) || "SEM_MAQUINA";
      const b = acumulado[chave] || (acumulado[chave] = { metros: 0, pedidos: 0, metrosVel: 0, segVel: 0 });
      b.metros += metros;
      b.pedidos += 1;
      const segPerf = Number(o?.tempo_producao_seg) || 0;
      if (velocidadeAmostraValida(metros, segPerf, false)) {
        b.metrosVel += metros;
        b.segVel += segPerf;
      }
    });

    const montar = (m, b) => {
      const horas = b.segVel / 3600;
      return {
        ...m,
        metros: b.metros,
        pedidos: b.pedidos,
        horas,
        metrosPorHora: horas > 0 ? b.metrosVel / horas : 0,
      };
    };
    const vazio = { metros: 0, pedidos: 0, metrosVel: 0, segVel: 0 };
    const linhas = perfiladeiras
      .map((m) => montar(m, acumulado[norm(m.id)] || vazio))
      .filter((m) => m.metros > 0 || m.pedidos > 0);
    if (acumulado.SEM_MAQUINA && acumulado.SEM_MAQUINA.metros > 0) {
      linhas.push(
        montar({ id: "SEM_MAQUINA", label: "Sem perfiladeira definida", short: "—", hex: "#94a3b8" }, acumulado.SEM_MAQUINA)
      );
    }
    linhas.sort((a, b) => b.metros - a.metros);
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