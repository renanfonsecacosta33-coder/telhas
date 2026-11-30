import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Timer, Gauge, Snowflake, Ruler, TrendingUp, TrendingDown, AlertTriangle, ChevronRight, Activity } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { hojeLocalISO } from "@/lib/dataLocal";
import { resumirTelhasAProduzir } from "@/lib/telhaProducaoResumoHelper";
import { resumirColagem } from "@/lib/colagemResumoHelper";
import {
  agregarDias,
  calcularRitmoDeDias,
  aplicarVelocidadesMaquinas,
  medirVelocidadesMaquinas,
  inicioJanelaRitmo,
  projetarConclusao,
  projetarFilaPorMaquina,
  simularFilaColagem,
  HORAS_POR_DIA_UTIL,
} from "@/lib/projecaoTelhas";
import ProjecaoTrilha from "./ProjecaoTrilha";
import ColagemFilaDiaria from "./ColagemFilaDiaria";
import CalculoProjecaoDetalhe from "./CalculoProjecaoDetalhe";

const fmt = (n) => (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 0 });
const fmtDec = (n) => (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 });
const dataBR = (iso) => {
  if (!iso) return "—";
  const [ano, mes, dia] = String(iso).slice(0, 10).split("-");
  return `${dia}/${mes}/${ano}`;
};
const horaBR = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}h${String(d.getMinutes()).padStart(2, "0")}`;
};

function MetricaRitmo({ titulo, valor, unidade, cor }) {
  return (
    <div className={`px-3 py-2 rounded-xl border flex flex-col ${cor}`}>
      <span className="text-[10px] font-bold uppercase tracking-wide opacity-80">{titulo}</span>
      <span className="text-base font-black leading-tight">
        {valor} <span className="text-[10px] font-bold opacity-70">{unidade}</span>
      </span>
    </div>
  );
}

export default function ProjecaoTempoTelhasCard({ pedidos = [], pedidosOdoo = [], bobinas = [], unidade = "" }) {
  const [historico, setHistorico] = useState(null);
  const [snapshot, setSnapshot] = useState(null);

  // Histórico recalculado todo dia às 05h; se ainda não existir, lê as OPs ao vivo.
  useEffect(() => {
    let ativo = true;
    const carregarAoVivo = () => {
      const corte = inicioJanelaRitmo();
      base44.entities.Pedido
        .filter(
          { status: "finalizado", data_finalizacao: { $gte: corte } },
          { limit: 1000, sort: "-data_finalizacao" }
        )
        .then((pagina) => {
          if (ativo) setHistorico(Array.isArray(pagina) ? pagina : pagina?.items || []);
        })
        .catch(() => {
          if (ativo) setHistorico([]);
        });
    };

    base44.entities.HistoricoRitmoTelhas
      .list("-gerado_em", 1)
      .then((pagina) => {
        if (!ativo) return;
        const item = (Array.isArray(pagina) ? pagina : pagina?.items || [])[0];
        let dias = [];
        let maquinas = [];
        try {
          const bruto = JSON.parse(item?.dias_json || "[]");
          dias = Array.isArray(bruto) ? bruto : bruto?.dias || [];
          maquinas = Array.isArray(bruto) ? [] : bruto?.maquinas || [];
        } catch {
          dias = [];
          maquinas = [];
        }
        setSnapshot({ dias, maquinas, gerado_em: item?.gerado_em || null });
        // Sem os dias ou sem a velocidade das máquinas no histórico, mede ao vivo
        if (dias.length > 0 && maquinas.length > 0) setHistorico([]);
        else carregarAoVivo();
      })
      .catch(() => {
        if (!ativo) return;
        setSnapshot({ dias: [], maquinas: [], gerado_em: null });
        carregarAoVivo();
      });

    return () => {
      ativo = false;
    };
  }, []);

  const diasBrutos = useMemo(
    () => (snapshot?.dias?.length ? snapshot.dias : agregarDias(historico || [])),
    [snapshot, historico]
  );

  // Com filial selecionada, mede o ritmo daquela filial; se o histórico for curto, usa o da fábrica.
  const { diasBase, ritmoGlobal } = useMemo(() => {
    const filial = String(unidade || "").trim();
    if (!filial || filial.toLowerCase() === "todas") return { diasBase: diasBrutos, ritmoGlobal: false };
    const daFilial = diasBrutos.filter((d) => String(d.unidade || "").trim() === filial);
    const diasTrabalhadosFilial = new Set(
      daFilial.filter((d) => (Number(d.metros) || 0) > 0).map((d) => d.data)
    ).size;
    if (diasTrabalhadosFilial >= 8) return { diasBase: daFilial, ritmoGlobal: false };
    return { diasBase: diasBrutos, ritmoGlobal: true };
  }, [diasBrutos, unidade]);

  const resumoProducao = useMemo(
    () => resumirTelhasAProduzir({ pedidos, pedidosOdoo, bobinas }),
    [pedidos, pedidosOdoo, bobinas]
  );
  const resumoColagem = useMemo(() => resumirColagem({ pedidos, pedidosOdoo }), [pedidos, pedidosOdoo]);

  // Velocidade real de cada máquina (m/h com ela rodando): vem do histórico das 05h
  // ou, se ele ainda não existir, é medida na hora pelas OPs finalizadas.
  const maquinasMedidas = useMemo(
    () => (snapshot?.maquinas?.length ? snapshot.maquinas : medirVelocidadesMaquinas(historico || [])),
    [snapshot, historico]
  );
  const ritmo = useMemo(
    () => aplicarVelocidadesMaquinas(calcularRitmoDeDias(diasBase), maquinasMedidas),
    [diasBase, maquinasMedidas]
  );
  const filaMaquinas = useMemo(
    () => projetarFilaPorMaquina(resumoProducao.porModelo, ritmo, ritmo.hoje),
    [resumoProducao.porModelo, ritmo]
  );
  // A fila de perfilagem anda no ritmo da máquina mais carregada (máquinas rodam em paralelo).
  const ritmoEfetivo = useMemo(
    () => ({
      ...ritmo,
      metrosPorDiaUtil:
        filaMaquinas.diasPerfilagem > 0
          ? resumoProducao.total / filaMaquinas.diasPerfilagem
          : ritmo.metrosPorDiaTrabalhado,
      colagemPorDiaUtil: ritmo.colagemPorDiaTrabalhado,
    }),
    [ritmo, filaMaquinas.diasPerfilagem, resumoProducao.total]
  );
  const projecao = useMemo(
    () =>
      projetarConclusao({
        metrosPerfilagem: resumoProducao.total,
        metrosColagem: resumoColagem.total,
        metrosJaProntos: resumoColagem.prontos,
        ritmo: ritmoEfetivo,
      }),
    [resumoProducao.total, resumoColagem.total, resumoColagem.prontos, ritmoEfetivo]
  );
  // Fila de colagem dia a dia (o que entra da perfilagem e o que sai da colagem).
  const filaColagemDias = useMemo(
    () =>
      simularFilaColagem({
        prontos: resumoColagem.prontos,
        aPerfilar: projecao.metrosColagemPendente,
        ritmoPerfilagem: projecao.ritmoPerfilagem,
        ritmoColagem: projecao.ritmoColagem,
        fracaoColagem: resumoProducao.total > 0 ? resumoColagem.total / resumoProducao.total : 1,
        hoje: ritmo.hoje,
      }),
    [resumoColagem.prontos, resumoColagem.total, projecao, resumoProducao.total, ritmo.hoje]
  );
  const porModelo = filaMaquinas.porModelo;
  const maquinasFluxo = useMemo(() => {
    const filaPorNome = {};
    (filaMaquinas.maquinas || []).forEach((m) => {
      filaPorNome[m.nome] = m;
    });
    const nomes = new Set([
      ...(ritmo.porMaquina || []).map((m) => m.nome),
      ...(filaMaquinas.maquinas || []).map((m) => m.nome),
    ]);
    return Array.from(nomes)
      .map((nome) => {
        const hist = (ritmo.maquinas || {})[nome] || {};
        const fila = filaPorNome[nome] || null;
        // A taxa exibida é exatamente a usada no cálculo dos dias (uma fonte só).
        const metrosDia =
          fila?.metrosPorDiaUtil ?? hist.metrosPorDiaVelocidade ?? hist.metrosPorDiaTrabalhado ?? 0;
        return {
          nome,
          metrosPorDiaTrabalhado: metrosDia,
          metrosPorHora: fila?.metrosPorHora ?? metrosDia / HORAS_POR_DIA_UTIL,
          fila: fila ? fila.metros : 0,
          dias: fila ? fila.dias : null,
          data: fila ? fila.data : null,
          mHMedido: hist.metrosPorHoraMedido || 0,
          amostras: hist.amostrasTempo || 0,
        };
      })
      .filter((m) => m.metrosPorDiaTrabalhado > 0 || m.fila > 0)
      .sort((a, b) => (b.dias || 0) - (a.dias || 0) || b.metrosPorDiaTrabalhado - a.metrosPorDiaTrabalhado);
  }, [ritmo, filaMaquinas]);

  if (historico === null && snapshot === null) {
    return (
      <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs p-4 sm:p-5">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600">
            <Timer className="w-6 h-6 animate-pulse" />
          </div>
          <div>
            <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Projeção de Conclusão</p>
            <p className="text-sm font-semibold text-slate-500">Lendo o histórico real de produção...</p>
          </div>
        </div>
      </div>
    );
  }

  const tendencia = ritmo.metrosPorDiaTrabalhado > 0 ? ((ritmo.ritmo7 / ritmo.metrosPorDiaTrabalhado) - 1) * 100 : 0;
  const colagemNecessaria =
    projecao.diasPerfilagem > 0 ? resumoColagem.total / projecao.diasPerfilagem : 0;
  const semRitmo = !(projecao.ritmoPerfilagem > 0);

  return (
    <div className="bg-white border border-slate-200/80 rounded-2xl shadow-xs overflow-hidden">
      <div className="p-4 sm:p-5 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center gap-4">
          <div className="flex items-center gap-4 lg:min-w-[260px]">
            <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
              <Timer className="w-6 h-6" />
            </div>
            <div>
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">Projeção de Conclusão</p>
              <div className="flex items-baseline gap-1.5">
                <span className="text-3xl font-black text-indigo-700 tracking-tight">
                  {projecao.diasTotais === null ? "—" : fmt(projecao.diasTotais)}
                </span>
                <span className="text-xs font-bold text-slate-400">dias úteis</span>
              </div>
              <p className="text-[11px] text-slate-500 font-medium mt-0.5">
                {semRitmo
                  ? "Sem histórico de OPs finalizadas para projetar"
                  : `Fila zerada em ${dataBR(projecao.dataConclusao)} no ritmo atual`}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 flex-1">
            <MetricaRitmo
              titulo="Perfilado / dia útil"
              valor={fmtDec(projecao.ritmoPerfilagem)}
              unidade="m/dia"
              cor="bg-blue-50 text-blue-800 border-blue-200"
            />
            <MetricaRitmo
              titulo="Perfilado / hora"
              valor={fmtDec(projecao.ritmoPerfilagem / HORAS_POR_DIA_UTIL)}
              unidade="m/h"
              cor="bg-emerald-50 text-emerald-800 border-emerald-200"
            />
            <MetricaRitmo
              titulo="Colado / dia útil"
              valor={fmtDec(projecao.ritmoColagem)}
              unidade="m/dia"
              cor="bg-rose-50 text-rose-800 border-rose-200"
            />
            <MetricaRitmo
              titulo="Colado / hora"
              valor={fmtDec(projecao.ritmoColagem / HORAS_POR_DIA_UTIL)}
              unidade="m/h"
              cor="bg-slate-50 text-slate-700 border-slate-200"
            />
          </div>

          <div className="flex flex-col gap-1.5 lg:items-end shrink-0">
            <div
              className={`flex items-center gap-1.5 text-[11px] font-bold rounded-lg px-2.5 py-1 border ${
                tendencia >= 0
                  ? "text-emerald-700 bg-emerald-50 border-emerald-200"
                  : "text-amber-800 bg-amber-50 border-amber-200"
              }`}
            >
              {tendencia >= 0 ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
              {fmtDec(ritmo.ritmo7)} m/dia nos últimos 7 dias úteis ({tendencia >= 0 ? "+" : ""}
              {fmtDec(tendencia)}% vs média)
            </div>
            {projecao.gargalo === "colagem" ? (
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                Gargalo: colagem ({fmt(projecao.diasColagem - projecao.diasPerfilagem)} dias úteis a mais)
              </div>
            ) : projecao.gargalo === "perfilagem" ? (
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-blue-800 bg-blue-50 border border-blue-200 rounded-lg px-2.5 py-1">
                <Activity className="w-3.5 h-3.5" />
                Gargalo: perfilagem ({fmt(projecao.diasPerfilagem - projecao.diasColagem)} dias úteis a mais)
              </div>
            ) : (
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600">
                <Gauge className="w-3.5 h-3.5 text-slate-400" />
                Perfilagem e colagem no mesmo ritmo
              </div>
            )}
            {projecao.gargalo === "colagem" && colagemNecessaria > 0 && (
              <p className="text-[10px] font-semibold text-slate-500 lg:text-right">
                Para empatar com a perfilagem, a colagem precisaria de {fmt(colagemNecessaria)} m/dia útil
              </p>
            )}
            <Link
              to="/maquina/colagem"
              className="inline-flex items-center gap-1 text-[11px] font-bold text-rose-600 hover:text-rose-700"
            >
              Abrir painel da Colagem <ChevronRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
          <ProjecaoTrilha
            titulo="Perfilagem (telhas a produzir)"
            icone={Ruler}
            tom="blue"
            metros={resumoProducao.total}
            ritmoDia={projecao.ritmoPerfilagem}
            dias={projecao.diasPerfilagem}
            data={projecao.dataPerfilagem}
            extra={`${resumoProducao.porModelo.length} modelos`}
            detalhe={`Base: velocidade de cada máquina enquanto roda · ${ritmo.diasTrabalhados} dias com produção desde ${dataBR(ritmo.inicioISO)}`}
          />
          <ProjecaoTrilha
            titulo="Colagem (falta colar)"
            icone={Snowflake}
            tom="rose"
            metros={resumoColagem.total}
            ritmoDia={projecao.ritmoColagem}
            dias={projecao.diasColagem}
            data={projecao.dataColagem}
            extra={`${fmt(resumoColagem.prontos)} m já perfilados`}
            detalhe={
              projecao.modoColagem === "velocidade"
                ? `${fmt(projecao.metrosColagemPendente)} m dependem de perfilagem · ritmo medido da colagem: ${fmtDec(ritmo.maquinas?.COLAGEM?.metrosPorHoraMedido || 0)} m/h com a máquina rodando`
                : projecao.modoColagem === "capacidade"
                  ? `${fmt(projecao.metrosColagemPendente)} m dependem de perfilagem · projetado pelos melhores dias de colagem (${fmt(ritmo.capacidadeColagem)} m/dia), pois a saída atual de ${fmt(ritmo.colagemPorDiaTrabalhado)} m/dia reflete falta de material perfilado`
                  : `Base: ${fmt(ritmo.metrosColagem)} m colados ÷ ${ritmo.diasTrabalhadosColagem} dias trabalhados`
            }
          />
        </div>

        <ColagemFilaDiaria
          dias={filaColagemDias}
          prontos={resumoColagem.prontos}
          total={resumoColagem.total}
        />

        {maquinasFluxo.length > 0 && (
          <div className="pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-slate-400" /> Fluxo por máquina · metros tirados
              </span>
              <span className="text-[10px] font-semibold text-slate-400">
                jornada de {HORAS_POR_DIA_UTIL}h por dia (8h às 16h com 1h de almoço)
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2">
              {maquinasFluxo.map((m) => (
                <div key={m.nome} className="rounded-xl border border-slate-200 bg-slate-50/60 px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-black uppercase tracking-wide text-slate-700 truncate">
                      {m.nome}
                    </span>
                    {m.dias !== null && (
                      <span className="text-[10px] font-bold text-indigo-700 shrink-0">
                        {fmt(m.dias)} d · {dataBR(m.data)}
                      </span>
                    )}
                  </div>
                  <div className="flex items-baseline gap-2 mt-0.5">
                    <span className="text-sm font-black text-slate-800">
                      {fmtDec(m.metrosPorDiaTrabalhado)} <span className="text-[10px] font-bold text-slate-400">m/dia</span>
                    </span>
                    <span className="text-[11px] font-bold text-slate-500">{fmtDec(m.metrosPorHora)} m/h</span>
                  </div>
                  {m.fila > 0 && <p className="text-[10px] font-semibold text-slate-500">fila: {fmt(m.fila)} m</p>}
                </div>
              ))}
            </div>
          </div>
        )}

        {porModelo.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mr-1">
              <Gauge className="w-3.5 h-3.5 text-slate-400" /> Previsão por modelo (nesta ordem)
            </span>
            {porModelo.map((m) => (
              <div
                key={m.label}
                className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white flex items-center gap-2"
              >
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-700">{m.label}</span>
                <span className="text-[9px] font-bold uppercase tracking-wide text-slate-400">{m.maquina}</span>
                <span className="text-sm font-black leading-none text-slate-800">{fmt(m.metros)} m</span>
                <span className="text-[11px] font-semibold text-indigo-700">
                  {fmt(m.dias)} d · {dataBR(m.data)}
                </span>
              </div>
            ))}
          </div>
        )}

        <CalculoProjecaoDetalhe
          maquinas={maquinasFluxo.filter((m) => m.nome !== "COLAGEM")}
          colagem={{
            amostras: ritmo.maquinas?.COLAGEM?.amostrasTempo || 0,
            mHMedido: ritmo.maquinas?.COLAGEM?.metrosPorHoraMedido || 0,
            metrosPorDiaTrabalhado: projecao.ritmoColagem,
            fila: resumoColagem.total,
            dias: projecao.diasColagem,
            data: projecao.dataColagem,
          }}
          jornada={HORAS_POR_DIA_UTIL}
          inicioISO={ritmo.inicioISO}
        />

        <p className="text-[10px] text-slate-400 font-medium">
          Base: velocidade de cada máquina medida pelo tempo real de produção, contando só o tempo com a máquina rodando
          (o tempo parado, sem pedido, não entra). Histórico sempre dos últimos 20 dias úteis; sem tempo registrado,
          vale a média por dia trabalhado. Jornada de {HORAS_POR_DIA_UTIL}h (8h às 16h com 1h de almoço) para converter
          em metros por hora
          {ritmoGlobal ? " · ritmo de todas as filiais (histórico desta filial ainda é curto)" : ""}
          {ritmo.diasComRegistro < ritmo.diasUteis * 0.5
            ? ` · atenção: só ${ritmo.diasComRegistro} de ${ritmo.diasUteis} dias úteis tiveram apontamento`
            : ""}
          .
        </p>

        <p className="text-[10px] text-slate-400 font-medium">
          Histórico recalculado todo dia às 05h
          {snapshot?.gerado_em ? ` · última atualização ${dataBR(snapshot.gerado_em)} às ${horaBR(snapshot.gerado_em)}` : ""}.
        </p>
      </div>
    </div>
  );
}