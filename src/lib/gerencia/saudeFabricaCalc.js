import { SCRAP_THRESHOLDS } from "./scrapMethod.js";
import {
  isBobinaAberta,
  calcMetrosDisponiveis,
  normalizarEspessura,
} from "../bobinaStatusHelper.js";
import { calcularMetrosPedido } from "../metrosHelper.js";

/**
 * Limites padrão de segurança por espessura (Ponto de Ressuprimento em KG).
 * Espelha src/lib/alertaSuprimentosHelper.js mantendo módulo 100% puro.
 */
export const LIMITES_PADRAO_ESPESSURA = Object.freeze({
  "0,43": Object.freeze({ minimo_kg: 3000, setor: "telha", label: "Chapa 28 (0,43mm)" }),
  "0,50": Object.freeze({ minimo_kg: 3000, setor: "telha", label: "Chapa 26 (0,50mm)" }),
  "0,65": Object.freeze({ minimo_kg: 1500, setor: "telha", label: "Chapa 24 (0,65mm)" }),
  "0,80": Object.freeze({ minimo_kg: 1000, setor: "telha", label: "Chapa 22 (0,80mm)" }),
  "1,25": Object.freeze({ minimo_kg: 2000, minimo_chapas: 25, setor: "cd", label: "Chapa 18 (1,25mm)" }),
  "1,55": Object.freeze({ minimo_kg: 2000, minimo_chapas: 20, setor: "cd", label: "Chapa 16 (1,55mm)" }),
  "1,95": Object.freeze({ minimo_kg: 2500, minimo_chapas: 20, setor: "cd", label: "Chapa 14 (1,95mm)" }),
  "2,25": Object.freeze({ minimo_kg: 2000, minimo_chapas: 15, setor: "cd", label: "Chapa 13 (2,25mm)" }),
  "2,65": Object.freeze({ minimo_kg: 2000, minimo_chapas: 15, setor: "cd", label: "Chapa 12 (2,65mm)" }),
  "3,00": Object.freeze({ minimo_kg: 1500, minimo_chapas: 10, setor: "cd", label: 'Chapa 1/8" (3,00mm)' }),
  "4,75": Object.freeze({ minimo_kg: 1500, minimo_chapas: 8, setor: "cd", label: 'Chapa 3/16" (4,75mm)' }),
  "6,35": Object.freeze({ minimo_kg: 1500, minimo_chapas: 5, setor: "cd", label: 'Chapa 1/4" (6,35mm)' }),
});

const MS_PER_DAY = 86400000;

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

function parseUTCDateMs(val) {
  if (val === null || val === undefined || val === "") return null;
  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return null;
    return Date.UTC(val.getUTCFullYear(), val.getUTCMonth(), val.getUTCDate());
  }
  const str = String(val).trim();
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    const y = Number(match[1]);
    const m = Number(match[2]);
    const d = Number(match[3]);
    if (m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return Date.UTC(y, m - 1, d);
    }
  }
  const parsed = new Date(str);
  if (Number.isNaN(parsed.getTime())) return null;
  return Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth(), parsed.getUTCDate());
}

function getTodayUTCMs(dataReferencia) {
  const refMs = parseUTCDateMs(dataReferencia);
  if (refMs !== null) return refMs;
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
}

function parseTimeToSeconds(val) {
  if (val === null || val === undefined || val === "") return null;
  const s = String(val).trim();
  const hm = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (hm) {
    return Number(hm[1]) * 3600 + Number(hm[2]) * 60 + Number(hm[3] || 0);
  }
  const dt = new Date(s);
  if (!Number.isNaN(dt.getTime())) {
    return Math.floor(dt.getTime() / 1000);
  }
  return null;
}

/**
 * Avalia cronograma preventivo de máquinas e afiação de navalhas/ferramentas (Pilar P — TPM).
 * @param {any[]} [itens]
 * @param {string|Date|null} [dataReferencia]
 */
