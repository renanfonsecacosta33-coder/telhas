/**
 * Núcleo do Método SCRAP integrado ao Lean Manufacturing (AJL Ferro e Aço).
 * S — Segregar na Origem (5S Seiri, Waste Hierarchy: Reuse > Recycle)
 * C — Coletar com Fluxo (5S Seiton/Seiso, Fluxo Contínuo)
 * R — Registrar em Tempo Real (Gemba / MES sem Consumo Fantasma)
 * A — Analisar Causa e Custo Real (Pareto, 6 Ms, COPQ & OEE ISO 22400-2)
 * P — Prevenir na Fonte (Poka-Yoke, TPM, SMED & Nesting)
 */

export const SCRAP_THRESHOLDS = Object.freeze({
  CACAMBA_ATENCAO_PCT: 70,
  CACAMBA_CRITICA_PCT: 85,
  BALANCA_TOLERANCIA_PCT: 5,
  AUTONOMIA_CRITICA_DIAS: 3,
  AUTONOMIA_ATENCAO_DIAS: 7,
  DESVIO_CONSUMO_ALERTA_PCT: 10,
  OEE_CLASSE_MUNDIAL_PCT: 85,
  NAVALHA_ATENCAO_PCT: 80,
});

export const SCRAP_PILLARS = Object.freeze([
  Object.freeze({
    key: "S",
    letra: "S",
    tituloPt: "Segregar na Origem",
    tituloEn: "Segregate / Sort",
    principioLean: "5S (Seiri) & Waste Hierarchy (Reuse > Recycle)",
    resumo:
      "Separar no momento do corte e da perfilagem o que é Retalho Aproveitável (estoque secundário reutilizável) do que é Sucata Real por liga metálica.",
    indicadoresChave: Object.freeze([
      "retalhoAproveitavelKg",
      "sucataRealKg",
      "taxaReaproveitamentoPct",
    ]),
  }),
  Object.freeze({
    key: "C",
    letra: "C",
    tituloPt: "Coletar com Fluxo",
    tituloEn: "Collect",
    principioLean: "5S (Seiton/Seiso) & Fluxo Contínuo",
    resumo:
      "Manter caçambas dedicadas por fábrica e liga com monitoramento de lotação (%) e solicitação preventiva de troca antes de transbordo.",
    indicadoresChave: Object.freeze([
      "lotacaoCacambaPct",
      "cacambasCriticas",
      "trocasPendentes",
    ]),
  }),
  Object.freeze({
    key: "R",
    letra: "R",
    tituloPt: "Registrar em Tempo Real",
    tituloEn: "Record",
    principioLean: "Gemba / MES sem Consumo Fantasma",
    resumo:
      "Registrar apontamentos de refugo de ponta de bobina, descarte, consumo real de cola/EPS e tickets da balança rodoviária sem depender de CLPs externos.",
    indicadoresChave: Object.freeze([
      "divergenciaBalancaPct",
      "desvioConsumoPct",
      "apontamentosRefugo",
    ]),
  }),
  Object.freeze({
    key: "A",
    letra: "A",
    tituloPt: "Analisar Causa e Custo Real",
    tituloEn: "Analyze",
    principioLean: "Pareto, 6 Ms (Ishikawa), COPQ & OEE (ISO 22400-2)",
    resumo:
      "Apurar o Custo da Má Qualidade (COPQ), Pareto financeiro de retrabalho, OEE real (D×P×Q), índice global de sucata e receita recuperada.",
    indicadoresChave: Object.freeze([
      "oeeGlobalPct",
      "indiceGlobalSucataPct",
      "prejuizoRetrabalhoR",
      "receitaRecuperadaR",
    ]),
  }),
  Object.freeze({
    key: "P",
    letra: "P",
    tituloPt: "Prevenir na Fonte",
    tituloEn: "Prevent",
    principioLean: "Poka-Yoke, TPM, SMED & Nesting",
    resumo:
      "Atacar causas raiz com aproveitamento/nesting de chapa, cronograma TPM de afiação de navalhas, controle de bobinas abertas e autonomia de insumos.",
    indicadoresChave: Object.freeze([
      "aproveitamentoChapaPct",
      "manutencoesVencidas",
      "autonomiaMinimaDias",
    ]),
  }),
]);

