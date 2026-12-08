import React, { useState, useEffect, useMemo, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import { base44 } from "@/api/base44Client";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Plus, ChevronLeft, ChevronRight, Calendar, Factory, Search, AlertTriangle, X, Star, Layers, PackageX, Ban, Trash2, History, FileText, RefreshCw, CheckCircle, ChevronDown, Target } from "lucide-react";
import { format, startOfWeek, endOfWeek, addWeeks, subWeeks, eachDayOfInterval, isToday } from "date-fns";
import { ptBR } from "date-fns/locale";
import { toast } from "sonner";
import OrdemMaquinaFormDialog from "@/components/corte-dobra/OrdemMaquinaFormDialog.jsx";
import OrdemMaquinaRow from "@/components/corte-dobra/OrdemMaquinaRow.jsx";
import RetrabalhoDialog from "@/components/corte-dobra/RetrabalhoDialog";
import OPSemMaterialTab from "@/components/corte-dobra/OPSemMaterialTab";
import { useFilial } from "@/contexts/FilialContext";
import FiltroChapa from "@/components/corte-dobra/FiltroChapa";
import FiltroTipoECorBobina from "@/components/producao/FiltroTipoECorBobina";
import { calcularFiltrosTipoECor, pedidoAtendeFiltroTipoECor } from "@/lib/bobinaStatusHelper";
import ChatFloatingButton from "@/components/chat/ChatFloatingButton";
import FinalizarExpedienteButton from "@/components/expediente/FinalizarExpedienteButton";
import CapacidadeDiariaIA from "@/components/pcp/CapacidadeDiariaIA";
import SenhaGestorDialog from "@/components/pcp/SenhaGestorDialog";
import {
  getPesoOrdenacaoPrioridade,
  SeletorPrioridadeDropdown,
  compararPrioridadeEData,
  normalizarPrioridadeNivelNumerico,
  pertenceAFilaDaMaquinaNoDia,
  compararFilaMaquinaAJL,
  CategoriaDiaBadge
} from "@/lib/prioridadeHelper";
import TimerProducao from "@/components/producao/TimerProducao";
import MonitorOciosidadeMaquina from "@/components/maquinas/MonitorOciosidadeMaquina";
import { salvarCacheLocal, obterCacheLocal, enfileirarAcaoOffline } from "@/lib/offlineStorage";
import HistoricoERelatorioMaquinaModal from "@/components/maquinas/HistoricoERelatorioMaquinaModal";
import AlertaCancelamentoPcpBanner from "@/components/maquinas/AlertaCancelamentoPcpBanner";
import StatusRedeBadge from "@/components/common/StatusRedeBadge";
import { normalizarNumeroPedido } from "@/lib/normalizacaoPedidoHelper";
import { ehMesmaMaquinaCD } from "@/lib/roteamentoCorteDobraHelper";
import { validarTransicaoStatus, finalizacaoJaProcessada } from "@/lib/travaStatusDefinitivo";
import { gravarComConfirmacao } from "@/lib/gravarComConfirmacao";

