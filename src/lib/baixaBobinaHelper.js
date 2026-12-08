/**
 * Módulo puro compartilhado de cálculo físico de baixa de KG das bobinas e slitters
 * (espelho exato de base44/shared/baixaBobinaCore.ts para uso no frontend e testes Vitest).
 *
 * Fórmula física do aço (densidade 7,85 g/cm³):
 *   kg = espessura_mm * (largura_mm / 1000) * 7.85 * metros
 */

export const DENSIDADE_ACO = 7.85;

export function round1(n) {
  return Math.round((Number(n) || 0) * 10) / 10;
}

export function parseNumeroBr(val) {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (val === null || val === undefined || val === "") return 0;
  const s = String(val)
    .replace(/mm|kg|mt|mts|m\b|r\$/gi, "")
    .replace(/\s+/g, "")
    .trim();
  if (!s) return 0;
  const norm =
    s.includes(",") && s.includes(".")
      ? s.replace(/\./g, "").replace(",", ".")
      : s.replace(",", ".");
  const match = norm.match(/-?\d+(\.\d+)?/);
  if (!match) return 0;
  const n = parseFloat(match[0]);
  return Number.isFinite(n) ? n : 0;
}

export function inferirLarguraPadraoMm(op, bobina = null) {
  const largBob = parseNumeroBr(bobina?.largura_mm);
  if (largBob >= 50 && largBob <= 3000) return largBob;
  const largOp = parseNumeroBr(op?.largura_mm || op?.desenvolvimento_mm);
  if (largOp >= 50 && largOp <= 3000) return largOp;

  const texto = `${op?.produto || ""} ${op?.modelo || ""} ${op?.maquina || ""} ${op?.item_produto || ""}`.toUpperCase();
  if (/(BOBININHA|FITA|DESBOBINADOR|SLITTER)/i.test(texto)) return 300;
  if (texto.includes("CUMEEIRA")) return 600;
  return 1200;
}

export function inferirEspessuraMm(op, bobina = null) {
  const candidatos = [
    bobina?.espessura_real,
    bobina?.chapa,
    bobina?.espessura_mm,
    bobina?.espessura_utilizada,
    op?.espessura_utilizada,
    op?.espessura_exigida,
    op?.material_espessura,
    op?.espessura_mm,
    op?.espessura,
    op?.chapa,
  ];
  for (const c of candidatos) {
    const n = parseNumeroBr(c);
    if (n >= 0.15 && n <= 25) return n;
  }
  return 0.43;
}

export function calcularPesoFisicoAcoKg({
  metros = 0,
  espessuraMm = 0.43,
  larguraMm = 1200,
  quantidade = 0,
  comprimentoMm = 0,
} = {}) {
  const esp = parseNumeroBr(espessuraMm);
  const larg = parseNumeroBr(larguraMm);
  let m = parseNumeroBr(metros);
  if (m <= 0 && parseNumeroBr(quantidade) > 0 && parseNumeroBr(comprimentoMm) > 0) {
    m = (parseNumeroBr(quantidade) * parseNumeroBr(comprimentoMm)) / 1000;
  }
  if (m <= 0 || esp <= 0 || larg <= 0) return 0;
  return round1(m * esp * DENSIDADE_ACO * (larg / 1000));
}

