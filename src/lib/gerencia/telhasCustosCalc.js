/**
 * Motor de cálculo de custos, margem, refugo de ponta de bobina e comparativo
 * consumo real vs teórico do Barracão de Telhas e Painéis Termoacústicos (R3).
 *
 * Módulo puro (sem efeitos colaterais de DOM ou rede), 100% compatível com ESM.
 */
import { SCRAP_THRESHOLDS } from "./scrapMethod";
import {
  calcularMetrosPedido,
  calcKgDeMetros,
  calcMetrosDeKg,
} from "../metrosHelper";

export const DENSIDADE_ACO = 7.85;
export const SACO_COLA_KG = 3.75;
export const COMPRIMENTO_PLACA_EPS_M = 2.0;

export const DEFAULT_TELHAS_COST_PARAMS = Object.freeze({
  aco_gl_kg: 7.20,
  aco_gv_kg: 7.10,
  aco_pp_kg: 8.65,
  ipi_aco_pct: 3.25,
  espessura_padrao_mm: 0.43,
  largura_padrao_mm: 1200,
  cola_preco_kg: 28.00,
  cola_consumo_kg_m: 0.15,
  cola_fator_sanduiche: 2.0,
  eps_30mm_m: 13.50,
  eps_50mm_m: 19.50,
  eps_bandeja_m: 14.50,
  filme_preco_m: 1.80,
  operacional_hora: 60.00,
  operacional_metro: 0.85,
  venda_tp40_m: 46.00,
  venda_tp25_m: 44.00,
  venda_sanduiche_m: 98.00,
  venda_forro_m: 78.00,
});

export const MODELOS_TELHA_PADRAO = Object.freeze([
  Object.freeze({
    modelo: "TP40",
    tipoAco: "GL",
    folhasAco: 1,
    epsTipo: null,
    usaFatorSanduiche: false,
    camadasCola: 0,
    usaFilme: false,
    vendaKey: "venda_tp40_m",
  }),
  Object.freeze({
    modelo: "TP25",
    tipoAco: "GL",
    folhasAco: 1,
    epsTipo: null,
    usaFatorSanduiche: false,
    camadasCola: 0,
    usaFilme: false,
    vendaKey: "venda_tp25_m",
  }),
  Object.freeze({
    modelo: "Sanduíche",
    tipoAco: "GL",
    folhasAco: 2,
    epsTipo: "30mm",
    usaFatorSanduiche: true,
    camadasCola: 2,
    usaFilme: false,
    vendaKey: "venda_sanduiche_m",
  }),
  Object.freeze({
    modelo: "Forro",
    tipoAco: "GL",
    folhasAco: 1,
    epsTipo: "bandeja",
    usaFatorSanduiche: false,
    camadasCola: 1,
    usaFilme: true,
    vendaKey: "venda_forro_m",
  }),
]);

const POSITIVE_REQUIRED_KEYS = new Set([
  "espessura_padrao_mm",
  "largura_padrao_mm",
  "cola_consumo_kg_m",
]);

function round1(value) {
  return Math.round((Number(value) || 0) * 10) / 10;
}

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function round4(value) {
  return Math.round((Number(value) || 0) * 10000) / 10000;
}

function parseNumericStrict(raw) {
  if (raw === null || raw === "" || typeof raw === "boolean") return NaN;
  if (typeof raw === "string") {
    const cleaned = raw.trim().replace(",", ".");
    if (!cleaned) return NaN;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : NaN;
  }
  const n = Number(raw);
  return Number.isFinite(n) ? n : NaN;
}

function resolvePrecoAcoBase(tipoAco, p) {
  const tipo = String(tipoAco || "GL").toUpperCase().trim();
  if (tipo === "GV" || tipo.includes("GALVANIZ")) return p.aco_gv_kg;
  if (tipo === "PP" || tipo.includes("PINTAD") || tipo.includes("BRANC")) {
    return p.aco_pp_kg;
  }
  return p.aco_gl_kg;
}

