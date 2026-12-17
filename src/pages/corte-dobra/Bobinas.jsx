import React, { useState, useEffect, useMemo } from "react";
import { base44 } from "@/api/base44Client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Plus, Search, Archive, AlertTriangle, Package, Weight, X, Calendar, Download, History, BookOpen, ChevronDown, RefreshCw, Loader2, ClipboardCheck, Printer, Tag } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import BobinaFormDialogCD from "@/components/corte-dobra/BobinaFormDialogCD";
import DeleteConfirmDialog from "@/components/stock/DeleteConfirmDialog";
import EmptyState from "@/components/stock/EmptyState";
import BobinaCard, { getAlertaNivel } from "@/components/bobinas/BobinaCardShared";
import PainelSolicitacoesReserva from "@/components/vendedor/PainelSolicitacoesReserva";
import PainelTransferencias from "@/components/bobinas/PainelTransferencias";
import GuiaOperacionalModal from "@/components/pops/GuiaOperacionalModal";
import { useFilial } from "@/contexts/FilialContext";
import { usePreBaixaBobinas } from "@/hooks/usePreBaixaBobinas";
import { getTimestampArquivamento, matchBobinaBuscaData, matchBobinaFiltroDataExata } from "@/lib/bobinaStatusHelper";
import ExportarBobinasDialog from "@/components/bobinas/ExportarBobinasDialog";
import HistoricoReservasDialog from "@/components/bobinas/HistoricoReservasDialog";
import AuditoriaBaixasBobinaModal from "@/components/bobinas/AuditoriaBaixasBobinaModal";
import ImprimirEtiquetasLoteBobinas from "@/components/bobinas/ImprimirEtiquetasLoteBobinas";
import SelecionarBobinasEtiquetasDialog from "@/components/bobinas/SelecionarBobinasEtiquetasDialog";
import { auditarModificacaoBobina } from "@/lib/auditHelper";
import { useAuth } from "@/lib/AuthContext";

