/**
 * Motor de cálculo do Barracão de Corte & Dobra de Aço (R4):
 * - Aproveitamento 2D/peso de chapa (%)
 * - Segregação explícita entre Retalho Aproveitável e Sucata Real Descartada (SCRAP S)
 * - Ranking Pareto de motivos de retrabalho e prejuízo financeiro acumulado (SCRAP A / COPQ)
 *
 * Módulo puro (sem efeitos colaterais de DOM ou rede), 100% compatível com ESM.
 */
import { normalizarMotivoRetrabalho } from "./scrapMethod";
import { sugerirProdutosParaRetalho } from "../catalogo-cd";

export const DENSIDADE_ACO = 7.85;
export const ALIQUOTA_IPI_ACO = 0.0325;

export const DEFAULT_CD_CONSTANTS = Object.freeze({
  MIN_LARGURA_RETALHO_MM: 200,
  MIN_COMPRIMENTO_RETALHO_MM: 200,
  MIN_AREA_RETALHO_CM2: 400,
  CUSTO_KG_PADRAO: 7.20 * (1 + ALIQUOTA_IPI_ACO),
  CUSTO_HORA_MAQUINA: 85.0,
  CUSTO_OPERACIONAL_RETRABALHO_KG: 0.85,
});

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function round3(value) {
  return Math.round((Number(value) || 0) * 1000) / 1000;
}

function round4(value) {
  return Math.round((Number(value) || 0) * 10000) / 10000;
}

