import React, { useState, useEffect, useMemo } from "react";
import { base44 } from "@/api/base44Client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Plus, Search, AlertTriangle, Package, Weight, Archive, X, Layers, Calendar, Download, History, Building2, Globe, BookOpen, ChevronDown, RefreshCw, Loader2, DollarSign, ClipboardCheck, Printer, Tag } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem
} from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import BobinaFormDialog from "@/components/bobinas/BobinaFormDialog";
import ImprimirEtiquetasLoteBobinas from "@/components/bobinas/ImprimirEtiquetasLoteBobinas";
import DeleteConfirmDialog from "@/components/stock/DeleteConfirmDialog";
import BobinaCard, { getAlertaNivel } from "@/components/bobinas/BobinaCardShared";
import PainelSolicitacoesReserva from "@/components/vendedor/PainelSolicitacoesReserva";
import PainelTransferencias from "@/components/bobinas/PainelTransferencias";
import PreBaixaDetalhesDialog from "@/components/bobinas/PreBaixaDetalhesDialog";
import GuiaOperacionalModal from "@/components/pops/GuiaOperacionalModal";
import { useFilial } from "@/contexts/FilialContext";
import { usePreBaixaBobinas } from "@/hooks/usePreBaixaBobinas";
import { getTimestampArquivamento, matchBobinaBuscaData, matchBobinaFiltroDataExata, compararBobinasTelhas, matchBobinaBuscaGeral } from "@/lib/bobinaStatusHelper";
import ExportarBobinasDialog from "@/components/bobinas/ExportarBobinasDialog";
import HistoricoReservasDialog from "@/components/bobinas/HistoricoReservasDialog";
import AuditoriaBaixasBobinaModal from "@/components/bobinas/AuditoriaBaixasBobinaModal";
import { auditarModificacaoBobina } from "@/lib/auditHelper";
import { useAuth } from "@/lib/AuthContext";
import ViewModeToggle from "@/components/ui/ViewModeToggle";
import BobinaTabelaView from "@/components/bobinas/BobinaTabelaView";
import BobinaKanbanView from "@/components/bobinas/BobinaKanbanView";

const statusColors = {
  "Aberta": "bg-green-500/10 text-green-700 border-green-300",
  "Fechada": "bg-gray-500/10 text-gray-600 border-gray-300",
  "Finalizada": "bg-blue-500/10 text-blue-700 border-blue-300",
  "Na TP40": "bg-amber-500/10 text-amber-700 border-amber-300",
  "Na BOBININHA": "bg-purple-500/10 text-purple-700 border-purple-300",
  "Matriz AJL": "bg-orange-500/10 text-orange-700 border-orange-300",
  "Pinhais": "bg-teal-500/10 text-teal-700 border-teal-300",
  "Ivaiporã": "bg-rose-500/10 text-rose-700 border-rose-300",
  "Matriz - Frisada": "bg-indigo-500/10 text-indigo-700 border-indigo-300",
  "RESERVADA": "bg-yellow-500/10 text-yellow-700 border-yellow-300",
};