function resolveEpsPreco(epsTipo, p) {
  if (!epsTipo) return 0;
  const key = String(epsTipo).toLowerCase().trim();
  if (key === "30mm" || key === "30") return p.eps_30mm_m;
  if (key === "50mm" || key === "50") return p.eps_50mm_m;
  if (key === "bandeja" || key === "forro") return p.eps_bandeja_m;
  return 0;
}

/**
 * Recalcula custo/m detalhado, lucro/m e margem (%) para TP40, TP25, Sanduíche e Forro
 * a partir da mesa de parâmetros editáveis (com validação estrita e proteção contra NaN/Infinity).
 */
export function calcularCustosModelosTelha(
  params = {},
  overridesPorModelo = {}
) {
  const rawParams = params && typeof params === "object" ? params : {};
  const rawOverrides =
    overridesPorModelo && typeof overridesPorModelo === "object"
      ? overridesPorModelo
      : {};

  const erros = [];
  const p = {};

  for (const [key, defaultVal] of Object.entries(DEFAULT_TELHAS_COST_PARAMS)) {
    const hasProp =
      Object.prototype.hasOwnProperty.call(rawParams, key) &&
      rawParams[key] !== undefined;

    if (!hasProp) {
      p[key] = defaultVal;
      continue;
    }

    const parsed = parseNumericStrict(rawParams[key]);
    if (!Number.isFinite(parsed)) {
      erros.push(`${key} inválido (deve ser numérico finito)`);
      p[key] = POSITIVE_REQUIRED_KEYS.has(key) ? 0 : 0;
      continue;
    }

    if (POSITIVE_REQUIRED_KEYS.has(key) && parsed <= 0) {
      erros.push(`${key} deve ser maior que zero`);
      p[key] = 0;
      continue;
    }

    if (parsed < 0) {
      erros.push(`${key} não pode ser negativo`);
      p[key] = 0;
      continue;
    }

    p[key] = parsed;
  }

  const modelos = MODELOS_TELHA_PADRAO.map((base) => {
    const ovRaw = rawOverrides[base.modelo];
    const ov = ovRaw && typeof ovRaw === "object" ? ovRaw : {};

    const tipoAco = ov.tipoAco ?? base.tipoAco;

    let espessuraMm = p.espessura_padrao_mm;
    if (ov.espessuraMm !== undefined) {
      const espOv = parseNumericStrict(ov.espessuraMm);
      if (!Number.isFinite(espOv) || espOv <= 0) {
        erros.push(`${base.modelo}: espessuraMm deve ser maior que zero`);
        espessuraMm = 0;
      } else {
        espessuraMm = espOv;
      }
    }

    let espessuraInfMm = espessuraMm;
    if (ov.espessuraInfMm !== undefined) {
      const espInfOv = parseNumericStrict(ov.espessuraInfMm);
      if (!Number.isFinite(espInfOv) || espInfOv <= 0) {
        erros.push(`${base.modelo}: espessuraInfMm deve ser maior que zero`);
        espessuraInfMm = 0;
      } else {
        espessuraInfMm = espInfOv;
      }
    }

    let larguraMm = p.largura_padrao_mm;
    if (ov.larguraMm !== undefined) {
      const largOv = parseNumericStrict(ov.larguraMm);
      if (!Number.isFinite(largOv) || largOv <= 0) {
        erros.push(`${base.modelo}: larguraMm deve ser maior que zero`);
        larguraMm = 0;
      } else {
        larguraMm = largOv;
      }
    }

    let folhasAco = base.folhasAco;
    if (ov.folhasAco !== undefined) {
      const fOv = parseNumericStrict(ov.folhasAco);
      if (!Number.isFinite(fOv) || fOv < 0) {
        erros.push(`${base.modelo}: folhasAco inválido`);
        folhasAco = 0;
      } else {
        folhasAco = fOv;
      }
    }

    const epsTipo = ov.epsTipo !== undefined ? ov.epsTipo : base.epsTipo;
    const usaFilme =
      ov.usaFilme !== undefined ? Boolean(ov.usaFilme) : base.usaFilme;

    let camadasCola = base.usaFatorSanduiche
      ? p.cola_fator_sanduiche
      : base.camadasCola;
    if (ov.camadasCola !== undefined) {
      const cOv = parseNumericStrict(ov.camadasCola);
      if (!Number.isFinite(cOv) || cOv < 0) {
        erros.push(`${base.modelo}: camadasCola inválido`);
        camadasCola = 0;
      } else {
        camadasCola = cOv;
      }
    }

    let precoVendaM = p[base.vendaKey];
    if (ov.precoVendaM !== undefined) {
      const vOv = parseNumericStrict(ov.precoVendaM);
      if (!Number.isFinite(vOv) || vOv < 0) {
        erros.push(`${base.modelo}: precoVendaM não pode ser negativo`);
        precoVendaM = 0;
      } else {
        precoVendaM = vOv;
      }
    }

    const precoAcoBase = resolvePrecoAcoBase(tipoAco, p);
    const custoKgAcoComIpi = round4(precoAcoBase * (1 + p.ipi_aco_pct / 100));

    const kgPorMetroSup =
      espessuraMm > 0 && larguraMm > 0
        ? espessuraMm * DENSIDADE_ACO * (larguraMm / 1000)
        : 0;
    const kgPorMetroInf =
      espessuraInfMm > 0 && larguraMm > 0
        ? espessuraInfMm * DENSIDADE_ACO * (larguraMm / 1000)
        : 0;

    let kgPorMetroAco = 0;
    if (folhasAco >= 2) {
      kgPorMetroAco = kgPorMetroSup + kgPorMetroInf * (folhasAco - 1);
    } else if (folhasAco > 0) {
      kgPorMetroAco = kgPorMetroSup * folhasAco;
    }
    kgPorMetroAco = round4(kgPorMetroAco);

    const custoAcoM = round2(kgPorMetroAco * custoKgAcoComIpi);
    const custoEpsM = round2(resolveEpsPreco(epsTipo, p));
    const custoColaM = round2(
      camadasCola > 0 ? p.cola_consumo_kg_m * p.cola_preco_kg * camadasCola : 0
    );
    const custoFilmeM = usaFilme ? round2(p.filme_preco_m) : 0;

    let custoOperacionalM = round2(p.operacional_metro);
    if (ov.operacionalModo === "hora") {
      const minPorMetro = parseNumericStrict(ov.minutosPorMetro);
      const minutosEfetivos =
        Number.isFinite(minPorMetro) && minPorMetro > 0 ? minPorMetro : 1;
      custoOperacionalM = round2((p.operacional_hora / 60) * minutosEfetivos);
    }

    const custoTotalM = round2(
      custoAcoM + custoEpsM + custoColaM + custoFilmeM + custoOperacionalM
    );
    const precoVendaArredondado = round2(precoVendaM);
    const lucroM = round2(precoVendaArredondado - custoTotalM);
    const margemPct =
      precoVendaArredondado > 0
        ? round1(((precoVendaArredondado - custoTotalM) / precoVendaArredondado) * 100)
        : null;

    return {
      modelo: base.modelo,
      tipoAco: String(tipoAco || "GL").toUpperCase(),
      folhasAco,
      epsTipo,
      kgPorMetroAco,
      custoKgAcoComIpi,
      custoAcoM,
      custoEpsM,
      custoColaM,
      custoFilmeM,
      custoOperacionalM,
      custoTotalM,
      precoVendaM: precoVendaArredondado,
      lucroM,
      margemPct,
    };
  });

  return {
    modelos,
    valido: erros.length === 0,
    erros,
  };
}

