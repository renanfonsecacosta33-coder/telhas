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
  Trash2,
  Scale,
  Truck,
  DollarSign,
  PlusCircle,
  AlertTriangle,
  CheckCircle2,
  FileText,
  TrendingUp,
} from "lucide-react";
import { toast } from "sonner";
import {
  calcularLotacaoCacamba,
  conciliarTicketBalanca,
  resumirCacambasESucata,
  sugerirPrecoSucataPorTipo,
} from "@/lib/gerencia/cacambasCalc";

export default function AbaCacambasSucata({
  cacambas = [],
  movimentacoesSucata = [],
  onSalvarCacamba,
  onSolicitarTroca,
  onRegistrarTicket,
  onRegistrarDeposito,
}) {
  const listaCacambas = Array.isArray(cacambas) ? cacambas : [];
  const listaMovimentacoes = Array.isArray(movimentacoesSucata) ? movimentacoesSucata : [];

  const [modalNovaCacamba, setModalNovaCacamba] = useState(false);
  const [formCacamba, setFormCacamba] = useState({
    identificacao: "Caçamba 04",
    tipo_material: "galvalume",
    capacidade_max_kg: 5000,
    localizacao: "Pátio Externo - Portão 2",
  });

  const [modalTicketAberto, setModalTicketAberto] = useState(false);
  const [ticketForm, setTicketForm] = useState({
    cacamba_id: listaCacambas[0]?.id || "",
    numero_ticket: "",
    empresa_coleta: "Recicladora Paranaense",
    peso_bruto_kg: "",
    tara_kg: "",
    valor_kg: 0.95,
  });

  // Resumo de caçambas e receita
  const resumoGeral = resumirCacambasESucata({
    cacambas: listaCacambas,
    movimentacoes: listaMovimentacoes,
  });

  const handleCadastrarCacamba = async (e) => {
    e.preventDefault();
    try {
      if (onSalvarCacamba) {
        await onSalvarCacamba({
          ...formCacamba,
          capacidade_max_kg: parseFloat(formCacamba.capacidade_max_kg) || 5000,
          peso_estimado_kg: 0,
          status: "ativa",
        });
        toast.success("Nova caçamba cadastrada com sucesso!");
        setModalNovaCacamba(false);
      }
    } catch (err) {
      toast.error("Erro ao cadastrar caçamba: " + err.message);
    }
  };

  const handleSolicitarTroca = async (cacamba) => {
    try {
      if (onSolicitarTroca) {
        await onSolicitarTroca({
          cacambaId: cacamba.id,
          dados: {
            data_solicitacao: new Date().toISOString(),
            peso_estimado_kg: cacamba.peso_estimado_kg || 0,
          },
        });
        toast.success(`Coleta solicitada para ${cacamba.identificacao || "Caçamba"}!`);
      }
    } catch (err) {
      toast.error("Erro ao solicitar troca: " + err.message);
    }
  };

  const handleConciliarTicket = async (e) => {
    e.preventDefault();
    const bruto = parseFloat(ticketForm.peso_bruto_kg) || 0;
    const tara = parseFloat(ticketForm.tara_kg) || 0;
    const liquido = Math.max(0, bruto - tara);

    if (liquido <= 0) {
      toast.error("O peso líquido da balança deve ser maior que zero.");
      return;
    }

    try {
      if (onRegistrarTicket) {
        await onRegistrarTicket({
          cacamba_id: ticketForm.cacamba_id,
          numero_ticket: ticketForm.numero_ticket,
          empresa_coleta: ticketForm.empresa_coleta,
          peso_bruto_kg: bruto,
          tara_kg: tara,
          peso_liquido_balanca_kg: liquido,
          valor_kg: parseFloat(ticketForm.valor_kg) || 0,
          data_pesagem: new Date().toISOString(),
        });
        toast.success("Ticket de balança registrado e conciliado com sucesso!");
        setModalTicketAberto(false);
        setTicketForm({
          cacamba_id: cacambas[0]?.id || "",
          numero_ticket: "",
          empresa_coleta: "Recicladora Paranaense",
          peso_bruto_kg: "",
          tara_kg: "",
          valor_kg: 0.95,
        });
      }
    } catch (err) {
      toast.error("Erro ao conciliar ticket: " + err.message);
    }
  };

  // Cálculo prévio de divergência no modal de ticket
  const pesoEstimadoSelecionado =
    listaCacambas.find((c) => c.id === ticketForm.cacamba_id)?.peso_estimado_kg || 0;
  const pesoLiquidoSimulado = Math.max(
    0,
    (parseFloat(ticketForm.peso_bruto_kg) || 0) - (parseFloat(ticketForm.tara_kg) || 0)
  );
  const divergenciaPreviewKg = pesoLiquidoSimulado - pesoEstimadoSelecionado;
  const receitaEstimadaR$ = pesoLiquidoSimulado * (parseFloat(ticketForm.valor_kg) || 0);

  return (
    <div className="space-y-6">
      {/* 1. Header com Resumo de Receita com Sucata & Ações Rápidas */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card className="border-border bg-card">
          <CardContent className="p-4 flex items-center justify-between">
            <div className="space-y-0.5">
              <span className="text-xs text-muted-foreground uppercase font-semibold block">
                Receita Recuperada (Mês)
              </span>
              <span className="text-2xl font-black text-emerald-400 font-mono">
                R${" "}
                {Number(resumoGeral.receitaTotalMes || 0).toLocaleString("pt-BR", {
                  minimumFractionDigits: 2,
                  maximumFractionDigits: 2,
                })}
              </span>
              <span className="text-[11px] text-muted-foreground block">
                Abatimento direto do custo fabril
              </span>
            </div>
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-400">
              <DollarSign className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardContent className="p-4 flex items-center justify-between">
            <div className="space-y-0.5">
              <span className="text-xs text-muted-foreground uppercase font-semibold block">
                Sucata Expedida
              </span>
              <span className="text-2xl font-black text-foreground font-mono">
                {Number((resumoGeral.pesoTotalExpedidoKg || 0) / 1000).toFixed(2)}{" "}
                <span className="text-xs text-muted-foreground font-normal">toneladas</span>
              </span>
              <span className="text-[11px] text-muted-foreground block">
                {resumoGeral.totalTicketsMes || 0} coletas realizadas
              </span>
            </div>
            <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-blue-400">
              <Truck className="w-5 h-5" />
            </div>
          </CardContent>
        </Card>

        <Card className="border-border bg-card">
          <CardContent className="p-4 flex items-center justify-between">
            <div className="space-y-0.5">
              <span className="text-xs text-muted-foreground uppercase font-semibold block">
                Caçambas no Pátio
              </span>
              <span className="text-2xl font-black text-foreground font-mono">
                {listaCacambas.length} ativas
              </span>
              <span className="text-[11px] text-amber-400 font-medium block">
                {listaCacambas.filter((c) => (c.lotacao_pct || 0) >= 80).length} exigem troca imediata
              </span>
            </div>
            <Dialog open={modalTicketAberto} onOpenChange={setModalTicketAberto}>
              <DialogTrigger asChild>
                <Button size="sm" className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs h-9 gap-1.5 shadow-sm">
                  <Scale className="w-3.5 h-3.5" />
                  Ticket Balança
                </Button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-md">
                <form onSubmit={handleConciliarTicket}>
                  <DialogHeader>
                    <DialogTitle className="text-base font-bold flex items-center gap-2">
                      <Scale className="w-5 h-5 text-emerald-500" />
                      Conciliar Ticket de Pesagem da Balança
                    </DialogTitle>
                  </DialogHeader>
                  <div className="space-y-3.5 py-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Caçamba Retirada</label>
                      <select
                        value={ticketForm.cacamba_id}
                        onChange={(e) =>
                          setTicketForm((prev) => ({ ...prev, cacamba_id: e.target.value }))
                        }
                        className="w-full text-xs p-2 rounded-lg border border-border bg-background"
                      >
                        {listaCacambas.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.identificacao || c.tipo_material} (Estimado: {c.peso_estimado_kg || 0}{" "}
                            kg)
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold">Nº Ticket / NF Balança</label>
                        <Input
                          type="text"
                          placeholder="Ex: T-99420"
                          value={ticketForm.numero_ticket}
                          onChange={(e) =>
                            setTicketForm((prev) => ({ ...prev, numero_ticket: e.target.value }))
                          }
                          className="text-xs"
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold">Empresa Coletora</label>
                        <Input
                          type="text"
                          value={ticketForm.empresa_coleta}
                          onChange={(e) =>
                            setTicketForm((prev) => ({ ...prev, empresa_coleta: e.target.value }))
                          }
                          className="text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <div className="space-y-1">
                        <label className="text-xs font-semibold">Peso Bruto (kg)</label>
                        <Input
                          type="number"
                          placeholder="Ex: 14200"
                          value={ticketForm.peso_bruto_kg}
                          onChange={(e) =>
                            setTicketForm((prev) => ({ ...prev, peso_bruto_kg: e.target.value }))
                          }
                          className="text-xs font-mono"
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold">Tara Caminhão (kg)</label>
                        <Input
                          type="number"
                          placeholder="Ex: 9400"
                          value={ticketForm.tara_kg}
                          onChange={(e) =>
                            setTicketForm((prev) => ({ ...prev, tara_kg: e.target.value }))
                          }
                          className="text-xs font-mono"
                          required
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-xs font-semibold">Preço R$/kg</label>
                        <Input
                          type="number"
                          step="0.01"
                          value={ticketForm.valor_kg}
                          onChange={(e) =>
                            setTicketForm((prev) => ({ ...prev, valor_kg: e.target.value }))
                          }
                          className="text-xs font-mono"
                        />
                      </div>
                    </div>

                    {/* Comparador Balança vs Sistema */}
                    {pesoLiquidoSimulado > 0 && (
                      <div className="p-3 bg-muted/40 rounded-xl space-y-1.5 text-xs">
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Peso Líquido Balança:</span>
                          <span className="font-mono font-bold text-foreground">
                            {pesoLiquidoSimulado.toLocaleString("pt-BR")} kg
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">Estimado pelo Sistema:</span>
                          <span className="font-mono">
                            {pesoEstimadoSelecionado.toLocaleString("pt-BR")} kg
                          </span>
                        </div>
                        <div className="flex justify-between border-t border-border/60 pt-1">
                          <span className="font-semibold">Divergência de Balança:</span>
                          <span
                            className={`font-mono font-bold ${
                              Math.abs(divergenciaPreviewKg) > 200
                                ? "text-amber-400"
                                : "text-emerald-400"
                            }`}
                          >
                            {divergenciaPreviewKg > 0 ? "+" : ""}
                            {divergenciaPreviewKg.toFixed(0)} kg (
                            {pesoEstimadoSelecionado > 0
                              ? ((divergenciaPreviewKg / pesoEstimadoSelecionado) * 100).toFixed(1)
                              : 0}
                            %)
                          </span>
                        </div>
                        <div className="flex justify-between text-emerald-400 font-bold pt-0.5">
                          <span>Receita da Venda:</span>
                          <span>
                            R${" "}
                            {receitaEstimadaR$.toLocaleString("pt-BR", {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                  <DialogFooter>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setModalTicketAberto(false)}
                      className="text-xs"
                    >
                      Cancelar
                    </Button>
                    <Button type="submit" className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs">
                      Confirmar Ticket
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          </CardContent>
        </Card>
      </div>

      {/* 2. Grid Visual de Lotação das Caçambas */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-base font-bold text-foreground flex items-center gap-2">
              <Trash2 className="w-5 h-5 text-purple-400" />
              Medidor Visual de Lotação por Caçamba
            </h3>
            <p className="text-xs text-muted-foreground">
              Acompanhamento contínuo do peso acumulado para prevenir transbordo e agilizar trocas
            </p>
          </div>
          <Dialog open={modalNovaCacamba} onOpenChange={setModalNovaCacamba}>
            <DialogTrigger asChild>
              <Button size="sm" variant="outline" className="text-xs h-8 gap-1.5 border-border">
                <PlusCircle className="w-3.5 h-3.5" />
                Nova Caçamba
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-md">
              <form onSubmit={handleCadastrarCacamba}>
                <DialogHeader>
                  <DialogTitle className="text-base font-bold">Cadastrar Caçamba no Pátio</DialogTitle>
                </DialogHeader>
                <div className="space-y-3 py-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Identificação</label>
                    <Input
                      type="text"
                      placeholder="Ex: Caçamba 04 - Aço Carbono"
                      value={formCacamba.identificacao}
                      onChange={(e) =>
                        setFormCacamba((prev) => ({ ...prev, identificacao: e.target.value }))
                      }
                      className="text-xs"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Tipo de Material / Sucata</label>
                    <select
                      value={formCacamba.tipo_material}
                      onChange={(e) =>
                        setFormCacamba((prev) => ({ ...prev, tipo_material: e.target.value }))
                      }
                      className="w-full text-xs p-2 rounded-lg border border-border bg-background"
                    >
                      <option value="galvalume">Galvalume / Telhas</option>
                      <option value="galvanizado">Galvanizado</option>
                      <option value="aco_carbono">Aço Carbono / Preto</option>
                      <option value="isopor">Isopor / Plásticos</option>
                      <option value="mista">Mista / Gerais</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Capacidade Máxima (kg)</label>
                    <Input
                      type="number"
                      value={formCacamba.capacidade_max_kg}
                      onChange={(e) =>
                        setFormCacamba((prev) => ({
                          ...prev,
                          capacidade_max_kg: e.target.value,
                        }))
                      }
                      className="text-xs font-mono"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Localização no Pátio</label>
                    <Input
                      type="text"
                      value={formCacamba.localizacao}
                      onChange={(e) =>
                        setFormCacamba((prev) => ({ ...prev, localizacao: e.target.value }))
                      }
                      className="text-xs"
                    />
                  </div>
                </div>
                <DialogFooter>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setModalNovaCacamba(false)}
                    className="text-xs"
                  >
                    Cancelar
                  </Button>
                  <Button type="submit" className="bg-purple-600 hover:bg-purple-700 text-white text-xs">
                    Cadastrar
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {listaCacambas.map((cacamba) => {
            const lotacao = calcularLotacaoCacamba(cacamba);
            const isQuaseCheia = lotacao.percentualLotacao >= 80;
            const isCheia = lotacao.percentualLotacao >= 95;

            return (
              <Card
                key={cacamba.id}
                className={`border bg-card transition-all ${
                  isCheia
                    ? "border-red-500/50 bg-red-950/10 shadow-md shadow-red-950/20"
                    : isQuaseCheia
                    ? "border-amber-500/50 bg-amber-950/10"
                    : "border-border"
                }`}
              >
                <CardContent className="p-4 space-y-3">
                  <div className="flex items-start justify-between">
                    <div>
                      <h4 className="font-bold text-sm text-foreground flex items-center gap-1.5">
                        <Trash2
                          className={`w-4 h-4 ${
                            isCheia
                              ? "text-red-400"
                              : isQuaseCheia
                              ? "text-amber-400"
                              : "text-purple-400"
                          }`}
                        />
                        {cacamba.identificacao || "Caçamba"}
                      </h4>
                      <span className="text-[11px] text-muted-foreground block">
                        Material:{" "}
                        <span className="font-medium text-foreground uppercase">
                          {cacamba.tipo_material || "Aço"}
                        </span>
                      </span>
                    </div>
                    <Badge
                      variant="outline"
                      className={`text-[11px] font-bold border ${
                        isCheia
                          ? "border-red-500 text-red-400"
                          : isQuaseCheia
                          ? "border-amber-500 text-amber-400"
                          : "border-emerald-500/30 text-emerald-400"
                      }`}
                    >
                      {lotacao.percentualLotacao?.toFixed(0)}% Lotação
                    </Badge>
                  </div>

                  {/* Barra de Progresso Visual de Lotação */}
                  <div className="space-y-1">
                    <div className="flex justify-between text-xs font-mono">
                      <span>
                        {Number(cacamba.peso_estimado_kg || 0).toLocaleString("pt-BR")} kg
                      </span>
                      <span className="text-muted-foreground">
                        Capacidade:{" "}
                        {Number(cacamba.capacidade_max_kg || 5000).toLocaleString("pt-BR")} kg
                      </span>
                    </div>
                    <Progress
                      value={Math.min(100, lotacao.percentualLotacao)}
                      className={`h-3 bg-muted ${
                        isCheia
                          ? "[&>div]:bg-red-500"
                          : isQuaseCheia
                          ? "[&>div]:bg-amber-500"
                          : "[&>div]:bg-purple-500"
                      }`}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1 border-t border-border/40">
                    <span>{cacamba.localizacao || "Pátio Principal"}</span>
                    {cacamba.troca_solicitada ? (
                      <span className="text-amber-400 font-bold flex items-center gap-1">
                        <Truck className="w-3.5 h-3.5 animate-pulse" />
                        Coleta Solicitada
                      </span>
                    ) : (
                      <Button
                        size="sm"
                        variant={isQuaseCheia ? "destructive" : "outline"}
                        className="text-xs h-7 px-2.5"
                        onClick={() => handleSolicitarTroca(cacamba)}
                      >
                        Solicitar Troca
                      </Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </div>

      {/* 3. Histórico de Movimentações & Coletas */}
      <Card className="border-border bg-card">
        <CardHeader className="pb-3 border-b border-border/60">
          <CardTitle className="text-base font-bold flex items-center gap-2">
            <FileText className="w-4 h-4 text-blue-400" />
            Histórico Recente de Coletas & Tickets de Sucata
          </CardTitle>
          <CardDescription className="text-xs">
            Registro das retiradas de caçambas com conciliação balança vs. sistema
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          {listaMovimentacoes.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-foreground">
              Nenhuma movimentação de sucata registrada no período selecionado.
            </div>
          ) : (
            <Table>
              <TableHeader className="bg-muted/40">
                <TableRow>
                  <TableHead className="text-xs font-bold">Data / Hora</TableHead>
                  <TableHead className="text-xs font-bold">Caçamba / Material</TableHead>
                  <TableHead className="text-xs font-bold">Ticket / Coletora</TableHead>
                  <TableHead className="text-xs font-bold text-right">Peso Líquido</TableHead>
                  <TableHead className="text-xs font-bold text-right">Divergência</TableHead>
                  <TableHead className="text-xs font-bold text-right text-emerald-400">
                    Receita (R$)
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {listaMovimentacoes.slice(0, 8).map((mov, idx) => (
                  <TableRow key={mov.id || idx} className="hover:bg-muted/30">
                    <TableCell className="text-xs text-muted-foreground font-mono">
                      {mov.data ? new Date(mov.data).toLocaleDateString("pt-BR") : "—"}
                    </TableCell>
                    <TableCell className="text-xs font-semibold">
                      {mov.cacamba_nome || mov.material || "Sucata de Aço"}
                    </TableCell>
                    <TableCell className="text-xs">
                      <span className="font-mono">{mov.numero_ticket || "—"}</span>
                      <span className="text-[10px] text-muted-foreground block">
                        {mov.empresa_coleta || "Recicladora"}
                      </span>
                    </TableCell>
                    <TableCell className="text-xs font-mono font-bold text-right">
                      {Number(mov.peso_liquido_balanca_kg || mov.peso_kg || 0).toLocaleString("pt-BR")}{" "}
                      kg
                    </TableCell>
                    <TableCell className="text-xs font-mono text-right">
                      {mov.divergencia_kg ? (
                        <span
                          className={
                            Math.abs(mov.divergencia_kg) > 100
                              ? "text-amber-400 font-bold"
                              : "text-muted-foreground"
                          }
                        >
                          {mov.divergencia_kg > 0 ? "+" : ""}
                          {Number(mov.divergencia_kg).toFixed(0)} kg
                        </span>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    <TableCell className="text-xs font-mono font-bold text-emerald-400 text-right">
                      R${" "}
                      {Number(mov.valor_total || 0).toLocaleString("pt-BR", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
