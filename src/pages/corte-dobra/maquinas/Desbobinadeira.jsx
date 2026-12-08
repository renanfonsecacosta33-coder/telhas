import React, { useState, useEffect, useMemo, useRef } from "react";
import { base44 } from "@/api/base44Client";
import { avancarProximaEtapaRoteiroCD } from "@/lib/roteamentoCorteDobraHelper";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Plus, ChevronLeft, ChevronRight, ChevronDown, ChevronUp, CheckCircle2, Calendar, Factory, Layers, AlertTriangle, Search, X, Ban, History, FileText, GitBranch, RefreshCw } from "lucide-react";
import { format, startOfWeek, endOfWeek, addWeeks, subWeeks, eachDayOfInterval, isToday } from "date-fns";
import { ptBR } from "date-fns/locale";
import { toast } from "sonner";
import OrdemFormDialogCD from "@/components/corte-dobra/OrdemFormDialogCD";
import OrdemDesbobinadiraRow from "@/components/corte-dobra/OrdemDesbobinadiraRow";
import RetrabalhoDialog from "@/components/corte-dobra/RetrabalhoDialog";
import { useFilial } from "@/contexts/FilialContext";
import { playAlertSound } from "@/lib/sounds";
import FiltroChapa from "@/components/corte-dobra/FiltroChapa";
import FiltroTipoECorBobina from "@/components/producao/FiltroTipoECorBobina";
import { calcularFiltrosTipoECor, pedidoAtendeFiltroTipoECor } from "@/lib/bobinaStatusHelper";
import ChatFloatingButton from "@/components/chat/ChatFloatingButton";
import MonitorOciosidadeMaquina from "@/components/maquinas/MonitorOciosidadeMaquina";
import TimerProducao from "@/components/producao/TimerProducao";
import {
  SeletorPrioridadeDropdown,
  normalizarPrioridadeNivelNumerico,
  pertenceAFilaDaMaquinaNoDia,
  compararFilaMaquinaAJL,
  CategoriaDiaBadge
} from "@/lib/prioridadeHelper";
import { isOperadorDestaMaquina } from "@/lib/somPermissaoHelper";
import CapacidadeDiariaIA from "@/components/pcp/CapacidadeDiariaIA";
import FinalizarExpedienteButton from "@/components/expediente/FinalizarExpedienteButton";
import HistoricoERelatorioMaquinaModal from "@/components/maquinas/HistoricoERelatorioMaquinaModal";
import GuiaOperacionalModal from "@/components/pops/GuiaOperacionalModal";
import AlertaCancelamentoPcpBanner from "@/components/maquinas/AlertaCancelamentoPcpBanner";
import StatusRedeBadge from "@/components/common/StatusRedeBadge";
import { normalizarNumeroPedido } from "@/lib/normalizacaoPedidoHelper";
import { validarTransicaoStatus, finalizacaoJaProcessada } from "@/lib/travaStatusDefinitivo";
import { gravarComConfirmacao } from "@/lib/gravarComConfirmacao";

export function getMaquinaOrdemDesb(ordem) {
  if (!ordem) return "DESBOBINADEIRA 01";
  const m = String(ordem.maquina || ordem.maquina_inicial || "").toUpperCase();
  if (m.includes("02") || m.includes("2")) return "DESBOBINADEIRA 02";
  return "DESBOBINADEIRA 01";
}