export function avaliarManutencoesEFerramentas(itens = [], dataReferencia = null) {
  const lista = Array.isArray(itens) ? itens : [];
  const refMs = getTodayUTCMs(dataReferencia);

  const enriched = lista
    .filter((item) => item && typeof item === "object")
    .map((item) => {
      const criterio = item.criterio_controle ?? item.criterioControle ?? "hibrido";
      const intervaloDias = toNonNeg(item.intervalo_dias ?? item.intervaloDias, 0);
      const intervaloUso = toNonNeg(
        item.intervalo_uso ??
          item.intervaloUso ??
          item.intervalo_toneladas ??
          item.intervaloToneladas,
        0
      );

      const usoUltima = toNonNeg(item.uso_ultima_execucao ?? item.usoUltimaExecucao, 0);
      const usoAtual = toNonNeg(item.uso_atual ?? item.usoAtual, 0);
      const usoDesdeUltimaExplicito =
        item.toneladas_desde_ultima ??
        item.toneladasDesdeUltima ??
        item.uso_desde_ultima ??
        item.usoDesdeUltima;

      const usoAcumulado =
        usoDesdeUltimaExplicito !== undefined && usoDesdeUltimaExplicito !== null
          ? toNonNeg(usoDesdeUltimaExplicito, 0)
          : Math.max(0, round2(usoAtual - usoUltima));

      const pctUso = intervaloUso > 0 ? round1((usoAcumulado / intervaloUso) * 100) : 0;
      const usoRestante =
        intervaloUso > 0 ? Math.max(0, round2(intervaloUso - usoAcumulado)) : null;

      const dataUltimaMs = parseUTCDateMs(
        item.data_ultima_execucao ?? item.ultima_execucao_data ?? item.dataUltimaExecucao
      );
      let dataProximaMs = parseUTCDateMs(
        item.data_proxima_prevista ?? item.proxima_execucao_data ?? item.dataProximaPrevista
      );
      if (dataProximaMs === null && dataUltimaMs !== null && intervaloDias > 0) {
        dataProximaMs = dataUltimaMs + intervaloDias * MS_PER_DAY;
      }

      const diasRestantes =
        dataProximaMs !== null ? Math.floor((dataProximaMs - refMs) / MS_PER_DAY) : null;
      const diasDecorridos =
        dataUltimaMs !== null ? Math.max(0, Math.floor((refMs - dataUltimaMs) / MS_PER_DAY)) : null;

      let pctDias = 0;
      if (intervaloDias > 0) {
        if (diasDecorridos !== null) {
          pctDias = round1((diasDecorridos / intervaloDias) * 100);
        } else if (diasRestantes !== null) {
          pctDias = round1(((intervaloDias - diasRestantes) / intervaloDias) * 100);
        }
      }

      let usoConsumidoPct = 0;
      if (criterio === "uso") {
        usoConsumidoPct = pctUso;
      } else if (criterio === "dias") {
        usoConsumidoPct = pctDias;
      } else {
        const candidatos = [];
        if (intervaloUso > 0) candidatos.push(pctUso);
        if (intervaloDias > 0) candidatos.push(pctDias);
        usoConsumidoPct = candidatos.length > 0 ? Math.max(...candidatos) : 0;
      }
      usoConsumidoPct = Math.max(0, usoConsumidoPct);

      const consideraUso = criterio !== "dias" && intervaloUso > 0;
      const consideraDias = criterio !== "uso";

      const vencidaPorUso = consideraUso && pctUso >= 100;
      const vencidaPorDias =
        consideraDias &&
        (diasRestantes !== null
          ? diasRestantes < 0
          : intervaloDias > 0 && pctDias > 100);

      const atencaoPorUso =
        consideraUso && pctUso >= SCRAP_THRESHOLDS.NAVALHA_ATENCAO_PCT;
      const atencaoPorDias =
        consideraDias &&
        ((diasRestantes !== null && diasRestantes <= 7) ||
          (intervaloDias > 0 && pctDias >= SCRAP_THRESHOLDS.NAVALHA_ATENCAO_PCT));

      let status = "em_dia";
      if (item.status === "em_manutencao") {
        status = "em_manutencao";
      } else if (vencidaPorUso || vencidaPorDias) {
        status = "vencida";
      } else if (atencaoPorUso || atencaoPorDias) {
        status = "atencao";
      }

      return {
        ...item,
        status,
        usoAcumulado,
        usoConsumidoPct,
        diasRestantes,
        usoRestante,
      };
    });

  const ordemStatus = { vencida: 0, atencao: 1, em_manutencao: 2, em_dia: 3 };
  enriched.sort((a, b) => {
    const diffS = (ordemStatus[a.status] ?? 9) - (ordemStatus[b.status] ?? 9);
    if (diffS !== 0) return diffS;
    return b.usoConsumidoPct - a.usoConsumidoPct;
  });

  const resumo = {
    total: enriched.length,
    emDia: enriched.filter((i) => i.status === "em_dia").length,
    atencao: enriched.filter((i) => i.status === "atencao").length,
    vencidas: enriched.filter((i) => i.status === "vencida").length,
    emManutencao: enriched.filter((i) => i.status === "em_manutencao").length,
    afiacoesVencidas: enriched.filter(
      (i) => i.status === "vencida" && i.tipo === "afiacao_navalha"
    ).length,
  };

  return { itens: enriched, resumo };
}

