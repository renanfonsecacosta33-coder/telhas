/**
 * Motor Unificado e Idempotente de Baixa Automática de KG das Bobinas e Slitters
 * (Fábrica de Telhas + Fábrica de Corte & Dobra).
 *
 * Regras centrais (Plano V2):
 * 1. Fórmula física exata do aço (densidade 7,85 g/cm³):
 *      kg = espessura_mm * (largura_mm / 1000) * 7.85 * metros
 * 2. Parse seguro de números brasileiros ("0,43" -> 0.43, "1.250,5" -> 1250.5).
 * 3. Idempotência real gravada no banco (estoque_bobina_baixado / sup / inf / sec).
 * 4. Resolução de bobina/slitter por ID ou Código (ex.: TE0042, CD0015, ST0004).
 * 5. Quando saldo zera (peso_kg = 0), mantém a bobina ATIVA (nunca arquiva sozinha).
 * 6. Registra toda baixa no AuditLog com usuário, pedido, bobina e KG abatidos.
 */

export const DENSIDADE_ACO = 7.85;

export function round1(n: number): number {
  return Math.round((Number(n) || 0) * 10) / 10;
}

export function parseNumeroBr(val: unknown): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (val === null || val === undefined || val === "") return 0;
  const s = String(val)
    .replace(/mm|kg|mt|mts|m\b|r\$/gi, "")
    .replace(/\s+/g, "")
    .trim();
  if (!s) return 0;
  // Trata "1.250,5" vs "0,43" vs "0.43"
  const norm =
    s.includes(",") && s.includes(".")
      ? s.replace(/\./g, "").replace(",", ".")
      : s.replace(",", ".");
  const match = norm.match(/-?\d+(\.\d+)?/);
  if (!match) return 0;
  const n = parseFloat(match[0]);
  return Number.isFinite(n) ? n : 0;
}

export function inferirLarguraPadraoMm(op: any, bobina: any = null): number {
  const largBob = parseNumeroBr(bobina?.largura_mm);
  if (largBob >= 50 && largBob <= 3000) return largBob;
  const largOp = parseNumeroBr(op?.largura_mm || op?.desenvolvimento_mm);
  if (largOp >= 50 && largOp <= 3000) return largOp;

  const texto = `${op?.produto || ""} ${op?.modelo || ""} ${op?.maquina || ""} ${op?.item_produto || ""}`.toUpperCase();
  if (/(BOBININHA|FITA|DESBOBINADOR|SLITTER)/i.test(texto)) return 300;
  if (texto.includes("CUMEEIRA")) return 600;
  return 1200;
}

export function inferirEspessuraMm(op: any, bobina: any = null): number {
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
}: {
  metros?: number;
  espessuraMm?: number;
  larguraMm?: number;
  quantidade?: number;
  comprimentoMm?: number;
}): number {
  const esp = parseNumeroBr(espessuraMm);
  const larg = parseNumeroBr(larguraMm);
  let m = parseNumeroBr(metros);
  if (m <= 0 && parseNumeroBr(quantidade) > 0 && parseNumeroBr(comprimentoMm) > 0) {
    m = (parseNumeroBr(quantidade) * parseNumeroBr(comprimentoMm)) / 1000;
  }
  if (m <= 0 || esp <= 0 || larg <= 0) return 0;
  return round1(m * esp * DENSIDADE_ACO * (larg / 1000));
}

