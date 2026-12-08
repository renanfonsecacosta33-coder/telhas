import React, { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Pencil, Trash2, Archive, ArchiveRestore, AlertTriangle, Clock,
  Weight, Ruler, CalendarDays, FileCheck, ShieldCheck,
  ChevronDown, ChevronUp, Lock, LockOpen, Camera, Tag, History
} from "lucide-react";
import EtiquetaBTW from "@/components/bobinas/EtiquetaBTW";
import HistoricoPedidosBobina from "@/components/bobinas/HistoricoPedidosBobina";
import TransferenciaDialog from "@/components/bobinas/TransferenciaDialog";
import ImageViewer from "@/components/ui/ImageViewer";
import TimelineBobinaModal from "@/components/bobinas/TimelineBobinaModal";
import { useFilial } from "@/contexts/FilialContext";
import { ArrowLeftRight } from "lucide-react";
import { formatarDataArquivamento } from "@/lib/bobinaStatusHelper";

export const qualidadeColors = {
  "GV": "bg-blue-100 text-blue-800 border-blue-300",
  "PP": "bg-pink-100 text-pink-800 border-pink-300",
  "FF": "bg-gray-100 text-gray-700 border-gray-300",
  "FQ": "bg-emerald-100 text-emerald-800 border-emerald-300",
  "GL (IMP)": "bg-orange-100 text-orange-800 border-orange-300",
};

export const qualidadeNomes = {
  "GV": "Galvanizado",
  "PP": "Pré-pintado",
  "FF": "Fina Fria",
  "FQ": "Fina Quente",
  "GL (IMP)": "GL - IMPORTADO",
};

export function getPorcentagemUso(bobina) {
  if (!bobina.peso_inicial || !bobina.peso_kg) return null;
  const usado = bobina.peso_inicial - bobina.peso_kg;
  return Math.min(100, Math.max(0, (usado / bobina.peso_inicial) * 100));
}

export function getPrevisaoAcabar(bobina) {
  if (!bobina.consumo_diario_kg || !bobina.peso_kg || bobina.consumo_diario_kg <= 0) return null;
  return Math.round(bobina.peso_kg / bobina.consumo_diario_kg);
}

export function getAlertaNivel(bobina) {
  if (!bobina.estoque_minimo_kg || !bobina.peso_kg) return null;
  if (bobina.peso_kg <= bobina.estoque_minimo_kg) return "critico";
  if (bobina.peso_kg <= bobina.estoque_minimo_kg * 1.3) return "atencao";
  return null;
}

export function getStatusBadge(statusInfo, bobina) {
  if (statusInfo) {
    const maq = statusInfo.maquina || "Máquina";
    if (statusInfo.status === "em_producao") {
      const label = maq === "Desbobinadeira" ? "Na Desbobinadeira" : `Na Máquina: ${maq}`;
      return { label, cls: "bg-emerald-100 text-emerald-800 border-emerald-300 border font-bold" };
    } else {
      const label = maq === "Desbobinadeira" ? "Agendada p/ Desbobinadeira" : `Agendada para: ${maq}`;
      return { label, cls: "bg-blue-100 text-blue-800 border-blue-300 border font-bold" };
    }
  }
  const pesoAtual = bobina.peso_kg || 0;
  const pesoInicial = bobina.peso_inicial || 0;
  // 1. Honra o status salvo manualmente no cadastro (ex: "Fechada", "Aberta")
  const statusSalvo = (bobina.status || "").trim();
  if (statusSalvo) {
    const s = statusSalvo.toLowerCase();
    if (s === "fechada" || s === "fechado" || s === "encerrada" || s === "encerrado") {
      return { label: "Fechada", cls: "bg-slate-100 text-slate-600 border border-slate-200 font-bold" };
    }
    if (s === "aberta" || s === "aberto") {
      return { label: "Aberta", cls: "bg-orange-100 text-orange-800 border border-orange-200 font-bold" };
    }
    // Outro valor customizado — exibe como está, estilo "Aberta"
    return { label: statusSalvo, cls: "bg-orange-100 text-orange-800 border border-orange-200 font-bold" };
  }
  // 2. Sem status explícito: deriva pelo peso (fallback automático)
  if (pesoInicial > 0 && pesoAtual >= pesoInicial - 1) {
    return { label: "Fechada", cls: "bg-slate-100 text-slate-600 border border-slate-200 font-bold" };
  }
  return { label: "Aberta", cls: "bg-orange-100 text-orange-800 border border-orange-200 font-bold" };
}