export function calcularMetrosTelha(ped, metragemRealParam) {
  const realParam = parseNumeroBr(metragemRealParam);
  if (realParam > 0) return round1(realParam);

  const realOp = parseNumeroBr(ped?.metragem_utilizada);
  if (realOp > 0) return round1(realOp);

  let vars = [];
  if (Array.isArray(ped?.variacoes_telhas)) vars = ped.variacoes_telhas;
  else if (typeof ped?.variacoes_telhas === "string" && ped.variacoes_telhas.trim()) {
    try {
      const parsed = JSON.parse(ped.variacoes_telhas);
      if (Array.isArray(parsed)) vars = parsed;
    } catch {
      vars = [];
    }
  }
  if (vars.length > 0) {
    const somaVars = vars.reduce((acc, v) => {
      const mRealVar = parseNumeroBr(v?.metragem_real);
      if (mRealVar > 0) return acc + mRealVar;
      const qty = parseNumeroBr(v?.qty || v?.qtd || v?.quantidade);
      const mm = parseNumeroBr(v?.mm);
      const compM = parseNumeroBr(v?.comprimento);
      if (qty > 0 && mm > 0) return acc + (qty * mm) / 1000;
      if (qty > 0 && compM > 0) return acc + qty * compM;
      return acc;
    }, 0);
    if (somaVars > 0) return round1(somaVars);
  }

  const planejada = parseNumeroBr(ped?.metragem_planejada || ped?.metros_odoo || ped?.metros_lineares);
  if (planejada > 0) return round1(planejada);

  const qtd = parseNumeroBr(ped?.quantidade_telhas || ped?.metros || ped?.quantidade);
  const mm = parseNumeroBr(ped?.metragem_mm);
  if (qtd > 0 && mm > 0) return round1((qtd * mm) / 1000);

  return 0;
}

export function ehTelhaDupla(ped) {
  const prod = String(ped?.produto || "").toUpperCase();
  const txt = `${prod} ${ped?.modelo || ""} ${ped?.item_produto || ""}`.toUpperCase();
  return (
    prod === "TELHA + EPS + TELHA" ||
    prod === "TELHA BANDEJA" ||
    txt.includes("SANDU") ||
    txt.includes("BANDEJA") ||
    Boolean(ped?.bobina_inferior_id)
  );
}

export function resolverKgParaBaixaTelha(
  ped,
  bobinaSup = null,
  bobinaInf = null,
  bobinaSec = null,
  opcoes = {}
) {
  if (ped?.estoque_bobina_baixado === true && (opcoes.etapa || "completa") === "completa") {
    return { metros: 0, kgSuperior: 0, kgInferior: 0, kgSecundaria: 0, kgTotal: 0, jaBaixado: true };
  }

  const etapa = String(opcoes.etapa || "completa").toLowerCase();
  const metros = calcularMetrosTelha(ped, opcoes.metragemReal);
  const metrosPlanejados = calcularMetrosTelha(ped, undefined);
  const razao =
    opcoes.metragemReal && metrosPlanejados > 0
      ? Math.max(0.05, Math.min(5, parseNumeroBr(opcoes.metragemReal) / metrosPlanejados))
      : 1;

  const dupla = ehTelhaDupla(ped);
  const temSup = Boolean(bobinaSup || ped?.bobina_superior_id);
  const temInf = Boolean(bobinaInf || ped?.bobina_inferior_id);
  const temSec = Boolean(bobinaSec || ped?.bobina_secundaria_id);

  const kgFisicoSup = calcularPesoFisicoAcoKg({
    metros,
    espessuraMm: inferirEspessuraMm(ped, bobinaSup),
    larguraMm: inferirLarguraPadraoMm(ped, bobinaSup),
  });
  const kgFisicoInf = calcularPesoFisicoAcoKg({
    metros,
    espessuraMm: inferirEspessuraMm(ped, bobinaInf || bobinaSup),
    larguraMm: inferirLarguraPadraoMm(ped, bobinaInf || bobinaSup),
  });

  const kgTotalOp = parseNumeroBr(ped?.kg_total);
  const kgSupGravado = parseNumeroBr(ped?.kg_superior);
  const kgInfGravado = parseNumeroBr(ped?.kg_inferior);
  const kgSecGravado = parseNumeroBr(ped?.kg_secundaria);

  let kgSuperior = 0;
  let kgInferior = 0;
  let kgSecundaria = 0;

  if (temSup && etapa !== "inferior" && !ped?.estoque_bobina_sup_baixado) {
    if (kgSupGravado > 0) {
      kgSuperior = round1(kgSupGravado * razao);
    } else if (kgTotalOp > 0) {
      const baseSup = dupla && temInf ? kgTotalOp / 2 : Math.max(0, kgTotalOp - kgInfGravado - kgSecGravado);
      kgSuperior = round1((baseSup > 0 ? baseSup : kgFisicoSup) * razao);
    } else {
      kgSuperior = kgFisicoSup;
    }
  }

  if (temInf && etapa !== "superior" && !ped?.estoque_bobina_inf_baixado) {
    if (kgInfGravado > 0) {
      kgInferior = round1(kgInfGravado * razao);
    } else if (kgTotalOp > 0 && dupla) {
      const baseInf = temSup ? kgTotalOp / 2 : kgTotalOp;
      kgInferior = round1((baseInf > 0 ? baseInf : kgFisicoInf) * razao);
    } else {
      kgInferior = kgFisicoInf;
    }
  }

  if (temSec && kgSecGravado > 0 && etapa !== "inferior" && !ped?.estoque_bobina_sec_baixado) {
    kgSecundaria = round1(kgSecGravado * razao);
  }

  return {
    metros,
    kgSuperior,
    kgInferior,
    kgSecundaria,
    kgTotal: round1(kgSuperior + kgInferior + kgSecundaria),
    jaBaixado: false,
  };
}

