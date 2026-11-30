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
  Wrench,
  Disc,
  Clock,
  Package,
  PlusCircle,
  AlertTriangle,
  CheckCircle2,
  Calendar,
  Sparkles,
} from "lucide-react";
import { toast } from "sonner";
import {
  avaliarManutencoesEFerramentas,
  rastrearBobinasAbertas,
  calcularProdutividadeVsHorasExtras,
  calcularAutonomiaInsumos,
} from "@/lib/gerencia/saudeFabricaCalc";

export default function AbaSaudeFabrica({
  manutencoes = [],
  bobinas = [],
  horasExtras = [],
  pedidosTelhas = [],
  ordensCD = [],
  isopores = [],
  colas = [],
  onSalvarManutencao,
  onRegistrarExecucao,
}) {
  const [modalNovaManutencao, setModalNovaManutencao] = useState(false);
  const [formManut, setFormManut] = useState({
    equipamento: "Guilhotina 3m",
    tipo: "afiacao_navalha", // afiacao_navalha, troca_puncao, matriz_dobra, rolos_perfiladeira
    criterio_controle: "hibrido", // dias, uso, hibrido
    intervalo_dias: 60,
    intervalo_uso: 50000, // 50.000 golpes ou kg
    data_proxima_prevista: new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10),
  });

  // 1. Manutenções & Ferramentas
  const avaliacaoManut = avaliarManutencoesEFerramentas(manutencoes);
  const listaManutencoesAvaliadas = Array.isArray(avaliacaoManut)
    ? avaliacaoManut
    : Array.isArray(avaliacaoManut?.itens)
    ? avaliacaoManut.itens
    : [];

  // 2. Rastreamento de Bobinas Abertas
  const resultadoBobinas = rastrearBobinasAbertas({ bobinas });
  const bobinasAbertas = Array.isArray(resultadoBobinas)
    ? resultadoBobinas
    : Array.isArray(resultadoBobinas?.bobinas)
    ? resultadoBobinas.bobinas
    : [];

  // 3. Produtividade vs Horas Extras
  const heProdutividade =
    calcularProdutividadeVsHorasExtras({
      horasExtras,
      pedidosTelhas,
      ordensCD,
    }) || {};

  // 4. Autonomia de Insumos Críticos
  const resultadoAutonomia = calcularAutonomiaInsumos({
    isopores,
    colas,
    pedidosTelhas,
  });
  const listaAutonomia = Array.isArray(resultadoAutonomia)
    ? resultadoAutonomia
    : Array.isArray(resultadoAutonomia?.itens)
    ? resultadoAutonomia.itens
    : [];

  const handleCadastrarManutencao = async (e) => {
    e.preventDefault();
    try {
      if (onSalvarManutencao) {
        await onSalvarManutencao({
          ...formManut,
          intervalo_dias: parseInt(formManut.intervalo_dias, 10) || 60,
          intervalo_uso: parseFloat(formManut.intervalo_uso) || 0,
          data_ultima_execucao: new Date().toISOString().slice(0, 10),
          status: "em_dia",
        });
        toast.success("Plano de manutenção/afiação registrado!");
        setModalNovaManutencao(false);
      }
    } catch (err) {
      toast.error("Erro ao registrar plano: " + err.message);
    }
  };

  const handleConcluirManutencao = async (item) => {
    try {
      if (onRegistrarExecucao) {
        await onRegistrarExecucao({
          id: item.id,
          dados: {
            data_execucao: new Date().toISOString().slice(0, 10),
            responsavel: "Manutenção AJL",
          },
        });
        toast.success(`Afiação/Manutenção de ${item.equipamento} registrada com sucesso!`);
      }
    } catch (err) {
      toast.error("Erro ao registrar execução: " + err.message);
    }
  };

  const getBadgeStatusManutencao = (status) => {
    switch (status) {
      case "vencida":
        return <Badge className="bg-red-500/20 text-red-400 border border-red-500/30">Vencida</Badge>;
      case "atencao":
        return (
          <Badge className="bg-amber-500/20 text-amber-400 border border-amber-500/30">
            Atenção (Próxima)
          </Badge>
        );
      case "em_manutencao":
        return (
          <Badge className="bg-blue-500/20 text-blue-400 border border-blue-500/30">
            Em Manutenção
          </Badge>
        );
      default:
        return (
          <Badge className="bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
            Em Dia
          </Badge>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Manutenção & Ferramental TPM (Afiação de Navalhas e Punções) */}
      <Card className="border-border bg-card">
        <CardHeader className="pb-3 border-b border-border/60 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base sm:text-lg font-bold flex items-center gap-2">
              <Wrench className="w-5 h-5 text-red-500" />
              Afiação de Navalhas, Punções & Manutenção Preventiva (TPM)
            </CardTitle>
            <CardDescription className="text-xs">
              Controle de ciclos de afiação de navalhas de guilhotinas e matrizes de dobra
            </CardDescription>
          </div>
          <Dialog open={modalNovaManutencao} onOpenChange={setModalNovaManutencao}>
            <DialogTrigger asChild>
              <Button size="sm" variant="outline" className="text-xs h-8 gap-1.5 border-border">
                <PlusCircle className="w-3.5 h-3.5" />
                Novo Plano
              </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-md">
              <form onSubmit={handleCadastrarManutencao}>
                <DialogHeader>
                  <DialogTitle className="text-base font-bold">
                    Cadastrar Plano Preventivo / Ferramental
                  </DialogTitle>
                </DialogHeader>
                <div className="space-y-3 py-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Equipamento</label>
                    <Input
                      type="text"
                      placeholder="Ex: Guilhotina 6m"
                      value={formManut.equipamento}
                      onChange={(e) =>
                        setFormManut((prev) => ({ ...prev, equipamento: e.target.value }))
                      }
                      className="text-xs"
                      required
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold">Tipo de Intervenção</label>
                    <select
                      value={formManut.tipo}
                      onChange={(e) => setFormManut((prev) => ({ ...prev, tipo: e.target.value }))}
                      className="w-full text-xs p-2 rounded-lg border border-border bg-background"
                    >
                      <option value="afiacao_navalha">Afiação de Lâminas / Navalha</option>
                      <option value="troca_puncao">Revisão de Punção de Dobra</option>
                      <option value="matriz_dobra">Alinhamento de Matriz V</option>
                      <option value="rolos_perfiladeira">Inspeção de Rolos da Perfiladeira</option>
                      <option value="geral_preventiva">Preventiva Geral Mecânica/Hidráulica</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Intervalo (Dias)</label>
                      <Input
                        type="number"
                        value={formManut.intervalo_dias}
                        onChange={(e) =>
                          setFormManut((prev) => ({ ...prev, intervalo_dias: e.target.value }))
                        }
                        className="text-xs font-mono"
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Próxima Data Prevista</label>
                      <Input
                        type="date"
                        value={formManut.data_proxima_prevista}
                        onChange={(e) =>
                          setFormManut((prev) => ({
                            ...prev,
                            data_proxima_prevista: e.target.value,
                          }))
                        }
                        className="text-xs"
                      />
                    </div>
                  </div>
                </div>
                <DialogFooter>
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setModalNovaManutencao(false)}
                    className="text-xs"
                  >
                    Cancelar
                  </Button>
                  <Button type="submit" className="bg-red-600 hover:bg-red-700 text-white text-xs">
                    Salvar Plano
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          {listaManutencoesAvaliadas.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-foreground">
              Nenhuma ferramenta cadastrada. Cadastre as navalhas e punções para monitoramento de
              afiação.
            </div>
          ) : (
            <Table>
              <TableHeader className="bg-muted/40">
                <TableRow>
                  <TableHead className="text-xs font-bold">Equipamento / Ferramenta</TableHead>
                  <TableHead className="text-xs font-bold">Intervenção</TableHead>
                  <TableHead className="text-xs font-bold">Última Execução</TableHead>
                  <TableHead className="text-xs font-bold">Próxima Prevista</TableHead>
                  <TableHead className="text-xs font-bold">Status</TableHead>
                  <TableHead className="text-xs font-bold text-right">Ação</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {listaManutencoesAvaliadas.map((item, idx) => (
                  <TableRow key={item.id || idx} className="hover:bg-muted/30">
                    <TableCell className="text-xs font-semibold">
                      {item.equipamento || "Máquina"}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {item.tipo === "afiacao_navalha"
                        ? "Afiação de Navalha"
                        : item.tipo === "troca_puncao"
                        ? "Revisão de Punção"
                        : item.tipo || "Manutenção"}
                    </TableCell>
                    <TableCell className="text-xs font-mono text-muted-foreground">
                      {item.data_ultima_execucao || "—"}
                    </TableCell>
                    <TableCell className="text-xs font-mono font-medium">
                      {item.data_proxima_prevista || "—"}
                      {item.diasRestantes !== null && (
                        <span
                          className={`ml-1.5 text-[10px] font-bold ${
                            item.diasRestantes < 0
                              ? "text-red-400"
                              : item.diasRestantes <= 7
                              ? "text-amber-400"
                              : "text-muted-foreground"
                          }`}
                        >
                          ({item.diasRestantes < 0
                            ? `${Math.abs(item.diasRestantes)}d atrasada`
                            : item.diasRestantes === 0
                            ? "Hoje"
                            : `${item.diasRestantes}d`})
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="text-xs">
                      {getBadgeStatusManutencao(item.status)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-xs h-7 text-emerald-400 border-emerald-500/30 hover:bg-emerald-500/10"
                        onClick={() => handleConcluirManutencao(item)}
                      >
                        Registrar Afiação
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* 2. Rastreabilidade de Bobinas Abertas em Máquina */}
      <Card className="border-border bg-card">
        <CardHeader className="pb-3 border-b border-border/60">
          <CardTitle className="text-base sm:text-lg font-bold flex items-center gap-2">
            <Disc className="w-5 h-5 text-blue-500" />
            Bobinas Abertas em Máquina (Saldo Real em Chão de Fábrica)
          </CardTitle>
          <CardDescription className="text-xs">
            Material engatado nas perfiladeiras e desbobinadeiras com pré-baixa das OPs em andamento
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          {bobinasAbertas.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-foreground">
              Nenhuma bobina com status 'em_uso' identificada no momento.
            </div>
          ) : (
            <Table>
              <TableHeader className="bg-muted/40">
                <TableRow>
                  <TableHead className="text-xs font-bold">Bobina / Lote</TableHead>
                  <TableHead className="text-xs font-bold">Máquina Atual</TableHead>
                  <TableHead className="text-xs font-bold">Material / Cor</TableHead>
                  <TableHead className="text-xs font-bold text-right">Saldo Atual (kg)</TableHead>
                  <TableHead className="text-xs font-bold text-right">Metros Est.</TableHead>
                  <TableHead className="text-xs font-bold">Status Chão</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {bobinasAbertas.map((bob, idx) => (
                  <TableRow key={bob.id || idx} className="hover:bg-muted/30">
                    <TableCell className="text-xs font-bold font-mono">
                      {bob.numero_lote || bob.codigo || bob.id?.slice(0, 8)}
                    </TableCell>
                    <TableCell className="text-xs font-semibold text-blue-400">
                      {bob.maquina_alocada || bob.maquina || "Perfiladeira"}
                    </TableCell>
                    <TableCell className="text-xs">
                      {bob.material || "Galvalume"} - {bob.espessura || 0.43}mm ({bob.cor || "Natural"})
                    </TableCell>
                    <TableCell className="text-xs font-mono font-bold text-right">
                      {Number(bob.peso_atual_kg || bob.peso_kg || 0).toLocaleString("pt-BR")} kg
                    </TableCell>
                    <TableCell className="text-xs font-mono text-muted-foreground text-right">
                      {Number(bob.metros_estimados || 0).toLocaleString("pt-BR", {
                        maximumFractionDigits: 0,
                      })}{" "}
                      m
                    </TableCell>
                    <TableCell className="text-xs">
                      <Badge variant="outline" className="text-[11px] border-blue-500/40 text-blue-400">
                        Engatada
                      </Badge>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* 3. Produtividade & Horas Extras e Insumos Críticos */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Produtividade vs Horas Extras */}
        <Card className="border-border bg-card">
          <CardHeader className="pb-3 border-b border-border/60">
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-500" />
              Produtividade & Horas Extras (Custo-Benefício)
            </CardTitle>
            <CardDescription className="text-xs">
              Avalia se as horas extras realizadas geraram retorno proporcional na produção
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4 space-y-3">
            <div className="grid grid-cols-2 gap-3 text-center">
              <div className="p-3 bg-muted/40 rounded-xl">
                <span className="text-[10px] text-muted-foreground uppercase font-semibold block">
                  Horas Extras (Mês)
                </span>
                <span className="text-2xl font-black font-mono text-amber-400">
                  {heProdutividade.totalHorasExtras?.toFixed(1)} h
                </span>
              </div>
              <div className="p-3 bg-muted/40 rounded-xl">
                <span className="text-[10px] text-muted-foreground uppercase font-semibold block">
                  Custo Estimado HE
                </span>
                <span className="text-2xl font-black font-mono text-foreground">
                  R$ {Number(heProdutividade.custoTotalHE || 0).toLocaleString("pt-BR", {
                    maximumFractionDigits: 0,
                  })}
                </span>
              </div>
            </div>

            <div className="p-3 bg-muted/20 border border-border/60 rounded-xl text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Produção Telhas no Período:</span>
                <span className="font-mono font-bold">
                  {Number(heProdutividade.producaoTelhasMetros || 0).toLocaleString("pt-BR")} m
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Produção C&D no Período:</span>
                <span className="font-mono font-bold">
                  {Number((heProdutividade.producaoCDKg || 0) / 1000).toFixed(1)} ton
                </span>
              </div>
              <div className="flex justify-between border-t border-border/40 pt-1 text-[11px]">
                <span className="font-semibold">Avaliação Gerencial:</span>
                <span className="text-emerald-400 font-bold">
                  {heProdutividade.diagnostico || "Produção alinhada com as horas realizadas"}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Autonomia de Insumos Críticos */}
        <Card className="border-border bg-card">
          <CardHeader className="pb-3 border-b border-border/60">
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <Package className="w-4 h-4 text-purple-400" />
              Autonomia de Insumos Críticos (Previsão em Dias)
            </CardTitle>
            <CardDescription className="text-xs">
              Estimativa de dias restantes de estoque de insumos com base na média diária de consumo
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4 space-y-3">
            {listaAutonomia.length === 0 ? (
              <div className="p-4 text-center text-xs text-muted-foreground">
                Dados de autonomia em cálculo ou insumos suficientes em estoque.
              </div>
            ) : (
              listaAutonomia.map((insumo, idx) => (
                <div key={idx} className="p-3 bg-muted/40 rounded-xl space-y-2">
                  <div className="flex justify-between items-center text-xs">
                    <span className="font-semibold">{insumo.insumo || insumo.nome}</span>
                    <Badge
                      variant="outline"
                      className={`font-mono text-[11px] ${
                        (insumo.diasAutonomia || 0) <= 3
                          ? "border-red-500/40 text-red-400"
                          : (insumo.diasAutonomia || 0) <= 7
                          ? "border-amber-500/40 text-amber-400"
                          : "border-emerald-500/40 text-emerald-400"
                      }`}
                    >
                      {insumo.diasAutonomia ?? "—"} dias de estoque
                    </Badge>
                  </div>

                  <div className="flex justify-between text-[11px] text-muted-foreground">
                    <span>
                      Saldo:{" "}
                      <strong className="text-foreground">
                        {insumo.estoqueReal ?? insumo.saldo ?? 0} {insumo.unidadeMedida || ""}
                      </strong>
                    </span>
                    <span>
                      Consumo médio: {insumo.consumoMedioDiario ?? insumo.consumoDiario ?? 0}/dia
                    </span>
                  </div>

                  <Progress
                    value={Math.min(100, ((insumo.diasAutonomia || 0) / 15) * 100)}
                    className={`h-1.5 bg-muted ${
                      (insumo.diasAutonomia || 0) <= 3
                        ? "[&>div]:bg-red-500"
                        : (insumo.diasAutonomia || 0) <= 7
                        ? "[&>div]:bg-amber-500"
                        : "[&>div]:bg-emerald-500"
                    }`}
                  />
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
