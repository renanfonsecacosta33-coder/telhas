import React, { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Scissors,
  Layers,
  Sparkles,
  TrendingUp,
  AlertTriangle,
  PlusCircle,
  Archive,
  CheckCircle2,
  Trash2,
  Zap,
} from "lucide-react";
import { toast } from "sonner";
import {
  calcularAproveitamentoChapa,
  calcularRankingRetrabalho,
  segregarRetalhoVsSucata,
} from "@/lib/gerencia/corteDobraCalc";

export default function AbaCorteDobraAproveitamento({
  ordensCD = [],
  retalhos = [],
  chapas = [],
  onRegistrarSegregacao,
  cacambas = [],
  custoKgAco = 8.2,
}) {
  const [modalSegregacaoAberto, setModalSegregacaoAberto] = useState(false);
  const [formSegregacao, setFormSegregacao] = useState({
    tipo_material: "galvanizado",
    espessura: 0.50,
    largura_mm: 300,
    comprimento_mm: 1200,
    peso_kg: "",
    destino: "retalho", // "retalho" (estoque) ou "sucata" (caçamba)
    cacamba_id: cacambas[0]?.id || "",
    motivo: "Sobra de corte guilhotina",
    localizacao: "Rack Retalhos G1",
  });

  // 1. Aproveitamento de Chapa
  const metricasAproveitamento = calcularAproveitamentoChapa({
    ordens: ordensCD,
    chapas,
  });

  // 2. Ranking Financeiro de Retrabalhos / NC
  const rankingRetrabalho = calcularRankingRetrabalho({
    ordens: ordensCD,
    custoKg: custoKgAco,
  });

  const listaRanking = Array.isArray(rankingRetrabalho?.ranking)
    ? rankingRetrabalho.ranking
    : Array.isArray(rankingRetrabalho?.itens)
    ? rankingRetrabalho.itens
    : [];

  const handleSalvarSegregacao = async (e) => {
    e.preventDefault();
    if (!formSegregacao.peso_kg || parseFloat(formSegregacao.peso_kg) <= 0) {
      toast.error("Informe o peso do material.");
      return;
    }
    try {
      if (onRegistrarSegregacao) {
        await onRegistrarSegregacao({
          ...formSegregacao,
          peso_kg: parseFloat(formSegregacao.peso_kg),
          data: new Date().toISOString(),
        });
        toast.success(
          formSegregacao.destino === "retalho"
            ? "Retalho adicionado ao estoque secundário com sucesso!"
            : "Sucata direcionada para caçamba com sucesso!"
        );
        setModalSegregacaoAberto(false);
        setFormSegregacao((prev) => ({
          ...prev,
          peso_kg: "",
          motivo: "Sobra de corte guilhotina",
        }));
      }
    } catch (err) {
      toast.error("Erro ao registrar segregação: " + err.message);
    }
  };

  const getStatusAproveitamento = (pct) => {
    if (pct >= 90) return { cor: "text-emerald-400", badge: "Excelente", bar: "bg-emerald-500" };
    if (pct >= 80) return { cor: "text-blue-400", badge: "Dentro da Meta", bar: "bg-blue-500" };
    if (pct >= 70) return { cor: "text-amber-400", badge: "Atenção Lean", bar: "bg-amber-500" };
    return { cor: "text-red-400", badge: "Crítico / Alto Refugo", bar: "bg-red-500" };
  };

  const statusAp = getStatusAproveitamento(metricasAproveitamento.taxaAproveitamentoPct || 85);

  return (
    <div className="space-y-6">
      {/* 1. Indicador Master: Taxa de Aproveitamento de Chapa */}
      <Card className="border-border bg-card">
        <CardHeader className="pb-3 border-b border-border/60 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base sm:text-lg font-bold flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-amber-500" />
              Taxa Global de Aproveitamento de Chapas & Bobinas
            </CardTitle>
            <CardDescription className="text-xs">
              Relação física entre peças líquidas faturadas e o peso bruto consumido de aço
            </CardDescription>
          </div>
          <Badge variant="outline" className={`font-semibold border ${statusAp.cor}`}>
            {statusAp.badge}
          </Badge>
        </CardHeader>
        <CardContent className="pt-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-4 bg-muted/30 rounded-xl space-y-1">
              <span className="text-xs text-muted-foreground font-semibold uppercase block">
                Aproveitamento Líquido
              </span>
              <div className="flex items-baseline gap-2">
                <span className={`text-3xl font-black font-mono ${statusAp.cor}`}>
                  {Number(metricasAproveitamento.taxaAproveitamentoPct || 85).toFixed(1)}%
                </span>
                <span className="text-xs text-muted-foreground">Meta: 88.0%</span>
              </div>
              <Progress
                value={Number(metricasAproveitamento.taxaAproveitamentoPct || 85)}
                className={`h-2.5 mt-2 bg-muted [&>div]:${statusAp.bar}`}
              />
            </div>

            <div className="p-4 bg-muted/30 rounded-xl space-y-1">
              <span className="text-xs text-muted-foreground font-semibold uppercase block">
                Peso Bruto Consumido
              </span>
              <div className="text-2xl font-black text-foreground font-mono">
                {Number(metricasAproveitamento.pesoBrutoConsumidoKg || 0).toLocaleString("pt-BR", {
                  maximumFractionDigits: 0,
                })}{" "}
                <span className="text-xs text-muted-foreground font-normal">kg</span>
              </div>
              <span className="text-xs text-muted-foreground block">
                Peças boas:{" "}
                {Number(metricasAproveitamento.pesoPecasBoasKg || 0).toLocaleString("pt-BR", {
                  maximumFractionDigits: 0,
                })}{" "}
                kg
              </span>
            </div>

            <div className="p-4 bg-muted/30 rounded-xl space-y-1">
              <span className="text-xs text-muted-foreground font-semibold uppercase block">
                Perda em Sucata / Retalho
              </span>
              <div className="text-2xl font-black text-red-400 font-mono">
                {Number(metricasAproveitamento.pesoPerdaTotalKg || 0).toLocaleString("pt-BR", {
                  maximumFractionDigits: 0,
                })}{" "}
                <span className="text-xs text-muted-foreground font-normal">kg</span>
              </div>
              <span className="text-xs text-muted-foreground block">
                Impacto: R${" "}
                {Number(
                  (metricasAproveitamento.pesoPerdaTotalKg || 0) * custoKgAco
                ).toLocaleString("pt-BR", { maximumFractionDigits: 0 })}
              </span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 2. Segregação: Retalhos Aproveitáveis vs Sucata Real */}
      <Card className="border-border bg-card">
        <CardHeader className="pb-3 border-b border-border/60 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base sm:text-lg font-bold flex items-center gap-2">
              <Archive className="w-5 h-5 text-blue-500" />
              Segregação: Retalhos de Reuso vs. Sucata Descartada
            </CardTitle>
            <CardDescription className="text-xs">
              Sobras com medidas aproveitáveis voltam ao estoque para calhas e rufos; restos vão à caçamba
            </CardDescription>
          </div>
          <Dialog open={modalSegregacaoAberto} onOpenChange={setModalSegregacaoAberto}>
            <DialogTrigger asChild>
              <Button size="sm" className="bg-blue-600 hover:bg-blue-700 text-white text-xs h-8 gap-1.5">
                <PlusCircle className="w-3.5 h-3.5" />
                Registrar Sobra / Retalho
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-md">
              <form onSubmit={handleSalvarSegregacao}>
                <DialogHeader>
                  <DialogTitle className="text-base font-bold">
                    Classificar Sobra de Corte & Dobra
                  </DialogTitle>
                </DialogHeader>
                <div className="space-y-3.5 py-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Destino da Sobra</label>
                    <div className="grid grid-cols-2 gap-2">
                      <Button
                        type="button"
                        variant={formSegregacao.destino === "retalho" ? "default" : "outline"}
                        onClick={() =>
                          setFormSegregacao((prev) => ({ ...prev, destino: "retalho" }))
                        }
                        className="text-xs h-9 justify-center gap-1.5"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        Retalho (Estoque)
                      </Button>
                      <Button
                        type="button"
                        variant={formSegregacao.destino === "sucata" ? "destructive" : "outline"}
                        onClick={() =>
                          setFormSegregacao((prev) => ({ ...prev, destino: "sucata" }))
                        }
                        className="text-xs h-9 justify-center gap-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Sucata (Caçamba)
                      </Button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Material</label>
                      <select
                        value={formSegregacao.tipo_material}
                        onChange={(e) =>
                          setFormSegregacao((prev) => ({ ...prev, tipo_material: e.target.value }))
                        }
                        className="w-full text-xs p-2 rounded-lg border border-border bg-background"
                      >
                        <option value="galvanizado">Galvanizado</option>
                        <option value="galvalume">Galvalume</option>
                        <option value="aco_carbono">Aço Carbono / Preto</option>
                        <option value="inox">Inox</option>
                        <option value="pre_pintado">Pré-Pintado</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Espessura (mm)</label>
                      <Input
                        type="number"
                        step="0.05"
                        value={formSegregacao.espessura}
                        onChange={(e) =>
                          setFormSegregacao((prev) => ({
                            ...prev,
                            espessura: parseFloat(e.target.value) || 0,
                          }))
                        }
                        className="text-xs font-mono"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Largura (mm)</label>
                      <Input
                        type="number"
                        value={formSegregacao.largura_mm}
                        onChange={(e) =>
                          setFormSegregacao((prev) => ({
                            ...prev,
                            largura_mm: parseFloat(e.target.value) || 0,
                          }))
                        }
                        className="text-xs font-mono"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Compr. (mm)</label>
                      <Input
                        type="number"
                        value={formSegregacao.comprimento_mm}
                        onChange={(e) =>
                          setFormSegregacao((prev) => ({
                            ...prev,
                            comprimento_mm: parseFloat(e.target.value) || 0,
                          }))
                        }
                        className="text-xs font-mono"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Peso (kg)</label>
                      <Input
                        type="number"
                        step="0.1"
                        placeholder="Ex: 8.5"
                        value={formSegregacao.peso_kg}
                        onChange={(e) =>
                          setFormSegregacao((prev) => ({ ...prev, peso_kg: e.target.value }))
                        }
                        className="text-xs font-mono font-bold"
                      />
                    </div>
                  </div>

                  {formSegregacao.destino === "retalho" ? (
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Localização no Rack / Barracão</label>
                      <Input
                        type="text"
                        placeholder="Ex: Rack A - Gaveta 3"
                        value={formSegregacao.localizacao}
                        onChange={(e) =>
                          setFormSegregacao((prev) => ({ ...prev, localizacao: e.target.value }))
                        }
                        className="text-xs"
                      />
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Caçamba de Destino</label>
                      <select
                        value={formSegregacao.cacamba_id}
                        onChange={(e) =>
                          setFormSegregacao((prev) => ({ ...prev, cacamba_id: e.target.value }))
                        }
                        className="w-full text-xs p-2 rounded-lg border border-border bg-background"
                      >
                        {cacambas.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.identificacao || c.tipo_material} ({c.peso_estimado_kg || 0} kg)
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Motivo da Sobra</label>
                    <Input
                      type="text"
                      placeholder="Ex: Final de tira guilhotina"
                      value={formSegregacao.motivo}
                      onChange={(e) =>
                        setFormSegregacao((prev) => ({ ...prev, motivo: e.target.value }))
                      }
                      className="text-xs"
                    />
                  </div>
                </div>
                <DialogFooter>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setModalSegregacaoAberto(false)}
                    className="text-xs"
                  >
                    Cancelar
                  </Button>
                  <Button type="submit" className="bg-blue-600 hover:bg-blue-700 text-white text-xs">
                    Confirmar Registro
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          {retalhos.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-foreground">
              Nenhum retalho secundário registrado no momento. Todas as sobras foram reaproveitadas
              ou direcionadas para caçamba.
            </div>
          ) : (
            <Table>
              <TableHeader className="bg-muted/40">
                <TableRow>
                  <TableHead className="text-xs font-bold">Material</TableHead>
                  <TableHead className="text-xs font-bold">Dimensões (mm)</TableHead>
                  <TableHead className="text-xs font-bold text-right">Peso (kg)</TableHead>
                  <TableHead className="text-xs font-bold">Localização</TableHead>
                  <TableHead className="text-xs font-bold">Origem / Motivo</TableHead>
                  <TableHead className="text-xs font-bold text-right">Ação</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {retalhos.slice(0, 8).map((ret, idx) => (
                  <TableRow key={ret.id || idx} className="hover:bg-muted/30">
                    <TableCell className="text-xs font-semibold">
                      {ret.tipo_material || ret.material || "Aço"} ({ret.espessura || "—"} mm)
                    </TableCell>
                    <TableCell className="text-xs font-mono">
                      {ret.largura_mm || 0} × {ret.comprimento_mm || 0} mm
                    </TableCell>
                    <TableCell className="text-xs font-mono font-bold text-right">
                      {Number(ret.peso_kg || 0).toFixed(1)} kg
                    </TableCell>
                    <TableCell className="text-xs">
                      <Badge variant="outline" className="text-[11px] font-normal">
                        {ret.localizacao || "Rack Geral"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {ret.motivo || "Sobra de corte"}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-xs h-7 text-emerald-400 hover:text-emerald-300"
                        onClick={() => toast.info(`Retalho ${ret.id} selecionado para reuso em OP.`)}
                      >
                        Reutilizar
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* 3. Ranking Financeiro de Retrabalhos e Não Conformidades (NC) */}
      <Card className="border-border bg-card">
        <CardHeader className="pb-3 border-b border-border/60">
          <CardTitle className="text-base sm:text-lg font-bold flex items-center gap-2">
            <AlertTriangle className="w-5 h-5 text-red-500" />
            Ranking Financeiro de Retrabalhos & Não Conformidades (NC)
          </CardTitle>
          <CardDescription className="text-xs">
            Causa raiz dos retrabalhos ponderada pelo peso e custo do material danificado
          </CardDescription>
        </CardHeader>
        <CardContent className="pt-4 space-y-4">
          {listaRanking.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-foreground">
              ✓ Nenhuma não conformidade ou retrabalho apontado no período. Processos estáveis.
            </div>
          ) : (
            <div className="space-y-3">
              {listaRanking.map((motivo, idx) => (
                <div key={idx} className="p-3 bg-muted/40 rounded-xl space-y-2">
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-bold flex items-center gap-2">
                      <span className="w-5 h-5 rounded-full bg-red-500/20 text-red-400 flex items-center justify-center text-[10px] font-bold">
                        {idx + 1}
                      </span>
                      {motivo.motivo}
                    </span>
                    <span className="font-mono font-bold text-red-400">
                      R$ {Number(motivo.prejuizoTotalR || motivo.custoPerda || 0).toLocaleString("pt-BR", {
                        maximumFractionDigits: 0,
                      })}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>
                      {motivo.ocorrencias || motivo.qtdOcorrencias || 0} apontamentos ({Number(motivo.kgTotal || motivo.pesoKgTotal || 0).toFixed(0)} kg)
                    </span>
                    <span>{Number(motivo.percentualTotal || motivo.percentualCusto || 0).toFixed(1)}% das perdas</span>
                  </div>

                  <Progress
                    value={Number(motivo.percentualTotal || motivo.percentualCusto || 0)}
                    className="h-1.5 bg-muted [&>div]:bg-red-500"
                  />
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