function toPosNum(val) {
  if (val === null || val === undefined || val === "" || typeof val === "boolean") {
    return 0;
  }
  const n =
    typeof val === "string"
      ? Number(val.trim().replace(",", "."))
      : Number(val);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Calcula o peso teórico em kg de uma chapa/blank de aço carbono ou galvanizado.
 */
export function calcularPesoChapaKg({
  espessuraMm,
  larguraMm,
  comprimentoMm,
  quantidade = 1,
} = {}) {
  const esp = toPosNum(espessuraMm);
  const larg = toPosNum(larguraMm);
  const comp = toPosNum(comprimentoMm);
  const qtd = toPosNum(quantidade);

  if (esp <= 0 || larg <= 0 || comp <= 0 || qtd <= 0) return 0;

  return round4(((esp * larg * comp * DENSIDADE_ACO) / 1e6) * qtd);
}

/**
 * Calcula o aproveitamento de chapa (%) considerando encaixe geométrico (normal e 90°)
 * e balanço de massa/peso da chapa.
 */
export function calcularAproveitamentoChapa(input = {}) {
  const src = input && typeof input === "object" ? input : {};
  const compChapa = toPosNum(src.chapaComprimentoMm);
  const largChapa = toPosNum(src.chapaLarguraMm);
  const espMm = toPosNum(src.espessuraMm);
  const pesoInformado = toPosNum(src.pesoChapaKg);
  const hasSobraRetalho =
    src.sobraRetalhoKg !== undefined &&
    src.sobraRetalhoKg !== null &&
    src.sobraRetalhoKg !== "";
  const sobraRetalho = toPosNum(src.sobraRetalhoKg);

  if (compChapa <= 0 || largChapa <= 0) {
    const baseInvalid = {
      areaTotalM2: 0,
      areaUtilM2: 0,
      aproveitamentoPct: 0,
      pesoTotalKg: 0,
      pesoUtilKg: 0,
      pesoSobraTotalKg: 0,
      pecasCabemTotal: 0,
      valido: false,
    };
    if (hasSobraRetalho) {
      baseInvalid.sobraSucataRealKg = 0;
    }
    return baseInvalid;
  }

  const areaTotalMm2 = compChapa * largChapa;
  const areaTotalM2 = round4(areaTotalMm2 / 1e6);

  const listaPecas = Array.isArray(src.pecas) ? src.pecas : [];
  let areaUtilMm2 = 0;
  let pecasCabemTotal = 0;

  for (const peca of listaPecas) {
    if (!peca || typeof peca !== "object") continue;
    const compPeca = toPosNum(
      peca.comprimentoMm ?? peca.comprimento_mm ?? peca.comp_peca_mm
    );
    const largPeca = toPosNum(
      peca.larguraMm ?? peca.largura_mm ?? peca.larg_peca_mm
    );
    const qtdSolicitada = toPosNum(peca.quantidade ?? peca.qtd ?? 1);

    if (compPeca <= 0 || largPeca <= 0 || qtdSolicitada <= 0) continue;

    // Orientação normal (0°) e rotacionada (90°)
    const fitNormal =
      Math.floor(largChapa / largPeca) * Math.floor(compChapa / compPeca);
    const fitRotacionado =
      Math.floor(largChapa / compPeca) * Math.floor(compChapa / largPeca);
    const maxPorChapa = Math.max(fitNormal, fitRotacionado);

    if (maxPorChapa <= 0) {
      // Peça maior que a chapa em ambas as orientações: não cabe
      continue;
    }

    const qtdEfetiva = Math.min(qtdSolicitada, maxPorChapa);
    const areaPecaMm2 = compPeca * largPeca;

    // Garante que área útil acumulada em chapa única não ultrapasse 100%
    const areaDisponivelMm2 = Math.max(0, areaTotalMm2 - areaUtilMm2);
    const areaAdicionarMm2 = Math.min(
      areaDisponivelMm2,
      areaPecaMm2 * qtdEfetiva
    );
    const pecasEfetivasArea = Math.min(
      qtdEfetiva,
      Math.floor(areaAdicionarMm2 / areaPecaMm2 + 1e-9)
    );

    if (pecasEfetivasArea > 0) {
      areaUtilMm2 += pecasEfetivasArea * areaPecaMm2;
      pecasCabemTotal += pecasEfetivasArea;
    }
  }

  areaUtilMm2 = Math.min(areaTotalMm2, areaUtilMm2);
  const areaUtilM2 = round4(areaUtilMm2 / 1e6);
  const ratioArea = areaTotalMm2 > 0 ? areaUtilMm2 / areaTotalMm2 : 0;
  const aproveitamentoPct = round2(ratioArea * 100);

  const pesoTotalKg = round3(
    pesoInformado > 0
      ? pesoInformado
      : espMm > 0
        ? calcularPesoChapaKg({
            espessuraMm: espMm,
            larguraMm: largChapa,
            comprimentoMm: compChapa,
            quantidade: 1,
          })
        : 0
  );

  const pesoUtilKg = round3(pesoTotalKg * ratioArea);
  const pesoSobraTotalKg = round3(Math.max(0, pesoTotalKg - pesoUtilKg));

  const resultado = {
    areaTotalM2,
    areaUtilM2,
    aproveitamentoPct,
    pesoTotalKg,
    pesoUtilKg,
    pesoSobraTotalKg,
    pecasCabemTotal,
    valido: true,
  };

  if (hasSobraRetalho) {
    resultado.sobraSucataRealKg = round3(
      Math.max(0, pesoSobraTotalKg - sobraRetalho)
    );
  }

  return resultado;
}

/**
 * Segrega explicitamente sobras entre Retalho Aproveitável (estoque secundário reutilizável)
 * e Sucata Real Descartada (enviada às caçambas / índice global de sucata).
 */
export function segregarRetalhoVsSucata({
  sobras = [],
  minLarguraUtilMm = DEFAULT_CD_CONSTANTS.MIN_LARGURA_RETALHO_MM,
  minComprimentoUtilMm = DEFAULT_CD_CONSTANTS.MIN_COMPRIMENTO_RETALHO_MM,
  minAreaUtilCm2 = DEFAULT_CD_CONSTANTS.MIN_AREA_RETALHO_CM2,
} = {}) {
  const lista = Array.isArray(sobras) ? sobras : [];
  const minL = toPosNum(minLarguraUtilMm);
  const minC = toPosNum(minComprimentoUtilMm);
  const minArea = toPosNum(minAreaUtilCm2);
  const minDimMenor = Math.min(minL, minC);
  const minDimMaior = Math.max(minL, minC);

  const retalhosAproveitaveis = [];
  const sucataRealDescartada = [];
  let totalRetalhoRaw = 0;
  let totalSucataRaw = 0;

  for (const item of lista) {
    if (!item || typeof item !== "object") continue;

    const comp = toPosNum(item.comprimentoMm ?? item.comprimento_mm);
    const larg = toPosNum(item.larguraMm ?? item.largura_mm);
    const esp = toPosNum(item.espessuraMm ?? item.espessura_mm);

    // Quando dimensões existem, recalcula area_cm2 para evitar bug legado (/10000) em Retalhos.jsx
    const areaCm2 =
      comp > 0 && larg > 0
        ? Math.round((comp * larg) / 100)
        : Math.round(toPosNum(item.areaCm2 ?? item.area_cm2));

    const pesoInformado = toPosNum(
      item.peso_estimado_kg ??
        item.peso_kg ??
        item.pesoKg ??
        item.peso_real_kg
    );
    const pesoKg = round3(
      pesoInformado > 0
        ? pesoInformado
        : comp > 0 && larg > 0 && esp > 0
          ? calcularPesoChapaKg({
              espessuraMm: esp,
              larguraMm: larg,
              comprimentoMm: comp,
            })
          : 0
    );

    const statusLower = String(item.status || "").toLowerCase().trim();
    const destinoLower = String(item.destino || "").toLowerCase().trim();
    const tipoMovLower = String(item.tipo_movimentacao || "")
      .toLowerCase()
      .trim();
    const tipoLower = String(item.tipo || "").toLowerCase().trim();

    const marcadoDescarte =
      statusLower === "descartado" ||
      statusLower === "sucata" ||
      destinoLower === "sucata_real" ||
      destinoLower === "sucata" ||
      tipoMovLower === "descarte_cd" ||
      tipoLower === "sucata" ||
      item.ehUtil === false;

    const menorDimPeca = Math.min(comp, larg);
    const maiorDimPeca = Math.max(comp, larg);
    const dimensoesUteis =
      comp > 0 &&
      larg > 0 &&
      menorDimPeca >= minDimMenor &&
      maiorDimPeca >= minDimMaior &&
      areaCm2 >= minArea;

    if (marcadoDescarte || !dimensoesUteis) {
      totalSucataRaw += pesoKg;
      sucataRealDescartada.push({
        ...item,
        comprimentoMm: comp,
        larguraMm: larg,
        espessuraMm: esp,
        areaCm2,
        pesoKg,
        motivoDescarte: marcadoDescarte
          ? "descartado"
          : comp <= 0 || larg <= 0
            ? "sem_dimensoes"
            : "abaixo_minimo_util",
      });
    } else {
      const sugestoes =
        esp > 0 ? sugerirProdutosParaRetalho(comp, larg, esp) : [];
      totalRetalhoRaw += pesoKg;
      retalhosAproveitaveis.push({
        ...item,
        comprimentoMm: comp,
        larguraMm: larg,
        espessuraMm: esp,
        areaCm2,
        pesoKg,
        produtosCompativeisCount: sugestoes.length,
        produtosCompativeisCodigos: sugestoes.map((p) => p.codigo),
      });
    }
  }

  const totalRetalhoKg = round3(totalRetalhoRaw);
  const totalSucataRealKg = round3(totalSucataRaw);
  const totalSobrasKg = totalRetalhoKg + totalSucataRealKg;
  const taxaReaproveitamentoPct =
    totalSobrasKg > 0 ? round2((totalRetalhoKg / totalSobrasKg) * 100) : 0;

  return {
    retalhosAproveitaveis,
    sucataRealDescartada,
    totalRetalhoKg,
    totalSucataRealKg,
    taxaReaproveitamentoPct,
  };
}

function resolveCustoKgOrdem(ordem, bobinaMap, custoKgPadrao) {
  const direto = toPosNum(ordem.custo_kg ?? ordem.custoKg);
  if (direto > 0) return direto;

  const bobId =
    ordem.bobina_id || ordem.bobina_superior_id || ordem.bobina_inferior_id;
  if (bobId && bobinaMap && bobinaMap[bobId]) {
    const b = bobinaMap[bobId];
    const custoBase = toPosNum(b.custo ?? b.custo_kg);
    if (custoBase > 0) {
      return custoBase * (1 + ALIQUOTA_IPI_ACO);
    }
    const custoTotal = toPosNum(b.custo_total);
    const pesoBob = toPosNum(b.peso_kg ?? b.peso_inicial);
    if (custoTotal > 0 && pesoBob > 0) {
      return (custoTotal / pesoBob) * (1 + ALIQUOTA_IPI_ACO);
    }
  }

  return custoKgPadrao;
}

function extrairKgOrdem(ordem) {
  const candidatos = [
    ordem.peso_kg,
    ordem.kg_estimado,
    ordem.peso_real_balanca_kg,
    ordem.kg_total,
  ];
  for (const c of candidatos) {
    const n = toPosNum(c);
    if (n > 0) return n;
  }
  const somaTelha =
    toPosNum(ordem.kg_superior) +
    toPosNum(ordem.kg_inferior) +
    toPosNum(ordem.kg_secundaria);
  return somaTelha > 0 ? somaTelha : 0;
}

/**
 * Agrupa ordens de retrabalho (Corte & Dobra + Desbobinadeiras + Telhas opcional),
 * normaliza motivos pelas 6M do método SCRAP e apura ranking Pareto com prejuízo financeiro acumulado.
 */
export function calcularRankingRetrabalho({
  ordensCD = [],
  ordensDesbobinadeira = [],
  pedidosTelhas = [],
  custoKgPadrao = DEFAULT_CD_CONSTANTS.CUSTO_KG_PADRAO,
  custoHoraMaquina = DEFAULT_CD_CONSTANTS.CUSTO_HORA_MAQUINA,
  custoOperacionalKg = DEFAULT_CD_CONSTANTS.CUSTO_OPERACIONAL_RETRABALHO_KG,
  bobinaMap = {},
} = {}) {
  const todas = [
    ...(Array.isArray(ordensCD) ? ordensCD : []),
    ...(Array.isArray(ordensDesbobinadeira) ? ordensDesbobinadeira : []),
    ...(Array.isArray(pedidosTelhas) ? pedidosTelhas : []),
  ];

  const retrabalhos = todas.filter((o) => Boolean(o && o.is_retrabalho));
  if (retrabalhos.length === 0) {
    return {
      ranking: [],
      prejuizoTotalAcumuladoR: 0,
      totalOcorrencias: 0,
    };
  }

  const custoKgDefault = toPosNum(custoKgPadrao);
  const custoHora = toPosNum(custoHoraMaquina);
  const custoOpKg = toPosNum(custoOperacionalKg);

  const grupos = new Map();

  for (const o of retrabalhos) {
    const norm = normalizarMotivoRetrabalho(o.retrabalho_motivo);
    const chave = norm.chave;

    if (!grupos.has(chave)) {
      grupos.set(chave, {
        chave,
        codigo: norm.codigo,
        motivo: norm.label,
        pilar6M: norm.pilar6M,
        ocorrencias: 0,
        pecas: 0,
        kgTotalRaw: 0,
        custoMaterialRaw: 0,
        custoOperacionalRaw: 0,
      });
    }

    const g = grupos.get(chave);
    const pecas = toPosNum(
      o.retrabalho_quantidade ?? o.quantidade ?? o.quantidade_telhas ?? o.metros
    );
    const kg = extrairKgOrdem(o);
    const custoKg = resolveCustoKgOrdem(o, bobinaMap, custoKgDefault);
    const custoMaterial = kg * custoKg;

    const tempoSeg = toPosNum(o.tempo_producao_seg ?? o.tempo_producao_segundos);
    const custoOperacional =
      tempoSeg > 0 ? (tempoSeg / 3600) * custoHora : kg * custoOpKg;

    g.ocorrencias += 1;
    g.pecas += pecas;
    g.kgTotalRaw += kg;
    g.custoMaterialRaw += custoMaterial;
    g.custoOperacionalRaw += custoOperacional;
  }

  const ranking = Array.from(grupos.values()).map((g) => {
    const custoMaterialR = round2(g.custoMaterialRaw);
    const custoOperacionalR = round2(g.custoOperacionalRaw);
    const prejuizoTotalR = round2(custoMaterialR + custoOperacionalR);
    return {
      chave: g.chave,
      codigo: g.codigo,
      motivo: g.motivo,
      pilar6M: g.pilar6M,
      ocorrencias: g.ocorrencias,
      pecas: round2(g.pecas),
      kgTotal: round2(g.kgTotalRaw),
      custoMaterialR,
      custoOperacionalR,
      prejuizoTotalR,
      percentualTotal: 0,
      percentualAcumulado: 0,
    };
  });

  ranking.sort((a, b) => {
    if (b.prejuizoTotalR !== a.prejuizoTotalR) {
      return b.prejuizoTotalR - a.prejuizoTotalR;
    }
    if (b.ocorrencias !== a.ocorrencias) {
      return b.ocorrencias - a.ocorrencias;
    }
    return a.motivo.localeCompare(b.motivo, "pt-BR");
  });

  const prejuizoTotalAcumuladoR = round2(
    ranking.reduce((sum, r) => sum + r.prejuizoTotalR, 0)
  );

  let acumuladoR = 0;
  for (let i = 0; i < ranking.length; i += 1) {
    const row = ranking[i];
    acumuladoR += row.prejuizoTotalR;
    if (prejuizoTotalAcumuladoR > 0) {
      row.percentualTotal = round2(
        (row.prejuizoTotalR / prejuizoTotalAcumuladoR) * 100
      );
      row.percentualAcumulado =
        i === ranking.length - 1
          ? 100
          : Math.min(100, round2((acumuladoR / prejuizoTotalAcumuladoR) * 100));
    } else {
      row.percentualTotal = 0;
      row.percentualAcumulado = 0;
    }
  }

  return {
    ranking,
    prejuizoTotalAcumuladoR,
    totalOcorrencias: retrabalhos.length,
  };
}