export function resolverKgParaBaixaDesbobinadeira(ordem, bobina = null) {
  if (ordem?.estoque_bobina_baixado === true) {
    return { kg: 0, origem: "ja_baixado" };
  }
  const realBalanca = parseNumeroBr(ordem?.peso_real_balanca_kg);
  if (realBalanca > 0) return { kg: round1(realBalanca), origem: "peso_real_balanca" };

  const kgEst = parseNumeroBr(ordem?.kg_estimado);
  if (kgEst > 0) return { kg: round1(kgEst), origem: "kg_estimado" };

  const kgOp = parseNumeroBr(ordem?.peso_kg);
  if (kgOp > 0) return { kg: round1(kgOp), origem: "peso_kg" };

  const qtd = parseNumeroBr(ordem?.quantidade_pecas || ordem?.quantidade);
  const compMm = parseNumeroBr(ordem?.comprimento_mm) || 3000;
  const largMm = inferirLarguraPadraoMm(ordem, bobina);
  const espMm = inferirEspessuraMm(ordem, bobina);

  const fisico = calcularPesoFisicoAcoKg({
    quantidade: qtd,
    comprimentoMm: compMm,
    larguraMm: largMm,
    espessuraMm: espMm,
  });
  return { kg: fisico, origem: fisico > 0 ? "calculo_fisico" : "indisponivel" };
}

export function resolverKgParaBaixaMaquinaCD(ordem, bobinaOuSlitter = null) {
  if (ordem?.estoque_bobina_baixado === true) {
    return { kg: 0, origem: "ja_baixado" };
  }
  const kgOp = parseNumeroBr(ordem?.peso_kg);
  if (kgOp > 0) return { kg: round1(kgOp), origem: "peso_kg" };

  const kgEst = parseNumeroBr(ordem?.kg_estimado);
  if (kgEst > 0) return { kg: round1(kgEst), origem: "kg_estimado" };

  const qtd = parseNumeroBr(ordem?.quantidade_pecas || ordem?.quantidade);
  const compMm = parseNumeroBr(ordem?.comprimento_mm) || 6000;
  const largMm =
    parseNumeroBr(bobinaOuSlitter?.largura_mm) ||
    parseNumeroBr(ordem?.desenvolvimento_mm) ||
    parseNumeroBr(ordem?.largura_mm) ||
    1200;
  const espMm = inferirEspessuraMm(ordem, bobinaOuSlitter);

  const fisico = calcularPesoFisicoAcoKg({
    quantidade: qtd,
    comprimentoMm: compMm,
    larguraMm: largMm,
    espessuraMm: espMm,
  });
  return { kg: fisico, origem: fisico > 0 ? "calculo_fisico" : "indisponivel" };
}
