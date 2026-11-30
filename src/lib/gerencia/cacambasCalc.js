import { SCRAP_THRESHOLDS } from "./scrapMethod.js";

/**
 * Valores padrão de referência para venda de sucata metálica (R$/kg).
 * Alinhados a DEFAULT_GERENCIA_PARAMS e às faixas de mercado da AJL Ferro e Aço.
 */
export const PRECOS_SUCATA_PADRAO = Object.freeze({
  carbono: 0.85,
  galvalume: 0.75,
  prepintado: 0.65,
  mista: 0.6,
});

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
  if (!Number.isFinite(n) || n < 0) return fallback;
  return n;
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

function normalizarTexto(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Sugere o preço de venda (R$/kg) da sucata conforme a classe/liga segregada (Pilar S).
 * @param {string} tipoSucata
 * @param {Record<string, any>} [params]
 * @returns {number}
 */
export function sugerirPrecoSucataPorTipo(tipoSucata, params = {}) {
  const t = normalizarTexto(tipoSucata);

  const precoCarbono = toNonNeg(
    params?.preco_sucata_carbono_kg ?? params?.carbono,
    PRECOS_SUCATA_PADRAO.carbono
  );
  const precoGalvalume = toNonNeg(
    params?.preco_sucata_galvalume_kg ?? params?.galvalume,
    PRECOS_SUCATA_PADRAO.galvalume
  );
  const precoPrepintado = toNonNeg(
    params?.preco_sucata_prepintado_kg ?? params?.prepintado,
    PRECOS_SUCATA_PADRAO.prepintado
  );
  const precoMista = toNonNeg(
    params?.preco_sucata_mista_kg ?? params?.mista,
    PRECOS_SUCATA_PADRAO.mista
  );

  if (t.includes("carbono") || t.includes("ff") || t.includes("fq") || t.includes("preta")) {
    return precoCarbono;
  }
  if (t.includes("pint") || t.includes("pp")) {
    return precoPrepintado;
  }
  if (t.includes("galv") || t.includes("gl") || t.includes("gv") || t.includes("zinc")) {
    return precoGalvalume;
  }
  if (t.includes("mist") || t.includes("cavaco") || t.includes("refilo")) {
    return precoMista;
  }
  return precoGalvalume;
}

/**
 * Calcula a lotação percentual, barra visual (capped em 100%), nível de alerta e necessidade de troca.
 * @param {Record<string, any>} [input]
 * @returns {{ lotacaoPct: number, barraVisualPct: number, nivelAlerta: 'normal'|'atencao'|'critica'|'excedida', precisaTroca: boolean, pesoEstimadoKg: number, capacidadeMaxKg: number }}
 */
export function calcularLotacaoCacamba(input = {}) {
  const src = input && typeof input === "object" ? input : {};
  const pesoEstimadoKg = toNonNeg(src.pesoEstimadoKg ?? src.peso_estimado_kg, 0);
  const capacidadeRaw = toNumber(src.capacidadeMaxKg ?? src.capacidade_max_kg, 0);
  const capacidadeMaxKg = Number.isFinite(capacidadeRaw) && capacidadeRaw > 0 ? capacidadeRaw : 0;

  if (capacidadeMaxKg <= 0) {
    return {
      lotacaoPct: 0,
      barraVisualPct: 0,
      nivelAlerta: "normal",
      precisaTroca: false,
      pesoEstimadoKg: round3(pesoEstimadoKg),
      capacidadeMaxKg: 0,
    };
  }

  const lotacaoPct = round1((pesoEstimadoKg / capacidadeMaxKg) * 100);
  const barraVisualPct = Math.min(100, Math.max(0, lotacaoPct));

  let nivelAlerta = "normal";
  if (lotacaoPct >= 100) {
    nivelAlerta = "excedida";
  } else if (lotacaoPct >= SCRAP_THRESHOLDS.CACAMBA_CRITICA_PCT) {
    nivelAlerta = "critica";
  } else if (lotacaoPct >= SCRAP_THRESHOLDS.CACAMBA_ATENCAO_PCT) {
    nivelAlerta = "atencao";
  }

  return {
    lotacaoPct,
    barraVisualPct,
    nivelAlerta,
    precisaTroca: lotacaoPct >= SCRAP_THRESHOLDS.CACAMBA_CRITICA_PCT,
    pesoEstimadoKg: round3(pesoEstimadoKg),
    capacidadeMaxKg: round3(capacidadeMaxKg),
  };
}

/**
 * Concilia o ticket da balança rodoviária (peso real vs estimado) e apura receita recuperada (Pilares R e A).
 * @param {Record<string, any>} [input]
 * @returns {{ valido: boolean, erro: string|null, pesoRealKg: number, pesoEstimadoKg: number, divergenciaKg: number, divergenciaPct: number|null, statusConciliacao: 'conciliado'|'divergente'|'sem_estimativa', receitaRecuperadaR: number, taxaRecuperacaoPct: number|null }}
 */
export function conciliarTicketBalanca(input = {}) {
  const src = input && typeof input === "object" ? input : {};

  const rawBruto = src.pesoBrutoKg ?? src.peso_bruto_kg;
  const rawTara = src.taraKg ?? src.tara_kg;
  const rawReal = src.pesoRealKg ?? src.peso_real_kg;

  const hasBrutoOuTara =
    (rawBruto !== undefined && rawBruto !== null && rawBruto !== "") ||
    (rawTara !== undefined && rawTara !== null && rawTara !== "");

  const erroBase = (erro) => ({
    valido: false,
    erro,
    pesoRealKg: 0,
    pesoEstimadoKg: 0,
    divergenciaKg: 0,
    divergenciaPct: null,
    statusConciliacao: "sem_estimativa",
    receitaRecuperadaR: 0,
    taxaRecuperacaoPct: null,
  });

  let pesoRealKg = 0;

  if (hasBrutoOuTara) {
    const bruto = toNumber(rawBruto, NaN);
    const tara = toNumber(rawTara, NaN);
    if (!Number.isFinite(bruto) || !Number.isFinite(tara)) {
      return erroBase("Informe peso bruto e tara numéricos válidos.");
    }
    if (tara < 0) {
      return erroBase("Tara da balança não pode ser negativa.");
    }
    if (bruto <= tara) {
      return erroBase("Peso bruto deve ser estritamente maior que a tara da balança.");
    }
    pesoRealKg = round3(bruto - tara);
  } else {
    const real = toNumber(rawReal, NaN);
    if (!Number.isFinite(real) || real <= 0) {
      return erroBase("Informe peso líquido real positivo ou peso bruto e tara válidos.");
    }
    pesoRealKg = round3(real);
  }

  const rawPrecoVenda = src.precoVendaKg ?? src.preco_venda_kg;
  const precoVendaKg =
    rawPrecoVenda === undefined || rawPrecoVenda === null || rawPrecoVenda === ""
      ? 0
      : toNumber(rawPrecoVenda, NaN);

  if (!Number.isFinite(precoVendaKg) || precoVendaKg < 0) {
    return erroBase("Preço de venda por kg inválido ou negativo.");
  }

  const rawTolerancia = src.toleranciaPct ?? src.tolerancia_pct;
  const toleranciaPct =
    rawTolerancia === undefined || rawTolerancia === null || rawTolerancia === ""
      ? SCRAP_THRESHOLDS.BALANCA_TOLERANCIA_PCT
      : toNonNeg(rawTolerancia, SCRAP_THRESHOLDS.BALANCA_TOLERANCIA_PCT);

  const pesoEstimadoKg = round3(toNonNeg(src.pesoEstimadoKg ?? src.peso_estimado_kg, 0));
  const custoMateriaPrimaKg = toNonNeg(
    src.custoMateriaPrimaKg ?? src.custo_materia_prima_kg,
    0
  );

  let divergenciaKg = round3(pesoRealKg);
  let divergenciaPct = null;
  let statusConciliacao = "sem_estimativa";

  if (pesoEstimadoKg > 0) {
    divergenciaKg = round3(pesoRealKg - pesoEstimadoKg);
    divergenciaPct = round2(((pesoRealKg - pesoEstimadoKg) / pesoEstimadoKg) * 100);
    statusConciliacao =
      Math.abs(divergenciaPct) > toleranciaPct ? "divergente" : "conciliado";
  }

  const receitaRecuperadaR = round2(pesoRealKg * precoVendaKg);
  const valorMateriaPrimaPerdida = pesoRealKg * custoMateriaPrimaKg;
  const taxaRecuperacaoPct =
    custoMateriaPrimaKg > 0 && valorMateriaPrimaPerdida > 0
      ? round2((receitaRecuperadaR / valorMateriaPrimaPerdida) * 100)
      : null;

  return {
    valido: true,
    erro: null,
    pesoRealKg,
    pesoEstimadoKg,
    divergenciaKg,
    divergenciaPct,
    statusConciliacao,
    receitaRecuperadaR,
    taxaRecuperacaoPct,
  };
}

/**
 * Consolida indicadores operacionais e financeiros de caçambas e tickets de sucata.
 * @param {{ cacambas?: any[], tickets?: any[], movimentacoes?: any[] }} [input]
 */
export function resumirCacambasESucata({ cacambas = [], tickets = [], movimentacoes = [] } = {}) {
  const listaCacambas = Array.isArray(cacambas) ? cacambas : [];
  const listaBrutaTickets =
    Array.isArray(tickets) && tickets.length > 0
      ? tickets
      : Array.isArray(movimentacoes)
        ? movimentacoes
        : [];

  const listaTickets = listaBrutaTickets.filter((t) => {
    if (!t || typeof t !== "object") return false;
    if (t.tipo_movimentacao) {
      return t.tipo_movimentacao === "ticket_pesagem";
    }
    const peso = toNumber(t.peso_real_kg ?? t.pesoRealKg, 0);
    const rec = toNumber(t.receita_recuperada_r ?? t.receitaRecuperadaR, 0);
    return peso > 0 || rec > 0;
  });

  let totalEstimadoPendenteKg = 0;
  let cacambasCriticas = 0;
  let cacambasComTrocaSolicitada = 0;

  const porFabrica = {
    telhas: { cacambas: 0, pesoEstimadoKg: 0, criticas: 0, receitaRecuperadaR: 0, pesoRealVendidoKg: 0 },
    corte_dobra: { cacambas: 0, pesoEstimadoKg: 0, criticas: 0, receitaRecuperadaR: 0, pesoRealVendidoKg: 0 },
    ambas: { cacambas: 0, pesoEstimadoKg: 0, criticas: 0, receitaRecuperadaR: 0, pesoRealVendidoKg: 0 },
  };

  for (const c of listaCacambas) {
    if (!c || typeof c !== "object") continue;
    const lot = calcularLotacaoCacamba(c);
    const retirada = c.status === "retirada";
    const fab = c.fabrica === "corte_dobra" ? "corte_dobra" : c.fabrica === "ambas" ? "ambas" : "telhas";

    porFabrica[fab].cacambas += 1;
    if (!retirada) {
      totalEstimadoPendenteKg += lot.pesoEstimadoKg;
      porFabrica[fab].pesoEstimadoKg = round3(porFabrica[fab].pesoEstimadoKg + lot.pesoEstimadoKg);
    }
    if (lot.precisaTroca && !retirada) {
      cacambasCriticas += 1;
      porFabrica[fab].criticas += 1;
    }
    if (c.status === "troca_solicitada" || c.status === "aguardando_pesagem") {
      cacambasComTrocaSolicitada += 1;
    }
  }

  let receitaTotalRecuperadaR = 0;
  let pesoRealVendidoKg = 0;
  let somaAbsDivergenciaPct = 0;
  let countComEstimativa = 0;
  let ticketsDivergentes = 0;

  for (const t of listaTickets) {
    const pesoReal = toNonNeg(t.peso_real_kg ?? t.pesoRealKg, 0);
    const precoVenda = toNonNeg(t.preco_venda_kg ?? t.precoVendaKg, 0);
    const receitaRaw = toNumber(t.receita_recuperada_r ?? t.receitaRecuperadaR, NaN);
    const receita = Number.isFinite(receitaRaw) && receitaRaw >= 0
      ? receitaRaw
      : round2(pesoReal * precoVenda);

    const fab = t.fabrica === "corte_dobra" ? "corte_dobra" : "telhas";
    pesoRealVendidoKg += pesoReal;
    receitaTotalRecuperadaR += receita;
    porFabrica[fab].pesoRealVendidoKg = round3(porFabrica[fab].pesoRealVendidoKg + pesoReal);
    porFabrica[fab].receitaRecuperadaR = round2(porFabrica[fab].receitaRecuperadaR + receita);

    const statusConc = t.status_conciliacao ?? t.statusConciliacao;
    const divPct = toNumber(t.divergencia_pct ?? t.divergenciaPct, NaN);
    const pesoEst = toNonNeg(t.peso_estimado_kg ?? t.pesoEstimadoKg, 0);

    if (
      statusConc !== "sem_estimativa" &&
      Number.isFinite(divPct) &&
      (pesoEst > 0 || statusConc === "conciliado" || statusConc === "divergente")
    ) {
      somaAbsDivergenciaPct += Math.abs(divPct);
      countComEstimativa += 1;
    }
    if (statusConc === "divergente") {
      ticketsDivergentes += 1;
    }
  }

  return {
    totalEstimadoPendenteKg: round3(totalEstimadoPendenteKg),
    cacambasCriticas,
    cacambasComTrocaSolicitada,
    receitaTotalRecuperadaR: round2(receitaTotalRecuperadaR),
    pesoRealVendidoKg: round3(pesoRealVendidoKg),
    divergenciaMediaPct: countComEstimativa > 0 ? round2(somaAbsDivergenciaPct / countComEstimativa) : 0,
    totalTickets: listaTickets.length,
    ticketsDivergentes,
    porFabrica,
  };
}