function BarraProgresso({ pct, alerta }) {
  const cor = alerta === "critico" ? "bg-red-500" : alerta === "atencao" ? "bg-amber-500" : "bg-emerald-500";
  return (
    <div className="w-full h-1.5 bg-gray-200 rounded-full overflow-hidden">
      <div className={`h-full rounded-full transition-all ${cor}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

export default function BobinaCard({
  bobina,
  onEdit,
  onDelete,
  podeGerenciar = true,
  onArquivar,
  statusColors = {},
  preBaixaKg = 0,
  preBaixaMetros = 0,
  preBaixaOps = [],
  onVerOps,
  statusInfo
}) {
  const [expandido, setExpandido] = useState(false);
  const [showEtiqueta, setShowEtiqueta] = useState(false);
  const [showTransfer, setShowTransfer] = useState(false);
  const [showTimeline, setShowTimeline] = useState(false);
  const [viewer, setViewer] = useState({ open: false, url: "", name: "" });
  const { filialAtiva } = useFilial();
  const pctUso = getPorcentagemUso(bobina);
  const pctRestante = pctUso !== null ? 100 - pctUso : null;
  const diasRestantes = getPrevisaoAcabar(bobina);
  const alerta = getAlertaNivel(bobina);
  const custoKgRaw = bobina.custo ?? bobina.custo_kg;
  const custoKgBase = custoKgRaw !== undefined && custoKgRaw !== null && custoKgRaw !== "" ? Number(custoKgRaw) : null;
  // IPI de 3,25% somado conforme legislação fiscal e alíquota do aço
  const custoKg = custoKgBase ? Math.round(custoKgBase * 1.0325 * 100) / 100 : null;
  const custoTotal = custoKg && bobina.peso_kg ? Number(custoKg) * Number(bobina.peso_kg) : (bobina.custo_total ? Number(bobina.custo_total) * 1.0325 : null);

  const infoStatus = getStatusBadge(statusInfo, bobina);

  const reservaPct = bobina.reservada && bobina.reserva_tipo === "parcial" && bobina.reserva_kg && bobina.peso_kg
    ? Math.min(100, (bobina.reserva_kg / bobina.peso_kg) * 100)
    : null;

  return (
    <div className={`bg-card rounded-xl border-2 shadow-sm hover:shadow-md transition-all ${
      bobina.reservada ? "border-purple-500/80 dark:border-purple-500/70" :
      alerta === "critico" ? "border-red-400 dark:border-red-600" :
      alerta === "atencao" ? "border-amber-400 dark:border-amber-600" : "border-border"
    }`}>

      {/* Banner reserva */}
      {bobina.reservada && (
        <div className="px-4 py-2 rounded-t-xl flex items-center gap-2 text-xs font-semibold bg-purple-50 text-purple-800 border-b border-purple-200">
          <Lock className="w-3.5 h-3.5" />
          <span>RESERVADA — {bobina.reserva_tipo === "inteira" ? "Bobina Inteira" : `${bobina.reserva_kg?.toLocaleString("pt-BR")} kg (${reservaPct?.toFixed(0)}%)`}</span>
          {bobina.reserva_numero_pedido && <span className="ml-1">· Pedido: <strong>{bobina.reserva_numero_pedido}</strong></span>}
          {bobina.reserva_autorizado_por && <span className="ml-auto text-purple-600">Autorizado: {bobina.reserva_autorizado_por}</span>}
        </div>
      )}

      {/* Alerta estoque */}
      {!bobina.reservada && alerta && (
        <div className={`px-4 py-2 rounded-t-xl flex items-center gap-2 text-xs font-semibold ${alerta === "critico" ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-700"}`}>
          <AlertTriangle className="w-3.5 h-3.5" />
          {alerta === "critico" ? "⚠ Estoque abaixo do mínimo!" : "⚠ Estoque próximo do mínimo"}
          {diasRestantes !== null && <span className="ml-auto">Previsão: {diasRestantes} dias</span>}
        </div>
      )}

      <div className="p-4">
        {/* Linha principal */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-base text-gray-900">{bobina.cor}</span>
              {bobina.qualidade && (
                <Badge variant="outline" className={`text-xs font-bold ${qualidadeColors[bobina.qualidade] || ""}`}>
                  {bobina.qualidade} · {qualidadeNomes[bobina.qualidade] || bobina.qualidade}
                </Badge>
              )}
              {infoStatus && (
                <Badge variant="outline" className={`text-xs ${infoStatus.cls}`}>{infoStatus.label}</Badge>
              )}
              {custoKg && (
                <Badge variant="outline" className="text-[10px] bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 font-semibold" title="O custo desta bobina inclui 3,25% de IPI somado">
                  +3,25% IPI
                </Badge>
              )}
              {bobina.reservada && (
                <Badge variant="outline" className="text-xs bg-purple-100 text-purple-800 border-purple-300">
                  <Lock className="w-2.5 h-2.5 mr-1" />Reservada
                </Badge>
              )}
              {bobina.arquivada && (
                <Badge variant="outline" className="text-xs bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-300/70 font-semibold flex items-center gap-1">
                  <Archive className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                  {formatarDataArquivamento(bobina)}
                </Badge>
              )}
              {!bobina.arquivada && Number(bobina.peso_kg || 0) <= 0 && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (typeof onArquivar === "function") onArquivar(bobina.id, true);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-extrabold bg-red-600 text-white hover:bg-red-700 transition-colors cursor-pointer animate-pulse"
                  title="O saldo chegou a 0 kg após as baixas automáticas. Confirme fisicamente na máquina antes de encerrar/arquivar."
                >
                  <AlertTriangle className="w-3 h-3" />
                  <span>Saldo Zerado — Confirmar Encerramento</span>
                </button>
              )}
              {bobina.unidade_transferida_de && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowTimeline(true);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-bold bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-300 dark:border-amber-700/60 hover:bg-amber-100 dark:hover:bg-amber-900/40 transition-colors cursor-pointer"
                  title={`Transferida de ${bobina.unidade_transferida_de}${bobina.usuario_transferencia ? ` por ${bobina.usuario_transferencia}` : ""}. Motivo: ${bobina.motivo_transferencia || 'Transferência entre filiais'}. Clique para ver a Linha do Tempo completa.`}
                >
                  <ArrowLeftRight className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                  <span>↔ De {bobina.unidade_transferida_de}</span>
                </button>
              )}
            </div>
            <div className="flex items-center gap-3 mt-1 text-xs text-muted-foreground flex-wrap">
              {bobina.codigo && <span className="font-mono font-semibold text-gray-700">{bobina.codigo}</span>}
              <span>Chapa: <strong className="text-gray-700">{bobina.chapa} mm</strong></span>
              {bobina.setor === "corte_dobra" && bobina.espessura_utilizada && (
                <span className="text-emerald-700">Utilizada: <strong>{bobina.espessura_utilizada}</strong></span>
              )}
              {bobina.largura_mm && <span>Largura: <strong className="text-gray-700">{bobina.largura_mm} mm</strong></span>}
              {bobina.fornecedor && <span>· {bobina.fornecedor}</span>}
              {bobina.data_recebimento && (
                <span className="flex items-center gap-1"><CalendarDays className="w-3 h-3" />{bobina.data_recebimento}</span>
              )}
            </div>
          </div>

          {/* Ações */}
          <div className="flex items-center gap-1 shrink-0">
            {!bobina.arquivada ? (
              <Button variant="ghost" size="icon" className="h-8 w-8 text-amber-600 hover:text-amber-700" title="Arquivar" onClick={() => onArquivar(bobina.id, true)}>
                <Archive className="w-4 h-4" />
              </Button>
            ) : (
              <Button variant="ghost" size="icon" className="h-8 w-8 text-green-600 hover:text-green-700" title="Restaurar" onClick={() => onArquivar(bobina.id, false)}>
                <ArchiveRestore className="w-4 h-4" />
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8 text-purple-600 hover:text-purple-700 hover:bg-purple-50 dark:hover:bg-purple-950/40"
              title="Histórico e Auditoria desta Bobina (Criação, Alterações e Horários)"
              onClick={() => setShowTimeline(true)}
            >
              <History className="w-4 h-4" />
            </Button>
            {podeGerenciar && (
              <>
                <Button variant="ghost" size="icon" className="h-8 w-8" title="Corrigir estoque (PCP/Admin)" onClick={() => onEdit(bobina)}>
                  <Pencil className="w-4 h-4" />
                </Button>
                <Button variant="ghost" size="icon" className="h-8 w-8 text-destructive" title="Excluir bobina (PCP/Admin)" onClick={() => onDelete(bobina)}>
                  <Trash2 className="w-4 h-4" />
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Métricas */}
        <div className={`mt-4 grid gap-3 ${bobina.setor === "corte_dobra" ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-2 sm:grid-cols-4"}`}>
          <div className="bg-gray-50 rounded-lg p-3 text-center">
            <p className="text-xs text-muted-foreground mb-1 flex items-center justify-center gap-1"><Weight className="w-3 h-3" />Peso Atual</p>
            <p className="text-lg font-bold text-gray-900">{bobina.peso_kg ? bobina.peso_kg.toLocaleString("pt-BR") : "—"}</p>
            <p className="text-xs text-muted-foreground">kg</p>
          </div>
          {bobina.setor !== "corte_dobra" && (
          <div className="bg-gray-50 rounded-lg p-3 text-center">
            <p className="text-xs text-muted-foreground mb-1 flex items-center justify-center gap-1"><Ruler className="w-3 h-3" />Metragem</p>
            <p className="text-lg font-bold text-gray-900">{bobina.metragem ? bobina.metragem.toLocaleString("pt-BR") : "—"}</p>
            <p className="text-xs text-muted-foreground">metros</p>
          </div>
          )}
          <div className={`rounded-lg p-3 text-center ${alerta === "critico" ? "bg-red-50" : alerta === "atencao" ? "bg-amber-50" : "bg-gray-50"}`}>
            <p className="text-xs text-muted-foreground mb-1 flex items-center justify-center gap-1"><AlertTriangle className="w-3 h-3" />Estoque Mín.</p>
            <p className={`text-lg font-bold ${alerta === "critico" ? "text-red-700" : alerta === "atencao" ? "text-amber-700" : "text-gray-900"}`}>
              {bobina.estoque_minimo_kg ? bobina.estoque_minimo_kg.toLocaleString("pt-BR") : "—"}
            </p>
            <p className="text-xs text-muted-foreground">kg</p>
          </div>
          <div className={`rounded-lg p-3 text-center ${diasRestantes !== null && diasRestantes <= 7 ? "bg-red-50" : diasRestantes !== null && diasRestantes <= 15 ? "bg-amber-50" : "bg-gray-50"}`}>
            <p className="text-xs text-muted-foreground mb-1 flex items-center justify-center gap-1"><Clock className="w-3 h-3" />Previsão</p>
            <p className={`text-lg font-bold ${diasRestantes !== null && diasRestantes <= 7 ? "text-red-700" : diasRestantes !== null && diasRestantes <= 15 ? "text-amber-700" : "text-gray-900"}`}>
              {diasRestantes !== null ? diasRestantes : "—"}
            </p>
            <p className="text-xs text-muted-foreground">{diasRestantes !== null ? "dias" : "sem consumo"}</p>
          </div>
        </div>

        {/* Barra pré-baixa (OPs ativas) */}
        {preBaixaKg > 0 && (
          <div className="mt-3 bg-blue-50/60 border border-blue-200/80 rounded-lg p-2.5">
            <div className="flex flex-wrap items-center justify-between text-xs gap-1 mb-1.5">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-blue-800 font-bold">
                  🔄 Pré-baixa: {preBaixaKg.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} kg
                </span>
                <span className="text-blue-600 text-[11px] font-semibold">
                  (≈ {preBaixaMetros > 0 ? preBaixaMetros.toLocaleString("pt-BR", { maximumFractionDigits: 0 }) : Math.round(preBaixaKg / 3.7)}m telhas)
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-emerald-700">
                  Disponível real: {Math.max(0, (bobina.peso_kg || 0) - (bobina.reservada ? (bobina.reserva_tipo === "parcial" ? (bobina.reserva_kg || 0) : (bobina.peso_kg || 0)) : 0) - preBaixaKg).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} kg
                </span>
                {preBaixaOps && preBaixaOps.length > 0 && onVerOps && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => onVerOps(bobina)}
                    className="h-6 px-2 text-[10px] bg-white border-blue-300 text-blue-700 hover:bg-blue-100 font-bold gap-1"
                  >
                    Ver {preBaixaOps.length} OP(s)
                  </Button>
                )}
              </div>
            </div>
            <div className="w-full h-2 bg-blue-200/70 rounded-full overflow-hidden">
              <div className="h-full rounded-full bg-blue-600 transition-all" style={{ width: `${Math.min(100, (preBaixaKg / (bobina.peso_kg || 1)) * 100)}%` }} />
            </div>
          </div>
        )}

        {/* Barra reserva parcial */}
        {bobina.reservada && bobina.reserva_tipo === "parcial" && reservaPct !== null && (
          <div className="mt-3">
            <div className="flex justify-between text-xs text-muted-foreground mb-1">
              <span className="text-purple-700 font-semibold">Reservado: {bobina.reserva_kg?.toLocaleString("pt-BR")} kg ({reservaPct.toFixed(0)}%)</span>
              <span>Livre: {(bobina.peso_kg - bobina.reserva_kg).toLocaleString("pt-BR")} kg</span>
            </div>
            <div className="w-full h-1.5 bg-gray-200 rounded-full overflow-hidden">
              <div className="h-full rounded-full bg-purple-500" style={{ width: `${reservaPct}%` }} />
            </div>
          </div>
        )}

        {/* Barra de uso */}
        {pctRestante !== null && (
          <div className="mt-3">
            <div className="flex justify-between text-xs text-muted-foreground mb-1">
              <span>Consumido: {pctUso.toFixed(0)}%</span>
              <span className="font-semibold text-gray-700">Restante: {pctRestante.toFixed(0)}%</span>
              {bobina.peso_inicial && <span>Inicial: {bobina.peso_inicial.toLocaleString("pt-BR")} kg</span>}
            </div>
            <BarraProgresso pct={pctRestante} alerta={alerta} />
          </div>
        )}

        {/* Modal Etiqueta */}
        {showEtiqueta && (
          <EtiquetaBTW bobina={bobina} onClose={() => setShowEtiqueta(false)} />
        )}

        {/* Modal Transferência */}
        {showTransfer && (
          <TransferenciaDialog
            open={showTransfer}
            onClose={() => setShowTransfer(false)}
            item={bobina}
            itemTipo="bobina"
            itemLabel={`${bobina.codigo || "—"} · ${bobina.cor || "—"} · ${bobina.chapa || "—"}mm`}
            setor={bobina.setor || "corte_dobra"}
            unidadeOrigem={filialAtiva}
          />
        )}

        {/* Expandir */}
        <button
          onClick={() => setExpandido(!expandido)}
          className="mt-3 w-full flex items-center justify-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
        >
          {expandido ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          {expandido ? "Menos detalhes" : "Mais detalhes"}
        </button>

        {/* Detalhes expandidos */}
        {expandido && (
          <div className="mt-3 pt-3 border-t border-border space-y-3">
            {/* Info reserva completa */}
            {bobina.reservada && (
              <div className="rounded-lg bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-800/60 p-3 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-purple-800 dark:text-purple-300 flex items-center gap-1.5">
                    <Lock className="w-3.5 h-3.5" />Detalhes da Reserva
                  </p>
                  <span className="text-[11px] font-semibold text-purple-700 bg-purple-100 dark:bg-purple-900/50 px-2 py-0.5 rounded">
                    {bobina.reserva_tipo === "inteira" ? "Bobina Inteira" : `Parcial: ${bobina.reserva_kg} kg`}
                  </span>
                </div>
                {bobina.reserva_motivo && <p className="text-purple-700 dark:text-purple-300"><span className="text-muted-foreground">Motivo:</span> <strong>{bobina.reserva_motivo}</strong></p>}
                {bobina.reserva_numero_pedido && <p className="text-purple-700 dark:text-purple-300"><span className="text-muted-foreground">Pedido:</span> <strong>{bobina.reserva_numero_pedido}</strong></p>}
                {bobina.reserva_autorizado_por && <p className="text-purple-700 dark:text-purple-300"><span className="text-muted-foreground">Autorizado por:</span> <strong>{bobina.reserva_autorizado_por}</strong></p>}
                {bobina.reserva_usuario && <p className="text-purple-700 dark:text-purple-300"><span className="text-muted-foreground">Registrado por:</span> {bobina.reserva_usuario}</p>}
                <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-purple-200/70 dark:border-purple-800/50 text-[11px]">
                  <span className="text-purple-800 dark:text-purple-300 font-medium flex items-center gap-1">
                    <Clock className="w-3 h-3 text-purple-600" />
                    Data e Hora do Registro: <strong>{(() => {
                      if (bobina.reserva_data_hora) {
                        try {
                          const d = new Date(bobina.reserva_data_hora);
                          if (!isNaN(d.getTime())) return d.toLocaleString("pt-BR");
                        } catch {}
                      }
                      if (bobina.updated_date && bobina.reserva_data) {
                        try {
                          const d = new Date(bobina.updated_date);
                          const isoDate = bobina.updated_date.split("T")[0];
                          if (isoDate === bobina.reserva_data && !isNaN(d.getTime())) {
                            return d.toLocaleString("pt-BR");
                          }
                        } catch {}
                      }
                      if (bobina.reserva_data) {
                        const p = bobina.reserva_data.split("-");
                        if (p.length === 3) return `${p[2]}/${p[1]}/${p[0]}`;
                        return bobina.reserva_data;
                      }
                      return "—";
                    })()}</strong>
                  </span>
                  {bobina.updated_date && (
                    <span className="text-muted-foreground text-[10px]">
                      (Atualizado no servidor: {new Date(bobina.updated_date).toLocaleString("pt-BR")})
                    </span>
                  )}
                </div>
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              {bobina.nf && <div><span className="text-muted-foreground">NF:</span> <strong>{bobina.nf}</strong></div>}
              {custoKg && (
                <div className="col-span-2 sm:col-span-1">
                  <span className="text-muted-foreground">Custo/kg (c/ IPI):</span>{" "}
                  <strong>R$ {custoKg.toFixed(2)}</strong>{" "}
                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold block">
                    (R$ {custoKgBase?.toFixed(2)} + 3,25% IPI)
                  </span>
                </div>
              )}
              {custoTotal && <div><span className="text-muted-foreground">Valor estoque (c/ IPI):</span> <strong>R$ {custoTotal.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}</strong></div>}
              {bobina.consumo_diario_kg && <div><span className="text-muted-foreground">Consumo/dia:</span> <strong>{bobina.consumo_diario_kg} kg</strong></div>}
              {bobina.setor !== "corte_dobra" && bobina.metragem_restante && <div><span className="text-muted-foreground">Metr. restante:</span> <strong>{bobina.metragem_restante} m</strong></div>}
              {bobina.data_encerramento && <div><span className="text-muted-foreground">Encerrada em:</span> <strong>{bobina.data_encerramento}</strong></div>}
            </div>

            {bobina.observacoes && (
              <p className="text-xs text-muted-foreground bg-gray-50 rounded-lg px-3 py-2">{bobina.observacoes}</p>
            )}

            {/* Histórico de pedidos */}
            <HistoricoPedidosBobina bobina={bobina} />

            {/* Etiqueta BTW + Transferência + Histórico */}
            <div className="pt-1 flex gap-2 flex-wrap">
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5 text-xs font-bold border-blue-400 text-blue-700 hover:bg-blue-50 dark:border-blue-700 dark:text-blue-300 dark:hover:bg-blue-950/40 shadow-xs"
                onClick={() => setShowTimeline(true)}
              >
                <History className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" /> Linha do Tempo & Histórico
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5 text-xs border-blue-300 text-blue-700 hover:bg-blue-50"
                onClick={() => setShowEtiqueta(true)}
              >
                <Tag className="w-3.5 h-3.5" /> Gerar Etiqueta BTW
              </Button>
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5 text-xs border-indigo-300 text-indigo-700 hover:bg-indigo-50"
                onClick={() => setShowTransfer(true)}
              >
                <ArrowLeftRight className="w-3.5 h-3.5" /> Transferência
              </Button>
            </div>

            {/* Anexos */}
            <div className="flex gap-2 flex-wrap">
              {bobina.anexo_nf_url && (
                <button onClick={() => setViewer({ open: true, url: bobina.anexo_nf_url, name: bobina.anexo_nf_nome })}
                  className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors font-medium cursor-pointer">
                  <FileCheck className="w-3.5 h-3.5" /> NF
                </button>
              )}
              {bobina.anexo_cert_url && (
                <button onClick={() => setViewer({ open: true, url: bobina.anexo_cert_url, name: bobina.anexo_cert_nome })}
                  className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-blue-300 bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors font-medium cursor-pointer">
                  <ShieldCheck className="w-3.5 h-3.5" /> Certificado
                </button>
              )}
              {bobina.anexo_cert_ausencia && (
                <span className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-orange-300 bg-orange-50 text-orange-700 font-medium">
                  ⚠ Sem cert. — {bobina.anexo_cert_ausencia}
                </span>
              )}
              {bobina.foto_adicional_url && (
                <button onClick={() => setViewer({ open: true, url: bobina.foto_adicional_url, name: bobina.foto_adicional_nome })}
                  className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-purple-300 bg-purple-50 text-purple-700 hover:bg-purple-100 transition-colors font-medium cursor-pointer">
                  <Camera className="w-3.5 h-3.5" /> Foto adicional
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <ImageViewer
        open={viewer.open}
        onClose={() => setViewer({ open: false, url: "", name: "" })}
        url={viewer.url}
        name={viewer.name}
      />

      <TimelineBobinaModal
        open={showTimeline}
        onClose={() => setShowTimeline(false)}
        bobina={bobina}
      />
    </div>
  );
}