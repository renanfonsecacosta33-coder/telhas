import React, { useState, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import { isUsuarioAutorizadoGerencia } from "@/lib/permissoesAbas";
import { useFilial } from "@/contexts/FilialContext";
import { useGerenciaProducaoData } from "@/hooks/useGerenciaProducaoData";
import { calcularTopoExecutivo } from "@/lib/gerencia/topoExecutivoCalc";
import TopoExecutivoCards from "./components/TopoExecutivoCards";
import AbaTelhasCustos from "./components/AbaTelhasCustos";
import AbaCorteDobraAproveitamento from "./components/AbaCorteDobraAproveitamento";
import AbaCacambasSucata from "./components/AbaCacambasSucata";
import AbaSaudeFabrica from "./components/AbaSaudeFabrica";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Factory,
  Scissors,
  Trash2,
  HeartPulse,
  RefreshCw,
  Building2,
  ShieldCheck,
  ShieldAlert,
  TrendingDown,
  ArrowLeft,
} from "lucide-react";
import { toast } from "sonner";

export default function PainelGerenteProducao() {
  const navigate = useNavigate();
  const { user, isLoadingAuth } = useAuth();
  const { filialAtiva } = useFilial();
  const [activeTab, setActiveTab] = useState("telhas");

  const isAutorizado = isUsuarioAutorizadoGerencia(user);

  const {
    isLoading,
    isFetching,
    parametros,
    pedidosTelhas,
    pedidosOdoo,
    ordensMaquinaCD,
    ordensDesbobinadeira,
    bobinas,
    bobinasTelhas,
    bobinasCD,
    chapas,
    retalhos,
    isopores,
    colas,
    horasExtras,
    refugosTelha,
    cacambas,
    movimentacoesSucata,
    manutencoes,
    mutations,
    refetchAll,
  } = useGerenciaProducaoData(filialAtiva);

  // Consolidação dos dados para o Topo Executivo
  const topoData = useMemo(() => {
    return calcularTopoExecutivo({
      pedidosTelhas,
      pedidosOdoo,
      ordensCD: ordensMaquinaCD,
      ordensDesbobinadeira,
      cacambas,
      refugosTelha,
      parametros,
      filialAtiva,
    });
  }, [
    pedidosTelhas,
    pedidosOdoo,
    ordensMaquinaCD,
    ordensDesbobinadeira,
    cacambas,
    refugosTelha,
    parametros,
    filialAtiva,
  ]);

  if (isLoadingAuth) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <div className="w-8 h-8 border-4 border-muted border-t-primary rounded-full animate-spin" />
      </div>
    );
  }

  if (!isAutorizado) {
    return (
      <div className="max-w-md mx-auto my-16 p-6 bg-card border border-border rounded-2xl text-center space-y-4 shadow-sm">
        <div className="w-12 h-12 rounded-full bg-red-500/10 text-red-500 flex items-center justify-center mx-auto">
          <ShieldAlert className="w-6 h-6" />
        </div>
        <h2 className="text-lg font-bold text-foreground">Acesso Restrito à Gerência</h2>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Esta tela gerencial V2 está em fase piloto exclusiva para a diretoria/gerência (Renan e Marco). Se você precisa de acesso, solicite autorização direta.
        </p>
        <Button onClick={() => (window.location.href = "/")} variant="outline" className="text-xs">
          Voltar ao Início
        </Button>
      </div>
    );
  }

  const handleSalvarParametros = async (novosParams) => {
    await mutations.salvarParametros.mutateAsync({
      unidade: filialAtiva,
      params: novosParams,
    });
  };

  const handleRegistrarRefugoTelha = async (payload) => {
    await mutations.registrarRefugoTelha.mutateAsync(payload);
  };

  const handleRegistrarSegregacaoCD = async (payload) => {
    await mutations.registrarSegregacaoCD.mutateAsync(payload);
  };

  const handleSalvarCacamba = async (payload) => {
    await mutations.salvarCacamba.mutateAsync(payload);
  };

  const handleSolicitarTrocaCacamba = async ({ cacambaId, dados }) => {
    await mutations.solicitarTrocaCacamba.mutateAsync({ cacambaId, dados });
  };

  const handleRegistrarTicketPesagem = async (payload) => {
    await mutations.registrarTicketPesagem.mutateAsync(payload);
  };

  const handleSalvarManutencao = async (payload) => {
    await mutations.salvarManutencao.mutateAsync(payload);
  };

  const handleRegistrarExecucaoManutencao = async ({ id, dados }) => {
    await mutations.registrarExecucaoManutencao.mutateAsync({ id, dados });
  };

  return (
    <div className="space-y-6 max-w-7xl mx-auto p-4 sm:p-6 lg:p-8 pb-16">
      {/* Cabeçalho da Central Gerencial */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-border/60">
        <div className="flex items-start gap-3">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => navigate("/setor")}
            title="Voltar aos módulos"
            className="shrink-0 -ml-1 text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl sm:text-2xl font-black text-foreground tracking-tight flex items-center gap-2">
                <ShieldCheck className="w-6 h-6 text-red-500" />
                Central Gerencial de Produção
              </h1>
              <Badge variant="outline" className="border-red-500/40 text-red-400 font-bold text-xs uppercase">
                V2 SCRAP
              </Badge>
            </div>
            <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
              Visão unificada das 2 fábricas (Telhas & C&D), parametrização de custos e perdas em tempo real
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Badge
            variant="outline"
            className="border-border bg-card text-xs font-semibold px-2.5 py-1 flex items-center gap-1.5"
          >
            <Building2 className="w-3.5 h-3.5 text-muted-foreground" />
            <span>{filialAtiva || "Matriz AJL"}</span>
          </Badge>

          <Button
            size="sm"
            variant="outline"
            onClick={() => refetchAll()}
            disabled={isFetching}
            className="text-xs h-8 gap-1.5 border-border hover:bg-muted"
            title="Atualizar dados operacionais"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? "animate-spin text-blue-400" : ""}`} />
            <span className="hidden sm:inline">Atualizar</span>
          </Button>
        </div>
      </div>

      {/* 1. Topo Fixo Executivo (KPIs das 2 Fábricas + Alertas) */}
      <TopoExecutivoCards topoData={topoData} alertas={topoData.alertasCriticos || []} />

      {/* 2. Abas Funcionais da Gerência */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-5">
        <TabsList className="bg-muted/70 p-1 rounded-xl grid grid-cols-2 lg:grid-cols-4 h-auto gap-1">
          <TabsTrigger
            value="telhas"
            className="text-xs sm:text-sm font-semibold py-2.5 data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm flex items-center gap-2"
          >
            <Factory className="w-4 h-4 text-blue-500 shrink-0" />
            <span>Barracão de Telhas</span>
          </TabsTrigger>

          <TabsTrigger
            value="corte_dobra"
            className="text-xs sm:text-sm font-semibold py-2.5 data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm flex items-center gap-2"
          >
            <Scissors className="w-4 h-4 text-amber-500 shrink-0" />
            <span>Corte & Dobra</span>
          </TabsTrigger>

          <TabsTrigger
            value="cacambas"
            className="text-xs sm:text-sm font-semibold py-2.5 data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm flex items-center gap-2"
          >
            <Trash2 className="w-4 h-4 text-purple-400 shrink-0" />
            <span>Controle de Caçambas</span>
          </TabsTrigger>

          <TabsTrigger
            value="saude"
            className="text-xs sm:text-sm font-semibold py-2.5 data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-sm flex items-center gap-2"
          >
            <HeartPulse className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>Saúde da Fábrica (TPM)</span>
          </TabsTrigger>
        </TabsList>

        {/* Aba 1: Barracão de Telhas (Custos e Parâmetros) */}
        <TabsContent value="telhas" className="space-y-4 focus-visible:outline-none">
          <AbaTelhasCustos
            parametros={parametros}
            onSalvarParametros={handleSalvarParametros}
            pedidosTelhas={pedidosTelhas}
            bobinasTelhas={bobinasTelhas}
            refugosTelha={refugosTelha}
            onRegistrarRefugo={handleRegistrarRefugoTelha}
            isSalvando={mutations.salvarParametros.isPending}
          />
        </TabsContent>

        {/* Aba 2: Barracão de Corte & Dobra (Aproveitamento e Sucata) */}
        <TabsContent value="corte_dobra" className="space-y-4 focus-visible:outline-none">
          <AbaCorteDobraAproveitamento
            ordensCD={ordensMaquinaCD}
            retalhos={retalhos}
            chapas={chapas}
            onRegistrarSegregacao={handleRegistrarSegregacaoCD}
            cacambas={cacambas}
            custoKgAco={parametros?.custo_bobina_kg || 8.2}
          />
        </TabsContent>

        {/* Aba 3: Controle de Caçambas & Sucata (Ambas as Fábricas) */}
        <TabsContent value="cacambas" className="space-y-4 focus-visible:outline-none">
          <AbaCacambasSucata
            cacambas={cacambas}
            movimentacoesSucata={movimentacoesSucata}
            onSalvarCacamba={handleSalvarCacamba}
            onSolicitarTroca={handleSolicitarTrocaCacamba}
            onRegistrarTicket={handleRegistrarTicketPesagem}
          />
        </TabsContent>

        {/* Aba 4: Saúde da Fábrica & Manutenção TPM */}
        <TabsContent value="saude" className="space-y-4 focus-visible:outline-none">
          <AbaSaudeFabrica
            manutencoes={manutencoes}
            bobinas={bobinas}
            horasExtras={horasExtras}
            pedidosTelhas={pedidosTelhas}
            ordensCD={ordensMaquinaCD}
            isopores={isopores}
            colas={colas}
            onSalvarManutencao={handleSalvarManutencao}
            onRegistrarExecucao={handleRegistrarExecucaoManutencao}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}