/**
 * Calcula metros equivalentes, percentual sobre a bobina e prejuízo bruto (R$)
 * de um apontamento de refugo de ponta de bobina.
 *
 * Regra de IPI:
 * - Se `custoKgAco` for informado e `ipiPct` for passado explicitamente (> 0), aplica `(1 + ipiPct / 100)`.
 * - Se `custoKgAco` for informado e `ipiPct` for omitido (`undefined`/`null`), assume valor já com IPI/líquido (`0%`).
 * - Se `custoKgAco` for omitido (`undefined`/`null`), usa `DEFAULT_TELHAS_COST_PARAMS.aco_gl_kg` com `ipiPct ?? DEFAULT_TELHAS_COST_PARAMS.ipi_aco_pct`.
 */
export function calcularRefugoPontaBobina(input = {}) {
  const src = input && typeof input === "object" ? input : {};

  const rawPeso = parseNumericStrict(src.pesoRefugoKg);
  const pesoRefugo = Number.isFinite(rawPeso) && rawPeso > 0 ? rawPeso : 0;

  const rawEsp = parseNumericStrict(src.espessuraMm);
  const espessura =
    Number.isFinite(rawEsp) && rawEsp > 0
      ? rawEsp
      : DEFAULT_TELHAS_COST_PARAMS.espessura_padrao_mm;

  const rawLarg = parseNumericStrict(src.larguraMm);
  const largura =
    Number.isFinite(rawLarg) && rawLarg > 0
      ? rawLarg
      : DEFAULT_TELHAS_COST_PARAMS.largura_padrao_mm;

  const rawPesoBobina = parseNumericStrict(src.pesoBobinaReferenciaKg);
  const pesoBobina =
    Number.isFinite(rawPesoBobina) && rawPesoBobina > 0 ? rawPesoBobina : 0;

  const hasCustoInformado =
    src.custoKgAco !== undefined && src.custoKgAco !== null && src.custoKgAco !== "";
  const rawCusto = parseNumericStrict(src.custoKgAco);
  const hasIpiInformado =
    src.ipiPct !== undefined && src.ipiPct !== null && src.ipiPct !== "";
  const rawIpi = parseNumericStrict(src.ipiPct);

  let custoKgEfetivo = 0;
  if (hasCustoInformado) {
    const baseCusto = Number.isFinite(rawCusto) && rawCusto > 0 ? rawCusto : 0;
    const ipiAplicar =
      hasIpiInformado && Number.isFinite(rawIpi) && rawIpi > 0 ? rawIpi : 0;
    custoKgEfetivo = baseCusto * (1 + ipiAplicar / 100);
  } else {
    const ipiAplicar =
      hasIpiInformado && Number.isFinite(rawIpi) && rawIpi >= 0
        ? rawIpi
        : DEFAULT_TELHAS_COST_PARAMS.ipi_aco_pct;
    custoKgEfetivo =
      DEFAULT_TELHAS_COST_PARAMS.aco_gl_kg * (1 + ipiAplicar / 100);
  }

  const metrosEquivalentes = round2(
    calcMetrosDeKg(pesoRefugo, espessura, largura)
  );
  const percentualBobina =
    pesoBobina > 0 ? round2((pesoRefugo / pesoBobina) * 100) : 0;
  const prejuizoBrutoR = round2(pesoRefugo * custoKgEfetivo);

  return {
    pesoRefugoKg: round2(pesoRefugo),
    metrosEquivalentes,
    percentualBobina,
    prejuizoBrutoR,
  };
}