export default function BobinasCD() {
  const { user } = useAuth();
  const { filialAtiva } = useFilial();
  const podeAuditarBaixas = ["admin", "super_admin", "gestor", "encarregado", "diretoria"].includes(
    String(user?.role || user?.cargo || "").toLowerCase()
  );
  const [dialogOpen, setDialogOpen] = useState(false);
  const [auditoriaBaixasOpen, setAuditoriaBaixasOpen] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [deleteItem, setDeleteItem] = useState(null);
  const [search, setSearch] = useState("");
  const [filterAlerta, setFilterAlerta] = useState(false);
  const [showArquivadas, setShowArquivadas] = useState(false);
  const [filtroQualidade, setFiltroQualidade] = useState("todos");
  const [filtroFornecedor, setFiltroFornecedor] = useState("");
  const [filtroData, setFiltroData] = useState("");
  const [ordenacao, setOrdenacao] = useState("none");
  const [popModalOpen, setPopModalOpen] = useState(false);
  const [popModalKey, setPopModalKey] = useState("BOBINA_LANCAR");
  const [bobinasRecemCriadas, setBobinasRecemCriadas] = useState([]);
  const [etiquetasLoteOpen, setEtiquetasLoteOpen] = useState(false);
  const [selecionarEtiquetasOpen, setSelecionarEtiquetasOpen] = useState(false);
  const [bobinasParaEtiqueta, setBobinasParaEtiqueta] = useState([]);
  const [etiquetaSelecaoPrintOpen, setEtiquetaSelecaoPrintOpen] = useState(false);
  const queryClient = useQueryClient();

  const extrairLista = (res) => {
    if (Array.isArray(res)) return res;
    if (Array.isArray(res?.items)) return res.items;
    if (Array.isArray(res?.data)) return res.data;
    if (Array.isArray(res?.records)) return res.records;
    return [];
  };

  const { data: todasBobinasRawCD = [], isLoading, isFetching, isError, refetch } = useQuery({
    queryKey: ["bobinas-cd", "raw-lista"],
    queryFn: async () => {
      let raw = [];
      try {
        // Tenta buscar as bobinas filtradas por setor corte_dobra
        // Parâmetros corretos do SDK: filter(query, sort, limit)
        const res = await base44.entities.Bobina.filter(
          { setor: "corte_dobra" },
          "-created_date",
          2000
        );
        raw = extrairLista(res);
      } catch (errCD) {
        console.warn("[BobinasCD] Tentando busca geral de bobinas após aviso:", errCD?.message || errCD);
      }

      // Se retornou vazio ou deu erro, tenta listar geral para pegar bobinas CD com setor vazio
      if (raw.length === 0) {
        try {
          const resGeral = await base44.entities.Bobina.list("-created_date", 500);
          raw = extrairLista(resGeral);
        } catch (errList) {
          console.warn("[BobinasCD] Falha na busca ampla de bobinas:", errList?.message || errList);
        }
      }

      // Se ainda vier vazio mas já tínhamos dados em cache, preserva o cache para a lista não sumir
      if (raw.length === 0) {
        const cached = queryClient.getQueryData(["bobinas-cd", "raw-lista"]);
        if (Array.isArray(cached) && cached.length > 0) {
          return cached;
        }
      }

      return raw.filter(b => {
        if (!b) return false;
        if (b.setor === "corte_dobra") return true;
        const cod = String(b.codigo || "").trim().toUpperCase();
        return cod.startsWith("CD");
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

  // Inscrição em tempo real para qualquer alteração ou nova bobina
  useEffect(() => {
    let unsub = null;
    try {
      if (base44.entities?.Bobina?.subscribe) {
        unsub = base44.entities.Bobina.subscribe(() => {
          refetch();
        });
      }
    } catch (e) {
      console.warn("Realtime subscribe Bobina CD:", e);
    }
    return () => {
      if (typeof unsub === "function") unsub();
    };
  }, [refetch]);

  const bobinas = useMemo(() => {
    if (!filialAtiva || filialAtiva === "todas") return todasBobinasRawCD;
    const fn = String(filialAtiva).trim().toLowerCase();
    return todasBobinasRawCD.filter(b => {
      const u = String(b.unidade || "Matriz AJL").trim().toLowerCase();
      return u === fn || (fn.includes("matriz") && u.includes("matriz"));
    });
  }, [todasBobinasRawCD, filialAtiva]);

  const filiaisHook = filialAtiva === "todas" ? null : [filialAtiva];
  const { statusMap } = usePreBaixaBobinas("corte_dobra", filiaisHook);

  // Calcula o PRÓXIMO número disponível com base em TODOS os códigos da lista já carregada
  // (incluindo arquivados) — sem consulta extra ao servidor
  const calcProximoNumero = (lista) => {
    let max = 0;
    lista.forEach(b => {
      const match = b.codigo && b.codigo.match(/^CD(\d+)$/i);
      if (match) { const n = parseInt(match[1], 10); if (n > max) max = n; }
    });
    return max + 1;
  };

  const proximoNumero = useMemo(() => calcProximoNumero(todasBobinasRawCD), [todasBobinasRawCD]);

  const createMutation = useMutation({
    mutationFn: async (data) => {
      // 🔒 TRAVA ANTI-DUPLICATA: usa a lista já carregada em cache (sem chamada extra ao servidor)
      const listaAtualizada = queryClient.getQueryData(["bobinas-cd", "raw-lista"]) || [];

      // Verifica se o código já existe
      const codigoExiste = listaAtualizada.some(
        b => b.codigo && b.codigo.toUpperCase() === (data.codigo || "").toUpperCase()
      );

      if (codigoExiste) {
        // Gera o próximo número seguro
        const numSeguro = calcProximoNumero(listaAtualizada);
        data = { ...data, codigo: `CD${String(numSeguro).padStart(4, "0")}` };
        toast.warning(`Código duplicado detectado. Código corrigido para ${data.codigo} automaticamente.`);
      }

      const result = await base44.entities.Bobina.create(data);
      if (!result || !result.id) throw new Error("Resposta inesperada do servidor");
      auditarModificacaoBobina({
        usuario: user,
        bobinaNova: result,
        acaoTipo: "criacao",
        detalheCustom: `Bobina CD ${result?.codigo} cadastrada no estoque. (Peso: ${result?.peso_kg || 0} kg, Chapa: ${result?.chapa || "—"} mm, Unidade: ${result?.unidade || "—"})`
      });
      return result;
    },
    onSuccess: (nova) => {
      queryClient.invalidateQueries({ queryKey: ["bobinas-cd"] });
      queryClient.refetchQueries({ queryKey: ["bobinas-cd"] });
      setDialogOpen(false);
      if (nova?.id) setBobinasRecemCriadas((prev) => [...prev, nova]);
      toast.success("Bobina adicionada!");
    },
    onError: (err) => {
      console.error("Erro ao adicionar bobina CD:", err);
      let msg = "Erro ao adicionar bobina";
      try {
        msg = err?.response?.data?.detail || err?.response?.data?.message || err?.response?.data?.error || err?.detail || err?.message || JSON.stringify(err?.response?.data || err);
      } catch (e) {}
      toast.error(String(msg).substring(0, 200));
    },
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }) => {
      const bAntiga = bobinas.find(b => b.id === id) || editItem;
      const res = await base44.entities.Bobina.update(id, data);
      auditarModificacaoBobina({
        usuario: user,
        bobinaAnterior: bAntiga,
        bobinaNova: { ...bAntiga, ...data },
        acaoTipo: "edicao"
      });
      return res;
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["bobinas-cd"] }); queryClient.refetchQueries({ queryKey: ["bobinas-cd"] }); setDialogOpen(false); setEditItem(null); toast.success("Bobina atualizada!"); },
    onError: (err) => {
      console.error("Erro ao atualizar bobina CD:", err);
      let msg = "Erro ao atualizar bobina";
      try {
        msg = err?.response?.data?.detail || err?.response?.data?.message || err?.response?.data?.error || err?.detail || err?.message || JSON.stringify(err?.response?.data || err);
      } catch (e) {}
      toast.error(String(msg).substring(0, 200));
    },
  });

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
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["bobinas-cd"] }); queryClient.refetchQueries({ queryKey: ["bobinas-cd"] }); setDeleteItem(null); toast.success("Bobina excluída!"); },
  });

  const arquivarMutation = useMutation({
    mutationFn: async ({ id, arquivada }) => {
      const b = bobinas.find(item => item.id === id);
      const res = await base44.entities.Bobina.update(id, {
        arquivada,
        data_encerramento: arquivada ? new Date().toISOString().split("T")[0] : null,
      });
      auditarModificacaoBobina({
        usuario: user,
        bobinaAnterior: b,
        bobinaNova: { ...b, arquivada },
        acaoTipo: arquivada ? "status" : "edicao",
        detalheCustom: arquivada ? `Bobina ${b?.codigo || id} foi arquivada.` : `Bobina ${b?.codigo || id} foi restaurada para estoque ativo.`
      });
      return res;
    },
    onSuccess: (_, { arquivada }) => {
      queryClient.invalidateQueries({ queryKey: ["bobinas-cd"] });
      queryClient.refetchQueries({ queryKey: ["bobinas-cd"] });
      toast.success(arquivada ? "Bobina arquivada!" : "Bobina restaurada!");
    },
  });

  const handleSave = (data) => {
    try {
      if (editItem) updateMutation.mutate({ id: editItem.id, data });
      else createMutation.mutate({ ...data, unidade: filialAtiva });
    } catch (e) {
      console.error("Erro síncrono ao salvar CD:", e);
      toast.error("Erro ao salvar: " + (e?.message || String(e)));
    }
  };

  const ativas = bobinas.filter(b => !b.arquivada);
  const arquivadas = bobinas.filter(b => b.arquivada);
  const totalPeso = ativas.reduce((s, b) => s + (b.peso_kg || 0), 0);
  const emAlerta = ativas.filter(b => getAlertaNivel(b) !== null);

  const base = showArquivadas ? arquivadas : ativas;
  const filtered = base.filter(b => {
    const q = search.toLowerCase();
    const matchSearch = !q || b.cor?.toLowerCase().includes(q) || b.chapa?.toLowerCase().includes(q) ||
      b.codigo?.toLowerCase().includes(q) || b.fornecedor?.toLowerCase().includes(q) || b.qualidade?.toLowerCase().includes(q) ||
      b.nf?.toLowerCase().includes(q) || b.espessura_real?.toLowerCase().includes(q) || b.espessura_utilizada?.toLowerCase().includes(q) ||
      b.sub_cod?.toLowerCase().includes(q) || String(b.largura_mm || "").includes(q) || String(b.peso_kg || "").includes(q) ||
      matchBobinaBuscaData(b, q, showArquivadas);
    const matchAlerta = !filterAlerta || getAlertaNivel(b) !== null;
    const matchQualidade = filtroQualidade === "todos" || b.qualidade === filtroQualidade;
    const matchFornecedor = !filtroFornecedor || (b.fornecedor || "").toLowerCase().includes(filtroFornecedor.toLowerCase());
    const matchData = !filtroData || matchBobinaFiltroDataExata(b, filtroData, showArquivadas);
    return matchSearch && matchAlerta && matchQualidade && matchFornecedor && matchData;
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
      if (ordenacao === "codigo_asc")  return (a.codigo || "").localeCompare(b.codigo || "", undefined, { numeric: true });
      if (ordenacao === "codigo_desc") return (b.codigo || "").localeCompare(a.codigo || "", undefined, { numeric: true });
      if (ordenacao === "espessura_asc") {
        const ea = parseFloat((a.chapa || "0").replace(",", "."));
        const eb = parseFloat((b.chapa || "0").replace(",", "."));
        return ea - eb;
      }
      if (ordenacao === "espessura_desc") {
        const ea = parseFloat((a.chapa || "0").replace(",", "."));
        const eb = parseFloat((b.chapa || "0").replace(",", "."));
        return eb - ea;
      }
      if (ordenacao === "data_recebimento_desc") {
        const da = a.data_recebimento ? new Date(a.data_recebimento).getTime() : 0;
        const db = b.data_recebimento ? new Date(b.data_recebimento).getTime() : 0;
        return db - da;
      }
      if (ordenacao === "data_recebimento_asc") {
        const da = a.data_recebimento ? new Date(a.data_recebimento).getTime() : 0;
        const db = b.data_recebimento ? new Date(b.data_recebimento).getTime() : 0;
        return da - db;
      }
      if (ordenacao === "custo_asc") {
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
      }
      if (ordenacao === "custo_desc") {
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
      }
      // Padrão em Corte & Dobra: Códigos mais novos primeiro (da mais nova até a mais velha: CD0131 -> CD0130...)
      return (b.codigo || "").localeCompare(a.codigo || "", undefined, { numeric: true });
    }
    return 0;
  });

  const temFiltrosBobina = filtroQualidade !== "todos" || !!filtroFornecedor || !!filtroData;
  const limparFiltrosBobina = () => {
    setSearch("");
    setFiltroQualidade("todos");
    setFiltroFornecedor("");
    setFiltroData("");
    setFilterAlerta(false);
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
            <Badge variant="outline">Corte e Dobra</Badge>
          </div>
          <p className="text-sm text-muted-foreground">Estoque de bobinas do setor de Corte e Dobra</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                className="gap-2 border-orange-500/40 text-orange-700 dark:text-orange-300 hover:bg-orange-50 dark:hover:bg-orange-950/30"
                title="Guias Operacionais de Bobinas de Corte & Dobra"
              >
                <BookOpen className="w-4 h-4 text-orange-500" />
                Guias de Bobinas C&D
                <ChevronDown className="w-3 h-3 text-orange-400" />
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
              queryClient.invalidateQueries({ queryKey: ["bobinas-cd"] });
              toast.success("Atualizando estoque de bobinas...");
            }}
            disabled={isFetching}
            className="gap-2 h-9 border-border bg-card shadow-xs hover:border-orange-500 font-semibold"
            title="Atualizar estoque de bobinas agora"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-orange-500 ${isFetching ? "animate-spin" : ""}`} />
            <span>{isFetching ? "Carregando..." : "Sincronizar"}</span>
            <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block animate-pulse ml-0.5" title="Tempo real ativo" />
          </Button>

          {podeAuditarBaixas && (
            <Button
              variant="outline"
              onClick={() => setAuditoriaBaixasOpen(true)}
              className="gap-2 border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30"
              title="Revisar OPs finalizadas de Corte & Dobra que ficaram sem baixa automática e aplicar ou marcar como acertado"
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
          <Button
            variant="outline"
            onClick={() => setSelecionarEtiquetasOpen(true)}
            className="gap-2 border-teal-500/40 text-teal-700 dark:text-teal-300 hover:bg-teal-50 dark:hover:bg-teal-950/30"
            title="Escolher bobinas e imprimir todas as etiquetas de uma só vez"
          >
            <Printer className="w-4 h-4" />
            Imprimir Etiquetas
          </Button>
          <Button onClick={() => { setEditItem(null); setDialogOpen(true); }} className="gap-2">
            <Plus className="w-4 h-4" /> Nova Bobina
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <div className="bg-card border border-border rounded-xl p-4 text-center">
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
        <div className="bg-card border border-border rounded-xl p-4 text-center">
          <Weight className="w-5 h-5 text-green-500 mx-auto mb-1" />
          {(isLoading || isFetching) && ativas.length === 0 ? (
            <div className="flex items-center justify-center gap-1.5 py-1">
              <Loader2 className="w-4 h-4 animate-spin text-green-500" />
              <span className="text-xs text-muted-foreground font-medium">Carregando...</span>
            </div>
          ) : (
            <p className="text-2xl font-bold">{totalPeso.toLocaleString("pt-BR")}</p>
          )}
          <p className="text-xs text-muted-foreground">kg disponíveis</p>
        </div>
        <div className={`border rounded-xl p-4 text-center ${emAlerta.length > 0 ? "bg-red-50 dark:bg-red-950/40 border-red-300 dark:border-red-800" : "bg-card border-border"}`}>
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
        <div className="bg-card border border-border rounded-xl p-4 text-center">
          <Archive className="w-5 h-5 text-orange-400 mx-auto mb-1" />
          {(isLoading || isFetching) && ativas.length === 0 && arquivadas.length === 0 ? (
            <div className="flex items-center justify-center gap-1.5 py-1">
              <Loader2 className="w-4 h-4 animate-spin text-orange-400" />
              <span className="text-xs text-muted-foreground font-medium">Carregando...</span>
            </div>
          ) : (
            <p className="text-2xl font-bold">{arquivadas.length}</p>
          )}
          <p className="text-xs text-muted-foreground">Arquivadas</p>
        </div>
      </div>

      {/* Filtros */}
      <div className="bg-card border border-border rounded-xl p-4 space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input placeholder="Buscar por cor, chapa, código, data (ex: 14/09), fornecedor, NF, largura, peso..." className="pl-9" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          {(temFiltrosBobina || filterAlerta) && (
            <Button variant="ghost" size="sm" onClick={limparFiltrosBobina} className="text-muted-foreground hover:text-foreground shrink-0">
              <X className="w-3 h-3 mr-1" /> Limpar filtros
            </Button>
          )}
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <Button variant={showArquivadas ? "default" : "outline"} size="sm"
            onClick={() => { setShowArquivadas(!showArquivadas); setFilterAlerta(false); setOrdenacao("none"); setFiltroData(""); }} className="gap-1 h-8 text-xs">
            <Archive className="w-3 h-3" />
            {showArquivadas ? "Ver em estoque" : `Arquivadas (${arquivadas.length})`}
          </Button>
          {!showArquivadas && emAlerta.length > 0 && (
            <Button variant={filterAlerta ? "destructive" : "outline"} size="sm"
              onClick={() => setFilterAlerta(!filterAlerta)} className="gap-1 h-8 text-xs">
              <AlertTriangle className="w-3 h-3" />
              Alertas ({emAlerta.length})
            </Button>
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
                </>
              )}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground ml-auto">
            {sorted.length} de {base.length} bobinas
          </p>
        </div>
      </div>

      {/* Lista */}
      {(isLoading || isFetching) && sorted.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 bg-card border border-border rounded-2xl shadow-xs text-center space-y-4">
          <div className="relative">
            <div className="w-14 h-14 border-4 border-orange-500/20 border-t-orange-500 rounded-full animate-spin mx-auto" />
            <Package className="w-6 h-6 text-orange-500 absolute inset-0 m-auto" />
          </div>
          <div>
            <h3 className="text-base font-bold text-foreground">Carregando estoque de bobinas...</h3>
            <p className="text-xs text-muted-foreground mt-1 max-w-sm">
              Sincronizando estoque de bobinas com a fábrica em tempo real. Por favor, aguarde...
            </p>
          </div>
        </div>
      ) : isError && sorted.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 py-12 text-center bg-red-50 dark:bg-red-950/30 border border-red-300 dark:border-red-800 rounded-xl">
          <AlertTriangle className="w-8 h-8 text-red-500" />
          <p className="font-semibold text-red-700 dark:text-red-300">Não foi possível carregar as bobinas</p>
          <p className="text-xs text-muted-foreground">
            O sistema atingiu o limite temporário de requisições e continua tentando automaticamente.
          </p>
          <Button variant="outline" size="sm" onClick={() => refetch()}>Tentar agora</Button>
        </div>
      ) : sorted.length === 0 ? (
        <EmptyState title="Nenhuma bobina encontrada" description="Adicione bobinas ao estoque." onAdd={() => { setEditItem(null); setDialogOpen(true); }} />
      ) : (
        <div className="space-y-3">
          {sorted.map(bobina => (
            <BobinaCard
              key={bobina.id}
              bobina={bobina}
              statusInfo={statusMap[bobina.id]}
              onEdit={(b) => { setEditItem(b); setDialogOpen(true); }}
              onDelete={(b) => setDeleteItem(b)}
              onArquivar={(id, val) => arquivarMutation.mutate({ id, arquivada: val })}
            />
          ))}
        </div>
      )}

      {/* Painel de solicitações de reserva dos vendedores */}
      <div className="mt-6">
        <PainelSolicitacoesReserva setor="corte_dobra" />
      </div>

      {/* Painel de transferências entre filiais */}
      <div className="mt-6">
        <PainelTransferencias setor="corte_dobra" />
      </div>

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

      <SelecionarBobinasEtiquetasDialog
        open={selecionarEtiquetasOpen}
        onOpenChange={setSelecionarEtiquetasOpen}
        bobinas={ativas}
        onConfirm={(escolhidas) => {
          setBobinasParaEtiqueta(escolhidas);
          setEtiquetaSelecaoPrintOpen(true);
        }}
      />

      <ImprimirEtiquetasLoteBobinas
        open={etiquetaSelecaoPrintOpen}
        onOpenChange={(v) => {
          setEtiquetaSelecaoPrintOpen(v);
          if (!v) setBobinasParaEtiqueta([]);
        }}
        bobinas={bobinasParaEtiqueta}
      />

      <BobinaFormDialogCD
        open={dialogOpen}
        onClose={() => { setDialogOpen(false); setEditItem(null); }}
        onSave={handleSave}
        editItem={editItem}
        proximoNumero={proximoNumero}
        saving={createMutation.isPending || updateMutation.isPending}
      />
      <DeleteConfirmDialog
        open={!!deleteItem}
        onClose={() => setDeleteItem(null)}
        onConfirm={() => deleteMutation.mutate(deleteItem.id)}
        itemName={deleteItem ? `${deleteItem.cor} - ${deleteItem.chapa}` : ""}
      />
      <ExportarBobinasDialog open={exportarDialogOpen} onOpenChange={setExportarDialogOpen} setorInicial="corte_dobra" />
      <HistoricoReservasDialog open={historicoReservasOpen} onOpenChange={setHistoricoReservasOpen} setorFiltro="corte_dobra" />
      <AuditoriaBaixasBobinaModal
        open={auditoriaBaixasOpen}
        onOpenChange={setAuditoriaBaixasOpen}
        setorInicial="corte_dobra"
        unidade={filialAtiva}
      />

      {/* Guia Operacional Modal */}
      <GuiaOperacionalModal
        open={popModalOpen}
        onOpenChange={setPopModalOpen}
        maquinaNome={popModalKey}
      />
    </div>
  );
}