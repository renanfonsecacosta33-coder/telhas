import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Timer, Gauge, Snowflake, Ruler, TrendingUp, TrendingDown, AlertTriangle, ChevronRight, Activity, Clock } from "lucide-react";
import { base44 } from "@/api/base44Client";
import { resumirTelhasAProduzir } from "@/lib/telhaProducaoResumoHelper";
import { resumirColagem } from "@/lib/colagemResumoHelper";
import {
  agregarDias,
  calcularRitmoDeDias,
  aplicarVelocidadesMaquinas,
  medirVelocidadesPorUnidade,
  selecionarVelocidadesParaFilial,
  inicioJanelaRitmo,
  projetarConclusao,
  projetarCargaPorMaquina,
  HORAS_POR_DIA_UTIL,
  VERSAO_SNAPSHOT_RITMO,
} from "@/lib/projecaoTelhas";
import ProjecaoTrilha from "./ProjecaoTrilha";
import ColagemFilaDiaria from "./ColagemFilaDiaria";
import CalculoProjecaoDetalhe from "./CalculoProjecaoDetalhe";
import PedidosFilaMaquinaDialog from "./PedidosFilaMaquinaDialog";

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
  const [grupoDialog, setGrupoDialog] = useState(null);

  // Histórico recalculado todo dia às 05h (v2); se ainda não existir ou estiver em versão antiga, lê ao vivo.
  useEffect(() => {
    let ativo = true;
    const carregarAoVivo = () => {
      const corte = inicioJanelaRitmo();
      Promise.all([
        base44.entities.Pedido
          .filter(
            { status: "finalizado", data_finalizacao: { $gte: corte } },
            { limit: 1000, sort: "-data_finalizacao" }
          )
          .catch(() => []),
        base44.entities.Pedido
          .filter(
            { perfilacao_concluida: true, data_perfilacao: { $gte: corte } },
            { limit: 500, sort: "-data_perfilacao" }
          )
          .catch(() => []),
      ])
        .then(([fin, perf]) => {
          if (!ativo) return;
          const porId = new Map();
          const l1 = Array.isArray(fin) ? fin : fin?.items || [];
          const l2 = Array.isArray(perf) ? perf : perf?.items || [];
          [...l1, ...l2].forEach((p) => {
            if (p?.id) porId.set(p.id, p);
          });
          setHistorico(Array.from(porId.values()));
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
        let maquinasPorUnidade = {};
        let versao = 1;
        try {
          const bruto = JSON.parse(item?.dias_json || "[]");
          versao = Number(bruto?.versao) || 1;
          dias = Array.isArray(bruto) ? bruto : bruto?.dias || [];
          maquinas = Array.isArray(bruto) ? [] : bruto?.maquinas || [];
          maquinasPorUnidade = Array.isArray(bruto) ? {} : bruto?.maquinasPorUnidade || {};
        } catch {
          dias = [];
          maquinas = [];
          maquinasPorUnidade = {};
        }
        const snapshotValido = versao >= VERSAO_SNAPSHOT_RITMO && dias.length > 0;
        setSnapshot({
          versao,
          dias: snapshotValido ? dias : [],
          maquinas: snapshotValido ? maquinas : [],
          maquinasPorUnidade: snapshotValido ? maquinasPorUnidade : {},
          gerado_em: snapshotValido ? item?.gerado_em || null : null,
        });
        if (snapshotValido) setHistorico([]);
        else carregarAoVivo();
      })
      .catch(() => {
        if (!ativo) return;
        setSnapshot({ versao: 0, dias: [], maquinas: [], maquinasPorUnidade: {}, gerado_em: null });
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

  // Com filial selecionada, mede o ritmo daquela filial; se o histórico for curto (< 5 dias úteis), usa o da fábrica.
  const { diasBase, ritmoGlobal } = useMemo(() => {
    const filial = String(unidade || "").trim();
    if (!filial || filial.toLowerCase() === "todas") return { diasBase: diasBrutos, ritmoGlobal: false };
    const daFilial = diasBrutos.filter((d) => String(d.unidade || "").trim() === filial);
    const diasTrabalhadosFilial = new Set(
      daFilial.filter((d) => (Number(d.metros) || 0) > 0).map((d) => d.data)
    ).size;
    if (diasTrabalhadosFilial >= 5) return { diasBase: daFilial, ritmoGlobal: false };
    return { diasBase: diasBrutos, ritmoGlobal: true };
  }, [diasBrutos, unidade]);

  const resumoProducao = useMemo(
    () => resumirTelhasAProduzir({ pedidos, pedidosOdoo, bobinas }),
    [pedidos, pedidosOdoo, bobinas]
  );
  const resumoColagem = useMemo(() => resumirColagem({ pedidos, pedidosOdoo }), [pedidos, pedidosOdoo]);

  // Velocidade real saneada (Σm ÷ Σh rodando, sem outliers) por filial com fallback global.
  const velocidadesCalculadas = useMemo(() => {
    if (snapshot?.maquinas?.length) {
      return {
        global: snapshot.maquinas,
        porUnidade: snapshot.maquinasPorUnidade || {},
      };
    }
    return medirVelocidadesPorUnidade(historico || []);
  }, [snapshot, historico]);

  const maquinasMedidas = useMemo(
    () =>
      selecionarVelocidadesParaFilial(
        velocidadesCalculadas.global,
        velocidadesCalculadas.porUnidade,
        unidade
      ),
    [velocidadesCalculadas, unidade]
  );

  const ritmo = useMemo(
    () => aplicarVelocidadesMaquinas(calcularRitmoDeDias(diasBase), maquinasMedidas),
    [diasBase, maquinasMedidas]
  );

  // Projeção híbrida realista: datas governadas pelo ritmo real entregue por dia útil (seg–sex, 8h)
  const projecao = useMemo(
    () =>
      projetarConclusao({
        metrosPerfilagem: resumoProducao.total,
        metrosColagem: resumoColagem.total,
        metrosJaProntos: resumoColagem.prontos,
        ritmo,
      }),
    [resumoProducao.total, resumoColagem.total, resumoColagem.prontos, ritmo]
  );

  // Carga operacional por máquina (fila, % da fila, m/h saneado, horas e turnos de 8h — clicável)
  const maquinasCarga = useMemo(
    () => projetarCargaPorMaquina(resumoProducao.porMaquina, ritmo, resumoProducao.total),
    [resumoProducao.porMaquina, resumoProducao.total, ritmo]
  );

  const porModelo = useMemo(
    () =>
      (resumoProducao.porModelo || []).map((m) => ({
        ...m,
        pctFila: resumoProducao.total > 0 ? ((Number(m.metros) || 0) / resumoProducao.total) * 100 : 0,
      })),
    [resumoProducao.porModelo, resumoProducao.total]
  );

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

  // Tendência comparada EXATAMENTE contra o mesmo ritmoPerfilagem exibido no card
  const tendencia = projecao.ritmoPerfilagem > 0 ? (ritmo.ritmo7 / projecao.ritmoPerfilagem - 1) * 100 : 0;
  const colagemNecessaria =
    projecao.diasPerfilagem > 0 ? resumoColagem.total / projecao.diasPerfilagem : 0;
  const semRitmo = !(projecao.ritmoPerfilagem > 0) && !(projecao.ritmoColagem > 0);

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
                  ? "Sem histórico recente de OPs para projetar"
                  : projecao.diasTotais === 0
                    ? "Nenhuma fila pendente no momento"
                    : `Fila zerada em ${dataBR(projecao.dataConclusao)} (seg–sex, 8h/dia)`}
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
            {ritmo.ritmo7 > 0 && (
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
            )}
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
                Perfilagem e colagem equilibradas
              </div>
            )}
            {projecao.gargalo === "colagem" && colagemNecessaria > 0 && (
              <p className="text-[10px] font-semibold text-slate-500 lg:text-right">
                Para empatar com a perfilagem, a colagem precisaria de {fmt(colagemNecessaria)} m/dia útil
              </p>
            )}
            {projecao.poucasAmostrasColagem && (
              <p className="text-[10px] font-semibold text-amber-700 lg:text-right">
                Atenção: apenas {ritmo.diasComColagem} dia(s) com colagem registrada na janela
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
            titulo="Perfilagem (falta perfilar)"
            icone={Ruler}
            tom="blue"
            metros={resumoProducao.total}
            ritmoDia={projecao.ritmoPerfilagem}
            dias={projecao.diasPerfilagem}
            data={projecao.dataPerfilagem}
            extra={`${resumoProducao.porModelo.length} modelos`}
            detalhe={`Ritmo real da filial: ${fmt(ritmo.metros)} m perfilados ÷ ${ritmo.diasTrabalhados} dia(s) úteis com produção desde ${dataBR(ritmo.inicioISO)}`}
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
            detalhe={`${fmt(projecao.metrosColagemPendente)} m ainda dependem da perfilagem · base: ${fmt(ritmo.metrosColagem)} m colados ÷ ${ritmo.diasTrabalhadosColagem} dia(s) com colagem`}
          />
        </div>

        {resumoColagem.total > 0 && projecao.filaColagemDias.length > 0 && (
          <ColagemFilaDiaria
            dias={projecao.filaColagemDias}
            prontos={resumoColagem.prontos}
            total={resumoColagem.total}
          />
        )}

        {maquinasCarga.length > 0 && (
          <div className="pt-2 border-t border-slate-100">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-slate-400" /> Fluxo por máquina · carga operacional (clique para ver pedidos)
              </span>
              <span className="text-[10px] font-semibold text-slate-400">
                jornada de {HORAS_POR_DIA_UTIL}h/dia (seg–sex) · velocidade saneada sem outliers
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2">
              {maquinasCarga.map((m) => (
                <button
                  key={`${m.nome}-${m.tipo}`}
                  type="button"
                  onClick={() =>
                    setGrupoDialog({
                      origem: "maquina",
                      titulo: m.tipo === "acabamento" ? `${m.nome} (Acabamento)` : `Fila da Máquina: ${m.nome}`,
                      itens: m.itens,
                      mHMedido: m.mHMedido,
                      horasEstimadas: m.horasEstimadas,
                      turnosEstimados: m.turnosEstimados,
                    })
                  }
                  title={`Ver ${m.qtd} item(ns) na fila de ${m.nome}`}
                  className={`text-left rounded-xl border px-3 py-2 transition-all hover:shadow-xs cursor-pointer ${
                    m.maiorCarga
                      ? "border-indigo-300 bg-indigo-50/40 hover:bg-indigo-50/70"
                      : m.tipo === "acabamento"
                        ? "border-amber-200 bg-amber-50/40 hover:bg-amber-50/70"
                        : "border-slate-200 bg-slate-50/60 hover:bg-slate-100/70"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="text-[11px] font-black uppercase tracking-wide text-slate-700 truncate">
                      {m.nome}
                    </span>
                    {m.maiorCarga ? (
                      <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700 shrink-0">
                        Maior carga
                      </span>
                    ) : m.tipo === "acabamento" ? (
                      <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 shrink-0">
                        Acabamento
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold text-slate-500 shrink-0">
                        {fmtDec(m.pctFila)}%
                      </span>
                    )}
                  </div>
                  <div className="flex items-baseline justify-between gap-2 mt-1">
                    <span className="text-sm font-black text-slate-800">
                      {fmt(m.fila)} <span className="text-[10px] font-bold text-slate-400">m</span>
                    </span>
                    <span className="text-[11px] font-bold text-slate-500">
                      {m.mHMedido > 0 ? `${fmtDec(m.mHMedido)} m/h` : "sem tempo"}
                    </span>
                  </div>
                  <p className="text-[10px] font-semibold text-slate-500 mt-0.5 flex items-center gap-1">
                    <Clock className="w-3 h-3 text-slate-400 shrink-0" />
                    {m.horasEstimadas !== null
                      ? `~${fmtDec(m.horasEstimadas)}h (~${fmtDec(m.turnosEstimados)} turnos)`
                      : `${m.qtd} item(ns) na fila`}
                  </p>
                </button>
              ))}
            </div>
          </div>
        )}

        {porModelo.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5 mr-1">
              <Gauge className="w-3.5 h-3.5 text-slate-400" /> Fila por modelo
            </span>
            {porModelo.map((m) => (
              <button
                key={m.label}
                type="button"
                onClick={() =>
                  setGrupoDialog({
                    origem: "modelo",
                    titulo: `Fila do Modelo: ${m.label}`,
                    itens: m.itens || [],
                  })
                }
                title={`Ver pedidos do modelo ${m.label}`}
                className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:border-indigo-300 hover:bg-indigo-50/30 transition-colors flex items-center gap-2 cursor-pointer"
              >
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-700">{m.label}</span>
                <span className="text-sm font-black leading-none text-slate-800">{fmt(m.metros)} m</span>
                <span className="text-[10px] font-bold text-slate-400">{fmtDec(m.pctFila)}%</span>
              </button>
            ))}
          </div>
        )}

        <CalculoProjecaoDetalhe
          geral={{
            perfilagem: {
              fila: resumoProducao.total,
              ritmoDia: projecao.ritmoPerfilagem,
              diasRegistro: ritmo.diasTrabalhados,
              dias: projecao.diasPerfilagem,
              data: projecao.dataPerfilagem,
            },
            colagem: {
              fila: resumoColagem.total,
              ritmoDia: projecao.ritmoColagem,
              diasRegistro: ritmo.diasTrabalhadosColagem,
              dias: projecao.diasColagem,
              data: projecao.dataColagem,
            },
          }}
          maquinas={maquinasCarga}
          colagemVel={{
            amostras: ritmo.maquinas?.COLAGEM?.amostrasTempo || 0,
            mHMedido: ritmo.maquinas?.COLAGEM?.metrosPorHoraMedido || 0,
            fila: resumoColagem.total,
            horasEstimadas:
              (ritmo.maquinas?.COLAGEM?.metrosPorHoraMedido || 0) > 0
                ? +(resumoColagem.total / ritmo.maquinas.COLAGEM.metrosPorHoraMedido).toFixed(1)
                : null,
            turnosEstimados:
              (ritmo.maquinas?.COLAGEM?.metrosPorHoraMedido || 0) > 0
                ? +(resumoColagem.total / ritmo.maquinas.COLAGEM.metrosPorHoraMedido / HORAS_POR_DIA_UTIL).toFixed(1)
                : null,
          }}
          jornada={HORAS_POR_DIA_UTIL}
          inicioISO={ritmo.inicioISO}
        />

        <p className="text-[10px] text-slate-400 font-medium">
          Base: datas projetadas pelo ritmo real entregue por dia útil com apontamento (seg–sex, jornada de{" "}
          {HORAS_POR_DIA_UTIL}h/dia, janela dos últimos 20 dias úteis desde {dataBR(ritmo.inicioISO)}). Velocidades por
          máquina calculadas por Σ metros ÷ Σ horas rodando, descartando outliers de cronômetro
          {ritmoGlobal ? " · ritmo consolidado de todas as filiais (histórico desta filial ainda é curto)" : ""}
          {ritmo.diasComRegistro > 0 && ritmo.diasComRegistro < ritmo.diasUteis * 0.5
            ? ` · atenção: só ${ritmo.diasComRegistro} de ${ritmo.diasUteis} dias úteis tiveram apontamento`
            : ""}
          .
        </p>

        <p className="text-[10px] text-slate-400 font-medium">
          Histórico recalculado todo dia às 05h
          {snapshot?.gerado_em ? ` · última atualização ${dataBR(snapshot.gerado_em)} às ${horaBR(snapshot.gerado_em)}` : " · calculado ao vivo"}.
        </p>
      </div>

      <PedidosFilaMaquinaDialog grupo={grupoDialog} onClose={() => setGrupoDialog(null)} />
    </div>
  );
}
