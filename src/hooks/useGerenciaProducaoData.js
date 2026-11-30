import { useCallback, useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { useFilial } from "@/contexts/FilialContext";
import { usePreBaixaBobinas } from "@/hooks/usePreBaixaBobinas";
import {
  carregarParametrosGerencia,
  listarCacambas,
  listarManutencoes,
  listarMovimentacoesSucata,
  listarRefugosTelha,
  registrarDepositoCacamba,
  registrarExecucaoManutencao,
  registrarRefugoTelha,
  registrarSegregacaoCorteDobra,
  registrarTicketPesagem,
  salvarCacamba,
  salvarManutencao,
  salvarParametrosGerencia,
  solicitarTrocaCacamba,
} from "@/lib/gerencia/gerenciaPersistence";

const EMPTY_ARRAY = Object.freeze([]);

function normalizarTextoFilial(valor) {
  return String(valor || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function matchFilial(unidadeItem, filialAtiva, { defaultMatriz = true, allowEmptyShared = false } = {}) {
  const alvo = normalizarTextoFilial(filialAtiva);
  if (!alvo || alvo === "todas") return true;

  const rawItem = unidadeItem ? normalizarTextoFilial(unidadeItem) : "";
  if (!rawItem) {
    if (allowEmptyShared) return true;
    return defaultMatriz ? alvo === "matriz ajl" || alvo.includes("matriz") : false;
  }

  if (rawItem === alvo) return true;
  if (alvo.includes("matriz") && rawItem.includes("matriz")) return true;
  if (alvo.includes("pinhais") && rawItem.includes("pinhais")) return true;
  if (alvo.includes("ivaipora") && rawItem.includes("ivaipora")) return true;
  if (alvo.includes("ponta grossa") && rawItem.includes("ponta grossa")) return true;
  return false;
}

function filtrarPorFilial(lista, filialAtiva, opcoes) {
  if (!Array.isArray(lista) || lista.length === 0) return EMPTY_ARRAY;
  const alvo = normalizarTextoFilial(filialAtiva);
  if (!alvo || alvo === "todas") return lista;
  return lista.filter((item) => matchFilial(item?.unidade, filialAtiva, opcoes));
}

/**
 * Hook unificado de dados da Central Gerencial de Produção V2 (`/gerencia-producao`).
 * Consome entidades Base44 + Odoo (`PedidoOdoo`) com reutilização de queryKeys,
 * rate-limiter safety (`staleTime >= 30000`, sem polling agressivo) e ZERO dependências de CLP externo.
 */
export function useGerenciaProducaoData(filialAtivaParam) {
  const filialCtx = useFilial();
  const queryClient = useQueryClient();
  const filialAtiva = filialAtivaParam ?? filialCtx?.filialAtiva ?? "Matriz AJL";
  const unidadeParams =
    normalizarTextoFilial(filialAtiva) === "todas" ? "Matriz AJL" : filialAtiva;

  // 1. Entidades operacionais existentes (reutilizando chaves do ecossistema para compartilhar cache/realtime)
  const pedidosTelhasQuery = useQuery({
    queryKey: ["pedidos", "gerencia"],
    queryFn: () => base44.entities.Pedido.list("-data", 500),
    staleTime: 30000,
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });

  const pedidosOdooQuery = useQuery({
    queryKey: ["pedidos-odoo-pcp"],
    queryFn: () => base44.entities.PedidoOdoo.list("-data_recebimento", 600),
    staleTime: 30000,
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });

  const ordensCDQuery = useQuery({
    queryKey: ["ordens-maquina-cd-todas"],
    queryFn: () => base44.entities.OrdemMaquinaCD.list("-data", 500),
    staleTime: 30000,
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });

  const ordensDesbQuery = useQuery({
    queryKey: ["ordens-desb-todas"],
    queryFn: () => base44.entities.OrdemDesbobinadeira.list("-data", 500),
    staleTime: 30000,
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });

  const bobinasQuery = useQuery({
    queryKey: ["bobinas-central-alertas"],
    queryFn: () => base44.entities.Bobina.filter({ arquivada: false }),
    staleTime: 30000,
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });

  const chapasQuery = useQuery({
    queryKey: ["chapas-central-alertas"],
    queryFn: () => base44.entities.ChapaCD.filter({ status: { $ne: "cancelado" } }),
    staleTime: 30000,
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });

  const retalhosQuery = useQuery({
    queryKey: ["retalhos-cd"],
    queryFn: () => base44.entities.RetalhoCD.list("-created_date", 200),
    staleTime: 30000,
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });

  const slittersQuery = useQuery({
    queryKey: ["slitters", "gerencia"],
    queryFn: () => base44.entities.Slitter.list("-created_date", 500),
    staleTime: 30000,
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });

  const isoporesQuery = useQuery({
    queryKey: ["isopores"],
    queryFn: () => base44.entities.Isopor.list("-created_date"),
    staleTime: 60000,
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });

  const usoIsoporQuery = useQuery({
    queryKey: ["uso-isopor"],
    queryFn: () => base44.entities.UsoIsopor.list("-data_uso", 200),
    staleTime: 30000,
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });

  const colasQuery = useQuery({
    queryKey: ["colas"],
    queryFn: () => base44.entities.Cola.list("-created_date"),
    staleTime: 60000,
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });

  const usosColaQuery = useQuery({
    queryKey: ["usos-cola", "gerencia"],
    queryFn: () => base44.entities.UsosCola.list("-data_uso", 200),
    staleTime: 30000,
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });

  const horasExtrasQuery = useQuery({
    queryKey: ["hora-extra-historico", "gerencia"],
    queryFn: () => base44.entities.HoraExtra.list("-data", 300),
    staleTime: 30000,
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });

  const alertaRegrasQuery = useQuery({
    queryKey: ["alerta-regras"],
    queryFn: () => base44.entities.AlertaRegra.list(),
    staleTime: 60000,
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });

  // 2. Pré-baixa de bobinas (ambos os setores)
  const preBaixaFiliais = useMemo(() => {
    const norm = normalizarTextoFilial(filialAtiva);
    return norm && norm !== "todas" ? [filialAtiva] : null;
  }, [filialAtiva]);

  const {
    preBaixaMap,
    preBaixaMetrosMap,
    preBaixaOpsMap,
    statusMap: statusMapBobinas,
    getPreBaixa,
    isLoading: isLoadingPreBaixa,
  } = usePreBaixaBobinas("all", preBaixaFiliais);

  // 3. Entidades V2 com camada resiliente
  const parametrosQuery = useQuery({
    queryKey: ["gerencia-parametros", unidadeParams],
    queryFn: () => carregarParametrosGerencia(unidadeParams),
    staleTime: 60000,
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });

  const refugosQuery = useQuery({
    queryKey: ["gerencia-refugos-telha"],
    queryFn: () => listarRefugosTelha("todas"),
    staleTime: 30000,
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });

  const cacambasQuery = useQuery({
    queryKey: ["gerencia-cacambas"],
    queryFn: () => listarCacambas("todas"),
    staleTime: 30000,
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });

  const movimentacoesQuery = useQuery({
    queryKey: ["gerencia-movimentacoes-sucata"],
    queryFn: () => listarMovimentacoesSucata("todas"),
    staleTime: 30000,
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });

  const manutencoesQuery = useQuery({
    queryKey: ["gerencia-manutencoes"],
    queryFn: () => listarManutencoes("todas"),
    staleTime: 30000,
    refetchOnWindowFocus: false,
    refetchInterval: false,
  });

  // 4. Filtragem por filial em memória (troca de filial = 0 HTTP requests adicionais)
  const pedidosTelhas = useMemo(
    () => filtrarPorFilial(pedidosTelhasQuery.data, filialAtiva, { defaultMatriz: true }),
    [pedidosTelhasQuery.data, filialAtiva]
  );

  const pedidosOdoo = useMemo(
    () => filtrarPorFilial(pedidosOdooQuery.data, filialAtiva, { defaultMatriz: true }),
    [pedidosOdooQuery.data, filialAtiva]
  );

  const ordensMaquinaCD = useMemo(
    () => filtrarPorFilial(ordensCDQuery.data, filialAtiva, { defaultMatriz: true }),
    [ordensCDQuery.data, filialAtiva]
  );

  const ordensDesbobinadeira = useMemo(
    () => filtrarPorFilial(ordensDesbQuery.data, filialAtiva, { defaultMatriz: true }),
    [ordensDesbQuery.data, filialAtiva]
  );

  const bobinas = useMemo(
    () => filtrarPorFilial(bobinasQuery.data, filialAtiva, { defaultMatriz: true }),
    [bobinasQuery.data, filialAtiva]
  );

  const bobinasTelhas = useMemo(
    () => bobinas.filter((b) => !b?.setor || b.setor === "telhas" || b.setor === "ambos"),
    [bobinas]
  );

  const bobinasCD = useMemo(
    () => bobinas.filter((b) => b?.setor === "corte_dobra" || b?.setor === "ambos"),
    [bobinas]
  );

  const chapas = useMemo(
    () => filtrarPorFilial(chapasQuery.data, filialAtiva, { defaultMatriz: true }),
    [chapasQuery.data, filialAtiva]
  );

  const retalhos = useMemo(
    () => filtrarPorFilial(retalhosQuery.data, filialAtiva, { defaultMatriz: true }),
    [retalhosQuery.data, filialAtiva]
  );

  const slitters = useMemo(
    () => filtrarPorFilial(slittersQuery.data, filialAtiva, { defaultMatriz: true }),
    [slittersQuery.data, filialAtiva]
  );

  const isopores = useMemo(
    () => filtrarPorFilial(isoporesQuery.data, filialAtiva, { allowEmptyShared: true }),
    [isoporesQuery.data, filialAtiva]
  );

  const usoIsopor = useMemo(
    () => filtrarPorFilial(usoIsoporQuery.data, filialAtiva, { allowEmptyShared: true }),
    [usoIsoporQuery.data, filialAtiva]
  );

  const colas = useMemo(
    () => filtrarPorFilial(colasQuery.data, filialAtiva, { allowEmptyShared: true }),
    [colasQuery.data, filialAtiva]
  );

  const usosCola = useMemo(
    () => filtrarPorFilial(usosColaQuery.data, filialAtiva, { allowEmptyShared: true }),
    [usosColaQuery.data, filialAtiva]
  );

  const horasExtras = useMemo(
    () => filtrarPorFilial(horasExtrasQuery.data, filialAtiva, { defaultMatriz: true }),
    [horasExtrasQuery.data, filialAtiva]
  );

  const alertaRegras = alertaRegrasQuery.data || EMPTY_ARRAY;

  const refugosTelha = useMemo(
    () => filtrarPorFilial(refugosQuery.data?.data, filialAtiva, { defaultMatriz: true }),
    [refugosQuery.data, filialAtiva]
  );

  const cacambas = useMemo(
    () => filtrarPorFilial(cacambasQuery.data?.data, filialAtiva, { defaultMatriz: true }),
    [cacambasQuery.data, filialAtiva]
  );

  const movimentacoesSucata = useMemo(
    () => filtrarPorFilial(movimentacoesQuery.data?.data, filialAtiva, { defaultMatriz: true }),
    [movimentacoesQuery.data, filialAtiva]
  );

  const manutencoes = useMemo(
    () => filtrarPorFilial(manutencoesQuery.data?.data, filialAtiva, { defaultMatriz: true }),
    [manutencoesQuery.data, filialAtiva]
  );

  // 5. Mutações com invalidação direcionada
  const salvarParametrosMutation = useMutation({
    mutationFn: ({ unidade = unidadeParams, params }) => salvarParametrosGerencia(unidade, params),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["gerencia-parametros"] });
    },
  });

  const registrarRefugoTelhaMutation = useMutation({
    mutationFn: (payload) => registrarRefugoTelha({ unidade: unidadeParams, ...payload }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["gerencia-refugos-telha"] });
      queryClient.invalidateQueries({ queryKey: ["gerencia-cacambas"] });
      queryClient.invalidateQueries({ queryKey: ["gerencia-movimentacoes-sucata"] });
    },
  });

  const salvarCacambaMutation = useMutation({
    mutationFn: (payload) => salvarCacamba({ unidade: unidadeParams, ...payload }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["gerencia-cacambas"] });
    },
  });

  const solicitarTrocaCacambaMutation = useMutation({
    mutationFn: ({ cacambaId, dados }) => solicitarTrocaCacamba(cacambaId, dados),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["gerencia-cacambas"] });
      queryClient.invalidateQueries({ queryKey: ["gerencia-movimentacoes-sucata"] });
    },
  });

  const registrarDepositoCacambaMutation = useMutation({
    mutationFn: ({ cacambaId, pesoKg, observacao, meta }) =>
      registrarDepositoCacamba(cacambaId, pesoKg, observacao, meta),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["gerencia-cacambas"] });
      queryClient.invalidateQueries({ queryKey: ["gerencia-movimentacoes-sucata"] });
    },
  });

  const registrarTicketPesagemMutation = useMutation({
    mutationFn: (payload) => registrarTicketPesagem({ unidade: unidadeParams, ...payload }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["gerencia-cacambas"] });
      queryClient.invalidateQueries({ queryKey: ["gerencia-movimentacoes-sucata"] });
    },
  });

  const salvarManutencaoMutation = useMutation({
    mutationFn: (payload) => salvarManutencao({ unidade: unidadeParams, ...payload }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["gerencia-manutencoes"] });
    },
  });

  const registrarExecucaoManutencaoMutation = useMutation({
    mutationFn: ({ id, dados }) => registrarExecucaoManutencao(id, dados),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["gerencia-manutencoes"] });
    },
  });

  const registrarSegregacaoCDMutation = useMutation({
    mutationFn: (payload) => registrarSegregacaoCorteDobra({ unidade: unidadeParams, ...payload }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["retalhos-cd"] });
      queryClient.invalidateQueries({ queryKey: ["gerencia-movimentacoes-sucata"] });
      queryClient.invalidateQueries({ queryKey: ["gerencia-cacambas"] });
    },
  });

  const refetchAll = useCallback(async () => {
    await queryClient.invalidateQueries({
      predicate: (query) => {
        const k = String(query.queryKey?.[0] || "");
        return (
          k.startsWith("gerencia-") ||
          k === "pedidos" ||
          k === "pedidos-odoo-pcp" ||
          k === "ordens-maquina-cd-todas" ||
          k === "ordens-desb-todas" ||
          k === "bobinas-central-alertas" ||
          k === "chapas-central-alertas" ||
          k === "retalhos-cd" ||
          k === "slitters" ||
          k === "isopores" ||
          k === "uso-isopor" ||
          k === "colas" ||
          k === "usos-cola" ||
          k === "hora-extra-historico" ||
          k === "alerta-regras" ||
          k === "pre-baixa-bobinas-v2"
        );
      },
    });
  }, [queryClient]);

  const isLoading =
    pedidosTelhasQuery.isLoading ||
    pedidosOdooQuery.isLoading ||
    ordensCDQuery.isLoading ||
    ordensDesbQuery.isLoading ||
    bobinasQuery.isLoading ||
    parametrosQuery.isLoading ||
    isLoadingPreBaixa;

  const isFetching =
    pedidosTelhasQuery.isFetching ||
    pedidosOdooQuery.isFetching ||
    ordensCDQuery.isFetching ||
    ordensDesbQuery.isFetching ||
    bobinasQuery.isFetching ||
    chapasQuery.isFetching ||
    retalhosQuery.isFetching ||
    parametrosQuery.isFetching ||
    refugosQuery.isFetching ||
    cacambasQuery.isFetching ||
    movimentacoesQuery.isFetching ||
    manutencoesQuery.isFetching;

  const persistenceSources = useMemo(
    () => ({
      parametros: parametrosQuery.data?.source || "fallback",
      refugos: refugosQuery.data?.source || "fallback",
      cacambas: cacambasQuery.data?.source || "fallback",
      movimentacoes: movimentacoesQuery.data?.source || "fallback",
      manutencoes: manutencoesQuery.data?.source || "fallback",
    }),
    [
      parametrosQuery.data,
      refugosQuery.data,
      cacambasQuery.data,
      movimentacoesQuery.data,
      manutencoesQuery.data,
    ]
  );

  const mutations = useMemo(
    () => ({
      salvarParametros: salvarParametrosMutation,
      registrarRefugoTelha: registrarRefugoTelhaMutation,
      salvarCacamba: salvarCacambaMutation,
      solicitarTrocaCacamba: solicitarTrocaCacambaMutation,
      registrarDepositoCacamba: registrarDepositoCacambaMutation,
      registrarTicketPesagem: registrarTicketPesagemMutation,
      salvarManutencao: salvarManutencaoMutation,
      registrarExecucaoManutencao: registrarExecucaoManutencaoMutation,
      registrarSegregacaoCD: registrarSegregacaoCDMutation,
    }),
    [
      salvarParametrosMutation,
      registrarRefugoTelhaMutation,
      salvarCacambaMutation,
      solicitarTrocaCacambaMutation,
      registrarDepositoCacambaMutation,
      registrarTicketPesagemMutation,
      salvarManutencaoMutation,
      registrarExecucaoManutencaoMutation,
      registrarSegregacaoCDMutation,
    ]
  );

  return {
    filialAtiva,
    isLoading,
    isFetching,
    parametros: parametrosQuery.data?.data || {},
    persistenceSources,
    pedidosTelhas,
    pedidosOdoo,
    ordensMaquinaCD,
    ordensDesbobinadeira,
    bobinas,
    bobinasTelhas,
    bobinasCD,
    chapas,
    retalhos,
    slitters,
    isopores,
    usoIsopor,
    colas,
    usosCola,
    horasExtras,
    alertaRegras,
    refugosTelha,
    cacambas,
    movimentacoesSucata,
    manutencoes,
    preBaixaMap,
    preBaixaMetrosMap,
    preBaixaOpsMap,
    statusMapBobinas,
    getPreBaixa,
    mutations,
    refetchAll,
  };
}