function extrairEspessuraPedido(p, bobinaMap, fallbackEsp) {
  const direto = parseNumericStrict(p.espessura ?? p.chapa);
  if (Number.isFinite(direto) && direto > 0) return direto;

  const bobId = p.bobina_id || p.bobina_superior_id || p.bobina_inferior_id;
  if (bobId && bobinaMap && bobinaMap[bobId]) {
    const b = bobinaMap[bobId];
    const bEsp = parseNumericStrict(
      b.espessura_mm ?? b.espessura_utilizada ?? b.espessura_real ?? b.chapa
    );
    if (Number.isFinite(bEsp) && bEsp > 0) return bEsp;
  }

  const texto = `${p.chapa || ""} ${p.espessura || ""} ${p.bobina_descricao || ""} ${p.produto || ""} ${p.descricao || ""}`;
  const mEsp = texto.match(/\b(0[,.]\d{2})\b/);
  if (mEsp) {
    const parsed = parseFloat(mEsp[1].replace(",", "."));
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }

  return fallbackEsp;
}

function extrairLarguraPedido(p, fallbackLarg) {
  const texto = `${p.produto || ""} ${p.modelo || ""} ${p.maquina || ""} ${p.descricao || ""} ${p.bobina_descricao || ""}`;
  if (/(bobininha|bobina|fita|desbobinador)/i.test(texto)) {
    const mLarg = texto.match(/\b(100|150|200|250|300|400|500)\s*mm\b/i);
    return mLarg ? parseInt(mLarg[1], 10) : 300;
  }
  if (/cumeeira/i.test(texto)) {
    return 600;
  }
  const largDireta = parseNumericStrict(p.largura_mm);
  if (Number.isFinite(largDireta) && largDireta > 0) return largDireta;
  return fallbackLarg;
}