/**
 * Rastreia bobinas abertas (não arquivadas) com saldo real após reserva/pré-baixa e metragem restante.
 * @param {{ bobinas?: any[], preBaixaMap?: Record<string, number>, ordens?: any[], statusMap?: Record<string, any>, dataReferencia?: string|Date|null }} [input]
 */
export function rastrearBobinasAbertas({
  bobinas = [],
  preBaixaMap = {},
  ordens = [],
  statusMap = {},
  dataReferencia = null,
} = {}) {
  const listaBobinas = Array.isArray(bobinas) ? bobinas : [];
  const listaOrdens = Array.isArray(ordens) ? ordens : [];
  const refMs = getTodayUTCMs(dataReferencia);

  const abertas = [];

  for (const b of listaBobinas) {
    if (!b || typeof b !== "object" || b.arquivada) continue;

    const pesoAtualKg = toNonNeg(b.peso_kg ?? b.peso_atual_kg, 0);
    const bNorm =
      b.peso_kg !== undefined && b.peso_kg !== null && Number(b.peso_kg) > 0
        ? b
        : { ...b, peso_kg: pesoAtualKg };
    if (!isBobinaAberta(bNorm, statusMap)) continue;

    const pesoInicialRaw = toNumber(b.peso_inicial ?? b.pesoInicial, NaN);
    const pesoInicialKg =
      Number.isFinite(pesoInicialRaw) && pesoInicialRaw > 0
        ? round2(pesoInicialRaw)
        : round2(pesoAtualKg);

    const reservaKg = b.reservada
      ? b.reserva_tipo === "parcial"
        ? toNonNeg(b.reserva_kg, 0)
        : pesoAtualKg
      : 0;

    const preBaixaKg = round2(
      toNonNeg(preBaixaMap?.[b.id] ?? preBaixaMap?.[b.codigo], 0)
    );

    const disponivelRealKg = Math.max(
      0,
      round2(pesoAtualKg - reservaKg - preBaixaKg)
    );

    const metrosRestantes = calcMetrosDisponiveis(bNorm, disponivelRealKg) ?? 0;

    const espessuraRaw =
      b.espessura_mm ?? b.chapa ?? b.espessura_utilizada ?? b.espessura_real;
    const espessuraParsed = toNumber(espessuraRaw, 0);
    const espessuraNorm = !espessuraParsed && espessuraRaw ? normalizarEspessura(espessuraRaw) : null;
    const espessuraMm =
      espessuraParsed > 0
        ? espessuraParsed
        : espessuraNorm
          ? toNumber(espessuraNorm, 0.43)
          : 0.43;

    const dataAberturaMs = parseUTCDateMs(
      b.data_abertura ?? b.data_recebimento ?? b.created_date ?? b.updated_date
    );
    const diasAberta =
      dataAberturaMs !== null
        ? Math.max(0, Math.floor((refMs - dataAberturaMs) / MS_PER_DAY))
        : null;

    const ordensBobina = listaOrdens
      .filter(
        (o) =>
          o &&
          (o.bobina_id === b.id ||
            o.bobina_superior_id === b.id ||
            o.bobina_inferior_id === b.id ||
            o.bobina_superior === b.id ||
            o.bobina_inferior === b.id ||
            (b.codigo && o.bobina_codigo === b.codigo))
      )
      .sort((a, c) => {
        const dA = String(a.data_finalizacao || a.data || a.created_date || "");
        const dC = String(c.data_finalizacao || c.data || c.created_date || "");
        return dC.localeCompare(dA);
      });

    abertas.push({
      id: b.id,
      codigo: b.codigo || "S/C",
      cor: b.cor || "",
      qualidade: b.qualidade || "",
      unidade: b.unidade || "Matriz AJL",
      setor: b.setor || "telhas",
      status: b.status || "Aberta",
      espessuraMm,
      pesoInicialKg,
      pesoAtualKg: round2(pesoAtualKg),
      reservaKg: round2(reservaKg),
      preBaixaKg,
      disponivelRealKg,
      metrosRestantes,
      diasAberta,
      ultimaOp: ordensBobina[0] || null,
    });
  }

  abertas.sort((a, b) => {
    if (a.disponivelRealKg !== b.disponivelRealKg) {
      return a.disponivelRealKg - b.disponivelRealKg;
    }
    return (b.diasAberta ?? -1) - (a.diasAberta ?? -1);
  });

  return abertas;
}