export default function MaquinaCDPanel({ maquinaId, maquinaLabel, cor }) {
  const { filialAtiva } = useFilial();
  const [searchParams] = useSearchParams();
  const focarId = searchParams.get("focarId");
  const focarPedido = searchParams.get("focarPedido");
  const dataParam = searchParams.get("data");
  const jaRolouRef = useRef(false);

  const [user, setUser] = useState(null);
  const [currentWeek, setCurrentWeek] = useState(new Date());
  const [selectedDay, setSelectedDay] = useState(format(new Date(), "yyyy-MM-dd"));
  const [viewMode, setViewMode] = useState("dia");
  const [dialog, setDialog] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [buscaPedido, setBuscaPedido] = useState("");
  const [filtroEspessura, setFiltroEspessura] = useState("todas");
  const [filtroChapa, setFiltroChapa] = useState("todas");
  const [filtroTipo, setFiltroTipo] = useState("todos");
  const [filtroCor, setFiltroCor] = useState("todas");
  const [finalizadosAbertos, setFinalizadosAbertos] = useState(false);
  const [dialogRetrabalho, setDialogRetrabalho] = useState(false);
  const [ordemRetrabalho, setOrdemRetrabalho] = useState(null);
  const [senhaGestorOpen, setSenhaGestorOpen] = useState(false);
  const [prioridadePendente, setPrioridadePendente] = useState(null);
  const [modalHistoricoOpen, setModalHistoricoOpen] = useState(false);
  const [modalHistoricoTab, setModalHistoricoTab] = useState("relatorio");

  const queryClient = useQueryClient();

  useEffect(() => {
    base44.auth.me().then(setUser).catch(() => {});
  }, []);

  function parseMaquinas(maquina) {
    if (!maquina) return [];
    try {
      const parsed = JSON.parse(maquina);
      if (Array.isArray(parsed)) return parsed;
      return [parsed];
    } catch {
      return [maquina];
    }
  }

  const isGestor = user?.role === "admin" || user?.role === "super_admin" || user?.gerencia === true || user?.full_name?.toLowerCase().includes("hudson");
  const maquinasDoUsuario = parseMaquinas(user?.maquina); // array de máquinas configuradas
  const isOperadorRestrito = user && !isGestor; // não-admin = operador restrito

  const weekStart = startOfWeek(currentWeek, { weekStartsOn: 1 });
  const weekEnd = endOfWeek(currentWeek, { weekStartsOn: 1 });
  const diasDaSemana = eachDayOfInterval({ start: weekStart, end: weekEnd });

  const { data: ordens = [], isLoading, isFetching, refetch } = useQuery({
    queryKey: ["ordens-maquina-cd", filialAtiva],
    queryFn: async () => {
      try {
        if (typeof navigator !== "undefined" && !navigator.onLine) {
          const cacheOffline = await obterCacheLocal(`ordens_cd_${filialAtiva}`);
          if (cacheOffline) return cacheOffline;
        }
        const filter = (filialAtiva && filialAtiva !== "todas") ? { unidade: filialAtiva } : {};
        const res = await base44.entities.OrdemMaquinaCD.filter(filter, "-data", 300);
        salvarCacheLocal(`ordens_cd_${filialAtiva}`, res).catch(() => {});
        return res;
      } catch (fetchErr) {
        const cacheOffline = await obterCacheLocal(`ordens_cd_${filialAtiva}`);
        if (cacheOffline) return cacheOffline;
        throw fetchErr;
      }
    },
    refetchInterval: 30000,
    staleTime: 15000,
    placeholderData: (prev) => prev,
    refetchOnWindowFocus: false,
  });

  // Consulta de pedidos Odoo para cruzamento de nomes oficiais de itens e descrições do vendedor
  const { data: pedidosOdoo = [] } = useQuery({
    queryKey: ["pedidos-odoo-cd-panel", filialAtiva],
    queryFn: () => {
      const filter = (filialAtiva && filialAtiva !== "todas") ? { unidade: filialAtiva } : {};
      return base44.entities.PedidoOdoo.filter(filter, "-data_recebimento", 250);
    },
    refetchInterval: 60000,
    staleTime: 30000,
  });

  const pedidosOdooMap = useMemo(() => {
    const map = {};
    for (const p of pedidosOdoo) {
      if (p.id) map[p.id] = p;
      if (p.of_nome) map[String(p.of_nome).trim().toUpperCase()] = p;
      if (p.of_odoo_id) map[String(p.of_odoo_id).trim().toUpperCase()] = p;
      if (p.numero_pedido) {
        const numLimpo = String(p.numero_pedido).replace(/^#/, "").trim().toUpperCase();
        map[numLimpo] = p;
        map[p.numero_pedido] = p;
        const numNorm = normalizarNumeroPedido(p.numero_pedido);
        if (numNorm) {
          map[numNorm] = p;
          map[`NUM_${numNorm}`] = p;
        }
      }
      if (p.numero_oc) {
        const ocLimpa = String(p.numero_oc).replace(/^#/, "").trim().toUpperCase();
        map[ocLimpa] = p;
      }
    }
    return map;
  }, [pedidosOdoo]);

  // Localiza pedido alvo se a navegação veio com parâmetros de foco da busca/rastreamento
  const pedidoAlvoFoco = useMemo(() => {
    if (!focarId && !focarPedido) return null;
    return ordens.find(o => {
      if (focarId && String(o.id) === String(focarId)) return true;
      if (focarPedido) {
        const pNum = String(o.numero_pedido || "").replace(/\D/g, "");
        const fNum = String(focarPedido).replace(/\D/g, "");
        if (pNum && fNum && (pNum === fNum || pNum.endsWith(fNum) || fNum.endsWith(pNum))) return true;
      }
      return false;
    }) || null;
  }, [ordens, focarId, focarPedido]);

  // Sincroniza o dia selecionado com a data do pedido alvo
  useEffect(() => {
    if (dataParam && dataParam.match(/^\d{4}-\d{2}-\d{2}$/)) {
      setSelectedDay(dataParam);
    } else if (pedidoAlvoFoco) {
      const d = pedidoAlvoFoco.data || pedidoAlvoFoco.data_producao || pedidoAlvoFoco.data_entrega;
      if (d && d.match(/^\d{4}-\d{2}-\d{2}$/)) {
        setSelectedDay(d);
      }
    }
  }, [dataParam, pedidoAlvoFoco]);

  // Scroll automático suave e direto para a frente do pedido
  useEffect(() => {
    if (!focarId && !focarPedido) return;
    const timer = setTimeout(() => {
      const cleanNum = focarPedido ? String(focarPedido).replace(/\D/g, "") : "";
      const el = (focarId && document.getElementById(`ordem-cd-${focarId}`))
        || (cleanNum && document.querySelector(`[data-numero-pedido*="${cleanNum}"]`))
        || (focarId && document.querySelector(`[data-ordem-id="${focarId}"]`));

      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        if (!jaRolouRef.current) {
          jaRolouRef.current = true;
          toast.success(`🎯 Chegou na frente do Pedido #${focarPedido || focarId}!`, {
            description: "A peça foi centralizada e destacada com foco ativo na sua tela.",
            duration: 6000,
          });
        }
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [focarId, focarPedido, selectedDay, ordens]);

  // Inscrição em tempo real para novas ordens ou alterações nas máquinas de Corte e Dobra
  useEffect(() => {
    let unsubscribe = null;
    let timerRef = null;
    try {
      if (base44.entities?.OrdemMaquinaCD?.subscribe) {
        // Rajada de gravações (distribuição de 8 OPs de uma vez) disparava um
        // refetch por evento e estourava o limite de requisições por minuto.
        unsubscribe = base44.entities.OrdemMaquinaCD.subscribe(() => {
          if (timerRef) return;
          timerRef = setTimeout(() => { timerRef = null; refetch(); }, 12000);
        });
      }
    } catch (e) {
      console.warn("Realtime subscribe OrdemMaquinaCD:", e);
    }
    return () => {
      if (timerRef) clearTimeout(timerRef);
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }, [refetch]);

  // Busca também as OPs da Desbobinadeira para calcular a sequência do
  // pedido cruzando todos os setores (Desbobinadeira → Guilhotina → Dobra...)
  const { data: ordensDesbob = [] } = useQuery({
    queryKey: ["ordens-desbobinadeira", filialAtiva],
    queryFn: () => {
      const filter = (filialAtiva && filialAtiva !== "todas") ? { unidade: filialAtiva } : {};
      return base44.entities.OrdemDesbobinadeira.filter(filter, "-data", 300);
    },
    refetchInterval: 30000,
    staleTime: 15000,
    placeholderData: (prev) => prev,
    refetchOnWindowFocus: false,
  });

  const todasOrdensDaMaquina = useMemo(
    () => ordens.filter(o => ehMesmaMaquinaCD(o.maquina, maquinaId)),
    [ordens, maquinaId]
  );

  const ordensDaMaquina = useMemo(
    () => todasOrdensDaMaquina.filter(o => o.status !== "cancelado"),
    [todasOrdensDaMaquina]
  );

  const ordensCanceladasDaMaquina = useMemo(
    () => todasOrdensDaMaquina.filter(o => o.status === "cancelado"),
    [todasOrdensDaMaquina]
  );

  const ordensSemMaterial = useMemo(
    () => ordensDaMaquina.filter(o => o.status === "aguardando_material" || o.material_em_falta),
    [ordensDaMaquina]
  );

  // Mapa de sequência de pedidos: para cada ordem com numero_pedido repetido,
  // calcula "1/4", "2/4", etc. com base na ordem de criação — cruzando
  // Desbobinadeira + todas as máquinas CD (excluindo cancelados)
  const pedidoSeqMap = useMemo(() => {
    const map = {};
    const groups = {};
    const todas = [...ordens, ...ordensDesbob].filter(o => o.status !== "cancelado");
    for (const o of todas) {
      const cleanNum = String(o.numero_pedido || "").replace(/^#/, "").trim().toUpperCase();
      if (!cleanNum) continue;
      if (!groups[cleanNum]) groups[cleanNum] = [];
      groups[cleanNum].push(o);
    }
    for (const items of Object.values(groups)) {
      // Dedup por id (caso a mesma OP apareça nas duas listas)
      const unique = Array.from(new Map(items.map(i => [i.id, i])).values());
      unique.sort((a, b) => new Date(a.created_date || a.created_at || 0) - new Date(b.created_date || b.created_at || 0));
      const total = unique.length;
      if (total <= 1) continue;
      unique.forEach((item, idx) => {
        const seq = `${idx + 1}/${total}`;
        map[item.id] = seq;
        map[String(item.id)] = seq;
      });
    }
    return map;
  }, [ordens, ordensDesbob]);

  const ordensSemana = useMemo(() => {
    const s = format(weekStart, "yyyy-MM-dd");
    const e = format(weekEnd, "yyyy-MM-dd");
    return ordensDaMaquina.filter(o => o.data >= s && o.data <= e);
  }, [ordensDaMaquina, weekStart, weekEnd]);

  const ordensDia = useMemo(() => {
    if (buscaPedido.trim()) {
      const q = buscaPedido.toLowerCase().trim();
      return ordensDaMaquina.filter(o => 
        (o.numero_pedido || "").toLowerCase().includes(q) || 
        (o.numero_oc || "").toLowerCase().includes(q) || 
        (o.cliente || "").toLowerCase().includes(q) || 
        (o.tipo_peca || "").toLowerCase().includes(q) || 
        (o.chapa_descricao || "").toLowerCase().includes(q)
      );
    }
    // Regra Unificada AJL:
    // - Pedidos do dia
    // - Atrasados / dias anteriores
    // - D+1 (Amanhã / antecipação)
    // - Cliente Retira (Balcão)
    // - Sem data definida na Central PCP
    // - Em produção ou pausados
    // - Finalizados hoje
    return ordensDaMaquina
      .filter(o => pertenceAFilaDaMaquinaNoDia(o, selectedDay, maquinaLabel, (item) => item.status === "finalizado"))
      .sort((a, b) => compararFilaMaquinaAJL(a, b, selectedDay));
  }, [ordensDaMaquina, selectedDay, buscaPedido, maquinaLabel]);

  const ordensDiaCanceladas = useMemo(() => {
    if (buscaPedido.trim()) {
      const q = buscaPedido.toLowerCase().trim();
      return ordensCanceladasDaMaquina.filter(o =>
        (o.numero_pedido || "").toLowerCase().includes(q) ||
        (o.numero_oc || "").toLowerCase().includes(q) ||
        (o.cliente || "").toLowerCase().includes(q) ||
        (o.tipo_peca || "").toLowerCase().includes(q) ||
        (o.chapa_descricao || "").toLowerCase().includes(q)
      );
    }
    return ordensCanceladasDaMaquina.filter(o => o.data === selectedDay);
  }, [ordensCanceladasDaMaquina, selectedDay, buscaPedido]);

  const updateMaq = useMutation({
    mutationFn: async ({ id, data, reaberturaAutorizada = false }) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        throw new Error("OFFLINE_TRIGGERED");
      }
      const payloadLimpo = { ...data };
      const anterior = ordensDaMaquina.find(o => o.id === id) || null;
      // 🔒 TRAVA DEFINITIVA: OP finalizada é terminal. Não volta para a máquina,
      // não muda de etapa e não é reprocessada por nenhuma ação da tela.
      validarTransicaoStatus(anterior, payloadLimpo, { reaberturaAutorizada });
      if (typeof payloadLimpo.prioridade_nivel === "string") {
        payloadLimpo.prioridade_nivel = normalizarPrioridadeNivelNumerico(payloadLimpo.prioridade_nivel, payloadLimpo.tipo_prioridade);
      }
      // FINALIZAÇÃO CONFIRMADA: relê a ordem no servidor e grava de novo se preciso,
      // para a OP nunca voltar para a fila depois de um refresh do tablet.
      const res = String(payloadLimpo.status || "").toLowerCase() === "finalizado"
        ? await gravarComConfirmacao("OrdemMaquinaCD", id, payloadLimpo)
        : await base44.entities.OrdemMaquinaCD.update(id, payloadLimpo);

      // Baixa automática idempotente no servidor (ChapaCD, Bobina direta, Slitter + desbloqueio dobra)
      if (String(payloadLimpo.status || "").toLowerCase() === "finalizado" && !finalizacaoJaProcessada(anterior, payloadLimpo)) {
        base44.functions
          .invoke("descontarEstoqueMaquinaCD", { ordem_id: id })
          .then((funcRes) => {
            const d = funcRes?.data;
            queryClient.invalidateQueries({ queryKey: ["bobinas"] });
            queryClient.invalidateQueries({ queryKey: ["bobinas-cd-ativas"] });
            queryClient.invalidateQueries({ queryKey: ["slitters"] });
            queryClient.invalidateQueries({ queryKey: ["chapas-cd"] });
            queryClient.invalidateQueries({ queryKey: ["pre-baixa-bobinas-v2"] });
            if (d?.sem_bobina) {
              toast.warning(d.aviso || "OP finalizada sem bobina/slitter vinculada — estoque não foi descontado.");
            } else if (d?.kg_total_baixado > 0) {
              const resumo = (d.descontos || [])
                .filter((x) => x.kg_descontado > 0)
                .map((x) => `${x.codigo || x.tipo}: -${Number(x.kg_descontado).toLocaleString("pt-BR")} kg`)
                .join(" · ");
              toast.success(`Estoque descontado: ${resumo || `-${d.kg_total_baixado} kg`}`);
            }
          })
          .catch((eFunc) => {
            console.warn("[MaquinaCDPanel] Aviso na baixa de estoque C&D:", eFunc);
          });
      }
      return res;
    },
    onMutate: async ({ id, data }) => {
      // 0ms resposta instantânea na memória para a UI
      await queryClient.cancelQueries({ queryKey: ["ordens-maquina-cd"] });
      const prev = queryClient.getQueryData(["ordens-maquina-cd", filialAtiva]);
      queryClient.setQueriesData({ queryKey: ["ordens-maquina-cd"] }, (antigos) => {
        if (!Array.isArray(antigos)) return antigos;
        return antigos.map(o => o.id === id ? { ...o, ...data } : o);
      });
      return { prev };
    },
    onError: async (error, variables, context) => {
      if (error?.message === "OFFLINE_TRIGGERED" || (typeof navigator !== "undefined" && !navigator.onLine)) {
        try {
          await enfileirarAcaoOffline({
            tipo: "ORDEM_CD_UPDATE",
            entidade: "OrdemMaquinaCD",
            registroId: variables.id,
            dados: variables.data,
            descricao: `OP CD #${variables.data?.numero_pedido || variables.id} -> ${variables.data?.status || 'atualizado'}`
          });

          toast.info("Modo Offline: Ordem salva no tablet!", {
            description: "Será enviada à nuvem automaticamente assim que o Wi-Fi voltar.",
            duration: 4000
          });
        } catch (errLocal) {
          console.error("Falha ao salvar offline em CD:", errLocal);
          toast.error("Erro ao registrar ordem.");
        }
      } else {
        if (context?.prev) {
          queryClient.setQueryData(["ordens-maquina-cd", filialAtiva], context.prev);
        }
        toast.error("Erro ao atualizar ordem: " + (error?.message || ""));
      }
    },
    onSuccess: (res) => {
      if (res?.id) {
        queryClient.setQueriesData({ queryKey: ["ordens-maquina-cd"] }, (antigos) => {
          if (!Array.isArray(antigos)) return antigos;
          return antigos.map(o => o.id === res.id ? { ...o, ...res } : o);
        });
      }
    },
  });
  const createMaq = useMutation({
    mutationFn: (data) => base44.entities.OrdemMaquinaCD.create(data),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["ordens-maquina-cd"] }); },
    onError: (err) => { toast.error("Erro ao criar ordem: " + (err?.message || "Falha na operação")); },
  });
  const deleteMaq = useMutation({
    mutationFn: async (id) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        throw new Error("OFFLINE_TRIGGERED");
      }
      return await base44.entities.OrdemMaquinaCD.delete(id);
    },
    onError: async (error, id) => {
      try {
        await enfileirarAcaoOffline({
          tipo: "GENERIC_DELETE",
          entidade: "OrdemMaquinaCD",
          registroId: id,
          descricao: `Exclusão definitiva OP CD #${id}`
        });
        queryClient.setQueryData(["ordens-maquina-cd", filialAtiva], (antigos) => {
          if (!antigos || !Array.isArray(antigos)) return antigos;
          return antigos.filter(o => o.id !== id);
        });
        toast.info("Modo Offline: Exclusão salva localmente!", {
          description: "Será removida da nuvem assim que a internet voltar."
        });
      } catch (errLocal) {
        console.error("Erro ao excluir offline:", errLocal);
        toast.error("Erro ao excluir ordem.");
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ordens-maquina-cd"] });
      toast.success("Ordem excluída definitivamente com sucesso!");
    },
  });

  // Prioridade logística do PCP: RETIRA_AGORA, ROTA ou PRIORIDADE com data
  const handleSetPrioridade = (o, nivel, dataProgramada = null) => {
    const ehRetiraAgora = nivel === "RETIRA_AGORA";
    const ehRota = nivel === "ROTA";
    const ehPrioridade = nivel === "PRIORIDADE" || nivel === 1 || nivel === 2;
    const nivelSalvarStr = ehRetiraAgora ? "RETIRA_AGORA" : ehRota ? "ROTA" : ehPrioridade ? "PRIORIDADE" : "NORMAL";
    const nivelSalvarNum = ehRetiraAgora ? 1 : (ehRota || ehPrioridade) ? 2 : null;
    const ativa = Boolean(ehRetiraAgora || ehRota || ehPrioridade);
    const hojeIso = format(new Date(), "yyyy-MM-dd");
    const dataDefinida = (ehRota || ehPrioridade) ? (dataProgramada || o.data_programada_pcp || o.data || hojeIso) : null;

    updateMaq.mutate({
      id: o.id,
      data: {
        prioridade: ativa,
        prioridade_nivel: nivelSalvarNum,
        tipo_prioridade: nivelSalvarStr,
        prioridade_logistica: nivelSalvarStr,
        prioridade_selecionada: true,
        prioridade_logistica_definida: true,
        cliente_retira_agora: ehRetiraAgora,
        cliente_retira: ehRetiraAgora,
        retira_agora: ehRetiraAgora,
        is_rota: ehRota,
        rota: ehRota,
        data_programada_pcp: dataDefinida,
        ...(dataDefinida ? { data: dataDefinida } : {}),
        ...(ehRota ? { rota_ts: new Date().toISOString() } : {})
      }
    });
  };

  const handleTogglePrioridade = (o) => {
    if (!o.prioridade) {
      handleSetPrioridade(o, "RETIRA_AGORA", null);
    } else {
      handleSetPrioridade(o, null, null);
    }
  };

  const handleSave = async (data) => {
    try {
      // 🛡️ Suporte a criação em lote para Múltiplas Medidas
      if (Array.isArray(data)) {
        for (const op of data) {
          const saved = await createMaq.mutateAsync(op);
          if (op.ordem_dobra_maquina && op.chapa_cd_id) {
            try {
              await base44.entities.OrdemMaquinaCD.create({
                ...op,
                maquina: op.ordem_dobra_maquina,
                ordem_corte_id: saved.id
              });
            } catch {}
          }
        }
        toast.success(`Sucesso! ${data.length} ordens foram criadas para as medidas.`);
        setDialog(false);
        return;
      }

      if (editItem && !editItem._presets && editItem.id) {
        await updateMaq.mutateAsync({ id: editItem.id, data });
        toast.success("Ordem atualizada!");
        setDialog(false);
      } else {
        const saved = await createMaq.mutateAsync(data);
        toast.success(data.material_em_falta ? "OP criada e enviada para 'OP sem Material'!" : "Ordem criada!");
        // Se for CORTE 3M ou CORTE 6M e gerou dobra, criar ordem de dobra vinculada
        if (data.ordem_dobra_maquina && data.chapa_cd_id) {
          try {
            await base44.entities.OrdemMaquinaCD.create({
              data: data.data,
              maquina: data.ordem_dobra_maquina,
              unidade: data.unidade,
              tipo_peca: data.tipo_peca,
              dimensoes_livres: data.dimensoes_livres,
              quantidade: data.quantidade,
              peso_kg: data.peso_kg,
              numero_pedido: data.numero_pedido,
              cliente: data.cliente,
              vendedor: data.vendedor,
              chapa_cd_id: data.chapa_cd_id,
              chapa_descricao: data.chapa_descricao,
              chapa_origem: "chaparia",
              desenvolvimento_id: data.desenvolvimento_id || undefined,
              desenvolvimento_descricao: data.desenvolvimento_descricao,
              ordem_corte_id: saved.id,
              status: "aguardando_corte",
              foto_pedido_url: data.foto_pedido_url || null,
              foto_material_url: data.foto_material_url || null,
              observacoes: `Gerado automaticamente do ${data.maquina}`,
            });
            queryClient.invalidateQueries({ queryKey: ["ordens-maquina-cd"] });
            toast.success("Ordem de dobra vinculada criada!");
          } catch (eDobra) {
            console.error("Erro ao criar dobra vinculada:", eDobra);
          }
        }
        setDialog(false);
      }
    } catch (err) {
      console.error("Erro ao salvar ordem:", err);
      toast.error("Erro ao salvar ordem: " + (err?.message || "Verifique os dados informados"));
    }
  };

  const openNew = (date = null) => {
    setEditItem(date ? { _presets: { data: date } } : null);
    setDialog(true);
  };
  const openEdit = (item) => { setEditItem(item); setDialog(true); };

  const totalSemana = ordensSemana.length;
  const finalizadasSemana = ordensSemana.filter(o => o.status === "finalizado").reduce((s, o) => s + (o.quantidade || 0), 0);

  // OP rodando em produção agora nesta máquina
  const opRodandoCD = useMemo(() => {
    return ordensSemana.find(o => o.data === selectedDay && o.status === "em_producao") || ordensSemana.find(o => o.status === "em_producao");
  }, [ordensSemana, selectedDay]);

  // Espessuras disponíveis (extraídas das ordens da semana)
  const espessurasDisponiveis = useMemo(() => {
    const set = new Set();
    ordensSemana.forEach(o => {
      const esp = o.desenvolvimento_descricao?.match(/([\d,]+)\s*mm/);
      if (esp) set.add(esp[1]);
    });
    return Array.from(set).sort((a, b) => parseFloat(a.replace(",", ".")) - parseFloat(b.replace(",", ".")));
  }, [ordensSemana]);

  // Chapas em produção (extraídas das ordens da semana — chapa_descricao)
  const chapasDisponiveis = useMemo(() => {
    const set = new Set();
    ordensSemana.forEach(o => { if (o.chapa_descricao) set.add(o.chapa_descricao); });
    return Array.from(set).sort();
  }, [ordensSemana]);

  const baseOrdensCD = viewMode === "semana" ? ordensSemana : ordensDia;
  const dadosFiltrosCD = useMemo(() => {
    return calcularFiltrosTipoECor(baseOrdensCD);
  }, [baseOrdensCD]);

  const handleSelecionarTipoCD = (tKey) => {
    if (tKey === filtroTipo) {
      setFiltroTipo("todos");
      return;
    }
    setFiltroTipo(tKey);
    if (tKey === "natural" || tKey.startsWith("natural_")) {
      setFiltroCor("todas");
    }
  };

  const handleSelecionarCorCD = (cKey) => {
    if (cKey === filtroCor) {
      setFiltroCor("todas");
      return;
    }
    setFiltroCor(cKey);
    if (filtroTipo === "natural" || filtroTipo.startsWith("natural_")) {
      setFiltroTipo("pre_pintada");
    }
  };

  const handleLimparFiltrosCD = () => {
    setFiltroTipo("todos");
    setFiltroCor("todas");
  };

  const ordensDiaFiltradas = useMemo(() => {
    let r = ordensDia;
    if (filtroEspessura !== "todas") r = r.filter(o => {
      const esp = o.desenvolvimento_descricao?.match(/([\d,]+)\s*mm/);
      return esp && esp[1] === filtroEspessura;
    });
    if (filtroChapa !== "todas") r = r.filter(o => o.chapa_descricao === filtroChapa);
    if (filtroTipo !== "todos" || filtroCor !== "todas") {
      r = r.filter(o => pedidoAtendeFiltroTipoECor(o, filtroTipo, filtroCor));
    }
    return r;
  }, [ordensDia, filtroEspessura, filtroChapa, filtroTipo, filtroCor]);

  // Separação estrita: Ativas (a produzir) vs Finalizadas (minimizadas por padrão como nas Telhas)
  const ordensDiaAtivas = useMemo(() => {
    let list = ordensDiaFiltradas.filter(o => o.status !== "finalizado");
    if (pedidoAlvoFoco && !list.some(o => o.id === pedidoAlvoFoco.id)) {
      list.unshift({ ...pedidoAlvoFoco, _focoForcado: true });
    }
    return list;
  }, [ordensDiaFiltradas, pedidoAlvoFoco]);

  const ordensDiaFinalizadas = useMemo(() => {
    return ordensDiaFiltradas.filter(o => o.status === "finalizado");
  }, [ordensDiaFiltradas]);

  const ordensSemanaFiltradas = useMemo(() => {
    let r = ordensSemana;
    if (filtroEspessura !== "todas") r = r.filter(o => {
      const esp = o.desenvolvimento_descricao?.match(/([\d,]+)\s*mm/);
      return esp && esp[1] === filtroEspessura;
    });
    if (filtroChapa !== "todas") r = r.filter(o => o.chapa_descricao === filtroChapa);
    if (filtroTipo !== "todos" || filtroCor !== "todas") {
      r = r.filter(o => pedidoAtendeFiltroTipoECor(o, filtroTipo, filtroCor));
    }
    return r;
  }, [ordensSemana, filtroEspessura, filtroChapa, filtroTipo, filtroCor]);

  // Operador sem máquina configurada
  if (user && isOperadorRestrito && maquinasDoUsuario.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center mb-4">
          <span className="text-3xl">🔧</span>
        </div>
        <h2 className="text-xl font-bold mb-2">Máquina não configurada</h2>
        <p className="text-muted-foreground max-w-sm">Peça ao administrador para configurar a máquina associada ao seu usuário.</p>
      </div>
    );
  }

  // Operador tentando acessar máquina que não é a dele
  if (user && isOperadorRestrito && !maquinasDoUsuario.includes(maquinaId)) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center mb-4">
          <span className="text-3xl">🚫</span>
        </div>
        <h2 className="text-xl font-bold mb-2">Acesso restrito</h2>
        <p className="text-muted-foreground max-w-sm">Você só pode acessar as ordens das suas máquinas: <strong>{maquinasDoUsuario.join(", ")}</strong>.</p>
      </div>
    );
  }

  // Renderizador unificado do card de ordem de máquina
  const renderOrdemItem = (o) => {
    const numLimpoO = String(o.numero_pedido || "").replace(/\D/g, "");
    const numLimpoFoco = focarPedido ? String(focarPedido).replace(/\D/g, "") : "";
    const isFocado = Boolean(
      o._focoForcado ||
      (focarId && String(o.id) === String(focarId)) ||
      (numLimpoFoco && numLimpoO && (numLimpoO === numLimpoFoco || numLimpoO.endsWith(numLimpoFoco) || numLimpoFoco.endsWith(numLimpoO)))
    );

    return (
      <div
        key={o.id}
        id={`ordem-cd-${o.id}`}
        data-ordem-id={o.id}
        data-numero-pedido={numLimpoO}
        className={`transition-all duration-500 rounded-2xl ${
          isFocado
            ? "ring-4 ring-orange-500 shadow-2xl p-2.5 bg-orange-50/30 dark:bg-orange-950/30 border-2 border-orange-400 dark:border-orange-500 my-4"
            : ""
        }`}
      >
        {/* Badge de Destaque da Categoria do Dia (Retira, Atrasado, Hoje, D+1, Sem Data) */}
        <div className="flex items-center justify-between gap-2 mb-2 px-0.5">
          <CategoriaDiaBadge pedido={o} selectedDay={selectedDay} />
          {o.data && o.data !== selectedDay && (
            <span className="text-[11px] font-semibold text-muted-foreground bg-muted/60 px-2 py-0.5 rounded border">
              Data PCP: {o.data.split("-").reverse().join("/")}
            </span>
          )}
        </div>

        {isFocado && (
          <div className="bg-gradient-to-r from-orange-600 via-amber-600 to-orange-700 text-white px-4 py-2.5 rounded-xl flex items-center justify-between font-bold text-xs sm:text-sm shadow-md mb-2.5 animate-pulse">
            <span className="flex items-center gap-2">
              <Target className="w-4 h-4 text-yellow-300 shrink-0" />
              <span>📍 VOCÊ CHEGOU NA FRENTE DESTE PEDIDO!</span>
            </span>
            <Badge className="bg-white text-orange-900 font-extrabold text-[11px] shadow-sm">
              #{o.numero_pedido || o.id}
            </Badge>
          </div>
        )}
        <OrdemMaquinaRow
          ordem={o}
          onUpdate={(id, data, opts) => updateMaq.mutate({ id, data, ...(opts || {}) })}
          onDelete={(id) => deleteMaq.mutate(id)}
          isGestor={isGestor}
          ordens={todasOrdensDaMaquina}
          pedidoSeq={pedidoSeqMap[o.id]}
          user={user}
          pedidosOdooMap={pedidosOdooMap}
        />
      {isGestor && (
        <div className="flex justify-end mt-1 gap-1">
          {o.status !== "finalizado" && o.status !== "cancelado" && (
            <SeletorPrioridadeDropdown
              pedido={o}
              onSelectPrioridade={(nivel, data) => handleSetPrioridade(o, nivel, data)}
            />
          )}
          {o.status === "pendente" && (
            <Button size="sm" variant="ghost" className="text-xs text-muted-foreground h-6 px-2" onClick={() => openEdit(o)}>✏️ Editar</Button>
          )}
          {o.status === "finalizado" && (
            <Button size="sm" variant="ghost" className="text-xs text-red-600 h-6 px-2 hover:bg-red-50" onClick={() => { setOrdemRetrabalho(o); setDialogRetrabalho(true); }}>
              <AlertTriangle className="w-3 h-3 mr-1" /> Retrabalho
            </Button>
          )}
        </div>
      )}
    </div>
  );
};

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <Factory className="w-6 h-6" />
              {maquinaLabel}
            </h1>
            <StatusRedeBadge />
          </div>
          <p className="text-sm text-muted-foreground">Ordens de produção — Corte e Dobra</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {!isOperadorRestrito && (
            <>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs h-9 border-border bg-card shadow-xs hover:border-primary font-semibold"
                onClick={() => {
                  refetch();
                  queryClient.invalidateQueries({ queryKey: ["ordens-maquina-cd"] });
                  queryClient.invalidateQueries({ queryKey: ["ordens-desbobinadeira"] });
                  toast.success("Pedidos sincronizados!");
                }}
                disabled={isFetching}
                title="Atualizar pedidos agora"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-primary ${isFetching ? "animate-spin" : ""}`} />
                <span>{isFetching ? "Sincronizando..." : "Sincronizar Pedidos"}</span>
                <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block animate-pulse ml-0.5" title="Tempo real ativo" />
              </Button>

              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs h-9 border-border bg-card shadow-xs"
                onClick={() => {
                  setModalHistoricoTab("historico");
                  setModalHistoricoOpen(true);
                }}
              >
                <History className="w-4 h-4 text-purple-600" />
                Histórico da Máquina
              </Button>

              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs h-9 border-border bg-card shadow-xs"
                onClick={() => {
                  setModalHistoricoTab("relatorio");
                  setModalHistoricoOpen(true);
                }}
              >
                <FileText className="w-4 h-4 text-blue-600" />
                Relatório Diário
              </Button>
            </>
          )}

          {isGestor && (
            <Button onClick={() => openNew(selectedDay)} className="gap-2 h-9">
              <Plus className="w-4 h-4" /> Nova Ordem
            </Button>
          )}
        </div>
      </div>

      {/* Monitor de Ociosidade e Setup da Máquina */}
      <MonitorOciosidadeMaquina
        maquinaNome={maquinaLabel || maquinaId}
        setor="corte_dobra"
        isProduzindo={!!opRodandoCD}
        user={user}
      />

      {/* Cronômetro e Metas em Tempo Real da OP em Produção */}
      {opRodandoCD && (
        <TimerProducao
          ordem={opRodandoCD}
          maquinaNome={maquinaLabel}
          tipoSetor="corte_dobra"
        />
      )}

      {/* Navegação semana */}
      <div className="bg-card border border-border rounded-xl p-4">
        <div className="flex items-center justify-between mb-4">
          <Button variant="outline" size="icon" onClick={() => setCurrentWeek(w => subWeeks(w, 1))}>
            <ChevronLeft className="w-4 h-4" />
          </Button>
          <div className="text-center">
            <p className="font-bold text-base">
              {format(weekStart, "dd 'de' MMM", { locale: ptBR })} — {format(weekEnd, "dd 'de' MMM yyyy", { locale: ptBR })}
            </p>
            <Badge variant="outline" className="text-xs mt-1">
              {totalSemana} ordens · {finalizadasSemana} peças finalizadas
            </Badge>
          </div>
          <Button variant="outline" size="icon" onClick={() => setCurrentWeek(w => addWeeks(w, 1))}>
            <ChevronRight className="w-4 h-4" />
          </Button>
        </div>
        <div className="grid grid-cols-7 gap-1">
          {diasDaSemana.map(dia => {
            const diaStr = format(dia, "yyyy-MM-dd");
            const cnt = ordensSemana.filter(o => o.data === diaStr).length;
            const isSelected = selectedDay === diaStr;
            const isHoje = isToday(dia);
            return (
              <button key={diaStr} onClick={() => { setSelectedDay(diaStr); setViewMode("dia"); }}
                className={`rounded-lg p-2 text-center transition-all duration-200 cursor-pointer border ${isSelected ? "bg-primary text-primary-foreground border-primary" : isHoje ? "border-primary/40 bg-primary/5" : "border-border hover:bg-muted/50"}`}>
                <p className="text-xs font-semibold uppercase">{format(dia, "EEE", { locale: ptBR })}</p>
                <p className="text-lg font-bold">{format(dia, "dd")}</p>
                {cnt > 0 && (
                  <div className={`text-xs mt-0.5 ${isSelected ? "text-primary-foreground/80" : "text-muted-foreground"}`}>
                    {cnt}o
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Toggles + Busca */}
      <div className="flex items-center gap-2 flex-wrap">
        {/* Busca por pedido */}
        <div className="relative">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground pointer-events-none" />
          <input
            type="text"
            value={buscaPedido}
            onChange={(e) => { setBuscaPedido(e.target.value); if (e.target.value.trim()) setViewMode("dia"); }}
            placeholder="Buscar nº pedido ou cliente..."
            className="h-9 pl-8 pr-3 rounded-md border border-input bg-transparent text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring w-64"
          />
          {buscaPedido && (
            <button onClick={() => setBuscaPedido("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <Button variant={viewMode === "semana" ? "default" : "outline"} size="sm" onClick={() => setViewMode("semana")}>Visão Semana</Button>
        <Button variant={viewMode === "dia" ? "default" : "outline"} size="sm" onClick={() => setViewMode("dia")}>
          Dia — {format(new Date(selectedDay + "T12:00:00"), "dd/MM", { locale: ptBR })}
        </Button>
        <Button
          variant={viewMode === "sem_material" ? "default" : "outline"}
          size="sm"
          onClick={() => setViewMode("sem_material")}
          className={`gap-1.5 ${viewMode === "sem_material" ? "bg-amber-500 hover:bg-amber-600 border-0 text-white font-bold" : ordensSemMaterial.length > 0 ? "border-amber-400 text-amber-700 hover:bg-amber-50 dark:hover:bg-amber-950/40" : ""}`}
        >
          <PackageX className="w-3.5 h-3.5" />
          OP sem Material
          {ordensSemMaterial.length > 0 && (
            <span className="ml-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-600 text-white leading-none">
              {ordensSemMaterial.length}
            </span>
          )}
        </Button>
        <Button
          variant={viewMode === "canceladas" ? "default" : "outline"}
          size="sm"
          onClick={() => setViewMode("canceladas")}
          className={`gap-1.5 ${viewMode === "canceladas" ? "bg-red-600 hover:bg-red-700 border-0 text-white font-bold" : ordensCanceladasDaMaquina.length > 0 ? "border-red-300 text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40" : "text-muted-foreground"}`}
        >
          <Ban className="w-3.5 h-3.5" />
          Canceladas
          {ordensCanceladasDaMaquina.length > 0 && (
            <span className="ml-1 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-red-600 text-white leading-none">
              {ordensCanceladasDaMaquina.length}
            </span>
          )}
        </Button>
        <Button variant="outline" size="sm" onClick={() => { setSelectedDay(format(new Date(), "yyyy-MM-dd")); setCurrentWeek(new Date()); setViewMode("dia"); }} className="gap-1">
          <Calendar className="w-3 h-3" /> Hoje
        </Button>
      </div>

      {/* Filtros por espessura e chapa */}
      <div className="flex items-center gap-4 flex-wrap">
        {espessurasDisponiveis.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">Espessura:</span>
            <button
              onClick={() => setFiltroEspessura("todas")}
              className={`px-3 py-1 rounded-full text-xs font-semibold border transition-all ${filtroEspessura === "todas" ? "bg-primary text-primary-foreground border-primary" : "bg-card text-muted-foreground border-border hover:bg-muted/50"}`}
            >
              Todas
            </button>
            {espessurasDisponiveis.map(esp => (
              <button
                key={esp}
                onClick={() => setFiltroEspessura(filtroEspessura === esp ? "todas" : esp)}
                className={`px-3 py-1 rounded-full text-xs font-semibold border transition-all flex items-center gap-1 ${filtroEspessura === esp ? "bg-blue-500 text-white border-blue-500" : "bg-card text-muted-foreground border-border hover:bg-muted/50"}`}
              >
                <Layers className="w-3 h-3" /> {esp}mm
              </button>
            ))}
          </div>
        )}
        <FiltroChapa chapas={chapasDisponiveis} value={filtroChapa} onChange={setFiltroChapa} />
      </div>

      {/* Filtros Estruturados: Tipo e Cor de Bobina */}
      <FiltroTipoECorBobina
        dadosFiltros={dadosFiltrosCD}
        filtroTipo={filtroTipo}
        filtroCor={filtroCor}
        onSelecionarTipo={handleSelecionarTipoCD}
        onSelecionarCor={handleSelecionarCorCD}
        onLimparFiltros={handleLimparFiltrosCD}
        totalBase={baseOrdensCD.length}
      />

      {/* IA Capacidade Diária (Regra 5) */}
      <CapacidadeDiariaIA ordens={ordensDaMaquina} dataISO={selectedDay} />

      {/* Banner de Alerta Urgente: Cancelamento / Exclusão pelo PCP */}
      <AlertaCancelamentoPcpBanner ordens={todasOrdensDaMaquina} maquinaNome={maquinaLabel} />

      {isLoading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-muted border-t-primary rounded-full animate-spin" />
        </div>
      ) : viewMode === "sem_material" ? (
        <OPSemMaterialTab maquinaFiltro={maquinaId} />
      ) : viewMode === "semana" ? (
        /* VISÃO SEMANA */
        <div className="space-y-3">
          {diasDaSemana.map(dia => {
            const diaStr = format(dia, "yyyy-MM-dd");
            const ordensDoDia = ordensSemanaFiltradas.filter(o => o.data === diaStr);
            const finalizadas = ordensDoDia.filter(o => o.status === "finalizado").reduce((s, o) => s + (o.quantidade || 0), 0);
            return (
              <div key={diaStr} className="bg-card border border-border rounded-xl overflow-hidden">
                <div className="px-4 py-3 flex items-center justify-between border-b border-border">
                  <div className="flex items-center gap-3">
                    <span className="font-bold capitalize text-sm">
                      {format(dia, "EEEE, dd/MM", { locale: ptBR })}
                    </span>
                    {isToday(dia) && <Badge className="text-xs bg-primary text-primary-foreground">Hoje</Badge>}
                    <span className="text-xs text-muted-foreground">{ordensDoDia.length} ordem(ns)</span>
                    {finalizadas > 0 && <span className="text-xs font-bold text-green-600">{finalizadas} pç ✓</span>}
                  </div>
                  <div className="flex gap-2">
                    <Button variant="ghost" size="sm" className="h-7 text-xs"
                      onClick={() => { setSelectedDay(diaStr); setViewMode("dia"); }}>Ver dia</Button>
                    {isGestor && (
                      <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs" onClick={() => openNew(diaStr)}>
                        <Plus className="w-3 h-3" /> Adicionar
                      </Button>
                    )}
                  </div>
                </div>
                {ordensDoDia.length === 0 ? (
                  <div className="px-4 py-4 text-xs text-muted-foreground text-center">Sem ordens</div>
                ) : (
                  <div className="p-4 space-y-3">
                    {(() => {
                      const ativas = ordensDoDia.filter(o => o.status !== "finalizado").sort((a, b) => {
                        const p = (b.prioridade ? 1 : 0) - (a.prioridade ? 1 : 0);
                        if (p !== 0) return p;
                        const ord = { em_producao: 0, pausado: 1, aguardando_corte: 2, pendente: 3, cancelado: 5 };
                        return (ord[a.status] ?? 3) - (ord[b.status] ?? 3);
                      });
                      const concluidas = ordensDoDia.filter(o => o.status === "finalizado");

                      return (
                        <>
                          {ativas.length === 0 && concluidas.length > 0 ? (
                            <div className="p-3 text-center rounded-lg bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/40 text-xs text-emerald-700 dark:text-emerald-300 font-semibold flex items-center justify-center gap-2">
                              <CheckCircle className="w-4 h-4 text-emerald-600" />
                              Todas as {concluidas.length} ordens deste dia já foram finalizadas!
                            </div>
                          ) : (
                            ativas.map(renderOrdemItem)
                          )}

                          {concluidas.length > 0 && (
                            <div className="pt-2 border-t border-border">
                              <details className="group">
                                <summary className="flex items-center justify-between p-2.5 bg-slate-100/90 dark:bg-slate-850 hover:bg-slate-200/80 dark:hover:bg-slate-800 rounded-lg cursor-pointer select-none transition-all border border-slate-200/80 dark:border-slate-700/80 list-none">
                                  <div className="flex items-center gap-2">
                                    <CheckCircle className="w-3.5 h-3.5 text-emerald-600" />
                                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                                      Ordens Finalizadas ({concluidas.length})
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-500">
                                    <span className="group-open:hidden">Expandir</span>
                                    <span className="hidden group-open:inline">Minimizar</span>
                                    <ChevronDown className="w-3.5 h-3.5 transition-transform duration-200 group-open:rotate-180" />
                                  </div>
                                </summary>
                                <div className="space-y-3 pt-3 opacity-90">
                                  {concluidas.map(renderOrdemItem)}
                                </div>
                              </details>
                            </div>
                          )}
                        </>
                      );
                    })()}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : viewMode === "canceladas" ? (
        /* VISÃO CANCELADAS */
        <div className="bg-card border border-red-200 dark:border-red-900 rounded-xl overflow-hidden shadow-sm">
          <div className="px-4 py-3 bg-red-50/60 dark:bg-red-950/20 flex items-center justify-between border-b border-red-200 dark:border-red-900">
            <div className="flex items-center gap-2">
              <Ban className="w-4 h-4 text-red-600" />
              <span className="font-bold text-sm text-red-700 dark:text-red-300">
                Ordens Canceladas ({ordensCanceladasDaMaquina.length})
              </span>
              <span className="text-xs text-muted-foreground hidden sm:inline">
                — As ordens canceladas podem ser excluídas permanentemente ou reativadas
              </span>
            </div>
          </div>

          {ordensCanceladasDaMaquina.length === 0 ? (
            <div className="px-4 py-12 flex flex-col items-center gap-2 text-center">
              <Ban className="w-10 h-10 text-muted-foreground/30" />
              <p className="text-sm font-medium text-muted-foreground">Nenhuma ordem cancelada nesta máquina.</p>
              <p className="text-xs text-muted-foreground">Para excluir uma ordem, primeiro clique em Cancelar nela.</p>
            </div>
          ) : (
            <div className="p-4 space-y-3">
              {ordensCanceladasDaMaquina.map(o => (
                <div key={o.id} className="opacity-95">
                  <OrdemMaquinaRow
                    ordem={o}
                    onUpdate={(id, data, opts) => updateMaq.mutate({ id, data, ...(opts || {}) })}
                    onDelete={(id) => deleteMaq.mutate(id)}
                    isGestor={isGestor}
                    ordens={todasOrdensDaMaquina}
                    pedidoSeq={pedidoSeqMap[o.id]}
                    user={user}
                    pedidosOdooMap={pedidosOdooMap}
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* VISÃO DIA */
        <div className="bg-card border border-border rounded-xl overflow-hidden">
          <div className="px-4 py-3 flex items-center justify-between border-b border-border">
            <div className="flex items-center gap-3">
              <span className="font-bold capitalize text-sm">
                {format(new Date(selectedDay + "T12:00:00"), "EEEE, dd 'de' MMMM", { locale: ptBR })}
              </span>
              <Badge variant="outline" className="text-xs font-bold">
                {ordensDiaAtivas.length} ativa(s) {ordensDiaFinalizadas.length > 0 ? `· ${ordensDiaFinalizadas.length} finalizada(s) ✓` : ""}
              </Badge>
            </div>
            {isGestor && (
              <Button variant="ghost" size="sm" onClick={() => openNew(selectedDay)} className="h-7 gap-1 text-xs">
                <Plus className="w-3 h-3" /> Adicionar
              </Button>
            )}
          </div>
          {ordensDiaFiltradas.length === 0 && ordensDiaCanceladas.length === 0 ? (
            <div className="px-4 py-12 flex flex-col items-center gap-3">
              <Factory className="w-10 h-10 text-muted-foreground/20" />
              <p className="text-sm text-muted-foreground">Nenhuma ordem para este dia</p>
              {isGestor && (
                <Button size="sm" onClick={() => openNew(selectedDay)} className="gap-1 mt-1">
                  <Plus className="w-3 h-3" /> Nova Ordem
                </Button>
              )}
            </div>
          ) : (
            <div className="p-4 space-y-3">
              {/* 1. Aviso de todas concluídas se não há ativas */}
              {ordensDiaAtivas.length === 0 && (
                <div className="p-4 text-center rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-800/40 text-xs text-emerald-700 dark:text-emerald-300 font-semibold flex items-center justify-center gap-2">
                  <CheckCircle className="w-4 h-4 text-emerald-600" />
                  <span>Não há ordens pendentes nesta máquina para o dia selecionado.</span>
                </div>
              )}

              {/* 2. Ordens Ativas (a produzir) */}
              {ordensDiaAtivas.map(renderOrdemItem)}

              {/* Seção das Ordens Canceladas no Dia Selecionado */}
              {ordensDiaCanceladas.length > 0 && (
                <div className="mt-8 pt-4 border-t-2 border-dashed border-red-200 dark:border-red-950">
                  <div className="flex items-center gap-2 mb-3">
                    <Ban className="w-4 h-4 text-red-600" />
                    <span className="text-xs font-bold text-red-600 uppercase tracking-wider">
                      Canceladas do Dia ({ordensDiaCanceladas.length}) — Prontas para Excluir
                    </span>
                  </div>
                  <div className="space-y-3">
                    {ordensDiaCanceladas.map(o => (
                      <div key={o.id} className="opacity-90">
                        <OrdemMaquinaRow
                          ordem={o}
                          onUpdate={(id, data, opts) => updateMaq.mutate({ id, data, ...(opts || {}) })}
                          onDelete={(id) => deleteMaq.mutate(id)}
                          isGestor={isGestor}
                          ordens={todasOrdensDaMaquina}
                          pedidoSeq={pedidoSeqMap[o.id]}
                          user={user}
                          pedidosOdooMap={pedidosOdooMap}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      <FinalizarExpedienteButton
        maquina={maquinaId}
        setor="corte_dobra"
        pedidosAtivos={ordensDia.filter(o => o.status === "em_producao" || o.status === "pausado")}
        filialAtiva={filialAtiva}
        user={user}
        onPausarTodas={async () => {
          const ativas = ordensDia.filter(o => o.status === "em_producao");
          for (const o of ativas) {
            let prodSeg = o.tempo_producao_seg || 0;
            if (o.inicio_producao_ts) {
              prodSeg += Math.floor((Date.now() - new Date(o.inicio_producao_ts).getTime()) / 1000);
            }
            await base44.entities.OrdemMaquinaCD.update(o.id, {
              status: "pausado",
              tempo_producao_seg: prodSeg,
              inicio_producao_ts: null,
              inicio_pausa_ts: new Date().toISOString(),
              motivo_pausa: "expediente",
            });
          }
          queryClient.invalidateQueries({ queryKey: ["ordens-maquina-cd"] });
        }}
      />

      <OrdemMaquinaFormDialog
        open={dialog}
        onClose={() => { setDialog(false); setEditItem(null); }}
        onSave={handleSave}
        editItem={editItem && !editItem._presets ? editItem : null}
        defaultDate={editItem?._presets?.data || selectedDay}
        maquina={maquinaId}
      />

      <RetrabalhoDialog
        open={dialogRetrabalho}
        onClose={() => { setDialogRetrabalho(false); setOrdemRetrabalho(null); }}
        ordemOrigem={ordemRetrabalho}
        onCreate={() => queryClient.invalidateQueries({ queryKey: ["ordens-maquina-cd"] })}
      />

      <ChatFloatingButton canal_id={maquinaId} canal_label={maquinaLabel} currentUser={user} />

      <SenhaGestorDialog
        open={senhaGestorOpen}
        onOpenChange={setSenhaGestorOpen}
        titulo="Autorizar Prioridade Alta"
        descricao="Para marcar esta OP como Prioridade Alta / Urgente (P1 ou P2), digite o PIN de liberação do PCP/Gestor."
        onAutorizado={() => {
          if (prioridadePendente) {
            const id = prioridadePendente.ordem?.id || prioridadePendente.id;
            const nivel = prioridadePendente.nivel ?? 1;
            updateMaq.mutate({
              id,
              data: {
                prioridade: true,
                prioridade_nivel: nivel,
                cliente_retira_agora: false,
                cliente_retira: false,
                retira_agora: false,
                is_rota: false,
                rota: false
              }
            });
            setPrioridadePendente(null);
          }
        }}
      />

      {/* Modal de Histórico e Relatórios Diários da Máquina */}
      <HistoricoERelatorioMaquinaModal
        open={modalHistoricoOpen}
        onClose={() => setModalHistoricoOpen(false)}
        maquinaNome={maquinaLabel || maquinaId}
        setor="corte_dobra"
        initialTab={modalHistoricoTab}
      />
    </div>
  );
}