function extrairPesoRealPedido(p) {
  const campos = [p.kg_total, p.peso_kg, p.peso_real];
  for (const val of campos) {
    const n = parseNumericStrict(val);
    if (Number.isFinite(n) && n > 0) return n;
  }
  const sup = parseNumericStrict(p.kg_superior);
  const inf = parseNumericStrict(p.kg_inferior);
  const sec = parseNumericStrict(p.kg_secundaria);
  const soma =
    (Number.isFinite(sup) && sup > 0 ? sup : 0) +
    (Number.isFinite(inf) && inf > 0 ? inf : 0) +
    (Number.isFinite(sec) && sec > 0 ? sec : 0);
  return soma > 0 ? soma : 0;
}

function calcularDesvioConsumo(teorico, real, limitePct) {
  const teoricoArr = round2(teorico);
  const realArr = round2(real);
  const desvio = round2(real - teorico);

  if (teoricoArr <= 0) {
    return {
      teorico: 0,
      real: realArr,
      desvio,
      desvioPct: realArr > 0 ? null : 0,
      alerta: realArr > 0,
    };
  }

  const desvioPct = round2(((real - teorico) / teorico) * 100);
  const alerta = Math.abs(desvioPct) > limitePct;

  return {
    teorico: teoricoArr,
    real: realArr,
    desvio,
    desvioPct,
    alerta,
  };
}

/**
 * Compara consumo real vs teórico de Aço (kg), Cola PU (kg) e EPS (m / placas)
 * para as ordens de telhas, respeitando tríades de Telha Bandeja e apontamentos de ponta de bobina.
 */