/**
 * Cruza produção finalizada (Telhas em m e Corte & Dobra em ton) com horas extras registradas.
 * @param {{ pedidosTelhas?: any[], ordensCD?: any[], ordensDesbobinadeira?: any[], horasExtras?: any[], cargaHorariaNormalDiaH?: number }} [input]
 */
export function calcularProdutividadeVsHorasExtras({
  pedidosTelhas = [],
  ordensCD = [],
  ordensDesbobinadeira = [],
  horasExtras = [],
  cargaHorariaNormalDiaH = 8.8,
} = {}) {
  const cargaDia = toNonNeg(cargaHorariaNormalDiaH, 8.8);
  const mapaDias = new Map();

  const ensureDia = (dataStr) => {
    if (!mapaDias.has(dataStr)) {
      mapaDias.set(dataStr, {
        data: dataStr,
        telhasM: 0,
        cdKg: 0,
        extraSeg: 0,
      });
    }
    return mapaDias.get(dataStr);
  };

  let producaoTelhasM = 0;
  for (const p of Array.isArray(pedidosTelhas) ? pedidosTelhas : []) {
    if (!p || p.status !== "finalizado") continue;
    const m = Math.max(0, toNonNeg(calcularMetrosPedido(p), 0));
    producaoTelhasM += m;
    const dataStr = String(p.data_finalizacao || p.data || p.created_date || "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(dataStr)) {
      ensureDia(dataStr).telhasM += m;
    }
  }

  let producaoCDKg = 0;
  const todasCD = [
    ...(Array.isArray(ordensCD) ? ordensCD : []),
    ...(Array.isArray(ordensDesbobinadeira) ? ordensDesbobinadeira : []),
  ];
  for (const o of todasCD) {
    if (!o || o.status !== "finalizado") continue;
    const kg = toNonNeg(o.peso_real_balanca_kg ?? o.peso_kg ?? o.kg_estimado, 0);
    producaoCDKg += kg;
    const dataStr = String(o.data_finalizacao || o.data || o.created_date || "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(dataStr)) {
      ensureDia(dataStr).cdKg += kg;
    }
  }

  let totalExtraSeg = 0;
  for (const h of Array.isArray(horasExtras) ? horasExtras : []) {
    if (!h || typeof h !== "object") continue;
    let extraSeg = toNonNeg(h.duracao_extra_seg ?? h.duracaoExtraSeg, 0);
    if (extraSeg <= 0 && h.inicio_hora_extra && h.fim_hora_extra) {
      const ini = parseTimeToSeconds(h.inicio_hora_extra);
      const fim = parseTimeToSeconds(h.fim_hora_extra);
      if (ini !== null && fim !== null && fim > ini) {
        extraSeg = fim - ini;
      }
    }
    const temExtra = h.tem_hora_extra === true || extraSeg > 0;
    if (!temExtra || extraSeg <= 0) continue;

    totalExtraSeg += extraSeg;
    const dataStr = String(h.data || h.created_date || "").slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(dataStr)) {
      ensureDia(dataStr).extraSeg += extraSeg;
    }
  }

  const serieDiaria = Array.from(mapaDias.values())
    .sort((a, b) => a.data.localeCompare(b.data))
    .map((d) => {
      const horasExtrasH = round2(d.extraSeg / 3600);
      const horasTotaisH = round2(cargaDia + horasExtrasH);
      const cdTon = round3(d.cdKg / 1000);
      const telhasM = round2(d.telhasM);
      return {
        data: d.data,
        telhasM,
        cdTon,
        horasExtrasH,
        horasTotaisH,
        produtividadeTelhasMH: horasTotaisH > 0 ? round2(telhasM / horasTotaisH) : 0,
        produtividadeCDTonH: horasTotaisH > 0 ? round3(cdTon / horasTotaisH) : 0,
      };
    });

  const horasExtrasTotaisH = round2(totalExtraSeg / 3600);
  const producaoCDTon = round3(producaoCDKg / 1000);
  const producaoTelhasArred = round2(producaoTelhasM);
  const horasNormaisBaseH = round2(serieDiaria.length * cargaDia);
  const totalHorasBaseH = round2(horasNormaisBaseH + horasExtrasTotaisH);

  return {
    horasExtrasTotaisH,
    producaoTelhasM: producaoTelhasArred,
    producaoCDTon,
    produtividadePorHora: {
      telhasMPorHora: totalHorasBaseH > 0 ? round2(producaoTelhasArred / totalHorasBaseH) : 0,
      cdTonPorHora: totalHorasBaseH > 0 ? round3(producaoCDTon / totalHorasBaseH) : 0,
      telhasMPorHoraExtra:
        horasExtrasTotaisH > 0 ? round2(producaoTelhasArred / horasExtrasTotaisH) : 0,
      cdTonPorHoraExtra:
        horasExtrasTotaisH > 0 ? round3(producaoCDTon / horasExtrasTotaisH) : 0,
      horasNormaisBaseH,
      horasExtrasTotaisH,
      totalHorasBaseH,
    },
    serieDiaria,
  };
}