export const REWORK_CATEGORIES = Object.freeze([
  Object.freeze({
    codigo: "ERR_MEDIDA_DOBRA",
    label: "Erro de Medida / Dobra Incorreta",
    pilar6M: "Método",
    keywords: Object.freeze([
      "medida",
      "cota",
      "dobra",
      "angulo",
      "tamanho",
      "comprimento",
      "largura",
    ]),
  }),
  Object.freeze({
    codigo: "CORTE_NAVALHA_GASTA",
    label: "Corte Fora de Esquadro / Navalha Gasta",
    pilar6M: "Máquina",
    keywords: Object.freeze([
      "navalha",
      "esquadro",
      "rebarba",
      "lamin",
      "guilhotina",
      "corte",
      "gasta",
      "cega",
    ]),
  }),
  Object.freeze({
    codigo: "MATERIAL_ESPESSURA",
    label: "Material / Espessura Errada",
    pilar6M: "Material",
    keywords: Object.freeze([
      "espessura",
      "chapa errada",
      "bobina errada",
      "cor errada",
      "material errado",
      "qualidade errada",
    ]),
  }),
  Object.freeze({
    codigo: "ERRO_PROGRAMACAO",
    label: "Erro de Programação / Desenvolvimento",
    pilar6M: "Método",
    keywords: Object.freeze([
      "programacao",
      "desenvolvimento",
      "cnc",
      "laser",
      "pcp",
      "desenho",
      "croqui",
    ]),
  }),
  Object.freeze({
    codigo: "DEFEITO_MATERIA_PRIMA",
    label: "Defeito de Matéria-Prima (Oxidação/Empeno)",
    pilar6M: "Material",
    keywords: Object.freeze([
      "oxidacao",
      "ferrugem",
      "empeno",
      "ondulacao",
      "defeito",
      "materia-prima",
      "materia prima",
      "mancha",
    ]),
  }),
  Object.freeze({
    codigo: "DANO_MANUSEIO",
    label: "Dano de Manuseio / Transporte Interno",
    pilar6M: "Mão de Obra",
    keywords: Object.freeze([
      "manuseio",
      "transporte",
      "amassado",
      "risco",
      "arranhao",
      "queda",
      "ponte",
      "empilhadeira",
    ]),
  }),
  Object.freeze({
    codigo: "OUTROS",
    label: "Outros / Não Especificado",
    pilar6M: "Outro",
    keywords: Object.freeze(["outros", "nao especificado"]),
  }),
]);

function limparTextoNormalizacao(texto) {
  return String(texto ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Normaliza motivos livres de retrabalho/refugo para categorias padronizadas do método SCRAP (6 Ms).
 * @param {string | null | undefined} motivo
 * @returns {{ codigo: string, label: string, chave: string, pilar6M: string, original: string }}
 */
export function normalizarMotivoRetrabalho(motivo) {
  const original = String(motivo ?? "").trim();
  if (!original) {
    return {
      codigo: "OUTROS",
      label: "Não especificado",
      chave: "NAO_ESPECIFICADO",
      pilar6M: "Outro",
      original: "",
    };
  }

  const limpo = limparTextoNormalizacao(original);
  const codigoLimpo = limpo.toUpperCase();

  // 1. Verifica correspondência exata por código padronizado (exceto OUTROS tratado abaixo)
  for (const cat of REWORK_CATEGORIES) {
    if (cat.codigo === "OUTROS") continue;
    if (codigoLimpo === cat.codigo) {
      return {
        codigo: cat.codigo,
        label: cat.label,
        chave: cat.codigo,
        pilar6M: cat.pilar6M,
        original,
      };
    }
  }

  // 2. Verifica correspondência por palavras-chave nas 6 categorias principais
  for (const cat of REWORK_CATEGORIES) {
    if (cat.codigo === "OUTROS") continue;
    const matched = cat.keywords.some((kw) => limpo.includes(limparTextoNormalizacao(kw)));
    if (matched) {
      return {
        codigo: cat.codigo,
        label: cat.label,
        chave: cat.codigo,
        pilar6M: cat.pilar6M,
        original,
      };
    }
  }

  // 3. Caso explícito de OUTROS / Não especificado
  if (
    codigoLimpo === "OUTROS" ||
    limpo === "outros" ||
    limpo === "outro" ||
    limpo === "nao especificado" ||
    limpo === "outros / nao especificado"
  ) {
    const catOutros = REWORK_CATEGORIES[REWORK_CATEGORIES.length - 1];
    return {
      codigo: catOutros.codigo,
      label: catOutros.label,
      chave: catOutros.codigo,
      pilar6M: catOutros.pilar6M,
      original,
    };
  }

  // 4. Motivo customizado: preserva descrição formatada e agrupa por chave normalizada
  const collapsed = original.replace(/\s+/g, " ");
  const formatted = collapsed.charAt(0).toUpperCase() + collapsed.slice(1);
  return {
    codigo: "OUTROS",
    label: formatted,
    chave: `CUSTOM:${limpo}`,
    pilar6M: "Outro",
    original,
  };
}