export default function Bobinas() {
  const { user } = useAuth();

  // TRAVA DE ESTOQUE: correção de metragem/peso/exclusão de bobina é exclusiva
  // do PCP (gestor) e administradores. O operador apenas consome via baixa
  // automática na finalização da OP — nunca corrige estoque manualmente.
  const podeGerenciarEstoque = ["admin", "super_admin", "gestor"].includes(
    String(user?.role || "").toLowerCase()
  );
  const podeAuditarBaixas = ["admin", "super_admin", "gestor", "encarregado", "diretoria"].includes(
    String(user?.role || user?.cargo || "").toLowerCase()
  );
  const handleEditarBobina = (b) => {
    if (!podeGerenciarEstoque) {
      toast.error("Correção de estoque de bobina é exclusiva do PCP/Gestor e administradores.");
      return;
    }
    setEditItem(b);
    setDialogOpen(true);
  };
  const handleExcluirBobina = (b) => {
    if (!podeGerenciarEstoque) {
      toast.error("Exclusão de bobina é exclusiva do PCP/Gestor e administradores.");
      return;
    }
    setDeleteItem(b);
  };
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [bobinasRecemCriadas, setBobinasRecemCriadas] = useState([]);
  const [etiquetasLoteOpen, setEtiquetasLoteOpen] = useState(false);
  const [deleteItem, setDeleteItem] = useState(null);
  const [search, setSearch] = useState("");
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterAlerta, setFilterAlerta] = useState(false);
  const [showArquivadas, setShowArquivadas] = useState(false);
  const [filterPreBaixa, setFilterPreBaixa] = useState(false);
  const [bobinaOpsModal, setBobinaOpsModal] = useState(null);
  const [auditoriaBaixasOpen, setAuditoriaBaixasOpen] = useState(false);
  const [popModalOpen, setPopModalOpen] = useState(false);
  const [popModalKey, setPopModalKey] = useState("BOBINA_COLOCAR");
  const [filtroQualidade, setFiltroQualidade] = useState("todos");
  const [filtroFornecedor, setFiltroFornecedor] = useState("");
  const [filtroData, setFiltroData] = useState("");
  const [ordenacao, setOrdenacao] = useState("none");
  const [verTodasFiliais, setVerTodasFiliais] = useState(false);
  const [viewMode, setViewMode] = useState(() => {
    try {
      return localStorage.getItem("ajl_viewmode_bobinas") || "cards";
    } catch {
      return "cards";
    }
  });
  const queryClient = useQueryClient();
  const { filialAtiva } = useFilial();

  const extrairLista = (res) => {
    if (Array.isArray(res)) return res;
    if (Array.isArray(res?.items)) return res.items;
    if (Array.isArray(res?.data)) return res.data;
    if (Array.isArray(res?.records)) return res.records;
    return [];
  };

  // Busca resiliente: carrega bobinas da fábrica com múltiplas camadas de fallback
  // para evitar que bobinas sumam por falta de indexador ou campos nulos no DB
  const { data: todasBobinasRaw = [], isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: ["bobinas", "lista-fabrica"],
    queryFn: async () => {
      let raw = [];
      try {
        const res = await base44.entities.Bobina.filter(
          { setor: "telhas" },
          "-created_date",
          2000
        );
        raw = extrairLista(res);
      } catch (e1) {
        console.warn("[Bobinas] Falha na busca por setor telhas:", e1?.message || e1);
      }

      // Se não encontrou ou setor estiver vazio nas bobinas legadas, busca ampla
      if (raw.length === 0) {
        try {
          const resGeral = await base44.entities.Bobina.list("-created_date", 500);
          raw = extrairLista(resGeral);
        } catch (e2) {
          console.warn("[Bobinas] Falha na busca geral de bobinas:", e2?.message || e2);
        }
      }

      // Se ainda vier vazio mas já tínhamos cache, preserva
      if (raw.length === 0) {
        const cached = queryClient.getQueryData(["bobinas", "lista-fabrica"]);
        if (Array.isArray(cached) && cached.length > 0) {
          return cached;
        }
      }

      return raw.filter(b => {
        if (!b) return false;
        if (b.setor === "corte_dobra") return false;
        const cod = String(b.codigo || "").trim().toUpperCase();
        if (cod.startsWith("CD")) return false;
        return true;
      });
    },
    staleTime: 30000,
    refetchInterval: 60000,
    placeholderData: (prev) => prev,
    retry: (failureCount, err) => {
      const msg = String(err?.message || err || "").toLowerCase();
      if (msg.includes("rate limit") || msg.includes("429")) return failureCount < 5;
      return failureCount < 2;
    },
    retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 15000),
  });

  // Inscrição em tempo real para qualquer alteração ou nova bobina de telhas
  useEffect(() => {
    let unsub = null;
    try {
      if (base44.entities?.Bobina?.subscribe) {
        unsub = base44.entities.Bobina.subscribe(() => {
          refetch();
        });
      }
    } catch (e) {
      console.warn("Realtime subscribe Bobina Telhas:", e);
    }
    return () => {
      if (typeof unsub === "function") unsub();
    };
  }, [refetch]);

  // Filtra apenas setor de telhas (qualquer bobina que NÃO seja exclusivamente de corte_dobra)
  const bobinasTelhasGerais = useMemo(() => {
    return todasBobinasRaw.filter(b => {
      if (!b) return false;
      if (b.setor === "corte_dobra") return false;
      return true;
    });
  }, [todasBobinasRaw]);

  // Filtra pela filial ativa (ou exibe todas se verTodasFiliais for true ou filialAtiva for "todas")
  const bobinas = useMemo(() => {
    if (verTodasFiliais || !filialAtiva || filialAtiva === "todas") {
      return bobinasTelhasGerais;
    }
    const filialNorm = String(filialAtiva).trim().toLowerCase();
    return bobinasTelhasGerais.filter(b => {
      // Padrão AJL: se a bobina não tiver unidade definida, seu estoque físico pertence à Matriz AJL
      const u = String(b.unidade || "Matriz AJL").trim().toLowerCase();
      if (u === filialNorm) return true;
      if (filialNorm.includes("matriz") && u.includes("matriz")) return true;
      return false;
    });
  }, [bobinasTelhasGerais, filialAtiva, verTodasFiliais]);

  const filiaisHook = (verTodasFiliais || filialAtiva === "todas") ? null : [filialAtiva];
  const { preBaixaMap, preBaixaMetrosMap, preBaixaOpsMap, statusMap, totalPreBaixaKg, totalPreBaixaMetros } = usePreBaixaBobinas("telhas", filiaisHook);

  const deleteMutation = useMutation({
    mutationFn: async (id) => {
      const b = bobinas.find(item => item.id === id) || deleteItem;
      await base44.entities.Bobina.delete(id);
      auditarModificacaoBobina({
        usuario: user,
        bobinaAnterior: b,
        acaoTipo: "exclusao",
        detalheCustom: `Bobina ${b?.codigo || id} foi excluída do sistema. (Peso: ${b?.peso_kg || 0} kg, Chapa: ${b?.chapa || "—"} mm, NF: ${b?.nf || "—"})`
      });
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["bobinas"] }); queryClient.refetchQueries({ queryKey: ["bobinas"] }); setDeleteItem(null); toast.success("Bobina excluída!"); },
  });

  const arquivarMutation = useMutation({
    mutationFn: async ({ id, arquivada }) => {
      const b = bobinas.find(item => item.id === id);
      const res = await base44.entities.Bobina.update(id, {
        arquivada,
        data_encerramento: arquivada ? new Date().toISOString().split("T")[0] : null,
        status: arquivada ? "Finalizada" : undefined,
      });
      auditarModificacaoBobina({
        usuario: user,
        bobinaAnterior: b,
        bobinaNova: { ...b, arquivada, status: arquivada ? "Finalizada" : b?.status },
        acaoTipo: arquivada ? "status" : "edicao",
        detalheCustom: arquivada ? `Bobina ${b?.codigo || id} foi arquivada como Finalizada.` : `Bobina ${b?.codigo || id} foi restaurada para estoque ativo.`
      });
      return res;
    },
    onSuccess: (_, { arquivada }) => {
      queryClient.invalidateQueries({ queryKey: ["bobinas"] });
      queryClient.refetchQueries({ queryKey: ["bobinas"] });
      toast.success(arquivada ? "Bobina arquivada!" : "Bobina restaurada!");
    },
  });

  const ativas = bobinas.filter(b => !b.arquivada);
  const arquivadas = bobinas.filter(b => b.arquivada);
  const totalPeso = ativas.reduce((s, b) => s + (b.peso_kg || 0), 0);
  const emAlerta = ativas.filter(b => getAlertaNivel(b) !== null);
  const reservadas = ativas.filter(b => b.reservada);
  const bobinasComPreBaixa = ativas.filter(b => (preBaixaMap[b.id] || 0) > 0);
  const statusList = [...new Set(ativas.map(b => b.status).filter(Boolean))].sort();

  const base = showArquivadas ? arquivadas : ativas;
  const filtered = base.filter((b) => {
    const q = search.toLowerCase();
    const matchSearch = !q || matchBobinaBuscaGeral(b, q) ||
      matchBobinaBuscaData(b, q, showArquivadas);
    const matchStatus = filterStatus === "all" || b.status === filterStatus;
    const matchAlerta = !filterAlerta || getAlertaNivel(b) !== null;
    const matchPreBaixa = !filterPreBaixa || (preBaixaMap[b.id] || 0) > 0;
    const matchQualidade = filtroQualidade === "todos" || b.qualidade === filtroQualidade;
    const matchFornecedor = !filtroFornecedor || (b.fornecedor || "").toLowerCase().includes(filtroFornecedor.toLowerCase());
    const matchData = !filtroData || matchBobinaFiltroDataExata(b, filtroData, showArquivadas);
    return matchSearch && matchStatus && matchAlerta && matchPreBaixa && matchQualidade && matchFornecedor && matchData;
  });

  const getCustoBobina = (b) => {
    const raw = b.custo ?? b.custo_kg;
    if (raw !== undefined && raw !== null && raw !== "") {
      const num = typeof raw === "number" ? raw : parseFloat(String(raw).replace(",", "."));
      if (!isNaN(num) && num > 0) {
        // Custo efetivo com 3,25% de IPI
        return Math.round(num * 1.0325 * 100) / 100;
      }
    }
    if (b.custo_total && b.peso_kg && Number(b.peso_kg) > 0) {
      const num = Number(b.custo_total) / Number(b.peso_kg);
      if (!isNaN(num) && num > 0) {
        return Math.round(num * 1.0325 * 100) / 100;
      }
    }
    return null;
  };

  const valorTotalEstoque = useMemo(() => {
    return ativas.reduce((acc, b) => {
      const c = getCustoBobina(b);
      const peso = Number(b.peso_kg) || 0;
      if (c && peso > 0) {
        return acc + (c * peso);
      }
      if (b.custo_total && Number(b.custo_total) > 0) {
        return acc + (Number(b.custo_total) * 1.0325);
      }
      return acc;
    }, 0);
  }, [ativas]);

  // Ordenação inteligente (Prioriza data de arquivamento quando visualizando arquivadas)
  const sorted = [...filtered].sort((a, b) => {
    if (showArquivadas) {
      if (ordenacao === "data_arq_asc") {
        const da = getTimestampArquivamento(a);
        const db = getTimestampArquivamento(b);
        if (da !== db) return da - db;
      } else if (ordenacao === "codigo_asc") {
        return (a.codigo || "").localeCompare(b.codigo || "", undefined, { numeric: true });
      } else if (ordenacao === "codigo_desc") {
        return (b.codigo || "").localeCompare(a.codigo || "", undefined, { numeric: true });
      } else if (ordenacao === "espessura_asc") {
        return parseFloat((a.chapa || "0").replace(",", ".")) - parseFloat((b.chapa || "0").replace(",", "."));
      } else if (ordenacao === "espessura_desc") {
        return parseFloat((b.chapa || "0").replace(",", ".")) - parseFloat((a.chapa || "0").replace(",", "."));
      } else if (ordenacao === "custo_asc") {
        const ca = getCustoBobina(a);
        const cb = getCustoBobina(b);
        if (ca !== null && cb !== null) {
          if (ca !== cb) return ca - cb;
        } else if (ca !== null) {
          return -1;
        } else if (cb !== null) {
          return 1;
        }
        return (a.codigo || "").localeCompare(b.codigo || "", undefined, { numeric: true });
      } else if (ordenacao === "custo_desc") {
        const ca = getCustoBobina(a);
        const cb = getCustoBobina(b);
        if (ca !== null && cb !== null) {
          if (ca !== cb) return cb - ca;
        } else if (ca !== null) {
          return -1;
        } else if (cb !== null) {
          return 1;
        }
        return (a.codigo || "").localeCompare(b.codigo || "", undefined, { numeric: true });
      } else {
        // Padrão em arquivadas: Mais recentes primeiro (ordem por data de arquivamento)
        const da = getTimestampArquivamento(a);
        const db = getTimestampArquivamento(b);
        if (da !== db) return db - da;
      }
    } else {
      if (ordenacao === "codigo_asc") {
        return (a.codigo || "").localeCompare(b.codigo || "", undefined, { numeric: true });
      } else if (ordenacao === "codigo_desc") {
        return (b.codigo || "").localeCompare(a.codigo || "", undefined, { numeric: true });
      } else if (ordenacao === "espessura_asc") {
        return parseFloat((a.chapa || "0").replace(",", ".")) - parseFloat((b.chapa || "0").replace(",", "."));
      } else if (ordenacao === "espessura_desc") {
        return parseFloat((b.chapa || "0").replace(",", ".")) - parseFloat((a.chapa || "0").replace(",", "."));
      } else if (ordenacao === "data_recebimento_desc") {
        const da = a.data_recebimento ? new Date(a.data_recebimento).getTime() : 0;
        const db = b.data_recebimento ? new Date(b.data_recebimento).getTime() : 0;
        return db - da;
      } else if (ordenacao === "data_recebimento_asc") {
        const da = a.data_recebimento ? new Date(a.data_recebimento).getTime() : 0;
        const db = b.data_recebimento ? new Date(b.data_recebimento).getTime() : 0;
        return da - db;
      } else if (ordenacao === "custo_asc") {
        const ca = getCustoBobina(a);
        const cb = getCustoBobina(b);
        if (ca !== null && cb !== null) {
          if (ca !== cb) return ca - cb;
        } else if (ca !== null) {
          return -1;
        } else if (cb !== null) {
          return 1;
        }
        return (b.codigo || "").localeCompare(a.codigo || "", undefined, { numeric: true });
      } else if (ordenacao === "custo_desc") {
        const ca = getCustoBobina(a);
        const cb = getCustoBobina(b);
        if (ca !== null && cb !== null) {
          if (ca !== cb) return cb - ca;
        } else if (ca !== null) {
          return -1;
        } else if (cb !== null) {
          return 1;
        }
        return (b.codigo || "").localeCompare(a.codigo || "", undefined, { numeric: true });
      } else if (ordenacao === "prioridade_status") {
        return compararBobinasTelhas(a, b);
      } else {
        // Padrão em Telhas: Códigos mais novos primeiro (da mais nova até a mais velha: T00309 -> T00308...)
        return (b.codigo || "").localeCompare(a.codigo || "", undefined, { numeric: true });
      }
    }
    return 0;
  });

  const temFiltrosExtras = filtroQualidade !== "todos" || !!filtroFornecedor || !!filtroData || filterPreBaixa;
  const limparFiltros = () => {
    setSearch("");
    setFilterStatus("all");
    setFilterAlerta(false);
    setFilterPreBaixa(false);
    setFiltroQualidade("todos");
    setFiltroFornecedor("");
    setFiltroData("");
  };

  const [exportarDialogOpen, setExportarDialogOpen] = useState(false);
  const [historicoReservasOpen, setHistoricoReservasOpen] = useState(false);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">Bobinas</h1>
            <Badge variant="outline">Telhas</Badge>
          </div>
          <p className="text-sm text-muted-foreground">Bobinas de aço para produção de telhas</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <ViewModeToggle
            value={viewMode}
            onChange={setViewMode}
            storageKey="bobinas"
          />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                className="gap-2 border-blue-500/40 text-blue-700 dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/30"
                title="Guias Operacionais de Bobinas"
              >
                <BookOpen className="w-4 h-4 text-blue-500" />
                Guias de Bobinas
                <ChevronDown className="w-3 h-3 text-blue-400" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuItem
                onClick={() => {
                  setPopModalKey("BOBINA_LANCAR");
                  setPopModalOpen(true);
                }}
                className="gap-2 cursor-pointer text-xs font-semibold py-2"
              >
                <Plus className="w-4 h-4 text-emerald-500 shrink-0" />
                <div>
                  <p className="font-bold">POP: Como Lançar Bobina</p>
                  <p className="text-[10px] text-slate-500 font-normal">Entrada no sistema, IA OCR e metragem</p>
                </div>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  setPopModalKey("BOBINA_COLOCAR");
                  setPopModalOpen(true);
                }}
                className="gap-2 cursor-pointer text-xs font-semibold py-2"
              >
                <Package className="w-4 h-4 text-blue-500 shrink-0" />
                <div>
                  <p className="font-bold">POP: Como Colocar Bobina</p>
                  <p className="text-[10px] text-slate-500 font-normal">Setup físico, ponte rolante e mandril</p>
                </div>
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => {
                  setPopModalKey("BOBINA_ALTERAR");
                  setPopModalOpen(true);
                }}
                className="gap-2 cursor-pointer text-xs font-semibold py-2"
              >
                <History className="w-4 h-4 text-amber-500 shrink-0" />
                <div>
                  <p className="font-bold">POP: Como Alterar Bobina</p>
                  <p className="text-[10px] text-slate-500 font-normal">Substituição na OP e pesagem de saldo</p>
                </div>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              refetch();
              queryClient.invalidateQueries({ queryKey: ["bobinas"] });
              toast.success("Atualizando estoque de bobinas...");
            }}
            disabled={isFetching}
            className="gap-2 h-9 border-border bg-card shadow-xs hover:border-primary font-semibold"
            title="Atualizar estoque de bobinas agora"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-primary ${isFetching ? "animate-spin" : ""}`} />
            <span>{isFetching ? "Carregando..." : "Sincronizar"}</span>
            <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block animate-pulse ml-0.5" title="Tempo real ativo" />
          </Button>

          {podeAuditarBaixas && (
            <Button
              variant="outline"
              onClick={() => setAuditoriaBaixasOpen(true)}
              className="gap-2 border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30"
              title="Revisar OPs finalizadas que ficaram sem baixa automática e aplicar ou marcar como acertado"
            >
              <ClipboardCheck className="w-4 h-4" />
              Auditoria de Baixas
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() => setHistoricoReservasOpen(true)}
            className="gap-2 border-purple-500/40 text-purple-700 dark:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-950/30"
            title="Ver histórico e carimbo de data e hora de todas as reservas"
          >
            <History className="w-4 h-4" />
            Histórico Reservas
          </Button>
          <Button
            variant="outline"
            onClick={() => setExportarDialogOpen(true)}
            className="gap-2 border-emerald-500/40 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
            title="Exportar planilha de bobinas do Base44 para parear no Odoo"
          >
            <Download className="w-4 h-4" />
            Exportar Planilha (Odoo)
          </Button>
          <Button onClick={() => { setEditItem(null); setDialogOpen(true); }} className="gap-2">
            <Plus className="w-4 h-4" /> Nova Bobina
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
        <div className="bg-white dark:bg-card border border-border rounded-xl p-4 text-center">
          <Package className="w-5 h-5 text-blue-500 mx-auto mb-1" />
          {(isLoading || isFetching) && ativas.length === 0 ? (
            <div className="flex items-center justify-center gap-1.5 py-1">
              <Loader2 className="w-4 h-4 animate-spin text-blue-500" />
              <span className="text-xs text-muted-foreground font-medium">Carregando...</span>
            </div>
          ) : (
            <p className="text-2xl font-bold">{ativas.length}</p>
          )}
          <p className="text-xs text-muted-foreground">Em Estoque</p>
          <p className="text-sm font-semibold text-muted-foreground mt-1">{totalPeso.toLocaleString("pt-BR")} kg</p>
        </div>

        <div
          onClick={() => setFilterPreBaixa(!filterPreBaixa)}
          className={`border rounded-xl p-4 text-center cursor-pointer transition-all hover:shadow-md ${
            filterPreBaixa ? "bg-blue-50 border-blue-400 ring-2 ring-blue-300" : "bg-white dark:bg-card border-border"
          }`}
          title="Clique para filtrar apenas bobinas com pré-baixa"
        >
          <Weight className="w-5 h-5 text-green-500 mx-auto mb-1" />
          {(isLoading || isFetching) && ativas.length === 0 ? (
            <div className="flex items-center justify-center gap-1.5 py-1">
              <Loader2 className="w-4 h-4 animate-spin text-green-500" />
              <span className="text-xs text-muted-foreground font-medium">Carregando...</span>
            </div>
          ) : (
            <p className="text-2xl font-bold">{totalPeso.toLocaleString("pt-BR")}</p>
          )}
          <p className="text-xs text-muted-foreground">kg em estoque</p>
          <div className="mt-1.5 pt-1.5 border-t border-slate-100 dark:border-slate-800 flex flex-col items-center gap-0.5">
            <span className="text-xs text-blue-700 dark:text-blue-400 font-bold flex items-center gap-1">
              🔄 Pré-baixa: {totalPreBaixaKg.toLocaleString("pt-BR", { maximumFractionDigits: 1 })} kg
            </span>
            <span className="text-[11px] text-blue-600 dark:text-blue-300 font-semibold">
              ≈ {totalPreBaixaMetros > 0 ? totalPreBaixaMetros.toLocaleString("pt-BR", { maximumFractionDigits: 0 }) : Math.round(totalPreBaixaKg / 3.7)}m de telhas
            </span>
          </div>
        </div>

        {/* Card: Valor Total em Estoque (R$) */}
        <div className="bg-emerald-500/10 border border-emerald-300 dark:border-emerald-800 rounded-xl p-4 text-center">
          <DollarSign className="w-5 h-5 text-emerald-600 dark:text-emerald-400 mx-auto mb-1" />
          {(isLoading || isFetching) && ativas.length === 0 ? (
            <div className="flex items-center justify-center gap-1.5 py-1">
              <Loader2 className="w-4 h-4 animate-spin text-emerald-500" />
              <span className="text-xs text-muted-foreground font-medium">Carregando...</span>
            </div>
          ) : (
            <p className="text-2xl font-black text-emerald-800 dark:text-emerald-300">
              {valorTotalEstoque > 0 ? `R$ ${valorTotalEstoque.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 0 })}` : "—"}
            </p>
          )}
          <p className="text-xs text-emerald-700 dark:text-emerald-400 font-bold flex items-center justify-center gap-1">
            <span>Valor em Estoque</span>
            <span className="text-[10px] bg-emerald-600/15 text-emerald-700 dark:text-emerald-300 px-1 rounded font-black">+3,25% IPI</span>
          </p>
          <p className="text-[11px] text-muted-foreground mt-1">
            {totalPeso > 0 && valorTotalEstoque > 0 ? `Méd: R$ ${(valorTotalEstoque / totalPeso).toFixed(2)}/kg (c/ IPI)` : "Patrimônio ativo (c/ IPI)"}
          </p>
        </div>

        <div className={`border rounded-xl p-4 text-center ${emAlerta.length > 0 ? "bg-red-50 border-red-300 dark:bg-red-950/20 dark:border-red-800" : "bg-white dark:bg-card border-border"}`}>
          <AlertTriangle className={`w-5 h-5 mx-auto mb-1 ${emAlerta.length > 0 ? "text-red-500" : "text-gray-400"}`} />
          {(isLoading || isFetching) && ativas.length === 0 ? (
            <div className="flex items-center justify-center gap-1.5 py-1">
              <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
              <span className="text-xs text-muted-foreground font-medium">Carregando...</span>
            </div>
          ) : (
            <p className={`text-2xl font-bold ${emAlerta.length > 0 ? "text-red-700 dark:text-red-400" : ""}`}>{emAlerta.length}</p>
          )}
          <p className="text-xs text-muted-foreground">Em alerta</p>
        </div>

        <div className={`border rounded-xl p-4 text-center ${reservadas.length > 0 ? "bg-purple-50 border-purple-300 dark:bg-purple-950/20 dark:border-purple-800" : "bg-white dark:bg-card border-border"}`}>
          <Archive className={`w-5 h-5 mx-auto mb-1 ${reservadas.length > 0 ? "text-purple-500" : "text-gray-400"}`} />
          {(isLoading || isFetching) && ativas.length === 0 && reservadas.length === 0 ? (
            <div className="flex items-center justify-center gap-1.5 py-1">
              <Loader2 className="w-4 h-4 animate-spin text-purple-500" />
              <span className="text-xs text-muted-foreground font-medium">Carregando...</span>
            </div>
          ) : (
            <p className={`text-2xl font-bold ${reservadas.length > 0 ? "text-purple-700 dark:text-purple-400" : ""}`}>{reservadas.length}</p>
          )}
          <p className="text-xs text-muted-foreground">Reservadas</p>
        </div>
      </div>

      {/* Filtros */}
      <div className="bg-card border border-border rounded-xl p-4 space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input placeholder="Buscar por cor, chapa, código, data (ex: 14/09), fornecedor, NF..." className="pl-9" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          {(temFiltrosExtras || filterAlerta) && (
            <Button variant="ghost" size="sm" onClick={limparFiltros} className="text-muted-foreground hover:text-foreground shrink-0">
              <X className="w-3 h-3 mr-1" /> Limpar filtros
            </Button>
          )}
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <Button variant={showArquivadas ? "default" : "outline"} size="sm"
            onClick={() => { setShowArquivadas(!showArquivadas); setFilterStatus("all"); setFilterAlerta(false); setOrdenacao("none"); setFiltroData(""); }} className="gap-1 h-8 text-xs">
            <Archive className="w-3 h-3" />
            {showArquivadas ? "Ver em estoque" : `Arquivadas (${arquivadas.length})`}
          </Button>
          {!showArquivadas && (
            <>
              {emAlerta.length > 0 && (
                <Button variant={filterAlerta ? "destructive" : "outline"} size="sm"
                  onClick={() => setFilterAlerta(!filterAlerta)} className="gap-1 h-8 text-xs">
                  <AlertTriangle className="w-3 h-3" />
                  Alertas ({emAlerta.length})
                </Button>
              )}
              <Button
                variant={filterPreBaixa ? "default" : "outline"}
                size="sm"
                onClick={() => setFilterPreBaixa(!filterPreBaixa)}
                className={`gap-1 h-8 text-xs font-semibold ${
                  filterPreBaixa
                    ? "bg-blue-600 text-white hover:bg-blue-700"
                    : "border-blue-300 text-blue-700 hover:bg-blue-50"
                }`}
              >
                <Layers className="w-3 h-3" />
                Com Pré-baixa ({bobinasComPreBaixa.length})
              </Button>
              <Button
                variant={verTodasFiliais ? "default" : "outline"}
                size="sm"
                onClick={() => setVerTodasFiliais(v => !v)}
                className={`gap-1.5 h-8 text-xs font-semibold ${
                  verTodasFiliais
                    ? "bg-slate-800 text-white hover:bg-slate-900 border-slate-800 dark:bg-slate-100 dark:text-slate-900"
                    : "border-border text-muted-foreground hover:text-foreground"
                }`}
                title={verTodasFiliais ? "Exibindo bobinas de todas as filiais. Clique para filtrar pela filial ativa." : `Filtrando por ${filialAtiva}. Clique para ver todas as filiais.`}
              >
                <Building2 className="w-3.5 h-3.5 text-sky-500" />
                {verTodasFiliais ? "Todas as Filiais" : filialAtiva}
              </Button>
              <Button variant={filterStatus === "all" ? "default" : "outline"} size="sm" onClick={() => setFilterStatus("all")}
                className="h-8 text-xs">Todas</Button>
              {statusList.map(s => (
                <Button key={s} variant={filterStatus === s ? "default" : "outline"} size="sm"
                  onClick={() => setFilterStatus(s)} className="h-8 text-xs">{s}</Button>
              ))}
            </>
          )}
          <Select value={filtroQualidade} onValueChange={setFiltroQualidade}>
            <SelectTrigger className="w-32 h-8 text-xs"><SelectValue placeholder="Qualidade" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="todos">Todas</SelectItem>
              <SelectItem value="GV">GV</SelectItem>
              <SelectItem value="FF">FF</SelectItem>
              <SelectItem value="PP">PP</SelectItem>
              <SelectItem value="FQ">FQ</SelectItem>
              <SelectItem value="GL (IMP)">GL (IMP)</SelectItem>
            </SelectContent>
          </Select>
          <div className="relative w-40">
            <Input
              placeholder="Filtrar fornecedor..."
              className="h-8 text-xs pl-2"
              value={filtroFornecedor}
              onChange={e => setFiltroFornecedor(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-1.5 bg-background border border-input rounded-md px-2.5 h-8 text-xs text-muted-foreground hover:border-primary/50 transition-colors" title={showArquivadas ? "Filtrar por data de arquivamento" : "Filtrar por data de recebimento"}>
            <Calendar className="w-3.5 h-3.5 shrink-0 text-muted-foreground" />
            <input
              type="date"
              value={filtroData}
              onChange={e => setFiltroData(e.target.value)}
              className="bg-transparent text-xs outline-none text-foreground cursor-pointer"
            />
            {filtroData && (
              <button
                type="button"
                onClick={() => setFiltroData("")}
                className="hover:text-destructive text-muted-foreground p-0.5 rounded"
                title="Limpar filtro de data"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
          <Select value={ordenacao} onValueChange={setOrdenacao}>
            <SelectTrigger className="w-44 h-8 text-xs"><SelectValue placeholder="Ordenar por..." /></SelectTrigger>
            <SelectContent>
              {showArquivadas ? (
                <>
                  <SelectItem value="none">Data Arquivamento (Recentes)</SelectItem>
                  <SelectItem value="data_arq_asc">Data Arquivamento (Antigas)</SelectItem>
                  <SelectItem value="codigo_asc">Código ↑</SelectItem>
                  <SelectItem value="codigo_desc">Código ↓</SelectItem>
                  <SelectItem value="espessura_asc">Espessura ↑</SelectItem>
                  <SelectItem value="espessura_desc">Espessura ↓</SelectItem>
                  <SelectItem value="custo_asc">Menor custo</SelectItem>
                  <SelectItem value="custo_desc">Maior custo</SelectItem>
                </>
              ) : (
                <>
                  <SelectItem value="none">Padrão (Código mais novo)</SelectItem>
                  <SelectItem value="codigo_desc">Código ↓ (Mais novas primeiro)</SelectItem>
                  <SelectItem value="codigo_asc">Código ↑ (Mais antigas primeiro)</SelectItem>
                  <SelectItem value="data_recebimento_desc">Data Recebimento (Recentes)</SelectItem>
                  <SelectItem value="data_recebimento_asc">Data Recebimento (Antigas)</SelectItem>
                  <SelectItem value="espessura_asc">Espessura ↑</SelectItem>
                  <SelectItem value="espessura_desc">Espessura ↓</SelectItem>
                  <SelectItem value="custo_asc">Menor custo</SelectItem>
                  <SelectItem value="custo_desc">Maior custo</SelectItem>
                  <SelectItem value="prioridade_status">Status Operacional (Abertas primeiro)</SelectItem>
                </>
              )}
            </SelectContent>
          </Select>
          <div className="flex items-center gap-2.5 ml-auto flex-wrap">
            <ViewModeToggle
              value={viewMode}
              onChange={setViewMode}
              storageKey="bobinas"
            />
            <p className="text-xs text-muted-foreground whitespace-nowrap">
              {sorted.length} de {base.length} bobinas
            </p>
          </div>
        </div>
      </div>

      {/* Lista */}
      {(isLoading || isFetching) && sorted.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 bg-card border border-border rounded-2xl shadow-xs text-center space-y-4">
          <div className="relative">
            <div className="w-14 h-14 border-4 border-primary/20 border-t-primary rounded-full animate-spin mx-auto" />
            <Package className="w-6 h-6 text-primary absolute inset-0 m-auto" />
          </div>
          <div>
            <h3 className="text-base font-bold text-foreground">Carregando estoque de bobinas...</h3>
            <p className="text-xs text-muted-foreground mt-1 max-w-sm">
              Sincronizando estoque de bobinas com a fábrica em tempo real. Por favor, aguarde...
            </p>
          </div>
        </div>
      ) : isError && sorted.length === 0 ? (
        <div className="bg-red-50 dark:bg-red-950/30 border border-red-300 dark:border-red-800 rounded-xl py-12 flex flex-col items-center justify-center gap-2 text-center">
          <Package className="w-8 h-8 text-red-500" />
          <p className="font-semibold text-red-700 dark:text-red-300">Não foi possível carregar as bobinas</p>
          <p className="text-xs text-muted-foreground">
            O sistema atingiu o limite temporário de requisições e continua tentando automaticamente.
          </p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>Tentar agora</Button>
        </div>
      ) : sorted.length === 0 ? (
        <div className="bg-card border border-border rounded-xl p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-full bg-muted/60 flex items-center justify-center mx-auto text-muted-foreground">
            <Package className="w-6 h-6" />
          </div>
          <div>
            <h3 className="font-bold text-base">Nenhuma bobina encontrada</h3>
            <p className="text-xs text-muted-foreground mt-1">
              {!verTodasFiliais && bobinasTelhasGerais.length > 0
                ? `Não há bobinas registradas especificamente para ${filialAtiva}, mas existem ${bobinasTelhasGerais.length} bobina(s) no estoque geral.`
                : "Nenhuma bobina corresponde aos filtros selecionados."}
            </p>
          </div>
          <div className="flex items-center justify-center gap-2 flex-wrap">
            {!verTodasFiliais && bobinasTelhasGerais.length > 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setVerTodasFiliais(true)}
                className="gap-1.5 text-xs h-9 border-sky-400 text-sky-700 hover:bg-sky-50 dark:border-sky-700 dark:text-sky-300"
              >
                <Globe className="w-3.5 h-3.5 text-sky-600" />
                Ver Bobinas de Todas as Filiais ({bobinasTelhasGerais.length})
              </Button>
            )}
            <Button
              size="sm"
              onClick={() => { setEditItem(null); setDialogOpen(true); }}
              className="gap-1.5 text-xs h-9"
            >
              <Plus className="w-3.5 h-3.5" /> Adicionar Bobina
            </Button>
            {(search || filterStatus !== "all" || filterAlerta || filterPreBaixa || filtroQualidade !== "todos" || filtroFornecedor || filtroData) && (
              <Button variant="ghost" size="sm" onClick={limparFiltros} className="text-xs h-9">
                Limpar Filtros
              </Button>
            )}
          </div>
        </div>
      ) : viewMode === "tabela" ? (
        <BobinaTabelaView
          bobinas={sorted}
          statusColors={statusColors}
          preBaixaMap={preBaixaMap}
          preBaixaMetrosMap={preBaixaMetrosMap}
          preBaixaOpsMap={preBaixaOpsMap}
          statusMap={statusMap}
          onVerOps={(b) => setBobinaOpsModal(b)}
          podeGerenciar={podeGerenciarEstoque}
          onEdit={handleEditarBobina}
          onDelete={handleExcluirBobina}
          onArquivar={(id, val) => arquivarMutation.mutate({ id, arquivada: val })}
        />
      ) : viewMode === "kanban" ? (
        <BobinaKanbanView
          bobinas={sorted}
          statusColors={statusColors}
          preBaixaMap={preBaixaMap}
          preBaixaMetrosMap={preBaixaMetrosMap}
          preBaixaOpsMap={preBaixaOpsMap}
          onVerOps={(b) => setBobinaOpsModal(b)}
          podeGerenciar={podeGerenciarEstoque}
          onEdit={handleEditarBobina}
        />
      ) : (
        <div className="space-y-3">
          {sorted.map((bobina) => (
            <BobinaCard
              key={bobina.id}
              bobina={bobina}
              statusColors={statusColors}
              preBaixaKg={preBaixaMap[bobina.id] || 0}
              preBaixaMetros={preBaixaMetrosMap[bobina.id] || 0}
              preBaixaOps={preBaixaOpsMap[bobina.id] || []}
              onVerOps={(b) => setBobinaOpsModal(b)}
              statusInfo={statusMap[bobina.id]}
              podeGerenciar={podeGerenciarEstoque}
              onEdit={handleEditarBobina}
              onDelete={handleExcluirBobina}
              onArquivar={(id, val) => arquivarMutation.mutate({ id, arquivada: val })}
            />
          ))}
        </div>
      )}

      {/* Painel de solicitações de reserva dos vendedores */}
      <div className="mt-6">
        <PainelSolicitacoesReserva setor="telhas" />
      </div>

      {/* Painel de transferências entre filiais */}
      <div className="mt-6">
        <PainelTransferencias setor="telhas" />
      </div>

      <PreBaixaDetalhesDialog
        open={!!bobinaOpsModal}
        onClose={() => setBobinaOpsModal(null)}
        bobina={bobinaOpsModal}
        preBaixaKg={bobinaOpsModal ? (preBaixaMap[bobinaOpsModal.id] || 0) : 0}
        preBaixaMetros={bobinaOpsModal ? (preBaixaMetrosMap[bobinaOpsModal.id] || 0) : 0}
        ops={bobinaOpsModal ? (preBaixaOpsMap[bobinaOpsModal.id] || []) : []}
      />

      {/* Aviso com atalho para imprimir as etiquetas das bobinas recém-cadastradas */}
      {bobinasRecemCriadas.length > 0 && !etiquetasLoteOpen && (
        <div className="fixed bottom-5 right-5 z-50 w-[320px] bg-card border-2 border-emerald-500 rounded-2xl shadow-2xl p-3.5 print:hidden">
          <div className="flex items-start gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600 shrink-0">
              <Tag className="w-5 h-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-black text-foreground leading-tight">
                {bobinasRecemCriadas.length} bobina(s) cadastrada(s)
              </p>
              <p className="text-[11px] font-semibold text-muted-foreground truncate">
                {bobinasRecemCriadas.map((b) => b.codigo || "—").join(", ")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setBobinasRecemCriadas([])}
              title="Dispensar"
              className="text-muted-foreground hover:text-foreground shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <Button
            onClick={() => setEtiquetasLoteOpen(true)}
            className="w-full mt-3 gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
          >
            <Printer className="w-4 h-4" /> Imprimir etiquetas
          </Button>
        </div>
      )}

      <ImprimirEtiquetasLoteBobinas
        open={etiquetasLoteOpen}
        onOpenChange={setEtiquetasLoteOpen}
        bobinas={bobinasRecemCriadas}
      />

      <BobinaFormDialog
        open={dialogOpen}
        onClose={() => { setDialogOpen(false); setEditItem(null); }}
        editItem={editItem}
        onBobinasCriadas={(novas) => setBobinasRecemCriadas((prev) => [...prev, ...novas])}
      />
      <DeleteConfirmDialog open={!!deleteItem} onClose={() => setDeleteItem(null)} onConfirm={() => deleteMutation.mutate(deleteItem.id)} itemName={deleteItem ? `${deleteItem.cor} - ${deleteItem.chapa}` : ""} />
      <ExportarBobinasDialog open={exportarDialogOpen} onOpenChange={setExportarDialogOpen} setorInicial="telhas" />
      <HistoricoReservasDialog open={historicoReservasOpen} onOpenChange={setHistoricoReservasOpen} setorFiltro="telhas" />
      <AuditoriaBaixasBobinaModal
        open={auditoriaBaixasOpen}
        onOpenChange={setAuditoriaBaixasOpen}
        setorInicial="telhas"
        unidade={verTodasFiliais ? "todas" : filialAtiva}
      />

      <GuiaOperacionalModal
        open={popModalOpen}
        onOpenChange={setPopModalOpen}
        maquinaNome={popModalKey}
      />
    </div>
  );
}