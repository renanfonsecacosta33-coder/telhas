import React from "react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import {
  Factory,
  Scissors,
  Gauge,
  TrendingDown,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Wrench,
  AlertOctagon,
} from "lucide-react";

export default function TopoExecutivoCards({ topoData, alertas = [] }) {
  if (!topoData) return null;
  const listaAlertas = Array.isArray(alertas) ? alertas : [];

  const {
    producaoTelhas = { metrosHoje: 0, metaHoje: 2500, percentualMeta: 0 },
    producaoCD = { kgHoje: 0, toneladasHoje: 0, metaKgHoje: 12000, percentualMeta: 0 },
    parqueMaquinas = { total: 0, rodando: 0, setup: 0, paradas: 0, manutencao: 0, disponibilidadePct: 0 },
    oeeGlobal = { oeePct: 0, disponibilidadePct: 0, performancePct: 0, qualidadePct: 0 },
    sucataGlobal = {
      indicePct: 0,
      metaPct: 2.5,
      kgTotalSucata: 0,
      status: "ok",
      dentroDaMeta: true,
    },
  } = topoData;

  const getStatusCor = (status) => {
    switch (status) {
      case "critico":
      case "perigo":
        return "text-red-500 bg-red-500/10 border-red-500/20";
      case "atencao":
      case "alerta":
        return "text-amber-500 bg-amber-500/10 border-amber-500/20";
      default:
        return "text-emerald-500 bg-emerald-500/10 border-emerald-500/20";
    }
  };

  return (
    <div className="space-y-4">
      {/* Barra de Alertas Críticos (se houver) */}
      {listaAlertas.length > 0 && (
        <div className="p-3 bg-red-950/40 border border-red-600/40 rounded-xl flex items-center justify-between gap-3 text-red-200">
          <div className="flex items-center gap-2.5 overflow-hidden">
            <AlertOctagon className="w-5 h-5 text-red-400 shrink-0 animate-pulse" />
            <div className="text-xs sm:text-sm font-semibold truncate">
              <span className="font-bold text-red-300">Atenção Gerencial: </span>
              {listaAlertas.slice(0, 2).map((a, i) => (
                <span key={i} className="mr-3">
                  • {typeof a === "string" ? a : a.mensagem || a.titulo}
                </span>
              ))}
              {listaAlertas.length > 2 && (
                <span className="text-xs text-red-400 font-normal">
                  (+{listaAlertas.length - 2} alertas)
                </span>
              )}
            </div>
          </div>
          <Badge variant="outline" className="border-red-500 text-red-300 text-xs shrink-0">
            {listaAlertas.length} Críticos
          </Badge>
        </div>
      )}

      {/* Grid de 4 Cards Executivos do Topo */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {/* 1. Produção Telhas */}
        <Card className="border-border bg-card/80 backdrop-blur-sm shadow-sm hover:border-blue-500/40 transition-all">
          <CardContent className="p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                <Factory className="w-4 h-4 text-blue-500" />
                Telhas & Painéis
              </span>
              <Badge variant="outline" className="text-[11px] font-mono border-blue-500/30 text-blue-400">
                Hoje
              </Badge>
            </div>

            <div className="flex items-baseline justify-between">
              <div>
                <span className="text-2xl font-black text-foreground tracking-tight">
                  {Number(producaoTelhas.metrosHoje || 0).toLocaleString("pt-BR", {
                    maximumFractionDigits: 1,
                  })}
                </span>
                <span className="text-xs text-muted-foreground font-medium ml-1">metros</span>
              </div>
              <span className="text-xs font-bold text-muted-foreground">
                Meta: {Number(producaoTelhas.metaHoje || 0).toLocaleString("pt-BR")} m
              </span>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-muted-foreground">
                <span>Progresso diário</span>
                <span className="font-bold text-blue-400">
                  {Math.round(producaoTelhas.percentualMeta || 0)}%
                </span>
              </div>
              <Progress
                value={Math.min(100, Math.round(producaoTelhas.percentualMeta || 0))}
                className="h-2 bg-muted [&>div]:bg-blue-500"
              />
            </div>
          </CardContent>
        </Card>

        {/* 2. Produção Corte & Dobra */}
        <Card className="border-border bg-card/80 backdrop-blur-sm shadow-sm hover:border-amber-500/40 transition-all">
          <CardContent className="p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                <Scissors className="w-4 h-4 text-amber-500" />
                Corte & Dobra
              </span>
              <Badge variant="outline" className="text-[11px] font-mono border-amber-500/30 text-amber-400">
                Hoje
              </Badge>
            </div>

            <div className="flex items-baseline justify-between">
              <div>
                <span className="text-2xl font-black text-foreground tracking-tight">
                  {Number((producaoCD.kgHoje || 0) / 1000).toLocaleString("pt-BR", {
                    minimumFractionDigits: 1,
                    maximumFractionDigits: 2,
                  })}
                </span>
                <span className="text-xs text-muted-foreground font-medium ml-1">ton</span>
                <span className="text-[11px] text-muted-foreground ml-1.5">
                  ({Number(producaoCD.kgHoje || 0).toLocaleString("pt-BR")} kg)
                </span>
              </div>
              <span className="text-xs font-bold text-muted-foreground">
                Meta: {Number((producaoCD.metaKgHoje || 12000) / 1000).toFixed(1)} t
              </span>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-muted-foreground">
                <span>Progresso diário</span>
                <span className="font-bold text-amber-400">
                  {Math.round(producaoCD.percentualMeta || 0)}%
                </span>
              </div>
              <Progress
                value={Math.min(100, Math.round(producaoCD.percentualMeta || 0))}
                className="h-2 bg-muted [&>div]:bg-amber-500"
              />
            </div>
          </CardContent>
        </Card>

        {/* 3. OEE & Parque de Máquinas */}
        <Card className="border-border bg-card/80 backdrop-blur-sm shadow-sm hover:border-emerald-500/40 transition-all">
          <CardContent className="p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                <Gauge className="w-4 h-4 text-emerald-500" />
                Disponibilidade / OEE
              </span>
              <Badge
                variant="outline"
                className={`text-[11px] font-semibold border ${
                  oeeGlobal.oeePct >= 75
                    ? "border-emerald-500/30 text-emerald-400"
                    : oeeGlobal.oeePct >= 50
                    ? "border-amber-500/30 text-amber-400"
                    : "border-red-500/30 text-red-400"
                }`}
              >
                {Math.round(oeeGlobal.oeePct || parqueMaquinas.disponibilidadePct || 0)}% OEE
              </Badge>
            </div>

            <div className="flex items-baseline justify-between">
              <div>
                <span className="text-2xl font-black text-emerald-400 tracking-tight">
                  {parqueMaquinas.rodando || 0}
                </span>
                <span className="text-xs text-muted-foreground font-medium ml-1">
                  / {parqueMaquinas.total || 0} rodando
                </span>
              </div>
              <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                <span className="inline-block w-2 h-2 rounded-full bg-emerald-500"></span>
                <span>{parqueMaquinas.rodando || 0} operando</span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-1 pt-0.5 text-center text-[10px]">
              <div className="p-1 rounded bg-muted/60">
                <span className="text-muted-foreground block">Setup</span>
                <span className="font-bold text-blue-400">{parqueMaquinas.setup || 0}</span>
              </div>
              <div className="p-1 rounded bg-muted/60">
                <span className="text-muted-foreground block">Paradas</span>
                <span className="font-bold text-amber-400">{parqueMaquinas.paradas || 0}</span>
              </div>
              <div className="p-1 rounded bg-muted/60">
                <span className="text-muted-foreground block">Manut.</span>
                <span className="font-bold text-red-400">{parqueMaquinas.manutencao || 0}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* 4. Índice Global de Perda / Sucata (SCRAP) */}
        <Card className="border-border bg-card/80 backdrop-blur-sm shadow-sm hover:border-purple-500/40 transition-all">
          <CardContent className="p-4 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-1.5">
                <TrendingDown className="w-4 h-4 text-purple-500" />
                Índice de Sucata (SCRAP)
              </span>
              <Badge
                variant="outline"
                className={`text-[11px] font-semibold border ${
                  sucataGlobal.dentroDaMeta
                    ? "border-emerald-500/30 text-emerald-400"
                    : "border-red-500/30 text-red-400"
                }`}
              >
                Meta: {Number(sucataGlobal.metaPct || 2.5).toFixed(1)}%
              </Badge>
            </div>

            <div className="flex items-baseline justify-between">
              <div>
                <span
                  className={`text-2xl font-black tracking-tight ${
                    sucataGlobal.dentroDaMeta ? "text-emerald-400" : "text-red-400"
                  }`}
                >
                  {Number(sucataGlobal.indicePct || 0).toFixed(2)}%
                </span>
                <span className="text-xs text-muted-foreground font-medium ml-1">perda real</span>
              </div>
              <span className="text-xs text-muted-foreground">
                {Number(sucataGlobal.kgTotalSucata || 0).toLocaleString("pt-BR", {
                  maximumFractionDigits: 0,
                })}{" "}
                kg refugo
              </span>
            </div>

            <div className="space-y-1">
              <div className="flex justify-between text-[11px] text-muted-foreground">
                <span>Status Lean / SCRAP</span>
                <span
                  className={`font-bold ${
                    sucataGlobal.dentroDaMeta ? "text-emerald-400" : "text-red-400"
                  }`}
                >
                  {sucataGlobal.dentroDaMeta ? "✓ Controlado" : "⚠️ Acima do Limite"}
                </span>
              </div>
              <Progress
                value={Math.min(
                  100,
                  Math.round(
                    ((sucataGlobal.indicePct || 0) / (sucataGlobal.metaPct || 2.5)) * 100
                  )
                )}
                className={`h-2 bg-muted ${
                  sucataGlobal.dentroDaMeta ? "[&>div]:bg-emerald-500" : "[&>div]:bg-red-500"
                }`}
              />
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
