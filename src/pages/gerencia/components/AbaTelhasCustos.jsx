import React, { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DollarSign,
  Layers,
  Save,
  PlusCircle,
  TrendingDown,
  Scale,
  Sparkles,
  Info,
  CheckCircle2,
} from "lucide-react";
import { toast } from "sonner";
import {
  calcularCustosModelosTelha,
  calcularRealVsTeoricoTelhas,
  calcularRefugoPontaBobina,
  DEFAULT_TELHAS_COST_PARAMS,
  MODELOS_TELHA_PADRAO,
} from "@/lib/gerencia/telhasCustosCalc";

export default function AbaTelhasCustos({
  parametros = {},
  onSalvarParametros,
  pedidosTelhas = [],
  bobinasTelhas = [],
  refugosTelha = [],
  onRegistrarRefugo,
  isSalvando = false,
}) {
  const listaRefugos = Array.isArray(refugosTelha) ? refugosTelha : [];
  const listaPedidos = Array.isArray(pedidosTelhas) ? pedidosTelhas : [];
  const listaBobinas = Array.isArray(bobinasTelhas) ? bobinasTelhas : [];
  // Estado local para os parâmetros editáveis pelo gerente
  const [formParams, setFormParams] = useState({
    custo_bobina_kg: parametros?.custo_bobina_kg ?? DEFAULT_TELHAS_COST_PARAMS.custo_bobina_kg ?? 8.2,
    custo_cola_kg: parametros?.custo_cola_kg ?? DEFAULT_TELHAS_COST_PARAMS.custo_cola_kg ?? 38.5,
    rendimento_cola_g_m2:
      parametros?.rendimento_cola_g_m2 ?? DEFAULT_TELHAS_COST_PARAMS.rendimento_cola_g_m2 ?? 220,
    custo_eps_30mm_m:
      parametros?.custo_eps_30mm_m ?? DEFAULT_TELHAS_COST_PARAMS.custo_eps_30mm_m ?? 14.5,
    custo_eps_50mm_m:
      parametros?.custo_eps_50mm_m ?? DEFAULT_TELHAS_COST_PARAMS.custo_eps_50mm_m ?? 22.0,
    custo_filme_m: parametros?.custo_filme_m ?? DEFAULT_TELHAS_COST_PARAMS.custo_filme_m ?? 2.8,
    custo_energia_mo_m:
      parametros?.custo_energia_mo_m ?? DEFAULT_TELHAS_COST_PARAMS.custo_energia_mo_m ?? 3.5,
    margem_desejada_pct:
      parametros?.margem_desejada_pct ?? DEFAULT_TELHAS_COST_PARAMS.margem_desejada_pct ?? 25,
  });

  const [modalRefugoAberto, setModalRefugoAberto] = useState(false);
  const [formRefugo, setFormRefugo] = useState({
    bobina_id: "",
    maquina: "TP - 40",
    metros_refugo: "",
    tipo_refugo: "ponta_inicio", // ponta_inicio, ponta_fim, defeito_chapa
    motivo: "Ajuste de introdução na perfiladeira",
  });

  const handleChangeParam = (campo, valor) => {
    setFormParams((prev) => ({
      ...prev,
      [campo]: parseFloat(valor) || 0,
    }));
  };

  const handleSalvar = async () => {
    try {
      if (onSalvarParametros) {
        await onSalvarParametros(formParams);
        toast.success("Parâmetros de custos salvos com sucesso!");
      }
    } catch (err) {
      toast.error("Erro ao salvar parâmetros: " + err.message);
    }
  };

  // Cálculo dos custos por modelo em tempo real
  const { modelos: tabelaCustos } = calcularCustosModelosTelha(formParams);

  // Cálculo de Real vs Teórico de Insumos
  const realVsTeorico = calcularRealVsTeoricoTelhas({
    pedidos: pedidosTelhas,
    params: formParams,
  });

  // Resumo de Refugo de Ponta de Bobina
  const resumoRefugos = calcularRefugoPontaBobina({
    refugos: refugosTelha,
    custoAcoKg: formParams.custo_bobina_kg,
  });

  const handleCadastrarRefugo = async (e) => {
    e.preventDefault();
    if (!formRefugo.metros_refugo || parseFloat(formRefugo.metros_refugo) <= 0) {
      toast.error("Informe a metragem do refugo.");
      return;
    }
    try {
      if (onRegistrarRefugo) {
        await onRegistrarRefugo({
          ...formRefugo,
          metros_refugo: parseFloat(formRefugo.metros_refugo),
          data_registro: new Date().toISOString(),
        });
        toast.success("Refugo registrado com sucesso!");
        setModalRefugoAberto(false);
        setFormRefugo({
          bobina_id: "",
          maquina: "TP - 40",
          metros_refugo: "",
          tipo_refugo: "ponta_inicio",
          motivo: "Ajuste de introdução na perfiladeira",
        });
      }
    } catch (err) {
      toast.error("Erro ao registrar refugo: " + err.message);
    }
  };

  return (
    <div className="space-y-6">
      {/* 1. Mesa de Parâmetros Editáveis pelo Gerente */}
      <Card className="border-border bg-card">
        <CardHeader className="pb-3 border-b border-border/60 flex flex-row items-center justify-between">
          <div>
            <CardTitle className="text-base sm:text-lg font-bold flex items-center gap-2">
              <DollarSign className="w-5 h-5 text-emerald-500" />
              Parâmetros de Custo por Metro (Mesa do Gerente)
            </CardTitle>
            <CardDescription className="text-xs">
              Valores base que alimentam a precificação, custo real e margem bruta das telhas
            </CardDescription>
          </div>
          <Button
            onClick={handleSalvar}
            disabled={isSalvando}
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs h-9 px-4 flex items-center gap-2 shadow-sm"
          >
            <Save className="w-4 h-4" />
            {isSalvando ? "Salvando..." : "Salvar Parâmetros"}
          </Button>
        </CardHeader>
        <CardContent className="pt-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                Aço Base (R$/kg)
              </label>
              <Input
                type="number"
                step="0.01"
                value={formParams.custo_bobina_kg}
                onChange={(e) => handleChangeParam("custo_bobina_kg", e.target.value)}
                className="font-mono text-sm"
              />
              <span className="text-[10px] text-muted-foreground">Galvalume / Galvanizado</span>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                Cola PU (R$/kg)
              </label>
              <Input
                type="number"
                step="0.01"
                value={formParams.custo_cola_kg}
                onChange={(e) => handleChangeParam("custo_cola_kg", e.target.value)}
                className="font-mono text-sm"
              />
              <span className="text-[10px] text-muted-foreground">Adesivo bicomponente PU</span>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                Rendimento Cola (g/m²)
              </label>
              <Input
                type="number"
                step="5"
                value={formParams.rendimento_cola_g_m2}
                onChange={(e) => handleChangeParam("rendimento_cola_g_m2", e.target.value)}
                className="font-mono text-sm"
              />
              <span className="text-[10px] text-muted-foreground">Média nominal de aplicação</span>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                EPS 30mm (R$/m linear)
              </label>
              <Input
                type="number"
                step="0.10"
                value={formParams.custo_eps_30mm_m}
                onChange={(e) => handleChangeParam("custo_eps_30mm_m", e.target.value)}
                className="font-mono text-sm"
              />
              <span className="text-[10px] text-muted-foreground">Isopor densidade F1 (30mm)</span>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                EPS 50mm (R$/m linear)
              </label>
              <Input
                type="number"
                step="0.10"
                value={formParams.custo_eps_50mm_m}
                onChange={(e) => handleChangeParam("custo_eps_50mm_m", e.target.value)}
                className="font-mono text-sm"
              />
              <span className="text-[10px] text-muted-foreground">Isopor densidade F1 (50mm)</span>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                Filme / Proteção (R$/m)
              </label>
              <Input
                type="number"
                step="0.10"
                value={formParams.custo_filme_m}
                onChange={(e) => handleChangeParam("custo_filme_m", e.target.value)}
                className="font-mono text-sm"
              />
              <span className="text-[10px] text-muted-foreground">Filme aluminizado / forro</span>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                Energia + M.O. (R$/m)
              </label>
              <Input
                type="number"
                step="0.10"
                value={formParams.custo_energia_mo_m}
                onChange={(e) => handleChangeParam("custo_energia_mo_m", e.target.value)}
                className="font-mono text-sm"
              />
              <span className="text-[10px] text-muted-foreground">Rateio fixo fabril por metro</span>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
                Margem Alvo (%)
              </label>
              <Input
                type="number"
                step="1"
                value={formParams.margem_desejada_pct}
                onChange={(e) => handleChangeParam("margem_desejada_pct", e.target.value)}
                className="font-mono text-sm"
              />
              <span className="text-[10px] text-muted-foreground">Margem bruta comercial alvo</span>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* 2. Tabela de Custo Final por Produto e Margem */}
      <Card className="border-border bg-card">
        <CardHeader className="pb-3 border-b border-border/60">
          <CardTitle className="text-base sm:text-lg font-bold flex items-center gap-2">
            <Layers className="w-5 h-5 text-blue-500" />
            Custo Real por Metro vs. Preço Sugerido por Modelo
          </CardTitle>
          <CardDescription className="text-xs">
            Cálculo dinâmico cruzando o peso de aço (espessura 0.43 / 1200mm) + insumos parametrizados
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0 overflow-x-auto">
          <Table>
            <TableHeader className="bg-muted/40">
              <TableRow>
                <TableHead className="text-xs font-bold">Modelo</TableHead>
                <TableHead className="text-xs font-bold text-right">Aço (R$/m)</TableHead>
                <TableHead className="text-xs font-bold text-right">Cola (R$/m)</TableHead>
                <TableHead className="text-xs font-bold text-right">EPS / Filme (R$/m)</TableHead>
                <TableHead className="text-xs font-bold text-right">Energia/MO (R$/m)</TableHead>
                <TableHead className="text-xs font-bold text-right bg-muted/60">
                  Custo Total / m
                </TableHead>
                <TableHead className="text-xs font-bold text-right text-emerald-400">
                  Venda Sugerida ({formParams.margem_desejada_pct}%)
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {tabelaCustos.map((item, idx) => (
                <TableRow key={idx} className="hover:bg-muted/30">
                  <TableCell className="font-semibold text-xs sm:text-sm">
                    {item.modelo}
                    <span className="text-[10px] text-muted-foreground block font-normal">
                      {item.descricao || "Chapa 0.43 (1200mm)"}
                    </span>
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs">
                    R$ {item.custoAco?.toFixed(2)}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs">
                    {item.custoCola > 0 ? `R$ ${item.custoCola?.toFixed(2)}` : "—"}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs">
                    {item.custoInsumoIsolamento > 0
                      ? `R$ ${item.custoInsumoIsolamento?.toFixed(2)}`
                      : "—"}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs">
                    R$ {item.custoFixoMoEnergia?.toFixed(2)}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs font-black bg-muted/30">
                    R$ {item.custoTotalMetro?.toFixed(2)}
                  </TableCell>
                  <TableCell className="text-right font-mono text-xs font-bold text-emerald-400">
                    R$ {item.precoVendaSugerido?.toFixed(2)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* 3. Indicadores de Eficiência: Consumo Real vs Teórico & Refugo de Ponta */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Consumo Real vs Teórico de Cola e EPS */}
        <Card className="border-border bg-card">
          <CardHeader className="pb-3 border-b border-border/60">
            <CardTitle className="text-sm font-bold flex items-center gap-2">
              <Scale className="w-4 h-4 text-purple-400" />
              Consumo de Insumos: Teórico vs. Apontado
            </CardTitle>
            <CardDescription className="text-xs">
              Compara o volume que deveria ter sido gasto pela metragem produzida vs saídas
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4 space-y-4">
            <div className="p-3 bg-muted/40 rounded-xl space-y-2">
              <div className="flex justify-between items-center text-xs">
                <span className="font-semibold">Cola PU Bicomponente</span>
                <Badge
                  variant="outline"
                  className={
                    realVsTeorico.colaDesvioPct > 10
                      ? "border-red-500/40 text-red-400"
                      : "border-emerald-500/40 text-emerald-400"
                  }
                >
                  {realVsTeorico.colaDesvioPct > 0 ? "+" : ""}
                  {realVsTeorico.colaDesvioPct?.toFixed(1)}% desvio
                </Badge>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-[11px] text-muted-foreground block">Teórico Calculado</span>
                  <span className="font-mono font-bold">
                    {realVsTeorico.colaKgTeorico?.toFixed(1)} kg
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-muted-foreground block">Real Apontado</span>
                  <span className="font-mono font-bold">
                    {realVsTeorico.colaKgReal?.toFixed(1)} kg
                  </span>
                </div>
              </div>
            </div>

            <div className="p-3 bg-muted/40 rounded-xl space-y-2">
              <div className="flex justify-between items-center text-xs">
                <span className="font-semibold">Isopor (EPS) em Placas</span>
                <Badge
                  variant="outline"
                  className={
                    realVsTeorico.epsDesvioPct > 10
                      ? "border-red-500/40 text-red-400"
                      : "border-emerald-500/40 text-emerald-400"
                  }
                >
                  {realVsTeorico.epsDesvioPct > 0 ? "+" : ""}
                  {realVsTeorico.epsDesvioPct?.toFixed(1)}% desvio
                </Badge>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-[11px] text-muted-foreground block">Teórico Calculado</span>
                  <span className="font-mono font-bold">
                    {realVsTeorico.epsPlacasTeorico?.toFixed(0)} placas
                  </span>
                </div>
                <div>
                  <span className="text-[11px] text-muted-foreground block">Real Baixado</span>
                  <span className="font-mono font-bold">
                    {realVsTeorico.epsPlacasReal?.toFixed(0)} placas
                  </span>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Refugos de Ponta de Bobina na Perfiladeira */}
        <Card className="border-border bg-card">
          <CardHeader className="pb-3 border-b border-border/60 flex flex-row items-center justify-between">
            <div>
              <CardTitle className="text-sm font-bold flex items-center gap-2">
                <TrendingDown className="w-4 h-4 text-red-400" />
                Refugo de Ponta de Bobina (Início/Fim)
              </CardTitle>
              <CardDescription className="text-xs">
                Metros perdidos durante trocas de bobina e alinhamento
              </CardDescription>
            </div>
            <Dialog open={modalRefugoAberto} onOpenChange={setModalRefugoAberto}>
              <DialogTrigger asChild>
                <Button size="sm" variant="outline" className="text-xs h-8 gap-1.5 border-border">
                  <PlusCircle className="w-3.5 h-3.5 text-red-400" />
                  Registrar Refugo
                </Button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-md">
                <form onSubmit={handleCadastrarRefugo}>
                  <DialogHeader>
                    <DialogTitle className="text-base font-bold">
                      Apontar Refugo de Ponta de Bobina
                    </DialogTitle>
                  </DialogHeader>
                  <div className="space-y-3.5 py-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Máquina</label>
                      <select
                        value={formRefugo.maquina}
                        onChange={(e) =>
                          setFormRefugo((prev) => ({ ...prev, maquina: e.target.value }))
                        }
                        className="w-full text-xs p-2 rounded-lg border border-border bg-background"
                      >
                        <option value="TP - 40">TP - 40</option>
                        <option value="TP - 25">TP - 25</option>
                        <option value="ONDULADA">ONDULADA</option>
                        <option value="COLONIAL">COLONIAL</option>
                        <option value="BANDEJA">BANDEJA</option>
                        <option value="CUMEEIRA">CUMEEIRA</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Tipo de Refugo</label>
                      <select
                        value={formRefugo.tipo_refugo}
                        onChange={(e) =>
                          setFormRefugo((prev) => ({ ...prev, tipo_refugo: e.target.value }))
                        }
                        className="w-full text-xs p-2 rounded-lg border border-border bg-background"
                      >
                        <option value="ponta_inicio">Ponta de Início (introdução e ajuste)</option>
                        <option value="ponta_fim">Ponta de Fim (final da bobina / sobra)</option>
                        <option value="defeito_chapa">Defeito de Laminação / Pintura</option>
                        <option value="amassamento">Amassamento na Perfiladeira</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Metros Perdidos</label>
                      <Input
                        type="number"
                        step="0.1"
                        placeholder="Ex: 3.5"
                        value={formRefugo.metros_refugo}
                        onChange={(e) =>
                          setFormRefugo((prev) => ({ ...prev, metros_refugo: e.target.value }))
                        }
                        className="text-sm font-mono"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold">Motivo / Observação</label>
                      <Input
                        type="text"
                        placeholder="Motivo detalhado"
                        value={formRefugo.motivo}
                        onChange={(e) =>
                          setFormRefugo((prev) => ({ ...prev, motivo: e.target.value }))
                        }
                        className="text-xs"
                      />
                    </div>
                  </div>
                  <DialogFooter>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setModalRefugoAberto(false)}
                      className="text-xs"
                    >
                      Cancelar
                    </Button>
                    <Button type="submit" className="bg-red-600 hover:bg-red-700 text-white text-xs">
                      Confirmar Apontamento
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          </CardHeader>
          <CardContent className="pt-4 space-y-4">
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-3 bg-red-950/20 border border-red-500/20 rounded-xl">
                <span className="text-[10px] text-muted-foreground block uppercase font-bold">
                  Metros Perdidos
                </span>
                <span className="text-lg font-black text-red-400 font-mono">
                  {resumoRefugos.totalMetros?.toFixed(1)} m
                </span>
              </div>
              <div className="p-3 bg-red-950/20 border border-red-500/20 rounded-xl">
                <span className="text-[10px] text-muted-foreground block uppercase font-bold">
                  Peso Estimado
                </span>
                <span className="text-lg font-black text-red-400 font-mono">
                  {resumoRefugos.totalKg?.toFixed(0)} kg
                </span>
              </div>
              <div className="p-3 bg-red-950/20 border border-red-500/20 rounded-xl">
                <span className="text-[10px] text-muted-foreground block uppercase font-bold">
                  Custo Refugo
                </span>
                <span className="text-lg font-black text-red-400 font-mono">
                  R$ {resumoRefugos.custoTotalPerda?.toFixed(0)}
                </span>
              </div>
            </div>

            <div className="text-xs text-muted-foreground flex items-center gap-1.5 pt-1">
              <Info className="w-4 h-4 text-blue-400 shrink-0" />
              <span>
                {listaRefugos.length} ocorrências registradas no período. Aço descartado é enviado
                para caçamba de Galvalume.
              </span>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}