export function calcularRealVsTeoricoTelhas({
  pedidos = [],
  usosCola = [],
  usosIsopor = [],
  refugosPonta = [],
  params = {},
  bobinaMap = {},
  incluirNaoFinalizados = false,
} = {}) {
  const p = { ...DEFAULT_TELHAS_COST_PARAMS, ...(params || {}) };
  const espPadrao =
    parseNumericStrict(p.espessura_padrao_mm) > 0
      ? Number(p.espessura_padrao_mm)
      : DEFAULT_TELHAS_COST_PARAMS.espessura_padrao_mm;
  const largPadrao =
    parseNumericStrict(p.largura_padrao_mm) > 0
      ? Number(p.largura_padrao_mm)
      : DEFAULT_TELHAS_COST_PARAMS.largura_padrao_mm;
  const colaConsumo =
    parseNumericStrict(p.cola_consumo_kg_m) > 0
      ? Number(p.cola_consumo_kg_m)
      : DEFAULT_TELHAS_COST_PARAMS.cola_consumo_kg_m;
  const colaFatorSanduiche =
    parseNumericStrict(p.cola_fator_sanduiche) >= 0
      ? Number(p.cola_fator_sanduiche)
      : DEFAULT_TELHAS_COST_PARAMS.cola_fator_sanduiche;

  const listaPedidos = Array.isArray(pedidos) ? pedidos : [];
  const pedidosAtivos = listaPedidos.filter((o) => {
    if (!o || typeof o !== "object") return false;
    const status = String(o.status || "").toLowerCase().trim();
    if (status === "cancelado") return false;
    if (!incluirNaoFinalizados && status && status !== "finalizado") {
      return false;
    }
    return true;
  });

  // Mapeia grupos de Telha Bandeja para evitar tripla contagem de aço ou dupla contagem de cola/EPS
  const gruposBandeja = new Map();
  for (const o of pedidosAtivos) {
    if (!o.grupo_bandeja_id) continue;
    if (!gruposBandeja.has(o.grupo_bandeja_id)) {
      gruposBandeja.set(o.grupo_bandeja_id, new Set());
    }
    if (o.tipo_componente_bandeja) {
      gruposBandeja
        .get(o.grupo_bandeja_id)
        .add(String(o.tipo_componente_bandeja).toLowerCase().trim());
    }
  }

  let acoTeoricoKg = 0;
  let acoRealPedidosKg = 0;
  let colaTeoricoKg = 0;
  let epsTeoricoM = 0;
  let epsTeoricoPlacas = 0;

  for (const o of pedidosAtivos) {
    let metros = Math.max(0, Number(calcularMetrosPedido(o)) || 0);
    const prodStr = `${o.produto || ""} ${o.modelo || ""}`.toUpperCase();
    const maqStr = String(o.maquina || "").toUpperCase().trim();
    const tipoComp = String(o.tipo_componente_bandeja || "")
      .toLowerCase()
      .trim();

    const grupoTipos = o.grupo_bandeja_id
      ? gruposBandeja.get(o.grupo_bandeja_id)
      : null;
    const temIrmaPerfilagem = Boolean(
      grupoTipos &&
        (grupoTipos.has("telha_superior") || grupoTipos.has("bandeja_inferior"))
    );

    let somaAco = true;
    let folhasAco = 1;
    let usaEps = false;
    let camadasCola = 0;

    if (
      tipoComp === "telha_superior" ||
      tipoComp === "bandeja_inferior"
    ) {
      somaAco = true;
      folhasAco = 1;
      usaEps = false;
      camadasCola = 0;
    } else if (tipoComp === "colagem_final") {
      somaAco = !temIrmaPerfilagem;
      folhasAco = somaAco ? 2 : 0;
      usaEps = true;
      camadasCola = 1;
    } else {
      const isSanduiche =
        /TELHA\s*\+\s*EPS\s*\+\s*TELHA|EPS\s*\+\s*TELHA|DUPLA\s*FACE|SANDU[IÍ]CHE/i.test(
          prodStr
        );
      const isTermo =
        isSanduiche ||
        /(EPS|ISOPOR|BANDEJA|FORRO|MANTA|TERMO|COLAGEM)/i.test(prodStr) ||
        maqStr === "COLAGEM" ||
        Boolean(o.eps || o.isopor_utilizado);

      folhasAco = isSanduiche ? 2 : 1;
      usaEps = isTermo;
      camadasCola = isSanduiche ? colaFatorSanduiche : isTermo ? 1 : 0;
    }

    const esp = extrairEspessuraPedido(o, bobinaMap, espPadrao);
    const larg = extrairLarguraPedido(o, largPadrao);
    const pesoRealOp = extrairPesoRealPedido(o);

    // Se pedido de 2 folhas veio apenas com `metros` e `kg_total` (sem `metragem_mm`/`metros_totais`),
    // `calcularMetrosPedido` estima 1 folha pelo peso; se `o.metros` bate com 2 folhas, preserva `o.metros`.
    if (
      (folhasAco === 2 || tipoComp === "colagem_final") &&
      pesoRealOp > 0 &&
      Number(o.metros) > 0 &&
      !(Number(o.metros_retificados) > 0) &&
      !(Number(o.metros_totais) > 0) &&
      !(Number(o.metragem_mm) > 0) &&
      (!o.variacoes_telhas ||
        (Array.isArray(o.variacoes_telhas) && o.variacoes_telhas.length === 0))
    ) {
      const mInformado = Number(o.metros);
      const kg2Folhas = calcKgDeMetros(mInformado, esp, larg) * 2;
      if (
        kg2Folhas > 0 &&
        Math.abs(pesoRealOp - kg2Folhas) <= kg2Folhas * 0.25
      ) {
        metros = mInformado;
      }
    }

    if (somaAco) {
      if (metros > 0) {
        acoTeoricoKg += calcKgDeMetros(metros, esp, larg) * folhasAco;
      }
      acoRealPedidosKg += pesoRealOp;
    }

    if (camadasCola > 0 && metros > 0) {
      colaTeoricoKg += metros * colaConsumo * camadasCola;
    }

    if (usaEps && metros > 0) {
      epsTeoricoM += metros;
      epsTeoricoPlacas += Math.ceil(metros / COMPRIMENTO_PLACA_EPS_M);
    }
  }

  const refugosLista = Array.isArray(refugosPonta) ? refugosPonta : [];
  let acoRefugosKg = 0;
  for (const r of refugosLista) {
    if (!r || typeof r !== "object") continue;
    const peso = parseNumericStrict(r.peso_refugo_kg ?? r.pesoRefugoKg);
    if (Number.isFinite(peso) && peso > 0) {
      acoRefugosKg += peso;
    }
  }

  const usosColaLista = Array.isArray(usosCola) ? usosCola : [];
  let colaRealKg = 0;
  for (const u of usosColaLista) {
    if (!u || typeof u !== "object") continue;
    const kgUsados = parseNumericStrict(u.kg_usados ?? u.kgUsados);
    if (Number.isFinite(kgUsados) && kgUsados > 0) {
      colaRealKg += kgUsados;
    } else {
      const sacos = parseNumericStrict(u.sacos_usados ?? u.sacosUsados);
      if (Number.isFinite(sacos) && sacos > 0) {
        colaRealKg += sacos * SACO_COLA_KG;
      }
    }
  }

  const usosIsoporLista = Array.isArray(usosIsopor) ? usosIsopor : [];
  let epsRealPlacas = 0;
  let epsRealM = 0;
  for (const u of usosIsoporLista) {
    if (!u || typeof u !== "object") continue;
    const qtd = parseNumericStrict(u.quantidade ?? u.placas);
    const placas = Number.isFinite(qtd) && qtd > 0 ? qtd : 0;
    epsRealPlacas += placas;

    const metrosExplicit = parseNumericStrict(u.metros);
    if (Number.isFinite(metrosExplicit) && metrosExplicit > 0) {
      epsRealM += metrosExplicit;
    } else {
      epsRealM += placas * COMPRIMENTO_PLACA_EPS_M;
    }
  }

  const limiteAlertaPct = SCRAP_THRESHOLDS.DESVIO_CONSUMO_ALERTA_PCT;

  const acoRes = calcularDesvioConsumo(
    acoTeoricoKg,
    acoRealPedidosKg + acoRefugosKg,
    limiteAlertaPct
  );
  const colaRes = calcularDesvioConsumo(
    colaTeoricoKg,
    colaRealKg,
    limiteAlertaPct
  );
  const epsRes = calcularDesvioConsumo(
    epsTeoricoM,
    epsRealM,
    limiteAlertaPct
  );

  return {
    aco: {
      teoricoKg: acoRes.teorico,
      realKg: acoRes.real,
      desvioKg: acoRes.desvio,
      desvioPct: acoRes.desvioPct,
      alerta: acoRes.alerta,
    },
    cola: {
      teoricoKg: colaRes.teorico,
      realKg: colaRes.real,
      desvioKg: colaRes.desvio,
      desvioPct: colaRes.desvioPct,
      alerta: colaRes.alerta,
    },
    eps: {
      teoricoM: epsRes.teorico,
      realM: epsRes.real,
      teoricoPlacas: Math.round(epsTeoricoPlacas),
      realPlacas: round2(epsRealPlacas),
      desvioM: epsRes.desvio,
      desvioPct: epsRes.desvioPct,
      alerta: epsRes.alerta,
    },
  };
}