function classificarAutonomia({
  insumo,
  categoria,
  estoqueReal,
  unidadeMedida,
  consumoMedioDiario,
  minimoSeguranca = 0,
}) {
  const estoque = Math.max(0, round2(estoqueReal));
  const consumo = Math.max(0, round3(consumoMedioDiario));
  const abaixoMinimo = minimoSeguranca > 0 && estoque < minimoSeguranca;

  if (consumo <= 0) {
    return {
      insumo,
      categoria,
      estoqueReal: estoque,
      unidadeMedida,
      consumoMedioDiario: 0,
      diasAutonomia: null,
      status: "sem_consumo",
      minimoSeguranca,
      abaixoMinimo,
    };
  }

  const diasAutonomia = Math.floor((estoque / consumo) * 10) / 10;
  let status = "saudavel";
  if (diasAutonomia <= SCRAP_THRESHOLDS.AUTONOMIA_CRITICA_DIAS || abaixoMinimo) {
    status = "critico";
  } else if (diasAutonomia <= SCRAP_THRESHOLDS.AUTONOMIA_ATENCAO_DIAS) {
    status = "atencao";
  }

  return {
    insumo,
    categoria,
    estoqueReal: estoque,
    unidadeMedida,
    consumoMedioDiario: consumo,
    diasAutonomia,
    status,
    minimoSeguranca,
    abaixoMinimo,
  };
}