export function calcularMetrosTelha(ped: any, metragemRealParam?: number): number {
  const realParam = parseNumeroBr(metragemRealParam);
  if (realParam > 0) return round1(realParam);

  const realOp = parseNumeroBr(ped?.metragem_utilizada);
  if (realOp > 0) return round1(realOp);

  let vars: any[] = [];
  if (Array.isArray(ped?.variacoes_telhas)) vars = ped.variacoes_telhas;
  else if (typeof ped?.variacoes_telhas === "string" && ped.variacoes_telhas.trim()) {
    try {
      const parsed = JSON.parse(ped.variacoes_telhas);
      if (Array.isArray(parsed)) vars = parsed;
    } catch {}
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

export function ehTelhaDupla(ped: any): boolean {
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
  ped: any,
  bobinaSup: any = null,
  bobinaInf: any = null,
  bobinaSec: any = null,
  opcoes: { metragemReal?: number; etapa?: string } = {}
) {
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

  // Calcula peso físico de referência para cada face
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

  // Superior
  if (temSup && etapa !== "inferior") {
    if (kgSupGravado > 0) {
      kgSuperior = round1(kgSupGravado * razao);
    } else if (kgTotalOp > 0) {
      const baseSup = dupla && temInf ? kgTotalOp / 2 : Math.max(0, kgTotalOp - kgInfGravado - kgSecGravado);
      kgSuperior = round1((baseSup > 0 ? baseSup : kgFisicoSup) * razao);
    } else {
      kgSuperior = kgFisicoSup;
    }
  }

  // Inferior (apenas se telha dupla / bandeja e houver bobina inferior)
  if (temInf && etapa !== "superior") {
    if (kgInfGravado > 0) {
      kgInferior = round1(kgInfGravado * razao);
    } else if (kgTotalOp > 0 && dupla) {
      const baseInf = temSup ? kgTotalOp / 2 : kgTotalOp;
      kgInferior = round1((baseInf > 0 ? baseInf : kgFisicoInf) * razao);
    } else {
      kgInferior = kgFisicoInf;
    }
  }

  // Secundária (emenda)
  if (temSec && kgSecGravado > 0 && etapa !== "inferior") {
    kgSecundaria = round1(kgSecGravado * razao);
  }

  return {
    metros,
    kgSuperior,
    kgInferior,
    kgSecundaria,
    kgTotal: round1(kgSuperior + kgInferior + kgSecundaria),
  };
}

export function resolverKgParaBaixaDesbobinadeira(ordem: any, bobina: any = null): { kg: number; origem: string } {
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

export function resolverKgParaBaixaMaquinaCD(ordem: any, bobinaOuSlitter: any = null): { kg: number; origem: string } {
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

function extrairCodigoColchetes(texto: unknown): string {
  const m = String(texto || "").match(/\[([A-Z]{2,3}\d{2,6})\]/i);
  if (m) return m[1].toUpperCase();
  const m2 = String(texto || "").match(/\b((?:TE|CD|ST)\d{3,6})\b/i);
  return m2 ? m2[1].toUpperCase() : "";
}

export async function buscarBobinaPorIdOuCodigo(base44: any, idOuCodigo: unknown, textoFallback?: unknown): Promise<any | null> {
  const raw = String(idOuCodigo || "").trim();
  const ignorar = !raw || ["PENDENTE_MATERIAL", "A_DEFINIR", "NENHUMA", "SEM_BOBINA"].includes(raw.toUpperCase());

  if (!ignorar) {
    const porId = await base44.asServiceRole.entities.Bobina.get(raw).catch(() => null);
    if (porId?.id) return porId;

    const porCod = await base44.asServiceRole.entities.Bobina.filter({ codigo: raw.toUpperCase() }, "-created_date", 1).catch(() => []);
    if (Array.isArray(porCod) && porCod[0]?.id) return porCod[0];
  }

  const codFallback = extrairCodigoColchetes(textoFallback);
  if (codFallback) {
    const porCodFallback = await base44.asServiceRole.entities.Bobina.filter({ codigo: codFallback }, "-created_date", 1).catch(() => []);
    if (Array.isArray(porCodFallback) && porCodFallback[0]?.id) return porCodFallback[0];
  }
  return null;
}

export async function buscarSlitterPorIdOuCodigo(base44: any, idOuCodigo: unknown, textoFallback?: unknown): Promise<any | null> {
  const raw = String(idOuCodigo || "").trim();
  if (raw) {
    const porId = await base44.asServiceRole.entities.Slitter.get(raw).catch(() => null);
    if (porId?.id) return porId;

    const porCod = await base44.asServiceRole.entities.Slitter.filter({ codigo: raw.toUpperCase() }, "-created_date", 1).catch(() => []);
    if (Array.isArray(porCod) && porCod[0]?.id) return porCod[0];
  }
  const codFallback = extrairCodigoColchetes(textoFallback);
  if (codFallback && codFallback.startsWith("ST")) {
    const porCodFallback = await base44.asServiceRole.entities.Slitter.filter({ codigo: codFallback }, "-created_date", 1).catch(() => []);
    if (Array.isArray(porCodFallback) && porCodFallback[0]?.id) return porCodFallback[0];
  }
  return null;
}

export async function registrarAuditBaixa(base44: any, {
  entidade = "Bobina",
  registroId = "",
  codigo = "",
  usuario = "Sistema",
  unidade = "Matriz AJL",
  setor = "telhas",
  detalhes = "",
  antes = "",
  depois = "",
}: {
  entidade?: string;
  registroId?: string;
  codigo?: string;
  usuario?: string;
  unidade?: string;
  setor?: string;
  detalhes?: string;
  antes?: string;
  depois?: string;
}) {
  try {
    await base44.asServiceRole.entities.AuditLog.create({
      entidade,
      registro_id: registroId,
      codigo,
      acao: "baixa_automatica_bobina",
      usuario,
      unidade,
      setor,
      detalhes,
      valor_anterior: antes,
      valor_novo: depois,
      data_hora: new Date().toISOString(),
    });
  } catch (e) {
    console.warn("[baixaBobinaCore] Aviso ao gravar AuditLog:", e);
  }
}

/**
 * Executa baixa idempotente de bobinas (e insumos opcionais) para um Pedido (Fábrica de Telhas).
 */
export async function executarBaixaBobinaPedido(
  base44: any,
  ped: any,
  {
    metragemReal,
    etapa = "completa",
    usuario = "Sistema",
    baixarInsumos = false,
  }: { metragemReal?: number; etapa?: string; usuario?: string; baixarInsumos?: boolean } = {}
) {
  if (!ped?.id) throw new Error("Pedido inválido para baixa de bobina");

  const etapaNorm = String(etapa || "completa").toLowerCase();
  if (ped.estoque_bobina_baixado === true && etapaNorm === "completa") {
    return {
      success: true,
      ja_baixado: true,
      descontos: [],
      kg_total_baixado: 0,
      sem_bobina: false,
      aviso: null,
      pedido_id: ped.id,
    };
  }

  const agoraIso = new Date().toISOString();
  const descontos: any[] = [];
  const detalhesTexto: string[] = [];
  let kgTotalBaixadoAgora = 0;

  // Verifica se há variações com bobina_id próprio
  let variacoes: any[] = [];
  try {
    variacoes = Array.isArray(ped.variacoes_telhas)
      ? ped.variacoes_telhas
      : JSON.parse(ped.variacoes_telhas || "[]");
  } catch {
    variacoes = [];
  }
  const hasVarBobinas = Array.isArray(variacoes) && variacoes.some((v) => v?.bobina_id || v?.bobina_inf_id);

  let supBaixado = Boolean(ped.estoque_bobina_sup_baixado);
  let infBaixado = Boolean(ped.estoque_bobina_inf_baixado);
  let secBaixado = Boolean(ped.estoque_bobina_sec_baixado);
  let encontrouAlgumaBobina = false;

  if (hasVarBobinas) {
    const precisaInf = ehTelhaDupla(ped);
    const deduzirPorCampo = async (campoId: string, tipo: string, jaBaixadaFace: boolean) => {
      if (jaBaixadaFace) return false;
      const agrupado: Record<string, { bob: any; kg: number; metros: number }> = {};
      for (const v of variacoes) {
        if (campoId === "bobina_id" && v?.estoque_baixado === true) continue;
        if (campoId === "bobina_inf_id" && v?.estoque_inf_baixado === true) continue;

        const bid = v?.[campoId];
        if (!bid) continue;
        const mVar =
          parseNumeroBr(v?.metragem_real) > 0
            ? parseNumeroBr(v.metragem_real)
            : (parseNumeroBr(v?.qty || v?.qtd) * parseNumeroBr(v?.mm)) / 1000 ||
              parseNumeroBr(v?.qty || v?.qtd) * parseNumeroBr(v?.comprimento);
        if (mVar <= 0) continue;

        const bob = await buscarBobinaPorIdOuCodigo(base44, bid);
        if (!bob?.id) continue;
        encontrouAlgumaBobina = true;

        const kgVar = calcularPesoFisicoAcoKg({
          metros: mVar,
          espessuraMm: inferirEspessuraMm(ped, bob),
          larguraMm: inferirLarguraPadraoMm(ped, bob),
        });
        if (kgVar <= 0) continue;

        if (!agrupado[bob.id]) agrupado[bob.id] = { bob, kg: 0, metros: 0 };
        agrupado[bob.id].kg = round1(agrupado[bob.id].kg + kgVar);
        agrupado[bob.id].metros = round1(agrupado[bob.id].metros + mVar);
      }

      let baixou = false;
      for (const item of Object.values(agrupado)) {
        if (item.kg <= 0) continue;
        const pesoAntes = parseNumeroBr(item.bob.peso_kg);
        const novoPeso = Math.max(0, round1(pesoAntes - item.kg));
        const updateBob: any = { peso_kg: novoPeso };
        if (item.bob.metragem_restante != null) {
          updateBob.metragem_restante = Math.max(0, round1(parseNumeroBr(item.bob.metragem_restante) - item.metros));
        }
        // Regra: nunca arquiva automaticamente quando zera — mantém ativa com peso_kg = 0
        await base44.asServiceRole.entities.Bobina.update(item.bob.id, updateBob);
        kgTotalBaixadoAgora = round1(kgTotalBaixadoAgora + item.kg);
        baixou = true;
        const cod = item.bob.codigo || item.bob.id;
        descontos.push({
          tipo,
          id: item.bob.id,
          codigo: cod,
          kg_descontado: item.kg,
          peso_antes: pesoAntes,
          novo_peso: novoPeso,
          zerou: novoPeso <= 0,
        });
        const det = `${cod}: -${item.kg} kg (${pesoAntes} -> ${novoPeso} kg)`;
        detalhesTexto.push(det);
        await registrarAuditBaixa(base44, {
          entidade: "Bobina",
          registroId: item.bob.id,
          codigo: cod,
          usuario,
          unidade: ped.unidade || item.bob.unidade || "Matriz AJL",
          setor: "telhas",
          detalhes: `Pedido #${ped.numero_pedido || ped.id} (${ped.maquina || "Telhas"}): ${det}`,
          antes: `${pesoAntes} kg`,
          depois: `${novoPeso} kg`,
        });
      }
      return baixou;
    };

    if (etapaNorm !== "inferior") {
      if (await deduzirPorCampo("bobina_id", "bobina_variacao", supBaixado)) supBaixado = true;
    }
    if (precisaInf && etapaNorm !== "superior") {
      if (await deduzirPorCampo("bobina_inf_id", "bobina_inf_variacao", infBaixado)) infBaixado = true;
    }
  } else {
    const bobSup = await buscarBobinaPorIdOuCodigo(base44, ped.bobina_superior_id, ped.bobina_superior);
    const bobInf = await buscarBobinaPorIdOuCodigo(base44, ped.bobina_inferior_id, ped.bobina_inferior);
    const bobSec = await buscarBobinaPorIdOuCodigo(base44, ped.bobina_secundaria_id, ped.bobina_secundaria);

    if (bobSup || bobInf || bobSec) encontrouAlgumaBobina = true;

    const calculo = resolverKgParaBaixaTelha(ped, bobSup, bobInf, bobSec, {
      metragemReal,
      etapa: etapaNorm,
    });

    const aplicarAbateBobina = async (bob: any, kgDescontar: number, metrosAbater: number, tipo: string) => {
      if (!bob?.id || kgDescontar <= 0) return false;
      // Relê peso fresco caso superior e inferior apontem para a mesma bobina
      const bobFresca = (await base44.asServiceRole.entities.Bobina.get(bob.id).catch(() => null)) || bob;
      const pesoAntes = parseNumeroBr(bobFresca.peso_kg);
      const novoPeso = Math.max(0, round1(pesoAntes - kgDescontar));
      const updateBob: any = { peso_kg: novoPeso };
      if (bobFresca.metragem_restante != null && metrosAbater > 0) {
        updateBob.metragem_restante = Math.max(0, round1(parseNumeroBr(bobFresca.metragem_restante) - metrosAbater));
      }
      await base44.asServiceRole.entities.Bobina.update(bob.id, updateBob);
      kgTotalBaixadoAgora = round1(kgTotalBaixadoAgora + kgDescontar);
      const cod = bobFresca.codigo || bob.id;
      descontos.push({
        tipo,
        id: bob.id,
        codigo: cod,
        kg_descontado: kgDescontar,
        peso_antes: pesoAntes,
        novo_peso: novoPeso,
        zerou: novoPeso <= 0,
      });
      const det = `${cod}: -${kgDescontar} kg (${pesoAntes} -> ${novoPeso} kg)`;
      detalhesTexto.push(det);
      await registrarAuditBaixa(base44, {
        entidade: "Bobina",
        registroId: bob.id,
        codigo: cod,
        usuario,
        unidade: ped.unidade || bobFresca.unidade || "Matriz AJL",
        setor: "telhas",
        detalhes: `Pedido #${ped.numero_pedido || ped.id} (${ped.maquina || "Telhas"}): ${det}`,
        antes: `${pesoAntes} kg`,
        depois: `${novoPeso} kg`,
      });
      return true;
    };

    if (bobSup && !supBaixado && etapaNorm !== "inferior" && calculo.kgSuperior > 0) {
      if (await aplicarAbateBobina(bobSup, calculo.kgSuperior, calculo.metros, "bobina_superior")) {
        supBaixado = true;
      }
    }
    if (bobInf && !infBaixado && etapaNorm !== "superior" && calculo.kgInferior > 0) {
      if (await aplicarAbateBobina(bobInf, calculo.kgInferior, calculo.metros, "bobina_inferior")) {
        infBaixado = true;
      }
    }
    if (bobSec && !secBaixado && etapaNorm !== "inferior" && calculo.kgSecundaria > 0) {
      if (await aplicarAbateBobina(bobSec, calculo.kgSecundaria, 0, "bobina_secundaria")) {
        secBaixado = true;
      }
    }
  }

  // Opcional: insumos (isopor/manta/cola) se solicitado explicitamente
  if (baixarInsumos) {
    const metrosIns = calcularMetrosTelha(ped, metragemReal);
    const precisaEPS = ["TELHA + EPS", "TELHA + EPS + MANTA", "TELHA + EPS + TELHA", "TELHA BANDEJA"].includes(ped.produto);
    if (precisaEPS && ped.isopor_utilizado && ped.eps) {
      const isoporList = await base44.asServiceRole.entities.Isopor.filter({ tipo: ped.eps }).catch(() => []);
      if (isoporList?.[0]) {
        const iso = isoporList[0];
        const novaQtd = Math.max(0, (iso.quantidade || 0) - ped.isopor_utilizado);
        const novaMetragem = Math.max(0, (iso.metragem_total || 0) - ped.isopor_utilizado * 2);
        await base44.asServiceRole.entities.Isopor.update(iso.id, {
          quantidade: Math.round(novaQtd),
          metragem_total: round1(novaMetragem),
        }).catch(() => {});
      }
    }
    if (ped.produto === "TELHA + EPS + MANTA" && metrosIns > 0) {
      const mantas = await base44.asServiceRole.entities.Produto.filter({ categoria: "Consumivel", nome: "Manta" }).catch(() => []);
      if (mantas?.[0]) {
        const manta = mantas[0];
        await base44.asServiceRole.entities.Produto.update(manta.id, {
          quantidade: Math.max(0, round1((manta.quantidade || 0) - metrosIns)),
        }).catch(() => {});
      }
    }
  }

  const duplaComInf = ehTelhaDupla(ped) && Boolean(ped.bobina_inferior_id);
  const concluidoTotal =
    etapaNorm === "completa"
      ? kgTotalBaixadoAgora > 0 || (supBaixado && (!duplaComInf || infBaixado))
      : supBaixado && (!duplaComInf || infBaixado);

  const semBobina = !encontrouAlgumaBobina && kgTotalBaixadoAgora <= 0;
  const kgAcumulado = round1(parseNumeroBr(ped.kg_baixado_bobina) + kgTotalBaixadoAgora);
  const detalhesAcumulados = [ped.estoque_baixa_detalhes, ...detalhesTexto].filter(Boolean).join(" | ");

  const updatePedido: any = {
    estoque_bobina_sup_baixado: supBaixado,
    estoque_bobina_inf_baixado: infBaixado,
    estoque_bobina_sec_baixado: secBaixado,
    estoque_bobina_baixado: Boolean(concluidoTotal && !semBobina),
    kg_baixado_bobina: kgAcumulado,
    estoque_baixado_em: agoraIso,
    estoque_baixa_status: semBobina ? "sem_bobina" : concluidoTotal ? "baixado" : "parcial",
    estoque_baixa_detalhes: semBobina
      ? "OP finalizada sem bobina vinculada no estoque"
      : detalhesAcumulados,
  };

  await base44.asServiceRole.entities.Pedido.update(ped.id, updatePedido).catch((e: any) =>
    console.warn("[baixaBobinaCore] Erro ao gravar flags de baixa no Pedido:", e)
  );

  return {
    success: true,
    ja_baixado: false,
    descontos,
    kg_total_baixado: kgTotalBaixadoAgora,
    sem_bobina: semBobina,
    aviso: semBobina
      ? `Pedido #${ped.numero_pedido || ped.id} finalizado sem bobina vinculada — estoque de bobinas não foi descontado.`
      : null,
    pedido_id: ped.id,
  };
}

/**
 * Executa baixa idempotente de bobina para OrdemDesbobinadeira (Corte & Dobra).
 * Separada da idempotência de geração de ChapaCD.
 */
export async function executarBaixaBobinaDesbobinadeira(
  base44: any,
  ordem: any,
  { usuario = "Desbobinadeira" }: { usuario?: string } = {}
) {
  if (!ordem?.id) throw new Error("Ordem da Desbobinadeira inválida");

  if (ordem.estoque_bobina_baixado === true) {
    return {
      ja_baixado: true,
      descontos: [],
      kg_total_baixado: 0,
      sem_bobina: false,
      aviso: null,
      bobina: await buscarBobinaPorIdOuCodigo(base44, ordem.bobina_id, ordem.bobina_descricao),
      peso_calculado: parseNumeroBr(ordem.kg_baixado_bobina) || parseNumeroBr(ordem.peso_real_balanca_kg) || parseNumeroBr(ordem.kg_estimado),
    };
  }

  const agoraIso = new Date().toISOString();
  const bobina = await buscarBobinaPorIdOuCodigo(base44, ordem.bobina_id, ordem.bobina_descricao);
  const { kg: pesoADescontar, origem } = resolverKgParaBaixaDesbobinadeira(ordem, bobina);

  if (!bobina?.id) {
    await base44.asServiceRole.entities.OrdemDesbobinadeira.update(ordem.id, {
      estoque_bobina_baixado: false,
      estoque_baixa_status: "sem_bobina",
      estoque_baixa_detalhes: "Ordem finalizada sem bobina vinculada",
    }).catch(() => {});
    return {
      ja_baixado: false,
      descontos: [],
      kg_total_baixado: 0,
      sem_bobina: true,
      aviso: `Ordem #${ordem.numero_pedido || ordem.id} finalizada na Desbobinadeira sem bobina vinculada — estoque não foi descontado.`,
      bobina: null,
      peso_calculado: pesoADescontar,
    };
  }

  const descontos: any[] = [];
  if (pesoADescontar > 0) {
    const pesoAntes = parseNumeroBr(bobina.peso_kg);
    const novoPeso = Math.max(0, round1(pesoAntes - pesoADescontar));
    await base44.asServiceRole.entities.Bobina.update(bobina.id, {
      peso_kg: novoPeso,
    });
    const cod = bobina.codigo || bobina.id;
    const det = `${cod}: -${pesoADescontar} kg (${pesoAntes} -> ${novoPeso} kg) [${origem}]`;
    descontos.push({
      tipo: "bobina",
      id: bobina.id,
      codigo: cod,
      kg_descontado: pesoADescontar,
      peso_antes: pesoAntes,
      novo_peso: novoPeso,
      zerou: novoPeso <= 0,
      origem_calculo: origem,
    });
    await base44.asServiceRole.entities.OrdemDesbobinadeira.update(ordem.id, {
      estoque_bobina_baixado: true,
      kg_baixado_bobina: pesoADescontar,
      estoque_baixado_em: agoraIso,
      estoque_baixa_status: "baixado",
      estoque_baixa_detalhes: det,
      ...(parseNumeroBr(ordem.kg_estimado) <= 0 ? { kg_estimado: pesoADescontar } : {}),
    }).catch(() => {});

    await registrarAuditBaixa(base44, {
      entidade: "Bobina",
      registroId: bobina.id,
      codigo: cod,
      usuario,
      unidade: ordem.unidade || bobina.unidade || "Matriz AJL",
      setor: "corte_dobra",
      detalhes: `Desbobinadeira — Pedido #${ordem.numero_pedido || ordem.id}: ${det}`,
      antes: `${pesoAntes} kg`,
      depois: `${novoPeso} kg`,
    });

    return {
      ja_baixado: false,
      descontos,
      kg_total_baixado: pesoADescontar,
      sem_bobina: false,
      aviso: null,
      bobina,
      peso_calculado: pesoADescontar,
    };
  }

  await base44.asServiceRole.entities.OrdemDesbobinadeira.update(ordem.id, {
    estoque_bobina_baixado: false,
    estoque_baixa_status: "pendente",
    estoque_baixa_detalhes: "Peso calculado igual a 0 kg — conferir medidas/quantidade",
  }).catch(() => {});

  return {
    ja_baixado: false,
    descontos: [],
    kg_total_baixado: 0,
    sem_bobina: false,
    aviso: `Ordem #${ordem.numero_pedido || ordem.id} finalizada com peso calculado 0 kg — revise na Auditoria de Baixas.`,
    bobina,
    peso_calculado: 0,
  };
}

/**
 * Executa baixa idempotente de ChapaCD, Bobina direta ou Slitter para OrdemMaquinaCD (Corte & Dobra).
 */
export async function executarBaixaMaquinaCD(
  base44: any,
  ordem: any,
  { usuario = "Máquina C&D" }: { usuario?: string } = {}
) {
  if (!ordem?.id) throw new Error("Ordem de Máquina C&D inválida");

  if (ordem.estoque_bobina_baixado === true) {
    return {
      success: true,
      ja_baixado: true,
      descontos: [],
      kg_total_baixado: 0,
      sem_bobina: false,
      aviso: null,
    };
  }

  const agoraIso = new Date().toISOString();
  const descontos: any[] = [];
  const detalhesTexto: string[] = [];
  let kgTotalBaixado = 0;

  // 1. Baixa de ChapaCD (Chaparia)
  // A chapa só é consumida na PRIMEIRA etapa do roteiro. As etapas seguintes
  // (dobra/perfilagem criadas a partir do corte) herdam a mesma chapa_cd_id e
  // NÃO podem descontar a chapa uma segunda vez.
  const chapaJaConsumidaAntes =
    Boolean(ordem.ordem_corte_id) || parseNumeroBr(ordem.indice_etapa_atual) > 0;

  if (!chapaJaConsumidaAntes && ordem.chapa_origem === "chaparia" && ordem.chapa_cd_id && parseNumeroBr(ordem.quantidade) > 0) {
    const chapa = await base44.asServiceRole.entities.ChapaCD.get(ordem.chapa_cd_id).catch(() => null);
    if (chapa?.id) {
      const qtdAntes = parseNumeroBr(chapa.quantidade_disponivel);
      const qtdAbater = parseNumeroBr(ordem.quantidade);
      const novaQtd = Math.max(0, qtdAntes - qtdAbater);
      await base44.asServiceRole.entities.ChapaCD.update(chapa.id, {
        quantidade_disponivel: novaQtd,
        status: novaQtd === 0 ? "consumido" : chapa.status,
      });
      descontos.push({
        tipo: "chapa_cd",
        id: chapa.id,
        codigo: chapa.codigo || chapa.id,
        quantidade_descontada: qtdAbater,
        nova_quantidade: novaQtd,
      });
      detalhesTexto.push(`Chapa ${chapa.codigo || chapa.id}: -${qtdAbater} pçs (${qtdAntes} -> ${novaQtd})`);
    }
  }

  // 2. Baixa de Bobina direta OU Slitter (Perfiladeira C&D)
  const temReferenciaBobina = Boolean(ordem.bobina_id || ordem.chapa_origem === "direto" || String(ordem.maquina || "").toUpperCase().includes("PERFIL"));
  let baixouAco = false;

  if (ordem.bobina_id || String(ordem.maquina || "").toUpperCase().includes("PERFIL")) {
    // Tenta primeiro Bobina, depois Slitter
    const bobina = await buscarBobinaPorIdOuCodigo(base44, ordem.bobina_id, ordem.chapa_descricao || ordem.observacoes);
    if (bobina?.id) {
      const { kg, origem } = resolverKgParaBaixaMaquinaCD(ordem, bobina);
      if (kg > 0) {
        const pesoAntes = parseNumeroBr(bobina.peso_kg);
        const novoPeso = Math.max(0, round1(pesoAntes - kg));
        await base44.asServiceRole.entities.Bobina.update(bobina.id, { peso_kg: novoPeso });
        kgTotalBaixado = round1(kgTotalBaixado + kg);
        baixouAco = true;
        const cod = bobina.codigo || bobina.id;
        const det = `${cod}: -${kg} kg (${pesoAntes} -> ${novoPeso} kg) [${origem}]`;
        descontos.push({ tipo: "bobina", id: bobina.id, codigo: cod, kg_descontado: kg, peso_antes: pesoAntes, novo_peso: novoPeso, zerou: novoPeso <= 0 });
        detalhesTexto.push(det);
        await registrarAuditBaixa(base44, {
          entidade: "Bobina",
          registroId: bobina.id,
          codigo: cod,
          usuario,
          unidade: ordem.unidade || bobina.unidade || "Matriz AJL",
          setor: "corte_dobra",
          detalhes: `${ordem.maquina || "Máquina C&D"} — Pedido #${ordem.numero_pedido || ordem.id}: ${det}`,
          antes: `${pesoAntes} kg`,
          depois: `${novoPeso} kg`,
        });
      }
    } else {
      const slitter = await buscarSlitterPorIdOuCodigo(base44, ordem.bobina_id, ordem.chapa_descricao || ordem.observacoes);
      if (slitter?.id) {
        const { kg, origem } = resolverKgParaBaixaMaquinaCD(ordem, slitter);
        if (kg > 0) {
          const pesoAntes = parseNumeroBr(slitter.peso_kg);
          const novoPeso = Math.max(0, round1(pesoAntes - kg));
          await base44.asServiceRole.entities.Slitter.update(slitter.id, { peso_kg: novoPeso });
          kgTotalBaixado = round1(kgTotalBaixado + kg);
          baixouAco = true;
          const cod = slitter.codigo || slitter.id;
          const det = `Slitter ${cod}: -${kg} kg (${pesoAntes} -> ${novoPeso} kg) [${origem}]`;
          descontos.push({ tipo: "slitter", id: slitter.id, codigo: cod, kg_descontado: kg, peso_antes: pesoAntes, novo_peso: novoPeso, zerou: novoPeso <= 0 });
          detalhesTexto.push(det);
          await registrarAuditBaixa(base44, {
            entidade: "Slitter",
            registroId: slitter.id,
            codigo: cod,
            usuario,
            unidade: ordem.unidade || slitter.unidade || "Matriz AJL",
            setor: "corte_dobra",
            detalhes: `${ordem.maquina || "Perfiladeira"} — Pedido #${ordem.numero_pedido || ordem.id}: ${det}`,
            antes: `${pesoAntes} kg`,
            depois: `${novoPeso} kg`,
          });
        }
      }
    }
  }

  // 3. Desbloqueia dobra vinculada e repassa OBD (comportamento preservado)
  if (ordem.ordem_dobra_maquina) {
    const ordensDobra = await base44.asServiceRole.entities.OrdemMaquinaCD.filter({
      ordem_corte_id: ordem.id,
      status: "aguardando_corte",
    }).catch(() => []);
    for (const od of ordensDobra || []) {
      const updateData: any = { status: "pendente" };
      if (ordem.modificacao_blank && ordem.modificacao_descricao) {
        const obsDobra = `OBD: ${ordem.modificacao_descricao}`;
        updateData.observacoes = od.observacoes ? `${od.observacoes}\n${obsDobra}` : obsDobra;
      }
      await base44.asServiceRole.entities.OrdemMaquinaCD.update(od.id, updateData).catch(() => {});
      descontos.push({ tipo: "dobra_desbloqueada", id: od.id });
    }
  }

  const semBobina = temReferenciaBobina && !baixouAco && descontos.every((d) => d.tipo !== "chapa_cd");
  const marcouBaixado = descontos.some((d) => ["bobina", "slitter", "chapa_cd"].includes(d.tipo));

  await base44.asServiceRole.entities.OrdemMaquinaCD.update(ordem.id, {
    estoque_bobina_baixado: marcouBaixado,
    kg_baixado_bobina: kgTotalBaixado,
    estoque_baixado_em: agoraIso,
    estoque_baixa_status: marcouBaixado ? "baixado" : semBobina ? "sem_bobina" : "baixado",
    estoque_baixa_detalhes: detalhesTexto.join(" | ") || (semBobina ? "OP finalizada sem bobina/slitter vinculada" : "Sem baixa de bobina necessária (etapa intermediária)"),
  }).catch(() => {});

  return {
    success: true,
    ja_baixado: false,
    descontos,
    kg_total_baixado: kgTotalBaixado,
    sem_bobina: semBobina,
    aviso: semBobina
      ? `OP #${ordem.numero_pedido || ordem.id} (${ordem.maquina}) finalizada sem bobina/slitter vinculada — estoque não foi descontado.`
      : null,
  };
}