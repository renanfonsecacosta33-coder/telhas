import { SCRAP_THRESHOLDS } from "./scrapMethod.js";
import { calcularMetrosPedido, calcularKgPedido } from "../metrosHelper.js";
import {
  maquinasTelhaPorFilial,
  maquinasCDPorFilial,
  MAQUINAS_CD_IVAIPORA,
} from "../maquinasPorFilial.js";
import { calcularLotacaoCacamba } from "./cacambasCalc.js";
import { avaliarManutencoesEFerramentas } from "./saudeFabricaCalc.js";

function toNumber(val, fallback = NaN) {
  if (val === "" || val === null || val === undefined || typeof val === "boolean") {
    return fallback;
  }
  if (typeof val === "number") {
    return Number.isFinite(val) ? val : fallback;
  }
  if (typeof val === "string") {
    const trimmed = val.trim();
    if (!trimmed) return fallback;
    const normalized =
      trimmed.includes(",") && trimmed.includes(".")
        ? trimmed.replace(/\./g, "").replace(",", ".")
        : trimmed.replace(",", ".");
    const num = Number(normalized);
    return Number.isFinite(num) ? num : fallback;
  }
  return fallback;
}

function toNonNeg(val, fallback = 0) {
  const n = toNumber(val, NaN);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function round3(n) {
  return Math.round(n * 1000) / 1000;
}

function normalizarTexto(str) {
  return String(str ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function extrairItensOdoo(pedidoOdoo) {
  if (!pedidoOdoo || typeof pedidoOdoo !== "object") return [];
  if (Array.isArray(pedidoOdoo.itens_json)) return pedidoOdoo.itens_json;
  if (typeof pedidoOdoo.itens_json === "string" && pedidoOdoo.itens_json.trim()) {
    try {
      const parsed = JSON.parse(pedidoOdoo.itens_json);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function normalizarMaquinaDesbobinadeira(ordem) {
  const maqRaw = String(ordem?.maquina || "").trim().toUpperCase();
  if (!maqRaw || maqRaw === "DESBOBINADEIRA") {
    const ini = String(ordem?.maquina_inicial || "").trim().toUpperCase();
    return ini === "DESBOBINADEIRA 02" ? "DESBOBINADEIRA 02" : "DESBOBINADEIRA 01";
  }
  return maqRaw;
}

function pesoOrdemCD(ordem) {
  return toNonNeg(
    ordem?.peso_real_balanca_kg ?? ordem?.peso_kg ?? ordem?.kg_estimado,
    0
  );
}

function ordemContaParaProducaoOee(o) {
  if (!o) return false;
  if (!o.status) return true;
  return ["finalizado", "em_producao", "produzindo", "pausado", "aguardando_colagem"].includes(
    o.status
  );
}

/**
 * Calcula OEE real da fábrica (Disponibilidade × Performance × Qualidade, ISO 22400-2).
 * Quando o tempo planejado é 0, retorna zeros e `semApontamentoTempo: true` (nunca fallback 85%).
 */
export function calcularOeeFabrica({
  ordens = [],
  producaoUnidades = null,
  taxaIdealPorHora = 0,
  kgBons = null,
  kgRefugo = 0,
  kgRetrabalho = 0,
  setor = "telhas",
} = {}) {
  const listaOrdens = Array.isArray(ordens)
    ? ordens.filter((o) => o && o.status !== "cancelado")
    : [];

  let tempoProducaoSeg = 0;
  let tempoPausaSeg = 0;
  let tempoSetupSeg = 0;

  for (const o of listaOrdens) {
    tempoProducaoSeg += toNonNeg(o.tempo_producao_segundos ?? o.tempo_producao_seg, 0);
    tempoPausaSeg += toNonNeg(o.tempo_pausa_segundos ?? o.tempo_pausa_seg, 0);
    tempoSetupSeg += toNonNeg(o.tempo_setup_segundos ?? o.tempo_setup_seg, 0);
  }

  const tempoPlanejadoSeg = tempoProducaoSeg + tempoPausaSeg + tempoSetupSeg;

  if (tempoPlanejadoSeg <= 0) {
    return {
      disponibilidadePct: 0,
      performancePct: 0,
      qualidadePct: 0,
      oeePct: 0,
      semApontamentoTempo: true,
      tempoProducaoSeg: 0,
      tempoPausaSeg: 0,
      tempoSetupSeg: 0,
      tempoPlanejadoSeg: 0,
    };
  }

  const disponibilidade = tempoProducaoSeg / tempoPlanejadoSeg;
  const ordensProduzidas = listaOrdens.filter(ordemContaParaProducaoOee);

  let producaoReal = 0;
  if (producaoUnidades !== null && producaoUnidades !== undefined) {
    producaoReal = toNonNeg(producaoUnidades, 0);
  } else if (setor === "cd") {
    producaoReal =
      ordensProduzidas.reduce((sum, o) => sum + pesoOrdemCD(o), 0) / 1000;
  } else {
    producaoReal = ordensProduzidas.reduce((sum, o) => {
      const expl = o.metros_produzidos ?? o.metragem_produzida ?? o.metros_totais;
      if (expl !== undefined && expl !== null) return sum + toNonNeg(expl, 0);
      if (o.metros !== undefined && !o.metragem_mm && !o.itens_json) {
        return sum + toNonNeg(o.metros, 0);
      }
      return sum + toNonNeg(calcularMetrosPedido(o), 0);
    }, 0);
  }

  const taxaIdeal = toNonNeg(taxaIdealPorHora, 0);
  let performance = 0;
  if (tempoProducaoSeg > 0 && taxaIdeal > 0) {
    performance = Math.min(1, producaoReal / ((tempoProducaoSeg / 3600) * taxaIdeal));
  } else if (producaoReal > 0) {
    performance = 1;
  }

  let kgBonsReal = 0;
  let kgRetrabalhoOrdens = 0;
  if (kgBons !== null && kgBons !== undefined) {
    kgBonsReal = toNonNeg(kgBons, 0);
  } else if (setor === "cd") {
    for (const o of ordensProduzidas) {
      const w = pesoOrdemCD(o);
      if (o.is_retrabalho) {
        kgRetrabalhoOrdens += w;
      } else {
        kgBonsReal += w;
      }
    }
  } else {
    for (const o of ordensProduzidas) {
      const w = toNonNeg(calcularKgPedido(o), 0);
      if (o.is_retrabalho) {
        kgRetrabalhoOrdens += w;
      } else {
        kgBonsReal += w;
      }
    }
  }

  const kgRefugoFinal = toNonNeg(kgRefugo, 0);
  const kgRetrabalhoParam = toNonNeg(kgRetrabalho, 0);
  const kgRetrabalhoFinal =
    kgRetrabalhoParam > 0 ? kgRetrabalhoParam : kgBons === null ? kgRetrabalhoOrdens : 0;

  const denomQualidade = kgBonsReal + kgRefugoFinal + kgRetrabalhoFinal;
  const qualidade =
    denomQualidade > 0 ? Math.max(0, Math.min(1, kgBonsReal / denomQualidade)) : 0;

  const oee = disponibilidade * performance * qualidade;

  return {
    disponibilidadePct: round1(disponibilidade * 100),
    performancePct: round1(performance * 100),
    qualidadePct: round1(qualidade * 100),
    oeePct: round1(oee * 100),
    semApontamentoTempo: false,
    tempoProducaoSeg,
    tempoPausaSeg,
    tempoSetupSeg,
    tempoPlanejadoSeg,
  };
}

function avaliarMaquinasSetor(listaMaquinas, ordens, isTelhas = false) {
  let rodando = 0;
  let pausadas = 0;
  let paradas = 0;

  const maquinas = listaMaquinas.map((nome) => {
    const nomeNorm = String(nome).trim().toUpperCase();
    const ordensMaq = ordens.filter((o) => {
      const m = String(o?.maquina || "").trim().toUpperCase();
      return m === nomeNorm;
    });

    const ativas = ordensMaq.filter(
      (o) =>
        o.status === "em_producao" ||
        o.status === "produzindo" ||
        o.status === "iniciado" ||
        (isTelhas && nomeNorm === "COLAGEM" && o.status === "aguardando_colagem")
    );
    const emPausa = ordensMaq.filter((o) => o.status === "pausado");
    const pendentes = ordensMaq.filter((o) =>
      ["pendente", "aguardando_corte", "aguardando_material"].includes(o.status)
    );

    let status = "parada";
    if (ativas.length > 0) {
      status = "rodando";
      rodando += 1;
    } else if (emPausa.length > 0) {
      status = "pausada";
      pausadas += 1;
    } else {
      paradas += 1;
    }

    return {
      maquina: nome,
      status,
      ordensAtivas: ativas.length,
      ordensPausadas: emPausa.length,
      filaPendente: pendentes.length,
    };
  });

  return { rodando, pausadas, paradas, maquinas };
}

/**
 * Calcula o status operacional do parque de máquinas (Telhas e Corte & Dobra) por filial.
 * - Para `"Ivaiporã"`: Telhas exclui `COLONIAL` e C&D usa apenas `["LASER", "DOBRADEIRA 4M"]`.
 * - Para `"todas"`: inclui todas as máquinas padrão + máquinas específicas de Ivaiporã (`LASER`, `DOBRADEIRA 4M`).
 * - Normaliza `OrdemDesbobinadeira` (`DESBOBINADEIRA` -> `maquina_inicial` ou `DESBOBINADEIRA 01`).
 */
export function calcularStatusParqueMaquinas({
  filialAtiva = "Matriz AJL",
  ordensTelhas = [],
  ordensCD = [],
  ordensDesbobinadeira = [],
} = {}) {
  const isTodas = !filialAtiva || normalizarTexto(filialAtiva) === "todas";

  const listaTelhas = maquinasTelhaPorFilial(filialAtiva);
  const listaCDBase = maquinasCDPorFilial(filialAtiva);
  const listaCD = isTodas
    ? Array.from(new Set([...listaCDBase, ...MAQUINAS_CD_IVAIPORA]))
    : listaCDBase;

  const ordensTelhasLimpas = (Array.isArray(ordensTelhas) ? ordensTelhas : []).filter(Boolean);
  const ordensCDCombinadas = [
    ...(Array.isArray(ordensCD) ? ordensCD : []).filter(Boolean),
    ...(Array.isArray(ordensDesbobinadeira) ? ordensDesbobinadeira : [])
      .filter(Boolean)
      .map((o) => ({
        ...o,
        maquina: normalizarMaquinaDesbobinadeira(o),
      })),
  ];

  const telhas = avaliarMaquinasSetor(listaTelhas, ordensTelhasLimpas, true);
  const cd = avaliarMaquinasSetor(listaCD, ordensCDCombinadas, false);

  return {
    telhas,
    cd,
    totalRodando: telhas.rodando + cd.rodando,
    totalPausadas: telhas.pausadas + cd.pausadas,
    totalParadas: telhas.paradas + cd.paradas,
  };
}

/**
 * Consolida os indicadores executivos unificados das duas fábricas (R2).
 */
export function calcularTopoExecutivo({
  pedidosTelhas = [],
  pedidosOdoo = [],
  ordensCD = [],
  ordensDesbobinadeira = [],
  refugosPontaTelhas = [],
  sucataRealCDKg = null,
  movimentacoesSucata = [],
  cacambas = [],
  manutencoes = [],
  autonomiaInsumos = [],
  metas = {},
  params = {},
  filialAtiva = "Matriz AJL",
  hoje = null,
} = {}) {
  const hojeISO =
    typeof hoje === "string" && /^\d{4}-\d{2}-\d{2}/.test(hoje)
      ? hoje.slice(0, 10)
      : new Date().toISOString().slice(0, 10);

  const listaTelhas = (Array.isArray(pedidosTelhas) ? pedidosTelhas : []).filter(Boolean);
  const listaOdoo = (Array.isArray(pedidosOdoo) ? pedidosOdoo : []).filter(Boolean);
  const listaCD = (Array.isArray(ordensCD) ? ordensCD : []).filter(Boolean);
  const listaDesb = (Array.isArray(ordensDesbobinadeira) ? ordensDesbobinadeira : []).filter(Boolean);

  // 1. Produção Telhas (m) com sanitização física + fallback PedidoOdoo
  const telhasFin = listaTelhas.filter((p) => p.status === "finalizado");
  const telhasMetrosChaoPeriodo = telhasFin.reduce(
    (sum, p) => sum + toNonNeg(calcularMetrosPedido(p), 0),
    0
  );
  const telhasMetrosChaoHoje = telhasFin
    .filter(
      (p) =>
        String(p.data_finalizacao || p.data || p.created_date || "").slice(0, 10) ===
        hojeISO
    )
    .reduce((sum, p) => sum + toNonNeg(calcularMetrosPedido(p), 0), 0);

  let telhasMetrosPeriodo = telhasMetrosChaoPeriodo;
  let telhasMetrosHoje = telhasMetrosChaoHoje;

  if (telhasMetrosChaoPeriodo === 0 && listaOdoo.length > 0) {
    const odooAtivos = listaOdoo.filter(
      (p) => p.status_pcp === "concluido" || p.status_pcp === "em_producao"
    );
    const somarOdoo = (p) => {
      const itens = extrairItensOdoo(p);
      if (itens.length > 0) {
        return itens.reduce((acc, it) => acc + toNonNeg(it?.quantidade, 0), 0);
      }
      return toNonNeg(p.metros_totais ?? p.total_metros, 0);
    };
    telhasMetrosPeriodo = odooAtivos.reduce((sum, p) => sum + somarOdoo(p), 0);
    if (telhasMetrosChaoHoje === 0) {
      telhasMetrosHoje = odooAtivos
        .filter(
          (p) =>
            String(p.data_finalizacao || p.data_recebimento || p.data_entrega || "").slice(
              0,
              10
            ) === hojeISO
        )
        .reduce((sum, p) => sum + somarOdoo(p), 0);
    }
  }

  telhasMetrosPeriodo = round1(telhasMetrosPeriodo);
  telhasMetrosHoje = round1(telhasMetrosHoje);

  // 2. Produção Corte & Dobra (ton)
  const todasOrdensCD = [...listaCD, ...listaDesb];
  const cdFin = todasOrdensCD.filter((o) => o.status === "finalizado");
  const cdKgPeriodo = cdFin.reduce((sum, o) => sum + pesoOrdemCD(o), 0);
  const cdKgHoje = cdFin
    .filter(
      (o) =>
        String(o.data_finalizacao || o.data || o.created_date || "").slice(0, 10) ===
        hojeISO
    )
    .reduce((sum, o) => sum + pesoOrdemCD(o), 0);

  const cdTonPeriodo = round3(cdKgPeriodo / 1000);
  const cdTonHoje = round3(cdKgHoje / 1000);

  // 3. Metas diárias (sem divisão por zero)
  const metaTelhasM = toNonNeg(
    metas?.telhasM ?? metas?.meta_diaria_telhas_m ?? params?.meta_diaria_telhas_m,
    3000
  );
  const metaCDTon = toNonNeg(
    metas?.cdTon ?? metas?.meta_diaria_cd_ton ?? params?.meta_diaria_cd_ton,
    10.0
  );

  const pctMetaTelhas =
    metaTelhasM > 0 ? round1((telhasMetrosHoje / metaTelhasM) * 100) : 0;
  const pctMetaTelhasVisual = Math.min(100, Math.max(0, Math.round(pctMetaTelhas)));

  const pctMetaCD = metaCDTon > 0 ? round1((cdTonHoje / metaCDTon) * 100) : 0;
  const pctMetaCDVisual = Math.min(100, Math.max(0, Math.round(pctMetaCD)));

  // 4. Sucata real (NUNCA inclui Retalho Aproveitável / RetalhoCD)
  const kgRefugoTelhas = Array.isArray(refugosPontaTelhas)
    ? refugosPontaTelhas.reduce(
        (sum, r) =>
          sum + toNonNeg(r?.peso_refugo_kg ?? r?.pesoRefugoKg ?? r?.peso_kg, 0),
        0
      )
    : toNonNeg(refugosPontaTelhas, 0);

  const kgSucataCD =
    sucataRealCDKg !== null && sucataRealCDKg !== undefined
      ? toNonNeg(sucataRealCDKg, 0)
      : (Array.isArray(movimentacoesSucata) ? movimentacoesSucata : []).reduce((sum, m) => {
          if (!m || typeof m !== "object") return sum;
          const isDescarteCD =
            m.tipo_movimentacao === "descarte_cd" ||
            (m.tipo_movimentacao === "deposito_sucata" && m.fabrica === "corte_dobra");
          if (!isDescarteCD) return sum;
          return sum + toNonNeg(m.peso_estimado_kg ?? m.peso_kg, 0);
        }, 0);

  const kgBonsTelhas = telhasFin.reduce(
    (sum, p) => sum + toNonNeg(calcularKgPedido(p), 0),
    0
  );
  const kgAcoProcessadoTotal =
    kgBonsTelhas + cdKgPeriodo + kgRefugoTelhas + kgSucataCD;

  const indiceGlobalSucataPct =
    kgAcoProcessadoTotal > 0
      ? round2(((kgRefugoTelhas + kgSucataCD) / kgAcoProcessadoTotal) * 100)
      : 0;

  // 5. OEE por fábrica e consolidado
  const oeeTelhas = calcularOeeFabrica({
    ordens: listaTelhas,
    taxaIdealPorHora: toNonNeg(params?.oee_telhas_m_hora, 360) || 360,
    kgRefugo: kgRefugoTelhas,
    setor: "telhas",
  });

  const oeeCD = calcularOeeFabrica({
    ordens: todasOrdensCD,
    taxaIdealPorHora: toNonNeg(params?.oee_cd_ton_hora, 1.5) || 1.5,
    kgRefugo: kgSucataCD,
    setor: "cd",
  });

  const totalPlanejadoSeg = oeeTelhas.tempoPlanejadoSeg + oeeCD.tempoPlanejadoSeg;
  const oeeGlobalPct =
    totalPlanejadoSeg > 0
      ? round1(
          (oeeTelhas.oeePct * oeeTelhas.tempoPlanejadoSeg +
            oeeCD.oeePct * oeeCD.tempoPlanejadoSeg) /
            totalPlanejadoSeg
        )
      : 0;

  // 6. Parque de máquinas
  const parqueMaquinas = calcularStatusParqueMaquinas({
    filialAtiva,
    ordensTelhas: listaTelhas,
    ordensCD: listaCD,
    ordensDesbobinadeira: listaDesb,
  });

  // 7. Alertas críticos priorizados (caçambas >=85%, manutenções vencidas, insumos críticos)
  const alertasCriticos = [];

  for (const c of Array.isArray(cacambas) ? cacambas : []) {
    if (!c || c.status === "retirada") continue;
    const lot = calcularLotacaoCacamba(c);
    if (lot.precisaTroca) {
      const excedida = lot.lotacaoPct >= 100;
      alertasCriticos.push({
        id: `cacamba-${c.id || c.codigo || alertasCriticos.length}`,
        categoria: "cacamba",
        frente: "cacambas",
        severidade: excedida ? "critica" : "alta",
        prioridade: excedida ? 1 : 2,
        titulo: `Caçamba ${c.codigo || c.nome || ""} com ${lot.lotacaoPct}% de lotação`.trim(),
        detalhe: excedida
          ? "Capacidade excedida — bloqueio preventivo e troca imediata."
          : `Lotação >= ${SCRAP_THRESHOLDS.CACAMBA_CRITICA_PCT}% — solicitar troca.`,
      });
    }
  }

  const rawManutencoes = Array.isArray(manutencoes)
    ? manutencoes
    : Array.isArray(manutencoes?.itens)
      ? manutencoes.itens
      : [];
  const manutAvaliadas =
    rawManutencoes.length > 0 && rawManutencoes.some((m) => m?.usoConsumidoPct === undefined)
      ? avaliarManutencoesEFerramentas(rawManutencoes, hojeISO).itens
      : rawManutencoes;

  for (const m of manutAvaliadas) {
    if (!m || m.status !== "vencida") continue;
    alertasCriticos.push({
      id: `manut-${m.id || m.ferramenta || alertasCriticos.length}`,
      categoria: "manutencao",
      frente: "saude",
      severidade: "critica",
      prioridade: 1,
      titulo: `Manutenção/Afiação vencida: ${m.ferramenta || m.maquina || "Ferramenta"}`,
      detalhe:
        m.usoConsumidoPct > 0
          ? `Vida útil consumida: ${m.usoConsumidoPct}% (${m.maquina || "Geral"}).`
          : `Prazo preventivo vencido (${m.maquina || "Geral"}).`,
    });
  }

  const rawAutonomia = Array.isArray(autonomiaInsumos)
    ? autonomiaInsumos
    : Array.isArray(autonomiaInsumos?.itens)
      ? autonomiaInsumos.itens
      : [];

  for (const ins of rawAutonomia) {
    if (!ins || ins.status !== "critico") continue;
    alertasCriticos.push({
      id: `insumo-${ins.insumo || alertasCriticos.length}`,
      categoria: "insumo",
      frente: "saude",
      severidade: "critica",
      prioridade: 1,
      titulo: `Insumo crítico: ${ins.insumo}`,
      detalhe:
        ins.diasAutonomia !== null && ins.diasAutonomia !== undefined
          ? `Autonomia de ${ins.diasAutonomia} dia(s) (saldo ${ins.estoqueReal} ${ins.unidadeMedida || ""}).`.trim()
          : `Saldo abaixo do ponto de ressuprimento (${ins.estoqueReal} ${ins.unidadeMedida || ""}).`.trim(),
    });
  }

  alertasCriticos.sort((a, b) => {
    if (a.prioridade !== b.prioridade) return a.prioridade - b.prioridade;
    return a.categoria.localeCompare(b.categoria);
  });

  return {
    telhasMetrosHoje,
    telhasMetrosPeriodo,
    metaTelhasM,
    pctMetaTelhas,
    pctMetaTelhasVisual,
    cdTonHoje,
    cdTonPeriodo,
    metaCDTon,
    pctMetaCD,
    pctMetaCDVisual,
    oeeGlobalPct,
    oeeTelhas,
    oeeCD,
    parqueMaquinas,
    indiceGlobalSucataPct,
    kgRefugoTelhas: round2(kgRefugoTelhas),
    kgSucataCD: round2(kgSucataCD),
    kgAcoProcessadoTotal: round2(kgAcoProcessadoTotal),
    alertasCriticos,
  };
}