function dentroDaJanela(dataStr, refMs, janelaDias) {
  if (!dataStr) return true;
  const ms = parseUTCDateMs(dataStr);
  if (ms === null) return true;
  const diff = (refMs - ms) / MS_PER_DAY;
  return diff >= 0 && diff <= janelaDias;
}

/**
 * Calcula os dias de autonomia de insumos críticos (Bobinas por espessura, EPS, Cola PU e Filme).
 * Consumo zero retorna `diasAutonomia: null` e `status: "sem_consumo"` (nunca Infinity).
 */
export function calcularAutonomiaInsumos({
  bobinas = [],
  isopores = [],
  colas = [],
  filmes = [],
  preBaixaMap = {},
  usoIsopor = [],
  usosCola = [],
  consumosHistoricos = {},
  limitesConfig = LIMITES_PADRAO_ESPESSURA,
  janelaDias = 30,
  dataReferencia = null,
} = {}) {
  const janela = Math.max(1, toNonNeg(janelaDias, 30));
  const refMs = getTodayUTCMs(dataReferencia);
  const resultado = [];

  // 1. Bobinas agrupadas por espessura normalizada
  const bobinasPorEsp = new Map();
  for (const b of Array.isArray(bobinas) ? bobinas : []) {
    if (!b || typeof b !== "object" || b.arquivada) continue;
    const espRaw = b.espessura_utilizada ?? b.chapa ?? b.espessura_mm ?? b.espessura_real;
    const esp = normalizarEspessura(espRaw) || (espRaw ? String(espRaw).trim() : "Outras");

    if (!bobinasPorEsp.has(esp)) {
      bobinasPorEsp.set(esp, { estoqueReal: 0, consumoCadastrado: 0, minimoSeguranca: 0 });
    }
    const entry = bobinasPorEsp.get(esp);
    const peso = toNonNeg(b.peso_kg ?? b.peso_atual_kg, 0);
    const reserva = b.reservada
      ? b.reserva_tipo === "parcial"
        ? toNonNeg(b.reserva_kg, 0)
        : peso
      : 0;
    const preKg = toNonNeg(preBaixaMap?.[b.id] ?? preBaixaMap?.[b.codigo], 0);
    entry.estoqueReal += Math.max(0, peso - reserva - preKg);
    entry.consumoCadastrado += toNonNeg(b.consumo_diario_kg, 0);

    const estMin = toNonNeg(b.estoque_minimo_kg, 0);
    if (estMin > entry.minimoSeguranca) entry.minimoSeguranca = estMin;
  }

  for (const [esp, info] of bobinasPorEsp.entries()) {
    const cfg = limitesConfig?.[esp];
    const minimoSeg = cfg?.minimo_kg ?? info.minimoSeguranca ?? 0;
    const histMap = consumosHistoricos?.bobinas;
    const histPeriodoMap = consumosHistoricos?.porEspessuraKg;

    let consumoDiario = 0;
    if (histMap && histMap[esp] !== undefined) {
      consumoDiario = toNonNeg(histMap[esp], 0);
    } else if (histPeriodoMap && histPeriodoMap[esp] !== undefined) {
      consumoDiario = toNonNeg(histPeriodoMap[esp], 0) / janela;
    } else {
      consumoDiario = info.consumoCadastrado;
    }

    resultado.push(
      classificarAutonomia({
        insumo: cfg?.label || `Bobina ${esp}mm`,
        categoria: "bobina",
        estoqueReal: info.estoqueReal,
        unidadeMedida: "kg",
        consumoMedioDiario: consumoDiario,
        minimoSeguranca: minimoSeg,
      })
    );
  }

  // 2. EPS / Isopor (metros lineares)
  const listaIsopores = Array.isArray(isopores) ? isopores.filter(Boolean) : [];
  if (listaIsopores.length > 0 || consumosHistoricos?.eps !== undefined) {
    const estoqueEpsM = listaIsopores.reduce((sum, i) => {
      const mTotal = toNumber(i.metragem_total, NaN);
      if (Number.isFinite(mTotal) && mTotal >= 0) return sum + mTotal;
      return sum + toNonNeg(i.quantidade, 0) * 2;
    }, 0);

    let consumoEpsM = 0;
    if (typeof consumosHistoricos?.eps === "number") {
      consumoEpsM = toNonNeg(consumosHistoricos.eps, 0);
    } else if (consumosHistoricos?.eps && typeof consumosHistoricos.eps === "object") {
      consumoEpsM = Object.values(consumosHistoricos.eps).reduce(
        (s, v) => s + toNonNeg(v, 0),
        0
      );
    } else if (Array.isArray(usoIsopor) && usoIsopor.length > 0) {
      const totalUsadoM = usoIsopor.reduce((sum, u) => {
        if (!u || !dentroDaJanela(u.data_uso ?? u.data, refMs, janela)) return sum;
        const mDireto = toNumber(u.metragem_usada ?? u.metros, NaN);
        if (Number.isFinite(mDireto) && mDireto > 0) return sum + mDireto;
        return sum + toNonNeg(u.quantidade, 0) * 2;
      }, 0);
      consumoEpsM = totalUsadoM / janela;
    }

    resultado.push(
      classificarAutonomia({
        insumo: "EPS / Isopor",
        categoria: "eps",
        estoqueReal: estoqueEpsM,
        unidadeMedida: "m",
        consumoMedioDiario: consumoEpsM,
      })
    );
  }

  // 3. Cola PU (kg)
  const listaColas = Array.isArray(colas) ? colas.filter(Boolean) : [];
  if (listaColas.length > 0 || consumosHistoricos?.cola !== undefined) {
    const estoqueColaKg = listaColas.reduce((sum, c) => {
      const kgTotal = toNumber(c.kg_total, NaN);
      if (Number.isFinite(kgTotal) && kgTotal >= 0) return sum + kgTotal;
      const tambores = toNonNeg(c.tambores_qtd, 0) * (toNonNeg(c.tambor_peso_kg, 0) || 200);
      const sacos = toNonNeg(c.sacos_qtd, 0) * (toNonNeg(c.saco_peso_kg, 0) || 3.75);
      return sum + tambores + sacos;
    }, 0);

    let consumoColaKg = 0;
    if (consumosHistoricos?.cola !== undefined) {
      consumoColaKg = toNonNeg(consumosHistoricos.cola, 0);
    } else if (Array.isArray(usosCola) && usosCola.length > 0) {
      const totalUsadoKg = usosCola.reduce((sum, u) => {
        if (!u || !dentroDaJanela(u.data_uso ?? u.data, refMs, janela)) return sum;
        const kg = toNumber(u.kg_usados, NaN);
        if (Number.isFinite(kg) && kg >= 0) return sum + kg;
        return sum + toNonNeg(u.sacos_usados, 0) * 3.75;
      }, 0);
      consumoColaKg = totalUsadoKg / janela;
    }

    resultado.push(
      classificarAutonomia({
        insumo: "Cola PU",
        categoria: "cola",
        estoqueReal: estoqueColaKg,
        unidadeMedida: "kg",
        consumoMedioDiario: consumoColaKg,
      })
    );
  }

  // 4. Filme Protetor / Manta (opcional)
  const listaFilmes = Array.isArray(filmes) ? filmes.filter(Boolean) : [];
  if (listaFilmes.length > 0 || consumosHistoricos?.filme !== undefined) {
    const estoqueFilmeM = listaFilmes.reduce(
      (sum, f) => sum + toNonNeg(f.metragem_total ?? f.metros ?? f.quantidade ?? f.estoqueReal, 0),
      0
    );
    const consumoFilmeM =
      consumosHistoricos?.filme !== undefined
        ? toNonNeg(consumosHistoricos.filme, 0)
        : listaFilmes.reduce(
            (sum, f) => sum + toNonNeg(f.consumo_diario_m ?? f.consumo_diario, 0),
            0
          );

    resultado.push(
      classificarAutonomia({
        insumo: "Filme Protetor",
        categoria: "filme",
        estoqueReal: estoqueFilmeM,
        unidadeMedida: "m",
        consumoMedioDiario: consumoFilmeM,
      })
    );
  }

  return resultado;
}