export default function Desbobinadeira({ maquinaPadrao = "DESBOBINADEIRA 01" }) {
  const { filialAtiva } = useFilial();
  const [user, setUser] = useState(null);
  const [maquinaAtiva, setMaquinaAtiva] = useState(maquinaPadrao || "DESBOBINADEIRA 01");
  const [currentWeek, setCurrentWeek] = useState(new Date());
  const [selectedDay, setSelectedDay] = useState(format(new Date(), "yyyy-MM-dd"));
  const [viewMode, setViewMode] = useState("dia");
  const [dialog, setDialog] = useState(false);
  const [editItem, setEditItem] = useState(null);
  const [filtroEspessura, setFiltroEspessura] = useState("todas");
  const [filtroChapa, setFiltroChapa] = useState("todas");
  const [filtroTipo, setFiltroTipo] = useState("todos");
  const [filtroCor, setFiltroCor] = useState("todas");
  const [buscaPedido, setBuscaPedido] = useState("");
  const [dialogRetrabalho, setDialogRetrabalho] = useState(false);
  const [ordemRetrabalho, setOrdemRetrabalho] = useState(null);
  const [modalHistoricoOpen, setModalHistoricoOpen] = useState(false);
  const [modalHistoricoTab, setModalHistoricoTab] = useState("relatorio");
  const [guiaModalOpen, setGuiaModalOpen] = useState(false);
  const [finalizadosAbertos, setFinalizadosAbertos] = useState(false);

  const queryClient = useQueryClient();

  useEffect(() => {
    base44.auth.me().then(setUser).catch(() => {});
  }, []);

  const isGestor = user?.role === "admin" || user?.role === "super_admin" || user?.gerencia === true || user?.full_name?.toLowerCase().includes("hudson");
  const maquinaDoUsuario = user?.maquina;
  const isOperadorRestrito = user && !isGestor;

  useEffect(() => {
    if (maquinaPadrao) {
      setMaquinaAtiva(maquinaPadrao);
    }
  }, [maquinaPadrao]);

  // Se o usuário for operador restrito e tiver máquina definida, ajusta para a máquina dele
  useEffect(() => {
    if (user && isOperadorRestrito && !maquinaPadrao && maquinaDoUsuario) {
      const maqNorm = String(maquinaDoUsuario).toUpperCase();
      if (maqNorm.includes("02") || maqNorm.includes("2")) {
        setMaquinaAtiva("DESBOBINADEIRA 02");
      } else {
        setMaquinaAtiva("DESBOBINADEIRA 01");
      }
    }
  }, [user, isOperadorRestrito, maquinaDoUsuario, maquinaPadrao]);

  const weekStart = startOfWeek(currentWeek, { weekStartsOn: 1 });
  const weekEnd = endOfWeek(currentWeek, { weekStartsOn: 1 });
  const diasDaSemana = eachDayOfInterval({ start: weekStart, end: weekEnd });

  const { data: todasOrdens = [], isLoading, isFetching, refetch } = useQuery({
    queryKey: ["ordens-desbobinadeira", filialAtiva],
    queryFn: () => {
      const filter = (filialAtiva && filialAtiva !== "todas") ? { unidade: filialAtiva } : {};
      return base44.entities.OrdemDesbobinadeira.filter(filter, "-data", 300);
    },
    refetchInterval: 30000,
    staleTime: 15000,
    refetchOnWindowFocus: false,
  });

  // Inscrição em tempo real para novas ordens ou alterações na Desbobinadeira
  useEffect(() => {
    let unsubscribe = null;
    let timerRef = null;
    try {
      if (base44.entities?.OrdemDesbobinadeira?.subscribe) {
        unsubscribe = base44.entities.OrdemDesbobinadeira.subscribe(() => {
          if (timerRef) return;
          timerRef = setTimeout(() => { timerRef = null; refetch(); }, 10000);
        });
      }
    } catch (e) {
      console.warn("Realtime subscribe OrdemDesbobinadeira:", e);
    }
    return () => {
      if (timerRef) clearTimeout(timerRef);
      if (typeof unsubscribe === "function") unsubscribe();
    };
  }, [refetch]);

  // Filtra as ordens para a máquina ativa (Desbobinadeira 01 ou 02)
  const ordens = useMemo(() => {
    return todasOrdens.filter(o => getMaquinaOrdemDesb(o) === maquinaAtiva);
  }, [todasOrdens, maquinaAtiva]);

  const totalOps01 = useMemo(() => todasOrdens.filter(o => getMaquinaOrdemDesb(o) === "DESBOBINADEIRA 01" && o.status !== "cancelado").length, [todasOrdens]);
  const totalOps02 = useMemo(() => todasOrdens.filter(o => getMaquinaOrdemDesb(o) === "DESBOBINADEIRA 02" && o.status !== "cancelado").length, [todasOrdens]);

  // Som de alerta quando nova OP é criada (apenas para o operador da Desbobinadeira correspondente)
  const prevIdsRef = useRef(null);
  useEffect(() => {
    if (!ordens.length) return;
    const currentIds = new Set(ordens.map(o => o.id));
    if (prevIdsRef.current !== null) {
      const hasNew = [...currentIds].some(id => !prevIdsRef.current.has(id));
      if (hasNew && isOperadorDestaMaquina(user, maquinaAtiva)) {
        playAlertSound();
      }
    }
    prevIdsRef.current = currentIds;
  }, [ordens, user, maquinaAtiva]);

  // Busca também as OPs das máquinas CD (guilhotina, dobra, etc.) para
  // calcular a sequência do pedido cruzando todos os setores
  const { data: ordensMaquina = [] } = useQuery({
    queryKey: ["ordens-maquina-cd", filialAtiva],
    queryFn: () => {
      const filter = (filialAtiva && filialAtiva !== "todas") ? { unidade: filialAtiva } : {};
      return base44.entities.OrdemMaquinaCD.filter(filter, "-data", 300);
    },
    refetchInterval: 30000,
    staleTime: 15000,
    refetchOnWindowFocus: false,
  });

  // Todas as bobinas ativas (para cruzamento de espessura, código e custo da OP)
  const { data: todasBobinas = [] } = useQuery({
    queryKey: ["bobinas-cd-ativas", filialAtiva],
    queryFn: () => {
      const filter = { arquivada: false };
      if (filialAtiva && filialAtiva !== "todas") {
        filter.unidade = filialAtiva;
      }
      return base44.entities.Bobina.filter(filter, "-created_date", 300);
    },
    refetchInterval: 60000,
  });
  const bobinaCustoMap = useMemo(() => {
    const m = {};
    todasBobinas.forEach(b => { if (b.custo) m[b.id] = b.custo; });
    return m;
  }, [todasBobinas]);

  // Pedidos Odoo para resolução inteligente de itens e espessuras
  const { data: pedidosOdoo = [] } = useQuery({
    queryKey: ["pedidos-odoo-desbobinadeira", filialAtiva],
    queryFn: () => {
      const filter = {};
      if (filialAtiva && filialAtiva !== "todas") {
        filter.unidade = filialAtiva;
      }
      return base44.entities.PedidoOdoo.filter(filter, "-data_recebimento", 500);
    },
    refetchInterval: 60000,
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

  // Consulta de chapas geradas no estoque da Chaparia para validação cruzada
  const { data: chapasDoEstoque = [] } = useQuery({
    queryKey: ["chapas-cd", filialAtiva],
    queryFn: () => base44.entities.ChapaCD.filter({ unidade: filialAtiva }, "-created_date", 300),
    refetchInterval: 30000,
  });
  const chapaMapPorOrdem = useMemo(() => {
    const map = {};
    chapasDoEstoque.forEach(c => {
      if (c.ordem_id) map[c.ordem_id] = c;
    });
    return map;
  }, [chapasDoEstoque]);

  // Mapa de sequência de pedidos: para cada ordem com numero_pedido,
  // calcula "1/3", "2/3", etc. com base na ordem de criação — cruzando
  // Desbobinadeira + todas as máquinas CD (excluindo cancelados)
  const pedidoSeqMap = useMemo(() => {
    const map = {};
    const groups = {};
    const todas = [...ordens, ...ordensMaquina].filter(o => o.status !== "cancelado");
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
  }, [ordens, ordensMaquina]);

  const ordensSemana = useMemo(() => {
    const s = format(weekStart, "yyyy-MM-dd");
    const e = format(weekEnd, "yyyy-MM-dd");
    return ordens.filter(o => o.data >= s && o.data <= e && o.status !== "aguardando_material" && o.status !== "cancelado");
  }, [ordens, weekStart, weekEnd]);

  const ordensDia = useMemo(() => {
    if (buscaPedido.trim()) {
      const q = buscaPedido.toLowerCase().trim();
      return ordens.filter(o => o.status !== "aguardando_material" && o.status !== "cancelado" && (
        (o.numero_pedido || "").toLowerCase().includes(q) || 
        (o.numero_oc || "").toLowerCase().includes(q) || 
        (o.cliente || "").toLowerCase().includes(q) || 
        (o.bobina_descricao || "").toLowerCase().includes(q)
      ));
    }
    // Regra Unificada AJL:
    // - Pedidos do dia
    // - Atrasados / dias anteriores
    // - D+1 (Amanhã / antecipação)
    // - Cliente Retira (Balcão)
    // - Sem data definida na Central PCP
    // - Em produção ou pausados
    // - Finalizados hoje
    return ordens
      .filter(o => o.status !== "aguardando_material" && pertenceAFilaDaMaquinaNoDia(o, selectedDay, maquinaAtiva, (item) => item.status === "finalizado"))
      .sort((a, b) => compararFilaMaquinaAJL(a, b, selectedDay));
  }, [ordens, selectedDay, buscaPedido, maquinaAtiva]);

  const ordensCanceladasDesb = useMemo(
    () => ordens.filter(o => o.status === "cancelado"),
    [ordens]
  );

  const ordensDiaCanceladas = useMemo(() => {
    if (buscaPedido.trim()) {
      const q = buscaPedido.toLowerCase().trim();
      return ordensCanceladasDesb.filter(o =>
        (o.numero_pedido || "").toLowerCase().includes(q) ||
        (o.numero_oc || "").toLowerCase().includes(q) ||
        (o.cliente || "").toLowerCase().includes(q) ||
        (o.bobina_descricao || "").toLowerCase().includes(q)
      );
    }
    return ordensCanceladasDesb.filter(o => o.data === selectedDay);
  }, [ordensCanceladasDesb, selectedDay, buscaPedido]);

  const updateOrdem = useMutation({
    mutationFn: async ({ id, data }) => {
      const payloadLimpo = { ...data };
      const anterior = todasOrdens.find(o => o.id === id) || null;
      // 🔒 TRAVA DEFINITIVA: OP finalizada é terminal. Não volta para a máquina,
      // não muda de etapa e não é reprocessada por nenhuma ação da tela.
      validarTransicaoStatus(anterior, payloadLimpo);
      if (typeof payloadLimpo.prioridade_nivel === "string") {
        payloadLimpo.prioridade_nivel = normalizarPrioridadeNivelNumerico(payloadLimpo.prioridade_nivel, payloadLimpo.tipo_prioridade);
      }
      // FINALIZAÇÃO CONFIRMADA: relê a ordem no servidor e grava de novo se preciso,
      // para a OP nunca voltar para a fila depois de um refresh do tablet.
      const res = String(payloadLimpo.status || "").toLowerCase() === "finalizado"
        ? await gravarComConfirmacao("OrdemDesbobinadeira", id, payloadLimpo)
        : await base44.entities.OrdemDesbobinadeira.update(id, payloadLimpo);
      // Se a ordem foi finalizada AGORA, aciona a criação de ChapaCD e o desconto na Bobina
      // em segundo plano. Reedições de uma OP já finalizada não repetem a baixa.
      if (data?.status === "finalizado" && !finalizacaoJaProcessada(anterior, data)) {
        avancarProximaEtapaRoteiroCD(res, "OrdemDesbobinadeira").then((avanco) => {
          if (avanco?.avancou && avanco.proximaMaquina) {
            toast.success(`OP avançada automaticamente para ${avanco.proximaMaquina}!`);
          } else if (avanco?.concluido) {
            toast.success("🎉 Roteiro de Corte & Dobra concluído em 100%!");
          } else if (avanco?.jaExistia) {
            toast.info(`Esta OP já está na fila da ${avanco.proximaMaquina}.`);
          } else if (avanco?.semRoteiro) {
            toast.warning("OP finalizada. Roteiro não definido pelo PCP: avise o PCP para liberar a próxima etapa.");
          }
          queryClient.invalidateQueries({ queryKey: ["pedidos-odoo-pcp"] });
          queryClient.invalidateQueries({ queryKey: ["pedidos-producao-todos"] });
          queryClient.invalidateQueries({ queryKey: ["ordens-cd-todos"] });
          queryClient.invalidateQueries({ queryKey: ["ordens-maquina-cd"] });
          queryClient.invalidateQueries({ queryKey: ["ordens-maquina-cd-todas"] });
          queryClient.invalidateQueries({ queryKey: ["ordens-desbobinadeira"] });
          queryClient.invalidateQueries({ queryKey: ["ordens-desb-todas"] });
        }).catch(e => console.warn("[Desbobinadeira] Falha ao avançar roteiro:", e));

        base44.functions.invoke("descontarEstoqueDesbobinadeira", { ordem_id: id })
          .then((funcRes) => {
            const d = funcRes?.data;
            if (d?.chapa?.codigo) {
              toast.success(`🎉 Chapa ${d.chapa.codigo} gerada e enviada para o estoque da Chaparia!`);
            }
            if (d?.sem_bobina || d?.aviso) {
              toast.warning(d.aviso || "Ordem finalizada sem bobina vinculada — estoque não foi descontado.");
            } else if (d?.kg_total_baixado > 0) {
              const bobDesc = (d.descontos || []).find((x) => x.tipo === "bobina");
              toast.success(
                `Bobina ${bobDesc?.codigo || ""} descontada: -${Number(d.kg_total_baixado).toLocaleString("pt-BR")} kg`
              );
            }
            queryClient.invalidateQueries({ queryKey: ["chapas-cd"] });
            queryClient.invalidateQueries({ queryKey: ["chapas-cd-global-codigos"] });
            queryClient.invalidateQueries({ queryKey: ["bobinas-cd-ativas"] });
            queryClient.invalidateQueries({ queryKey: ["bobinas"] });
            queryClient.invalidateQueries({ queryKey: ["pre-baixa-bobinas-v2"] });
          })
          .catch((eFunc) => {
            console.error("Aviso ao processar baixa na desbobinadeira:", eFunc);
          });
      }
      return res;
    },
    onMutate: async ({ id, data }) => {
      await queryClient.cancelQueries({ queryKey: ["ordens-desbobinadeira"] });
      const previousOrdens = queryClient.getQueryData(["ordens-desbobinadeira", filialAtiva, maquinaAtiva]);

      // Atualização imediata em memória (0ms de latência)
      queryClient.setQueriesData({ queryKey: ["ordens-desbobinadeira"] }, (old) => {
        if (!Array.isArray(old)) return old;
        return old.map((item) => (item.id === id ? { ...item, ...data } : item));
      });

      return { previousOrdens };
    },
    onError: (err, variables, context) => {
      if (context?.previousOrdens) {
        queryClient.setQueryData(["ordens-desbobinadeira", filialAtiva, maquinaAtiva], context.previousOrdens);
      }
      toast.error("Erro ao atualizar ordem: " + (err?.message || "falha na comunicação"));
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: ["ordens-desbobinadeira"] });
      queryClient.invalidateQueries({ queryKey: ["chapas-cd"] });
      queryClient.invalidateQueries({ queryKey: ["bobinas-cd-ativas"] });
      queryClient.invalidateQueries({ queryKey: ["pedidos-odoo-pcp"] });
      queryClient.invalidateQueries({ queryKey: ["ordens-cd-todos"] });
    },
  });

  const handleGerarChapaManual = async (ordemId) => {
    try {
      const toastId = toast.loading("Gerando chapa no estoque da Chaparia...");
      const res = await base44.functions.invoke("descontarEstoqueDesbobinadeira", { ordem_id: ordemId });
      toast.dismiss(toastId);
      if (res?.data?.chapa?.codigo) {
        toast.success(`🎉 Chapa ${res.data.chapa.codigo} gerada com sucesso na Chaparia!`);
      } else {
        toast.success("Estoque de chaparia sincronizado!");
      }
      queryClient.invalidateQueries({ queryKey: ["chapas-cd"] });
      queryClient.invalidateQueries({ queryKey: ["ordens-desbobinadeira"] });
      queryClient.invalidateQueries({ queryKey: ["bobinas-cd-ativas"] });
    } catch (err) {
      toast.error("Erro ao gerar chapa: " + (err?.message || String(err)));
    }
  };

  const deleteOrdem = useMutation({
    mutationFn: (id) => base44.entities.OrdemDesbobinadeira.delete(id),
    // Exclusão otimista: o card sai da tela imediatamente, sem esperar a resposta do servidor
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ["ordens-desbobinadeira"] });
      const previous = queryClient.getQueriesData({ queryKey: ["ordens-desbobinadeira"] });
      queryClient.setQueriesData({ queryKey: ["ordens-desbobinadeira"] }, (old) =>
        Array.isArray(old) ? old.filter(o => o.id !== id) : old
      );
      return { previous };
    },
    onError: (err, id, context) => {
      if (context?.previous) {
        context.previous.forEach(([key, data]) => queryClient.setQueryData(key, data));
      }
      toast.error("Erro ao excluir ordem: " + (err?.message || "falha na comunicação"));
    },
    onSuccess: () => { toast.success("Ordem excluída!"); },
    onSettled: () => { queryClient.invalidateQueries({ queryKey: ["ordens-desbobinadeira"] }); },
  });
  const createOrdem = useMutation({
    mutationFn: (data) => base44.entities.OrdemDesbobinadeira.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["ordens-desbobinadeira"] });
      setDialog(false);
      toast.success("Ordem criada com sucesso!");
    },
    onError: (err) => {
      console.error("Erro ao criar ordem desbobinadeira:", err);
      toast.error("Erro ao criar ordem: " + (err?.message || "Verifique os dados preenchidos"));
    }
  });

  const handleSave = async (data) => {
    // 🛡️ Suporte a criação em lote para Múltiplas Medidas
    if (Array.isArray(data)) {
      try {
        for (const op of data) {
          await base44.entities.OrdemDesbobinadeira.create(op);
        }
        queryClient.invalidateQueries({ queryKey: ["ordens-desbobinadeira"] });
        setDialog(false);
        toast.success(`Sucesso! ${data.length} ordens foram criadas para as medidas.`);
      } catch (errLote) {
        console.error("Erro ao criar lote de ordens na desbobinadeira:", errLote);
        toast.error("Falha ao criar ordens em lote: " + (errLote?.message || errLote));
      }
      return;
    }

    if (editItem && !editItem._presets && editItem.id) {
      updateOrdem.mutate({ id: editItem.id, data });
      setDialog(false);
      // Sincroniza foto_pedido_url para OPs da guilhotina vinculadas (através da ChapaCD)
      if (data.foto_pedido_url !== undefined && (editItem.status === "finalizado" || data.status === "finalizado")) {
        try {
          const chapas = await base44.entities.ChapaCD.filter({ ordem_id: editItem.id });
          for (const chapa of chapas) {
            await base44.entities.ChapaCD.update(chapa.id, { foto_pedido_url: data.foto_pedido_url || null, foto_finalizacao_url: chapa.foto_finalizacao_url || null });
            const ops = await base44.entities.OrdemMaquinaCD.filter({ chapa_cd_id: chapa.id });
            for (const op of ops) {
              await base44.entities.OrdemMaquinaCD.update(op.id, {
                foto_pedido_url: data.foto_pedido_url || null,
                foto_material_url: chapa.foto_finalizacao_url || op.foto_material_url || null,
              });
            }
          }
        } catch (e) {
          console.error("Erro ao sincronizar foto do pedido:", e);
        }
      }
    } else {
      createOrdem.mutate(data);
    }
  };

  const openNew = (date = null) => {
    setEditItem({
      _presets: {
        data: date || selectedDay,
        maquina_inicial: maquinaAtiva,
        maquina: maquinaAtiva,
      },
      maquina_inicial: maquinaAtiva,
      maquina: maquinaAtiva,
    });
    setDialog(true);
  };
  const openEdit = (item) => { setEditItem(item); setDialog(true); };

  const totalSemana = ordensSemana.length;
  const finalizadasSemana = ordensSemana.filter(o => o.status === "finalizado").reduce((s, o) => s + (o.quantidade || 0), 0);

  // OP rodando em produção agora nesta máquina
  const opRodando = useMemo(() => {
    return ordens.find(o => o.status === "em_producao");
  }, [ordens]);

  // Espessuras disponíveis (extraídas das ordens da semana)
  const espessurasDisponiveis = useMemo(() => {
    const set = new Set();
    ordensSemana.forEach(o => { if (o.espessura_utilizada) set.add(o.espessura_utilizada); });
    return Array.from(set).sort((a, b) => parseFloat(a.replace(",", ".")) - parseFloat(b.replace(",", ".")));
  }, [ordensSemana]);

  // Chapas em produção (extraídas das ordens da semana — bobina_descricao)
  const chapasDisponiveis = useMemo(() => {
    const set = new Set();
    ordensSemana.forEach(o => { if (o.bobina_descricao) set.add(o.bobina_descricao); });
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
    if (filtroEspessura !== "todas") r = r.filter(o => o.espessura_utilizada === filtroEspessura);
    if (filtroChapa !== "todas") r = r.filter(o => o.bobina_descricao === filtroChapa);
    if (filtroTipo !== "todos" || filtroCor !== "todas") {
      r = r.filter(o => pedidoAtendeFiltroTipoECor(o, filtroTipo, filtroCor));
    }
    return r;
  }, [ordensDia, filtroEspessura, filtroChapa, filtroTipo, filtroCor]);

  // Fila ativa x finalizadas do dia: a OP finalizada sai da fila da máquina
  // imediatamente e fica apenas no bloco recolhido "Finalizadas do Dia".
  const ordensAtivasDia = useMemo(
    () => ordensDiaFiltradas.filter(o => o.status !== "finalizado"),
    [ordensDiaFiltradas]
  );
  const ordensFinalizadasDia = useMemo(
    () => ordensDiaFiltradas.filter(o => o.status === "finalizado"),
    [ordensDiaFiltradas]
  );

  const ordensSemanaFiltradas = useMemo(() => {
    let r = ordensSemana;
    if (filtroEspessura !== "todas") r = r.filter(o => o.espessura_utilizada === filtroEspessura);
    if (filtroChapa !== "todas") r = r.filter(o => o.bobina_descricao === filtroChapa);
    if (filtroTipo !== "todos" || filtroCor !== "todas") {
      r = r.filter(o => pedidoAtendeFiltroTipoECor(o, filtroTipo, filtroCor));
    }
    return r;
  }, [ordensSemana, filtroEspessura, filtroChapa, filtroTipo, filtroCor]);

  // Operador sem máquina configurada
  if (user && isOperadorRestrito && !maquinaDoUsuario) {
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

  // Validação de acesso do operador à máquina ativa
  const temAcessoAMaquina = !user || isGestor || (() => {
    const maqNorm = String(maquinaDoUsuario || "").toUpperCase().replace(/[\s\-_]/g, "");
    if (!maqNorm) return false;
    if (maquinaAtiva === "DESBOBINADEIRA 01") {
      return maqNorm.includes("01") || maqNorm.includes("1") || maqNorm === "DESBOBINADEIRA";
    }
    if (maquinaAtiva === "DESBOBINADEIRA 02") {
      return maqNorm.includes("02") || maqNorm.includes("2");
    }
    return true;
  })();

  if (user && isOperadorRestrito && !temAcessoAMaquina) {
    return (
      <div className="flex flex-col items-center justify-center py-24 text-center">
        <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center mb-4">
          <span className="text-3xl">🚫</span>
        </div>
        <h2 className="text-xl font-bold mb-2">Acesso restrito</h2>
        <p className="text-muted-foreground max-w-sm">Você só pode acessar as ordens da sua máquina: <strong>{maquinaDoUsuario}</strong>.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Seletor de Desbobinadeiras (Abas Superiores) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card border border-border p-3 rounded-2xl shadow-xs">
        <div className="flex items-center gap-2 p-1 bg-muted/60 dark:bg-muted/30 rounded-xl border border-border/70 flex-wrap">
          <button
            type="button"
            onClick={() => setMaquinaAtiva("DESBOBINADEIRA 01")}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
              maquinaAtiva === "DESBOBINADEIRA 01"
                ? "bg-orange-500 text-white shadow-sm"
                : "text-muted-foreground hover:text-foreground hover:bg-background/70"
            }`}
          >
            <Factory className="w-3.5 h-3.5" />
            <span>Desbobinadeira 01</span>
            <Badge className={`text-[9px] px-1 py-0 h-4 font-semibold ${maquinaAtiva === "DESBOBINADEIRA 01" ? "bg-white/20 text-white" : "bg-muted text-muted-foreground"}`}>
              até 3,00mm
            </Badge>
            <span className={`text-[10px] font-mono px-1.5 py-0 rounded-full font-bold ${maquinaAtiva === "DESBOBINADEIRA 01" ? "bg-black/20 text-white" : "bg-muted text-muted-foreground"}`}>
              {totalOps01} OP{totalOps01 !== 1 ? "s" : ""}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setMaquinaAtiva("DESBOBINADEIRA 02")}
            className={`flex items-center gap-2 px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all ${
              maquinaAtiva === "DESBOBINADEIRA 02"
                ? "bg-amber-600 text-white shadow-sm"
                : "text-muted-foreground hover:text-foreground hover:bg-background/70"
            }`}
          >
            <Factory className="w-3.5 h-3.5" />
            <span>Desbobinadeira 02</span>
            <Badge className={`text-[9px] px-1 py-0 h-4 font-semibold ${maquinaAtiva === "DESBOBINADEIRA 02" ? "bg-white/20 text-white" : "bg-muted text-muted-foreground"}`}>
              0,80 a 4,75mm
            </Badge>
            <span className={`text-[10px] font-mono px-1.5 py-0 rounded-full font-bold ${maquinaAtiva === "DESBOBINADEIRA 02" ? "bg-black/20 text-white" : "bg-muted text-muted-foreground"}`}>
              {totalOps02} OP{totalOps02 !== 1 ? "s" : ""}
            </span>
          </button>
        </div>

        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Layers className="w-3.5 h-3.5 text-orange-500" />
          <span>Filtro de capacidade ativo: <strong>{maquinaAtiva === "DESBOBINADEIRA 02" ? "bobinas de 0,80 mm a 4,75 mm (mínimo 0,80 mm)" : "bobinas até 3,00 mm"}</strong></span>
        </div>
      </div>

      {/* Banner de Aviso de Espessura Mínima para a Desbobinadeira 02 */}
      {maquinaAtiva === "DESBOBINADEIRA 02" && (
        <div className="rounded-xl border-2 border-amber-400 bg-amber-500/10 dark:bg-amber-950/40 p-3 sm:p-4 text-amber-950 dark:text-amber-100 flex items-start sm:items-center justify-between gap-3 shadow-xs">
          <div className="flex items-start sm:items-center gap-3">
            <div className="p-2 rounded-lg bg-amber-500 text-white shrink-0 shadow-xs">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs sm:text-sm font-extrabold uppercase tracking-wide text-amber-900 dark:text-amber-200">
                Aviso Operacional: Espessura Mínima 0,80 mm
              </p>
              <p className="text-xs text-amber-800 dark:text-amber-300 mt-0.5 leading-relaxed">
                A <strong>Desbobinadeira 02</strong> aceita no mínimo espessura de <strong>0,80 mm</strong>. Qualquer OP com espessura inferior (ex: 0,43, 0,50, 0,65 mm) fica bloqueada e <strong>só pode ser iniciada mediante Senha de Liberação do Gestor</strong>.
              </p>
            </div>
          </div>
          <Badge className="bg-amber-600 text-white border-0 font-bold shrink-0 hidden md:inline-flex">
            Trava Ativa: Mín 0,80mm
          </Badge>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 flex-wrap">
            <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
              <Factory className="w-6 h-6 text-orange-500" />
              {maquinaAtiva === "DESBOBINADEIRA 02" ? "Desbobinadeira 02" : "Desbobinadeira 01"}
              <Badge variant="outline" className={`text-xs font-semibold ${maquinaAtiva === "DESBOBINADEIRA 02" ? "border-amber-400 text-amber-800 bg-amber-50 dark:bg-amber-950/40" : "border-orange-300 text-orange-700 bg-orange-50 dark:bg-orange-950/30"}`}>
                {maquinaAtiva === "DESBOBINADEIRA 02" ? "Capacidade: 0,80 mm a 4,75 mm (Mínimo: 0,80 mm)" : "Capacidade: até 3,00 mm"}
              </Badge>
            </h1>
            <StatusRedeBadge />
          </div>
          <p className="text-sm text-muted-foreground">
            {maquinaAtiva === "DESBOBINADEIRA 02" ? "Desbobinamento reforçado para bobinas de 0,80 mm a 4,75 mm (OPs < 0,80mm exigem liberação do gestor)" : "Desbobinamento para bobinas de até 3,00 mm"} — Corte e Dobra
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {!isOperadorRestrito && (
            <>
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs h-9 border-border bg-card shadow-xs hover:border-orange-500 font-semibold"
                onClick={() => {
                  refetch();
                  queryClient.invalidateQueries({ queryKey: ["ordens-desbobinadeira"] });
                  queryClient.invalidateQueries({ queryKey: ["ordens-maquina-cd"] });
                  queryClient.invalidateQueries({ queryKey: ["bobinas-cd-ativas"] });
                  toast.success("Pedidos sincronizados!");
                }}
                disabled={isFetching}
                title="Atualizar pedidos agora"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-orange-500 ${isFetching ? "animate-spin" : ""}`} />
                <span>{isFetching ? "Sincronizando..." : "Sincronizar Pedidos"}</span>
                <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block animate-pulse ml-0.5" title="Tempo real ativo" />
              </Button>

              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs h-9 bg-card shadow-xs border-primary/40 text-primary hover:bg-primary/10 font-bold"
                onClick={() => setGuiaModalOpen(true)}
                title="Abrir Procedimento Operacional Padrão, Fluxograma e Solução de Defeitos"
              >
                <GitBranch className="w-4 h-4 text-primary" />
                Guia & Fluxograma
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
            <Button onClick={() => openNew(selectedDay)} className="gap-2 bg-orange-500 hover:bg-orange-600 h-9">
              <Plus className="w-4 h-4" /> Nova Ordem
            </Button>
          )}
        </div>
      </div>

      {/* Monitor de Ociosidade e Setup da Máquina */}
      <MonitorOciosidadeMaquina
        maquinaNome={maquinaAtiva}
        setor="corte_dobra"
        isProduzindo={!!opRodando}
        user={user}
      />

      {/* Cronômetro e Metas em Tempo Real da OP em Produção na Desbobinadeira */}
      {opRodando && (
        <TimerProducao
          ordem={opRodando}
          maquinaNome={maquinaAtiva}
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
                className={`rounded-lg p-2 text-center transition-all border ${isSelected ? "bg-orange-500 text-white border-orange-500" : isHoje ? "border-orange-400/50 bg-orange-50" : "border-border hover:bg-muted/50"}`}>
                <p className="text-xs font-semibold uppercase">{format(dia, "EEE", { locale: ptBR })}</p>
                <p className="text-lg font-bold">{format(dia, "dd")}</p>
                {cnt > 0 && (
                  <div className={`text-xs mt-0.5 ${isSelected ? "text-white/80" : "text-muted-foreground"}`}>
                    {cnt}o
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Toggles */}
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
        <Button variant={viewMode === "dia" ? "default" : "outline"} size="sm"
          className={viewMode === "dia" ? "bg-orange-500 hover:bg-orange-600 border-0" : ""}
          onClick={() => setViewMode("dia")}>
          Dia — {format(new Date(selectedDay + "T12:00:00"), "dd/MM", { locale: ptBR })}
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
              className={`px-3 py-1 rounded-full text-xs font-semibold border transition-all ${filtroEspessura === "todas" ? "bg-orange-500 text-white border-orange-500" : "bg-card text-muted-foreground border-border hover:bg-muted/50"}`}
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
      <CapacidadeDiariaIA ordens={ordens} dataISO={selectedDay} />

      {/* Banner de Alerta Urgente: Cancelamento / Exclusão pelo PCP */}
      <AlertaCancelamentoPcpBanner ordens={todasOrdens} maquinaNome={maquinaAtiva} />

      {isLoading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-muted border-t-orange-500 rounded-full animate-spin" />
        </div>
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
                    <span className="font-bold capitalize text-sm">{format(dia, "EEEE, dd/MM", { locale: ptBR })}</span>
                    {isToday(dia) && <Badge className="text-xs bg-orange-500 text-white">Hoje</Badge>}
                    <span className="text-xs text-muted-foreground">{ordensDoDia.length} ordem(ns)</span>
                    {finalizadas > 0 && <span className="text-xs font-bold text-green-600">{finalizadas} pç ✓</span>}
                  </div>
                  <div className="flex gap-2">
                    <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => { setSelectedDay(diaStr); setViewMode("dia"); }}>Ver dia</Button>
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
                    {ordensDoDia.map(o => (
                      <div key={o.id}>
                        <OrdemDesbobinadiraRow
                          ordem={o}
                          onUpdate={(id, data) => updateOrdem.mutate({ id, data })}
                          onDelete={(id) => deleteOrdem.mutate(id)}
                          isGestor={isGestor}
                          ordens={ordens}
                          pedidoSeq={pedidoSeqMap[o.id]}
                          bobinaCustoMap={bobinaCustoMap}
                          bobinas={todasBobinas}
                          pedidosOdooMap={pedidosOdooMap}
                          user={user}
                          chapaVinculada={chapaMapPorOrdem[o.id]}
                          onGerarChapa={handleGerarChapaManual}
                        />
                        {isGestor && (
                          <div className="flex justify-end mt-1 gap-1">
                            {o.status !== "finalizado" && o.status !== "cancelado" && (
                              <SeletorPrioridadeDropdown
                                pedido={o}
                                onSelectPrioridade={(nivel, dataProgramada) => {
                                  const ehRetiraAgora = nivel === "RETIRA_AGORA";
                                  const ehRota = nivel === "ROTA";
                                  const ehPrioridade = nivel === "PRIORIDADE" || nivel === 1 || nivel === 2;
                                  const nivelValStr = ehRetiraAgora ? "RETIRA_AGORA" : ehRota ? "ROTA" : ehPrioridade ? "PRIORIDADE" : "NORMAL";
                                  const nivelValNum = ehRetiraAgora ? 1 : (ehRota || ehPrioridade) ? 2 : null;
                                  const hojeIso = format(new Date(), "yyyy-MM-dd");
                                  const dataDefinida = (ehRota || ehPrioridade) ? (dataProgramada || o.data_programada_pcp || o.data || hojeIso) : null;
                                  updateOrdem.mutate({
                                    id: o.id,
                                    data: {
                                      prioridade: Boolean(nivel),
                                      prioridade_nivel: nivelValNum,
                                      tipo_prioridade: nivelValStr,
                                      prioridade_logistica: nivelValStr,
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
                                }}
                              />
                            )}
                            {o.status !== "cancelado" && (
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
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        /* VISÃO DIA */
        <div className="bg-card border border-border rounded-xl overflow-hidden">
          <div className="px-4 py-3 flex items-center justify-between border-b border-border">
            <div className="flex items-center gap-3">
              <span className="font-bold capitalize text-sm">
                {format(new Date(selectedDay + "T12:00:00"), "EEEE, dd 'de' MMMM", { locale: ptBR })}
              </span>
              <Badge variant="outline" className="text-xs">{ordensAtivasDia.length} ordens</Badge>
            </div>
            {isGestor && (
              <Button variant="ghost" size="sm" onClick={() => openNew(selectedDay)} className="h-7 gap-1 text-xs">
                <Plus className="w-3 h-3" /> Adicionar
              </Button>
            )}
          </div>
          {ordensAtivasDia.length === 0 && ordensFinalizadasDia.length === 0 ? (
            <div className="px-4 py-12 flex flex-col items-center gap-3">
              <Factory className="w-10 h-10 text-muted-foreground/20" />
              <p className="text-sm text-muted-foreground">Nenhuma ordem para este dia</p>
              {isGestor && (
                <Button size="sm" onClick={() => openNew(selectedDay)} className="gap-1 mt-1 bg-orange-500 hover:bg-orange-600">
                  <Plus className="w-3 h-3" /> Nova Ordem
                </Button>
              )}
            </div>
          ) : (
            <div className="p-4 space-y-3">
              {ordensAtivasDia.map(o => (
                <div key={o.id}>
                  {/* Badge de Destaque da Categoria do Dia (Retira, Atrasado, Hoje, D+1, Sem Data) */}
                  <div className="flex items-center justify-between gap-2 mb-2 px-0.5">
                    <CategoriaDiaBadge pedido={o} selectedDay={selectedDay} />
                    {o.data && o.data !== selectedDay && (
                      <span className="text-[11px] font-semibold text-muted-foreground bg-muted/60 px-2 py-0.5 rounded border">
                        Data PCP: {o.data.split("-").reverse().join("/")}
                      </span>
                    )}
                  </div>
                  <OrdemDesbobinadiraRow
                    ordem={o}
                    onUpdate={(id, data) => updateOrdem.mutate({ id, data })}
                    onDelete={(id) => deleteOrdem.mutate(id)}
                    isGestor={isGestor}
                    ordens={ordens}
                    pedidoSeq={pedidoSeqMap[o.id]}
                    bobinaCustoMap={bobinaCustoMap}
                    bobinas={todasBobinas}
                    pedidosOdooMap={pedidosOdooMap}
                    user={user}
                    chapaVinculada={chapaMapPorOrdem[o.id]}
                    onGerarChapa={handleGerarChapaManual}
                  />
                  {isGestor && (
                    <div className="flex justify-end mt-1 gap-1">
                      {o.status !== "finalizado" && o.status !== "cancelado" && (
                        <SeletorPrioridadeDropdown
                          pedido={o}
                          onSelectPrioridade={(nivel, dataProgramada) => {
                            const ehRetiraAgora = nivel === "RETIRA_AGORA";
                            const ehRota = nivel === "ROTA";
                            const ehPrioridade = nivel === "PRIORIDADE" || nivel === 1 || nivel === 2;
                            const nivelValStr = ehRetiraAgora ? "RETIRA_AGORA" : ehRota ? "ROTA" : ehPrioridade ? "PRIORIDADE" : "NORMAL";
                            const nivelValNum = ehRetiraAgora ? 1 : (ehRota || ehPrioridade) ? 2 : null;
                            const hojeIso = format(new Date(), "yyyy-MM-dd");
                            const dataDefinida = (ehRota || ehPrioridade) ? (dataProgramada || o.data_programada_pcp || o.data || hojeIso) : null;
                            updateOrdem.mutate({
                              id: o.id,
                              data: {
                                prioridade: Boolean(nivel),
                                prioridade_nivel: nivelValNum,
                                tipo_prioridade: nivelValStr,
                                prioridade_logistica: nivelValStr,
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
                          }}
                        />
                      )}
                      {o.status !== "cancelado" && (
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
              ))}

              {/* Finalizadas do Dia — saíram da fila ativa, ficam recolhidas aqui */}
              {ordensFinalizadasDia.length > 0 && (
                <div className="mt-8 pt-4 border-t-2 border-dashed border-green-300 dark:border-green-900">
                  <button
                    type="button"
                    onClick={() => setFinalizadosAbertos(v => !v)}
                    className="flex items-center gap-2 mb-3 text-xs font-bold text-green-700 dark:text-green-400 uppercase tracking-wider"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    Finalizadas do Dia ({ordensFinalizadasDia.length})
                    {finalizadosAbertos ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>
                  {finalizadosAbertos && (
                    <div className="space-y-3">
                      {ordensFinalizadasDia.map(o => (
                        <div key={o.id} className="opacity-80">
                          <OrdemDesbobinadiraRow
                            ordem={o}
                            onUpdate={(id, data) => updateOrdem.mutate({ id, data })}
                            onDelete={(id) => deleteOrdem.mutate(id)}
                            isGestor={isGestor}
                            ordens={ordens}
                            pedidoSeq={pedidoSeqMap[o.id]}
                            bobinaCustoMap={bobinaCustoMap}
                            bobinas={todasBobinas}
                            pedidosOdooMap={pedidosOdooMap}
                            user={user}
                            chapaVinculada={chapaMapPorOrdem[o.id]}
                            onGerarChapa={handleGerarChapaManual}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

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
                        <OrdemDesbobinadiraRow
                          ordem={o}
                          onUpdate={(id, data) => updateOrdem.mutate({ id, data })}
                          onDelete={(id) => deleteOrdem.mutate(id)}
                          isGestor={isGestor}
                          ordens={ordens}
                          pedidoSeq={pedidoSeqMap[o.id]}
                          bobinaCustoMap={bobinaCustoMap}
                          bobinas={todasBobinas}
                          pedidosOdooMap={pedidosOdooMap}
                          user={user}
                          chapaVinculada={chapaMapPorOrdem[o.id]}
                          onGerarChapa={handleGerarChapaManual}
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
        maquina={maquinaAtiva}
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
            await base44.entities.OrdemDesbobinadeira.update(o.id, {
              status: "pausado",
              tempo_producao_seg: prodSeg,
              inicio_producao_ts: null,
              inicio_pausa_ts: new Date().toISOString(),
              motivo_pausa: "expediente",
            });
          }
          queryClient.invalidateQueries({ queryKey: ["ordens-desbobinadeira"] });
        }}
      />

      <OrdemFormDialogCD
        open={dialog}
        onClose={() => { setDialog(false); setEditItem(null); }}
        onSave={handleSave}
        editItem={editItem && !editItem._presets ? editItem : null}
        defaultDate={editItem?._presets?.data || selectedDay}
        defaultMaquina={maquinaAtiva}
        isGestor={isGestor}
      />

      <RetrabalhoDialog
        open={dialogRetrabalho}
        onClose={() => { setDialogRetrabalho(false); setOrdemRetrabalho(null); }}
        ordemOrigem={ordemRetrabalho ? { ...ordemRetrabalho, _desb: true } : null}
        onCreate={() => queryClient.invalidateQueries({ queryKey: ["ordens-desbobinadeira"] })}
      />

      <ChatFloatingButton
        canal_id={maquinaAtiva === "DESBOBINADEIRA 02" ? "DESBOBINADEIRA_02" : "DESBOBINADEIRA"}
        canal_label={maquinaAtiva === "DESBOBINADEIRA 02" ? "Desbobinadeira 02" : "Desbobinadeira 01"}
        currentUser={user}
      />

      {/* Modal de Histórico e Relatórios Diários da Máquina */}
      <HistoricoERelatorioMaquinaModal
        open={modalHistoricoOpen}
        onClose={() => setModalHistoricoOpen(false)}
        maquinaNome={maquinaAtiva}
        setor="corte_dobra"
        initialTab={modalHistoricoTab}
      />

      {/* Modal do Guia Operacional Padrão & Fluxograma */}
      <GuiaOperacionalModal
        open={guiaModalOpen}
        onClose={() => setGuiaModalOpen(false)}
        maquinaNome={maquinaAtiva}
      />
    </div>
  );
}