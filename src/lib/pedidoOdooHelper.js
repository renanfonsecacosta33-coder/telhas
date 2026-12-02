import { stripHtml } from "@/lib/stripHtml";
import { extrairEspecificacao } from "@/lib/descricaoExtractor";
import { indicesDaOp, opDaMesmaOf } from "@/lib/opVinculoSeguro";
import normalizarStatusItem from "@/lib/statusItemPcp";

// Helper compartilhado para itens de PedidoOdoo com status por peça.
// Normaliza itens_json garantindo campos de status por item.

const STATUS_DEFAULTS = {
  status: "pendente",        // pendente | em_producao | concluido
  maquina: "",               // máquina selecionada (CD)
  quantidade_produzida: 0,   // peças já produzidas (CD)
  medicao: ""                // medição conferida (CD)
};

// ── Cache de parsing por OF ─────────────────────────────────────────────────
// getItens e classGrupo são chamados dezenas de vezes por render (progresso,
// status de execução, cards, filtros). O parse do itens_json + as expressões
// regulares de normalização eram refeitos a cada chamada, travando a tela.
const cacheItens = new WeakMap();
const cacheGrupo = new WeakMap();

export function getItens(pedido) {
  if (!pedido) return [];
  const json = typeof pedido.itens_json === "string" ? pedido.itens_json : null;
  if (json === null) return normalizarItens(pedido);
  const guardado = cacheItens.get(pedido);
  if (guardado && guardado.json === json) return guardado.itens.map((it) => ({ ...it }));
  const itens = normalizarItens(pedido);
  cacheItens.set(pedido, { json, itens });
  // Cópia rasa: cada consumidor altera o array/itens sem contaminar o cache.
  return itens.map((it) => ({ ...it }));
}

function normalizarItens(pedido) {
  let arr = [];
  if (Array.isArray(pedido.itens)) {
    arr = pedido.itens;
  } else if (typeof pedido.itens_json === "string" && pedido.itens_json.trim()) {
    try { arr = JSON.parse(pedido.itens_json); } catch { arr = []; }
  } else if (Array.isArray(pedido.itens_json)) {
    arr = pedido.itens_json;
  }
  const mapeados = arr.map((it, idx) => {
    const unid = normalizarUnidadeMedidaItem(it);
    return {
      ...STATUS_DEFAULTS,
      ...it,
      status: normalizarStatusItem(it),
      unidade: unid,
      _idx: idx
    };
  });

  // Normalização inteligente de Bobininha em memória:
  // Se a observação contiver ex: "2 X 30 M IMPORTADA", ajusta quantidade: 2, medida: 30000, metragem_total: 60
  return mapeados.map((it) => {
    const prod = String(it.produto || "").trim();
    const desc = String(it.descricao || it.observacao || "").trim();
    const textoCompleto = `${prod} ${desc}`.trim();
    const ehTelhaOuChapa = /(telha|chapa|perfil|cumeeira|painel)/i.test(textoCompleto);
    const isBobininha = !ehTelhaOuChapa && /(bobininha|bobinina|slitter|corte\s*longitudinal|fita\s*de\s*a[cç]o|fitas\s*de\s*a[cç]o|desbobinamento|desbobinador)/i.test(textoCompleto);
    if (isBobininha) {
      const espTec = extrairEspecificacao(textoCompleto, it.quantidade, it.unidade);
      if (espTec && espTec.tipo_conformacao === "bobininha" && espTec.pecas > 0) {
        const qNova = espTec.pecas;
        const compMmNovo = String(espTec.comprimento_mm || 30000);
        const totalMNovo = espTec.metragem_total || (qNova * (espTec.comprimento_m || 30));
        return {
          ...it,
          quantidade: qNova,
          medida: compMmNovo,
          metragem_total: totalMNovo,
          unidade: "UN",
          maquina: it.maquina || "DESBOBINADOR"
        };
      }
    }

    // Enriquecimento inteligente de itens de Corte & Dobra / Perfis / Cantoneiras
    if (classGrupo(it) === "cd" || /(chapa|perfil|dobr|cantoneira)/i.test(textoCompleto)) {
      const espTec = extrairEspecificacao(textoCompleto, it.quantidade, it.unidade);
      if (espTec && espTec.tem_especificacao) {
        return {
          ...it,
          quantidade_pecas: espTec.quantidade || it.quantidade_pecas,
          comprimento_mm: espTec.comprimento_mm || it.comprimento_mm,
          comprimento_m: espTec.comprimento_m || it.comprimento_m,
          desenvolvimento_mm: espTec.desenvolvimento_mm || it.desenvolvimento_mm,
          medida: it.medida && it.medida !== "—" && it.medida !== "-" ? it.medida : (espTec.dimensoes_fmt || it.medida)
        };
      }
    }

    return it;
  });
}

// Aceita item individual (obj), Pedido/OF completo (obj com itens_json) ou categoria + produto (strings)
export function classGrupo(itemOrCat, produtoNome = "") {
  const temJson = typeof itemOrCat === "object" && itemOrCat !== null && typeof itemOrCat.itens_json === "string" && !produtoNome;
  if (!temJson) return classGrupoCalc(itemOrCat, produtoNome);
  const chave = `${itemOrCat.itens_json}|${itemOrCat.produto || ""}|${itemOrCat.descricao || ""}|${itemOrCat.of_nome || ""}`;
  const guardado = cacheGrupo.get(itemOrCat);
  if (guardado && guardado.chave === chave) return guardado.valor;
  const valor = classGrupoCalc(itemOrCat, produtoNome);
  cacheGrupo.set(itemOrCat, { chave, valor });
  return valor;
}

function classGrupoCalc(itemOrCat, produtoNome = "") {
  let cat = "";
  let prod = "";
  let desc = "";
  let obs = "";
  let unid = "";
  let ofNome = "";
  let itens = [];
  let textosItensAgregados = "";
  let produtoTelhaExplicito = false;

  if (typeof itemOrCat === "object" && itemOrCat !== null) {
    // Se for objeto Pedido ou OF, tenta inspecionar itens_json / itens
    if (Array.isArray(itemOrCat.itens)) {
      itens = itemOrCat.itens;
    } else if (typeof itemOrCat.itens_json === "string" && itemOrCat.itens_json.trim()) {
      try { itens = JSON.parse(itemOrCat.itens_json); } catch {}
    } else if (Array.isArray(itemOrCat.itens_json)) {
      itens = itemOrCat.itens_json;
    }

    if (itens.length > 0) {
      // Prioridade: inspeciona todos os itens reais da ordem de fabricação
      textosItensAgregados = itens.map(it =>
        `${it.categoria || ""} ${it.produto || it.product_name || ""} ${it.descricao || it.description || ""} ${it.observacao || it.obs || ""} ${it.unidade || it.uom || ""}`
      ).join(" ");
      const first = itens[0] || {};
      cat = String(first.categoria || itemOrCat.categoria || "").trim().toLowerCase();
      prod = String(first.produto || first.product_name || itemOrCat.produto || "").trim().toLowerCase();
      desc = String(first.descricao || first.description || itemOrCat.descricao || "").trim().toLowerCase();
      obs = String(first.observacao || first.obs || itemOrCat.observacao || "").trim().toLowerCase();
      ofNome = String(itemOrCat.of_nome || "").trim().toLowerCase();
      unid = String(first.unidade || first.uom || itemOrCat.unidade || "").trim().toUpperCase();
    } else {
      cat = String(itemOrCat.categoria || "").trim().toLowerCase();
      prod = String(itemOrCat.produto || itemOrCat.product_name || "").trim().toLowerCase();
      desc = String(itemOrCat.descricao || itemOrCat.description || "").trim().toLowerCase();
      obs = String(itemOrCat.observacao || itemOrCat.obs || "").trim().toLowerCase();
      ofNome = String(itemOrCat.of_nome || "").trim().toLowerCase();
      unid = String(itemOrCat.unidade || itemOrCat.uom || itemOrCat.product_uom || "").trim().toUpperCase();
    }

    // Se o pedido tiver contagens de itens pré-computadas e nenhum item detalhado ou texto
    if (itens.length === 0 && !prod && !desc && !ofNome) {
      if ((itemOrCat.itens_cd_count || 0) > 0 && !(itemOrCat.itens_telha_count > 0) && !(itemOrCat.itens_frisada_count > 0)) return "cd";
      if ((itemOrCat.itens_frisada_count || 0) > 0 && !(itemOrCat.itens_cd_count > 0) && !(itemOrCat.itens_telha_count > 0)) return "frisada";
      if ((itemOrCat.itens_telha_count || 0) > 0 && !(itemOrCat.itens_cd_count > 0) && !(itemOrCat.itens_frisada_count > 0)) return "telha";
    }

    // Se o item/pedido tem setor explícito definido (ex: atribuído pelo PCP ou Odoo)
    const setorObj = String(itemOrCat.setor || itemOrCat.sector || "").trim().toLowerCase();
    if (setorObj === "cd" || setorObj === "corte_dobra") return "cd";
    if (setorObj === "frisada" || setorObj === "frisadas") return "frisada";

    // Produto explicitamente de TELHA (ex: "Telha Bandeja (0,43) Nacional"): acessórios citados
    // na descrição (pingadeira, rufo, calha) ou máquina de C&D já gravada NÃO mudam o setor.
    produtoTelhaExplicito = /^\s*telha\b/i.test(prod) || /\btelha\s+(bandeja|tp|ondulada|colonial|sanduiche|termoacustica|simples|perfilada|painel|eps)\b/i.test(`${prod} ${desc}`);

    // Se o item já possui máquina atribuída no PCP:
    const maqStr = String(itemOrCat.maquina || itemOrCat.machine || itemOrCat.maquina_alocada || "").trim().toLowerCase();
    if (maqStr) {
      if (!produtoTelhaExplicito && /(dobradeira|guilhotina|plasma|corte\s*3m|corte\s*6m|dobra\s*3m|dobra\s*6m|perfiladeira|desbobinadeira)/i.test(maqStr)) {
        return "cd";
      }
      if (/(frisada|expedi[cç][aã]o)/i.test(maqStr)) {
        return "frisada";
      }
      if (/(tp\s*-\s*25|tp\s*-\s*40|ondulada|colonial|desbobinador\b)/i.test(maqStr)) {
        return "telha";
      }
    }
  } else {
    cat = String(itemOrCat || "").trim().toLowerCase();
    prod = String(produtoNome || "").trim().toLowerCase();
    produtoTelhaExplicito = /^\s*telha\b/i.test(prod);
  }

  // Setor forçado manualmente pelo PCP/Gestor (PIN 0000) — soberano sobre a detecção automática.
  // Se TODOS os itens da ordem foram ajustados para o mesmo setor, a ordem inteira segue ele.
  if (itens.length > 0) {
    const forcos = itens.map(i => (i && typeof i === "object" ? i.setor_forcado : null));
    if (forcos.every(v => v === forcos[0]) && ["telha", "cd", "frisada"].includes(forcos[0])) return forcos[0];
  } else if (typeof itemOrCat === "object" && itemOrCat !== null && ["telha", "cd", "frisada"].includes(itemOrCat.setor_forcado)) {
    return itemOrCat.setor_forcado;
  }

  // Se o item/pedido tiver máquina programada em qualquer um dos itens filhos
  if (itens.length > 0) {
    const temMaqCdFilho = itens.some(it => {
      const m = String(it?.maquina || it?.machine || "").toLowerCase();
      return /(dobradeira|guilhotina|plasma|corte\s*3m|corte\s*6m|dobra\s*3m|dobra\s*6m|perfiladeira|desbobinadeira)/i.test(m);
    });
    const temMaqTelhaFilho = itens.some(it => {
      const m = String(it?.maquina || it?.machine || "").toLowerCase();
      return /(tp\s*-\s*25|tp\s*-\s*40|ondulada|colonial|desbobinador\b)/i.test(m);
    });
    if (temMaqCdFilho && !temMaqTelhaFilho && !produtoTelhaExplicito) return "cd";
  }

  // Texto consolidado para busca de palavras-chave
  const textoGeral = `${cat} ${prod} ${desc} ${obs} ${ofNome} ${textosItensAgregados}`.toLowerCase();

  // 1. Frisadas / Lambris (prioridade exclusiva de Frisada/Expedição)
  if (["frisadas", "frisada"].includes(cat) || /(frisad|lambri)/i.test(textoGeral)) return "frisada";

  // 2. CORTE E DOBRA (100% Perfis, Cantoneiras, Chapas/Chaparia, Dobras, Calhas/Rufos, Cotas de Dobra e Itens em KG)
  // Regra de ouro da fábrica AJL:
  // - Chapas (incluindo erros de digitação: CHAAPA, CHAAAAPA, CHPA, CHAPARIA, CH. 0,95, etc.) são SEMPRE CORTE E DOBRA!
  // - Qualquer item com unidade KG ou com indicação de peso em KG (ex: 68 kg) é CORTE E DOBRA (telhas nunca são vendidas em KG)!
  // - Peças com cotas de dobra (ex: 20X380X20X20X3000) são peças de dobradeira CNC/manual -> CORTE E DOBRA!
  // - Tudo que for PERFIL, CANTONEIRA, TRILHO, BARRA, TUBO, DOBRA, GUILHOTINA, SLITTER é CORTE E DOBRA 100%!
  // - Calhas, rufos e pingadeiras dobradas são peças clássicas de dobradeira 3m/6m de Corte e Dobra!
  const isChapa = /(\bch+a+p+a[s]?\b|\bchpas?\b|\bchaparia\b|\bch\s*[0-9]+[,\.]|\bchapa\s*dobrad|\bblank\b|\bblanks\b)/i.test(textoGeral);
  const isPerfilCd = /(perfil|perfis|cantoneir|trilho|barra|tubo|corte\s*e\s*dobra|corte_dobra|\bcd\b|guilhot|slitter|oxicorte|oxiacet|chanfr|dobradeir|dobrada|dobrado|\bdobra\b|pingadeira|rufo|calha|colarinho|cabeceira|condutor)/i.test(textoGeral);
  const temCotasDobra = /\b\d+\s*x\s*\d+\s*x\s*\d+/i.test(textoGeral);
  const temKg = (
    ["KG", "KGS", "QUILO", "QUILOS"].includes(unid) ||
    /\(padr[aã]o\s*-\s*kg\)/i.test(textoGeral) ||
    /\[padr[aã]o\s*-\s*kg\]/i.test(textoGeral) ||
    /\bpadr[aã]o\s*-\s*kg\b/i.test(textoGeral) ||
    /\b\d+([,\.]\d+)?\s*kg\b/i.test(textoGeral)
  );

  // Telhas e bobininhas perfiladas contínuas (exclusivo galpão telhas):
  const isTelhaOuBobininhaExpressa = /\b(telha|bobininha|bobinina|bobina\s*fita|desbobinamento\s*fita)\b/i.test(textoGeral) && !isChapa && !temCotasDobra;

  if (isChapa || temCotasDobra || (isPerfilCd && !produtoTelhaExplicito) || (temKg && !isTelhaOuBobininhaExpressa)) {
    return "cd";
  }

  // 3. TELHAS (Bobininhas, Telhas, Cumeeiras padrão)
  return "telha";
}

/**
 * Identifica se um item específico pertence ao galpão de Corte & Dobra
 */
export function isItemCD(item, pedido = null) {
  if (!item) return false;
  if (item.setor_forcado === "cd") return true;
  if (item.setor_forcado === "telha" || item.setor_forcado === "frisada") return false;
  if (item.setor === "cd" || item.setor === "corte_dobra") return true;

  // Produto explicitamente de TELHA (ex: "Telha Bandeja ...") nunca é Corte e Dobra,
  // mesmo que a descrição cite pingadeira/rufo/calha ou exista máquina de C&D já gravada.
  const textoTelha = `${item.produto || ""} ${item.descricao || ""}`;
  if (
    /^\s*telha\b/i.test(String(item.produto || "")) ||
    /\btelha\s+(bandeja|tp|ondulada|colonial|sanduiche|termoacustica|simples|perfilada|painel|eps)\b/i.test(textoTelha)
  ) {
    return false;
  }

  const maq = String(item.maquina || item.machine || item.maquina_alocada || "").trim().toLowerCase();
  if (/(dobradeira|guilhotina|plasma|corte\s*3m|corte\s*6m|dobra\s*3m|dobra\s*6m|perfiladeira|desbobinadeira)/i.test(maq)) {
    return true;
  }

  if (pedido && (pedido.setor === "corte_dobra" || pedido.setor === "cd")) {
    const prod = String(item.produto || item.descricao || "").toLowerCase();
    if (!/\b(telha|tp\s*-\s*25|tp\s*-\s*40|ondulada|colonial)\b/i.test(prod)) {
      return true;
    }
  }

  return classGrupo(item) === "cd";
}

export function normalizarUnidadeMedidaItem(item, setorHint = null) {
  if (!item) return "UN";

  const prod = String(item.produto || item.product || item.product_name || item.of_nome || "").trim();
  const desc = String(item.descricao || item.description || item.observacao || item.obs || item.name || "").trim();
  const textoCompleto = `${prod} ${desc}`.toUpperCase();
  const rawUnidade = String(item.unidade || item.uom || item.product_uom || "").trim().toUpperCase();

  // 0. A unidade é herdada do Odoo: se a OF veio em MT (metros) ou KG, é isso que aparece.
  if (["MT", "M", "MTS", "METRO", "METROS"].includes(rawUnidade)) return "MT";
  if (["KG", "KGS", "QUILO", "QUILOS"].includes(rawUnidade)) return "KG";

  // 1. Detecção explícita no texto do produto/descrição (padrão oficial de cadastro no Odoo AJL)
  // Ex: "Frisada V Ch 28 (0,43) POR METRO (Padrão - BR)"
  // Ex: "576 - Perfil 06 C/ 3000 Ch 1,25 (Trilho Lateral da porta de aço) (Padrão - BR)"
  // Ex: "Perfil ... (Padrão - BR)"
  if (
    /\(PADR[AÃ]O\s*-\s*BR\)/i.test(textoCompleto) ||
    /\[PADR[AÃ]O\s*-\s*BR\]/i.test(textoCompleto) ||
    /\bPADR[AÃ]O\s*-\s*BR\b/i.test(textoCompleto) ||
    /\bPOR\s+METRO\s*\(PADR[AÃ]O\s*-\s*BR\)/i.test(textoCompleto) ||
    /\b\(BR\)/i.test(textoCompleto) ||
    /\/BR\b/i.test(textoCompleto)
  ) {
    return "BR";
  }

  if (
    /\(PADR[AÃ]O\s*-\s*UN\)/i.test(textoCompleto) ||
    /\[PADR[AÃ]O\s*-\s*UN\]/i.test(textoCompleto) ||
    /\bPADR[AÃ]O\s*-\s*UN\b/i.test(textoCompleto) ||
    /\(PADR[AÃ]O\s*-\s*P[EÇ]A\)/i.test(textoCompleto) ||
    /\[PADR[AÃ]O\s*-\s*P[EÇ]A\]/i.test(textoCompleto)
  ) {
    return "UN";
  }

  if (
    /\(PADR[AÃ]O\s*-\s*KG\)/i.test(textoCompleto) ||
    /\[PADR[AÃ]O\s*-\s*KG\]/i.test(textoCompleto) ||
    /\bPADR[AÃ]O\s*-\s*KG\b/i.test(textoCompleto)
  ) {
    return "KG";
  }

  const setor = setorHint || classGrupo(item);

  // 2. CORTE E DOBRA e FRISADAS:
  // Regra inviolável: CORTE E DOBRA E FRISADAS NUNCA TRABALHAM COM "MT"
  if (setor === "cd" || setor === "corte_dobra" || setor === "frisada") {
    // Se a unidade já informada for BR ou se o produto indicar barra/perfil:
    if (
      ["BR", "BARRA", "BARRAS"].includes(rawUnidade) ||
      /\bPERFIL\b/i.test(textoCompleto) ||
      /\bTRILHO\b/i.test(textoCompleto) ||
      /\bCANTONEIRA\b/i.test(textoCompleto) ||
      /\bBARRA\b/i.test(textoCompleto) ||
      /\bc\/\s*3000\b/i.test(textoCompleto) ||
      /\bc\/\s*6000\b/i.test(textoCompleto) ||
      /\bc\/\s*2000\b/i.test(textoCompleto) ||
      /\b3000\s*MM\b/i.test(textoCompleto) ||
      /\b6000\s*MM\b/i.test(textoCompleto)
    ) {
      return "BR";
    }

    // Se indicar expressamente UN / peça / PC
    if (["PC", "PCS", "PÇ", "PÇS", "PECA", "PECAS", "UN", "UND", "UNID", "UNIDADE", "UNIDADES"].includes(rawUnidade)) {
      return "PC";
    }

    // Se a unidade informada for KG
    if (["KG", "KGS", "QUILO", "QUILOS"].includes(rawUnidade)) {
      return "KG";
    }

    // Frisadas (se não capturado acima)
    if (setor === "frisada") {
      if (/\bc\/\s*\d{3,4}\b/i.test(textoCompleto)) return "BR";
      return "BR";
    }

    // PADRÃO DE CORTE E DOBRA: KG!
    return "KG";
  }

  // 3. TELHAS:
  if (setor === "telha") {
    // Acessórios de telhas (cumeeira, parafuso, fita, vedação, calha, rufo avulso) são UN ou PC
    if (
      /\b(CUMEEIRA|PARAFUSO|FITA|VEDACAO|VEDA[CÇ][AÃ]O|PU\s*40|SILICONE|SOQUETE|BROCA)\b/i.test(textoCompleto)
    ) {
      if (["UN", "UND", "UNID", "UNIDADE", "UNIDADES", "PC", "PCS", "PÇ", "PÇS", "PECA", "PECAS"].includes(rawUnidade)) return "UN";
      return "UN";
    }
    // Bobininha / Bobina em KG
    if (["KG", "KGS"].includes(rawUnidade)) {
      return "KG";
    }
    // Telhas perfiladas usam MT
    if (["MT", "M", "METRO", "METROS"].includes(rawUnidade) || !rawUnidade) {
      return "MT";
    }
    if (["UN", "PC", "BR"].includes(rawUnidade)) {
      return rawUnidade;
    }
    return "MT";
  }

  // Fallback geral:
  if (["BR", "BARRA", "BARRAS"].includes(rawUnidade)) return "BR";
  if (["KG", "KGS", "QUILO", "QUILOS"].includes(rawUnidade)) return "KG";
  if (["UN", "UND", "UNID", "UNIDADE", "UNIDADES", "PC", "PCS", "PÇ", "PÇS", "PECA", "PECAS"].includes(rawUnidade)) return "UN";
  if (["MT", "M", "METRO", "METROS"].includes(rawUnidade)) return "MT";

  return rawUnidade || "UN";
}

/**
 * Formata a quantidade de uma ordem ou item respeitando a unidade estrita:
 * - Se vier em KG: exibe em "kg" (ou "X pçs (Y kg)" se houver peças na instrução). Nunca "1000 pç".
 * - Se vier em PC / UN / Peça: exibe em "pçs" (ou "pç").
 * - Se vier em BR: exibe em "barras".
 * - Se vier em MT: exibe em "m".
 */
export function formatarQuantidadeComUnidade(itemOuOrdem) {
  if (!itemOuOrdem) return "0";
  const unid = String(itemOuOrdem.unidade || itemOuOrdem.uom || itemOuOrdem.product_uom || "").trim().toUpperCase();
  const qtd = Number(itemOuOrdem.quantidade ?? itemOuOrdem.qtd ?? 0);
  const pecas = Number(itemOuOrdem.quantidade_pecas ?? itemOuOrdem.pecas ?? 0);
  const peso = Number(itemOuOrdem.peso_kg ?? itemOuOrdem.kg_estimado ?? 0);

  if (["KG", "KGS", "QUILOS", "QUILO"].includes(unid) || (peso > 0 && qtd === peso && pecas > 0)) {
    if (pecas > 0) {
      return `${pecas} pç${pecas > 1 ? "s" : ""} (${(peso || qtd).toLocaleString("pt-BR")} kg)`;
    }
    return `${qtd.toLocaleString("pt-BR")} kg`;
  }

  if (["BR", "BARRA", "BARRAS"].includes(unid)) {
    return `${qtd} ${qtd === 1 ? "barra" : "barras"}`;
  }

  if (["MT", "M", "METRO", "METROS"].includes(unid)) {
    return `${qtd.toLocaleString("pt-BR")} m`;
  }

  // Padrão PC / Peça:
  return `${qtd} pç${qtd > 1 ? "s" : ""}`;
}

export function itensPorGrupo(itens, grupo) {
  return itens.filter((i) => classGrupo(i) === grupo);
}

// Percentual global baseado em TODOS os itens do pedido (considerando etapas reais de produção)
export function computePercentual(itens) {
  if (!itens || itens.length === 0) return 0;
  let totalPontos = 0;
  for (const it of itens) {
    if (it.status === "concluido" || it.status === "finalizado") {
      totalPontos += 1.0;
    } else if (it.status === "aguardando_colagem") {
      const isSand = /(eps|manta|sanduiche|sanduíche|isopor|termoacustica|termoacústica|bandeja)/i.test(String(it.produto || it.descricao || ""));
      totalPontos += isSand ? 0.85 : 1.0;
    } else if (it.status === "em_producao") {
      totalPontos += 0.50; // OP criada na máquina / em produção
    } else if (it.maquina) {
      totalPontos += 0.50; // Máquina atribuída
    } else {
      totalPontos += 0.15; // Distribuído na fila
    }
  }
  return Math.min(100, Math.round((totalPontos / itens.length) * 100));
}

// Percentual de um sub-pacote (ex: só telhas)
export function computePercentualGrupo(itens, grupo) {
  const sub = itensPorGrupo(itens, grupo);
  if (sub.length === 0) return 0;
  return computePercentual(sub);
}

// Localiza a OP correspondente a um item específico de forma estrita,
// evitando que OPs de outros itens ou outras OFs do mesmo pedido de venda
// contaminem este item.
export function localizarOpDoItem(it, opsList = [], todosItens = []) {
  if (!opsList || opsList.length === 0 || !it) return null;

  // Índices registrados são autoritativos: itens diferentes nunca caem no fallback por produto.
  if (it._idx != null) {
    const exatas = opsList.filter(o => indicesDaOp(o).includes(Number(it._idx)));
    if (exatas.length) return [...exatas].sort((a, b) => {
      const encerrado = o => o.status === "finalizado" ? 1 : 0;
      return encerrado(a) - encerrado(b) || String(b.updated_date || "").localeCompare(String(a.updated_date || ""));
    })[0];
    opsList = opsList.filter(o => indicesDaOp(o).length === 0);
    if (!opsList.length) return null;
  }

  // 2. Vínculo por correspondência de produto E medida/quantidade (evita colisão entre itens do mesmo produto)
  const prodItem = String(it.produto || it.descricao || "").toUpperCase().trim();
  const codItem = (prodItem.match(/^\d{3,6}/) || [])[0];
  const medidaItem = String(it.medida || "").replace(/\D+/g, "");
  const qtdItem = it.quantidade ? String(it.quantidade) : "";

  const opExata = opsList.find(o => {
    const prodOp = String(o.item_produto || o.produto_rotulo_pcp || o.modelo || o.tipo_peca || o.produto || "").toUpperCase().trim();
    const codOp = (prodOp.match(/^\d{3,6}/) || [])[0];
    const matchProd = (codItem && codOp && codItem === codOp) || (prodOp && (prodItem.includes(prodOp) || prodOp.includes(prodItem)));
    if (!matchProd) return false;

    // Se temos medida no item, checa se bate com a metragem ou dimensões da OP
    if (medidaItem) {
      const opMetragem = String(o.metragem_mm || o.dimensoes_livres || "").replace(/\D+/g, "");
      if (opMetragem && (opMetragem.includes(medidaItem) || medidaItem.includes(opMetragem))) return true;
    }
    // Se temos quantidade/metros
    if (qtdItem && (String(o.metros) === qtdItem || String(o.quantidade) === qtdItem || String(o.quantidade_telhas) === qtdItem)) {
      return true;
    }
    return false;
  });
  if (opExata) return opExata;

  // 3. Se houver apenas 1 OP desse código correspondente na lista
  if (codItem) {
    const opsMesmoCod = opsList.filter(o => {
      const prodOp = String(o.item_produto || o.produto_rotulo_pcp || o.modelo || o.tipo_peca || o.produto || "").toUpperCase().trim();
      const codOp = (prodOp.match(/^\d{3,6}/) || [])[0];
      return codOp && codOp === codItem;
    });
    if (opsMesmoCod.length === 1) return opsMesmoCod[0];
  }

  // 4. Fallback estrito: SOMENTE se o pedido tiver exatamente 1 item E a lista de OPs tiver exatamente 1 OP
  if (opsList.length === 1 && todosItens.length === 1) {
    return opsList[0];
  }

  return null;
}

// Calcula o progresso real e dinâmico consultando as OPs de produção nas máquinas
const cacheProgresso = new WeakMap();

export function calcularProgressoRealPedido(pedido, pedidosProducao = [], ordensCD = []) {
  if (!pedido) return 0;
  const json = typeof pedido.itens_json === "string" ? pedido.itens_json : null;
  const guardado = cacheProgresso.get(pedido);
  if (
    guardado &&
    guardado.telhas === pedidosProducao &&
    guardado.cd === ordensCD &&
    guardado.json === json &&
    guardado.status === pedido.status_pcp &&
    guardado.pct === pedido.percentual_concluido
  ) {
    return guardado.valor;
  }
  const valor = calcularProgressoRealCalc(pedido, pedidosProducao, ordensCD);
  cacheProgresso.set(pedido, { telhas: pedidosProducao, cd: ordensCD, json, status: pedido.status_pcp, pct: pedido.percentual_concluido, valor });
  return valor;
}

function calcularProgressoRealCalc(pedido, pedidosProducao, ordensCD) {
  const itens = getItens(pedido);
  if (!itens || itens.length === 0) return pedido.percentual_concluido || 0;

  // Se o pedido está explicitamente concluído na Central PCP
  if (pedido.status_pcp === "concluido") return 100;

  const numPed = String(pedido.numero_pedido || "").trim().toUpperCase();
  const ofId = String(pedido.of_odoo_id || pedido.odoo_id || "").trim().toUpperCase();
  const ofNome = String(pedido.of_nome || "").trim().toUpperCase();

  const matchOp = (op) => {
    return opDaMesmaOf(op, pedido);
  };

  const opsTelha = (pedidosProducao || []).filter(matchOp);
  const opsCD = (ordensCD || []).filter(matchOp);

  let soma = 0;
  for (const it of itens) {
    const grupo = classGrupo(it);
    let opReal = null;

    // Item finalizado manualmente pela Central PCP (Finalizar Item / Finalizar 100%)
    // vale 100% mesmo que ainda exista uma OP aberta na máquina
    if (it.concluido === true || String(it.status || "").trim().toLowerCase() === "concluido") {
      soma += 100;
      continue;
    }

    if (grupo === "telha") {
      opReal = localizarOpDoItem(it, opsTelha, itens);
    } else {
      opReal = localizarOpDoItem(it, opsCD, itens);
    }

    // Determina a máquina mais avançada entre a OP do chão de fábrica, o item e o cabeçalho do pedido
    const maqPedidoCabecalho = String(
      pedido.maquina ||
      (String(pedido.onde_esta || "").match(/Fila da M[áa]quina:\s*([^\n\r]+)/i)?.[1] || "")
    ).toUpperCase();
    const maqItemProp = String(it.maquina || "").toUpperCase();
    const maqOpReal = String(opReal?.maquina || opReal?.maquina_nome || "").toUpperCase();

    const pesoAvancoCD = (m) =>
      m.includes("DOBRA") ? 3 : (m.includes("GUILHOTINA") || m.includes("CORTE")) ? 2 : m.includes("DESBOBINADEIRA") ? 1 : 0;

    let maquinaItem = maqOpReal;
    if (pesoAvancoCD(maqPedidoCabecalho) > pesoAvancoCD(maquinaItem)) {
      maquinaItem = maqPedidoCabecalho;
    }
    if (pesoAvancoCD(maqItemProp) > pesoAvancoCD(maquinaItem)) {
      maquinaItem = maqItemProp;
    }
    if (!maquinaItem) {
      maquinaItem = maqPedidoCabecalho || maqItemProp || "DESBOBINADEIRA 01";
    }

    let progressoItem = 0;

    if (grupo === "telha") {
      // ─────────────────────────────────────────────────────────────
      // PROGRESSO TELHAS (Perfiladeira ➔ Colagem)
      // ─────────────────────────────────────────────────────────────
      if (opReal) {
        if (opReal.status === "finalizado") {
          progressoItem = 100;
        } else if (opReal.status === "aguardando_colagem" || maquinaItem.includes("COLAGEM")) {
          progressoItem = opReal.status === "em_producao" ? 95 : 85;
        } else if (opReal.status === "em_producao") {
          progressoItem = 60;
        } else if (opReal.status === "pausado") {
          progressoItem = 40;
        } else if (opReal.status === "pendente") {
          progressoItem = 15;
        } else {
          progressoItem = 10;
        }
      } else if (it.status === "concluido") {
        progressoItem = 100;
      } else if (it.status === "aguardando_colagem" || maquinaItem.includes("COLAGEM")) {
        progressoItem = 85;
      } else if (it.status === "em_producao") {
        progressoItem = 60;
      } else if (it.distribuido || pedido.status_pcp === "distribuido") {
        progressoItem = 15;
      }
    } else {
      // ─────────────────────────────────────────────────────────────
      // PROGRESSO CORTE E DOBRA (Desbobinadeira ➔ Guilhotina ➔ Dobradeira)
      // Dinâmico por Máquina + Fila/Produção:
      // - Desbobinadeira: 15% fila / 30% prod
      // - Guilhotina:     45% fila / 60% prod
      // - Dobradeira:     75% fila / 90% prod
      // - Concluído:     100%
      // ─────────────────────────────────────────────────────────────
      const emProducao = opReal?.status === "em_producao" || it.status === "em_producao";
      const emPausa = opReal?.status === "pausado" || it.status === "pausado";

      if (opReal && opReal.status === "finalizado") {
        // Se a OP finalizada for a última (Dobradeira ou Perfiladeira), 100%
        if (maqOpReal.includes("DOBRA") || (!maqOpReal.includes("DESBOBINADEIRA") && !maqOpReal.includes("GUILHOTINA") && !maqOpReal.includes("CORTE"))) {
          progressoItem = 100;
        } else if (maqOpReal.includes("GUILHOTINA") || maqOpReal.includes("CORTE")) {
          progressoItem = 75; // Já cortou, agora vai para a dobra
        } else if (maqOpReal.includes("DESBOBINADEIRA")) {
          progressoItem = 45; // Já desbobinou, agora vai para a guilhotina
        } else {
          progressoItem = 100;
        }
      } else if (it.status === "concluido") {
        progressoItem = 100;
      } else if (maquinaItem.includes("DOBRA")) {
        progressoItem = emProducao ? 90 : emPausa ? 80 : 75;
      } else if (maquinaItem.includes("GUILHOTINA") || maquinaItem.includes("CORTE")) {
        progressoItem = emProducao ? 60 : emPausa ? 50 : 45;
      } else if (maquinaItem.includes("DESBOBINADEIRA")) {
        progressoItem = emProducao ? 30 : emPausa ? 20 : 15;
      } else if (emProducao) {
        progressoItem = 60;
      } else if (it.distribuido || pedido.status_pcp === "distribuido" || pedido.status_pcp === "em_producao") {
        progressoItem = 15;
      }
    }

    // Se o pedido ou item já possui percentual_concluido salvo pelo modal de etapas
    // garante que o progresso não fique inferior ao percentual já consolidado das etapas
    const pctSalvo = Math.max(
      Number(it.percentual_concluido || 0),
      Number(pedido.percentual_concluido || 0)
    );
    if (pctSalvo > 0 && pctSalvo <= 100) {
      progressoItem = Math.max(progressoItem, pctSalvo);
    }

    soma += progressoItem;
  }

  // 🛡️ Trava de Segurança: Se o pedido está com status "pendente_distribuicao" e nenhum item foi concluído manualmente,
  // nem há OP em andamento na máquina, força 0% para eliminar a anomalia dos 50%
  const todosItensPendentes = itens.every(it => !it.concluido && it.status !== "concluido");
  if ((!pedido.status_pcp || pedido.status_pcp === "pendente_distribuicao" || pedido.status_pcp === "pendente") && todosItensPendentes) {
    const temOpRodando = opsTelha.some(o => o.status === "em_producao" || o.status === "finalizado") ||
                         opsCD.some(o => o.status === "em_producao" || o.status === "finalizado");
    if (!temOpRodando) {
      return 0;
    }
  }

  return Math.min(100, Math.round(soma / itens.length));
}

// Retorna status descritivo e claro para cada item (ex: "Aguardando Início (TP - 25)", "Aguardando Revisão (C&D)")
export function obterStatusDescritivoItem(it, pedido, pedidosProducao = [], ordensCD = []) {
  const g = classGrupo(it);
  const numPed = String(pedido?.numero_pedido || "").trim().toUpperCase();
  const ofId = String(pedido?.of_odoo_id || pedido?.odoo_id || "").trim().toUpperCase();
  const ofNome = String(pedido?.of_nome || "").trim().toUpperCase();

  const matchOp = (op) => {
    return opDaMesmaOf(op, pedido);
  };

  const opsTelha = (pedidosProducao || []).filter(matchOp);
  const opsCD = (ordensCD || []).filter(matchOp);
  const itens = getItens(pedido);

  // Item finalizado manualmente pela Central PCP permanece Concluído (100%)
  // mesmo que ainda exista uma OP aberta na máquina
  if (it.concluido === true || String(it.status || "").trim().toLowerCase() === "concluido") {
    return {
      status: "Concluído",
      status_detalhado: "100% Concluído",
      pct: 100,
      maquina: it.maquina || "",
      fase: "concluido",
      etapaAtiva: 4
    };
  }

  let opReal = null;
  if (g === "telha") {
    opReal = localizarOpDoItem(it, opsTelha, itens);
  } else {
    opReal = localizarOpDoItem(it, opsCD, itens);
  }

  const isSanduiche = /(eps|manta|sanduiche|sanduíche|isopor|termoacustica|termoacústica|bandeja)/i.test(
    String(it.produto || it.descricao || "")
  );

  if (opReal) {
    const maquinaNome = opReal.maquina || it.maquina || (g === "telha" ? "Perfiladeira" : "C&D");
    if (opReal.status === "finalizado") {
      return {
        status: "Concluído",
        status_detalhado: "100% Concluído",
        pct: 100,
        maquina: maquinaNome,
        fase: "concluido",
        etapaAtiva: 4
      };
    }
    if (opReal.status === "aguardando_colagem") {
      if (!isSanduiche) {
        return {
          status: "Concluído",
          status_detalhado: "100% Concluído (Perfilada)",
          pct: 100,
          maquina: maquinaNome,
          fase: "concluido",
          etapaAtiva: 4
        };
      }
      return {
        status: "Aguardando Colagem",
        status_detalhado: "Telha Cortada — Aguardando Colagem",
        pct: 85,
        maquina: "Bancada Colagem",
        fase: "colagem",
        etapaAtiva: 3
      };
    }
    if (opReal.status === "em_producao") {
      return {
        status: `Em Produção (${maquinaNome})`,
        status_detalhado: `Em Produção na Máquina ${maquinaNome}`,
        pct: 75,
        maquina: maquinaNome,
        fase: "em_producao",
        etapaAtiva: 1
      };
    }
    if (opReal.status === "pausado") {
      return {
        status: `Pausado (${maquinaNome})`,
        status_detalhado: `Produção Pausada na Máquina ${maquinaNome}`,
        pct: 60,
        maquina: maquinaNome,
        fase: "pausado",
        etapaAtiva: 1
      };
    }
    if (opReal.status === "pendente") {
      return {
        status: `Aguardando Início (${maquinaNome})`,
        status_detalhado: `Na Máquina ${maquinaNome} — Aguardando Início`,
        pct: 50,
        maquina: maquinaNome,
        fase: "aguardando_inicio",
        etapaAtiva: 1
      };
    }
  }

  // Se não foi criada OP na máquina ainda
  if (it.status === "aguardando_colagem") {
    if (!isSanduiche) {
      return {
        status: "Concluído",
        status_detalhado: "100% Concluído (Perfilada)",
        pct: 100,
        maquina: it.maquina || "Perfiladeira",
        fase: "concluido",
        etapaAtiva: 4
      };
    }
    return {
      status: "Aguardando Colagem",
      status_detalhado: "Telha Cortada — Aguardando Colagem",
      pct: 85,
      maquina: "Bancada Colagem",
      fase: "colagem",
      etapaAtiva: 3
    };
  }
  if (it.status === "concluido") {
    return {
      status: "Concluído",
      status_detalhado: "100% Concluído",
      pct: 100,
      maquina: it.maquina || "",
      fase: "concluido",
      etapaAtiva: 4
    };
  }
  if (it.status === "em_producao" || it.maquina) {
    const maq = it.maquina || (g === "telha" ? "Telhas" : "C&D");
    return {
      status: `Aguardando Início (${maq})`,
      status_detalhado: `Na Máquina ${maq} — Aguardando Início`,
      pct: 50,
      maquina: maq,
      fase: "aguardando_inicio",
      etapaAtiva: 1
    };
  }
  if (pedido?.status_pcp === "distribuido") {
    const setorNome = g === "telha" ? "Fila Telhas" : "Fila Corte & Dobra";
    return {
      status: `Aguardando Revisão (${setorNome})`,
      status_detalhado: `Aguardando Revisão do Encarregado (${setorNome})`,
      pct: 15,
      maquina: "",
      fase: "aguardando_revisao",
      etapaAtiva: 1
    };
  }

  return {
    status: "Aguardando Distribuição (PCP)",
    status_detalhado: "Aguardando Distribuição na Central PCP",
    pct: 0,
    maquina: "",
    fase: "pendente_pcp",
    etapaAtiva: 1
  };
}

export function enriquecerItensComStatusReal(pedido, pedidosProducao = [], ordensCD = []) {
  const itens = getItens(pedido);
  return itens.map((it) => {
    const info = obterStatusDescritivoItem(it, pedido, pedidosProducao, ordensCD);
    return {
      ...it,
      status: normalizarStatusItem({ status: info.status }),
      status_detalhado: info.status_detalhado,
      percentual: info.pct,
      maquina: info.maquina || it.maquina || ""
    };
  });
}

export function buildItensJson(itens) {
  return JSON.stringify(
    itens.map(({ _idx, ...rest }) => rest)
  );
}

// Determina o status_pcp do pedido com base no percentual
export function statusPcpPorPercentual(percentual, atual) {
  if (percentual >= 100) return "concluido";
  if (percentual > 0) return "em_producao";
  return atual === "distribuido" ? "distribuido" : (atual || "pendente_distribuicao");
}

export const STATUS_ITEM = {
  pendente: { label: "Pendente", cls: "bg-slate-100 text-slate-600 border-slate-300", dot: "bg-slate-400" },
  em_producao: { label: "Em Produção", cls: "bg-amber-100 text-amber-700 border-amber-300", dot: "bg-amber-500" },
  concluido: { label: "Concluído", cls: "bg-emerald-100 text-emerald-700 border-emerald-300", dot: "bg-emerald-500" }
};

export const MAQUINAS_CD = [
  "Dobradeira 3m",
  "Dobradeira 6m",
  "Guilhotina 3m",
  "Guilhotina 6m",
  "Perfiladeira"
];

// Extrai a espessura numérica do EPS informada no produto (ex: EPS30, EPS 50mm -> "30mm")
export function extrairEspessuraEPS(texto = "") {
  const t = String(texto || "").toUpperCase();
  const match = t.match(/(?:EPS|ISOPOR|PU|PIR)\s*(\d{2,3})(?:\s*MM)?/i);
  if (match) {
    return `${match[1]}mm`;
  }
  return "";
}

// Detecta o tipo exato de produto para Telhas (compatível com PRODUTOS do formulário e chão de fábrica)
export function detectarTipoProdutoTelha(produtoTexto = "", descricaoTexto = "") {
  const p = `${produtoTexto || ""} ${descricaoTexto || ""}`.toUpperCase();

  // 0. CUMEEIRA tem prioridade sobre telhas compostas (ex: CUMEEIRA NORMAL TR 25)
  if (/\bCUMEEIRA\b/i.test(p)) {
    return "CUMEEIRA";
  }

  // 1. TELHA + EPS + MANTA (Telha + EPS com acabamento inferior em manta de alumínio / filme)
  const ehManta = (
    /(MANTA|FILME|ALUMINIO|ALUMNIO)/i.test(p) &&
    /(EPS|ISOPOR|SANDU|TERMOAC)/i.test(p)
  ) || /(EPS\s*\d*|ISOPOR|PU|PIR)\s*(\+|\/)\s*(MANTA|FILME)/i.test(p);
  if (ehManta) {
    return "TELHA + EPS + MANTA";
  }

  // 2. TELHA + EPS + TELHA (Dupla face / Sanduíche com chapa superior + EPS + chapa inferior)
  // Suporta padrões Odoo: [telha+EPS30+telha], [telha+EPS50+telha], EPS30+TELHA, TELHA+EPS+TELHA, DUPLA FACE, etc.
  const ehTelhaEpsTelha = (
    /(TELHA|CHAPA|COLONIAL|ONDULADA|TP\s*40|TP\s*25)\s*(\+|\/)\s*(EPS\s*\d*|ISOPOR|PU|PIR)\s*(\+|\/)\s*(TELHA|CHAPA|COLONIAL|ONDULADA|TP\s*40|TP\s*25)/i.test(p) ||
    /(EPS\s*\d*|ISOPOR|PU|PIR)\s*(\+|\/)\s*(TELHA|CHAPA|COLONIAL|ONDULADA|TP\s*40|TP\s*25)/i.test(p) ||
    /(DUPLA\s*FACE|DUPLA\s*CHAPA|TELHA\s*DUPLA|SANDU[IÍ]CHE\s*DUPL|TELHA\s*(\+|\/)\s*TELHA)/i.test(p)
  );
  if (ehTelhaEpsTelha) {
    return "TELHA + EPS + TELHA";
  }

  // 3. BOBININHA / FITA DE AÇO / SLITTER (Prioridade máxima sobre perfis de telhas)
  if (/(BOBININHA|BOBININHAS|BOBININA|SLITTER|CORTE\s*LONGITUDINAL|FITA\s*DE\s*A[CÇ]O|FITAS\s*DE\s*A[CÇ]O|DESBOBINAMENTO|DESBOBINADOR)/i.test(p)) {
    return "BOBININHA";
  }

  // 4. TELHA BANDEJA
  if (/\bBANDEJA\b/i.test(p)) {
    return "TELHA BANDEJA";
  }

  // 5. TELHA + EPS (Monoface: Chapa superior + EPS sem chapa ou manta inferior)
  // Exige termos explícitos com limites de palavra para nunca confundir telha simples
  if (/\b(EPS|ISOPOR|SANDUICHE|SANDUÍCHE|TERMOACUSTICA|TERMOACÚSTICA|PIR|PUR)\b/i.test(p) || /(EPS\s*\d+|ISOPOR\s*\d+)/i.test(p)) {
    return "TELHA + EPS";
  }

  if (p.includes("PAINEL")) {
    return "PAINEL";
  }

  return "TELHA";
}

// Perfiladeira (máquina de telha) que tira a telha que dá origem à cumeeira.
// Fluxo AJL: a cumeeira é perfilada na máquina de telha e só depois segue para a máquina CUMEEIRA.
export function detectarPerfiladeiraCumeeira(produtoTexto = "", descricaoTexto = "") {
  const texto = (typeof produtoTexto === "object" && produtoTexto !== null)
    ? `${produtoTexto.produto || ""} ${produtoTexto.item_produto || ""} ${produtoTexto.modelo || ""} ${produtoTexto.descricao || ""} ${produtoTexto.observacoes_odoo || ""} ${produtoTexto.observacoes || ""}`
    : `${produtoTexto || ""} ${descricaoTexto || ""}`;
  const t = texto.toUpperCase();

  if (/COLONIAL/.test(t)) return "COLONIAL";
  if (/(TP\s*[-/]?\s*25|TR\s*[-/]?\s*25|TRAP[EÉ]ZIO\s*25|PERFIL\s*25|\b25\s*MM\b)/.test(t)) return "TP - 25";
  if (/(ONDULAD|PERFIL\s*17|\b17\s*MM\b)/.test(t)) return "ONDULADA";
  return "TP - 40";
}

// Detecta a máquina sugerida para Telhas com suporte abrangente a nomes de produtos e descrições das linhas
// REGRA TÉCNICA AJL: A descrição do vendedor é a VERDADE ABSOLUTA se indicar um modelo explicitamente
export function detectarMaquinaTelha(produtoTexto = "", descricaoTexto = "") {
  let prod = "";
  let desc = "";

  if (typeof produtoTexto === "object" && produtoTexto !== null) {
    prod = String(produtoTexto.produto || produtoTexto.item_produto || produtoTexto.modelo || "").toUpperCase();
    desc = String(produtoTexto.descricao || produtoTexto.observacao || produtoTexto.observacoes_odoo || produtoTexto.observacoes || "").toUpperCase();
  } else {
    prod = String(produtoTexto || "").toUpperCase();
    desc = String(descricaoTexto || "").toUpperCase();
  }

  // 1. CUMEEIRA sempre é feita na máquina CUMEEIRA (mesmo que seja Cumeeira TR 25, TR 40 ou Colonial)
  if (desc.includes("CUMEEIRA") || prod.includes("CUMEEIRA")) return "CUMEEIRA";

  // 2. BOBININHA / Fita de aço / Slitter vai 100% para o DESBOBINADOR!
  if (/(DESBOBINADOR|BOBININHA|BOBININHAS|BOBININA|SLITTER|CORTE\s*LONGITUDINAL|FITA\s*DE\s*A[CÇ]O|FITAS\s*DE\s*A[CÇ]O|DESBOBINAMENTO)/i.test(`${desc} ${prod}`)) {
    return "DESBOBINADOR";
  }

  // REGRA DE OURO DA VERDADE TÉCNICA:
  // Se a descrição do vendedor indicar explicitamente um modelo de perfiladeira,
  // ela tem PRIORIDADE ABSOLUTA sobre qualquer nome de produto genérico ou divergente cadastrado no ERP.
  const modeloNaDescricao = (() => {
    if (/(TP\s*[-/]?\s*25|TR\s*[-/]?\s*25|TRAP[EÉ]ZIO\s*25|TRAP\.\s*25|PERFIL\s*25|\b25\s*MM\b)/i.test(desc)) return "TP - 25";
    if (desc.includes("COLONIAL")) return "COLONIAL";
    if (/(ONDULAD|PERFIL\s*17|\b17\s*MM\b)/i.test(desc)) return "ONDULADA";
    if (/(TP\s*[-/]?\s*40|TR\s*[-/]?\s*40|TRAP[EÉ]ZIO\s*40|TRAP\.\s*40|PERFIL\s*40|\b40\s*MM\b)/i.test(desc)) return "TP - 40";
    return null;
  })();

  if (modeloNaDescricao) {
    return modeloNaDescricao;
  }

  // 3. TELHA BANDEJA: Primeiro perfila a telha superior no seu modelo respectivo (Colonial, TP-25, TP-40) e avança para a BANDEJA
  const ehTelhaBandeja = /TELHA\s*(\+|\/|\s+)?\s*BANDEJA|BANDEJA\s*(\+|\/|\s+)?\s*TELHA/i.test(`${prod} ${desc}`) ||
    ((prod.includes("TELHA") || desc.includes("TELHA")) && (prod.includes("BANDEJA") || desc.includes("BANDEJA")));

  if (ehTelhaBandeja) {
    if (prod.includes("COLONIAL") || desc.includes("COLONIAL")) return "COLONIAL";
    if (/(TP\s*[-/]?\s*25|TR\s*[-/]?\s*25|TRAP[EÉ]ZIO\s*25)/i.test(`${prod} ${desc}`)) return "TP - 25";
    return "TP - 40";
  }

  // 4. Demais perfiladeiras com regex de alta precisão pelo nome do produto
  // Nota: TP 25 / TR 25 / Trapézio 25 / Perfil 25
  if (/(TP\s*[-/]?\s*25|TR\s*[-/]?\s*25|TRAP[EÉ]ZIO\s*25|TRAP\.\s*25|PERFIL\s*25|\b25\s*MM\b)/i.test(prod)) return "TP - 25";
  // TP 40 / TR 40 / Trapézio 40 / Perfil 40
  if (/(TP\s*[-/]?\s*40|TR\s*[-/]?\s*40|TRAP[EÉ]ZIO\s*40|TRAP\.\s*40|PERFIL\s*40|\b40\s*MM\b)/i.test(prod)) return "TP - 40";
  // Ondulada / Perfil 17
  if (/(ONDULAD|PERFIL\s*17|\b17\s*MM\b)/i.test(prod)) return "ONDULADA";
  if (prod.includes("COLONIAL")) return "COLONIAL";

  // 5. Bandeja avulsa (somente se não for Telha Bandeja)
  if (prod.includes("BANDEJA")) return "BANDEJA";

  // 6. Telha SEM MODELO Especificado -> ⛔ NENHUMA MÁQUINA (PCP Pendente)
  // Regra AJL: NÃO vai automático para TP-40! Cai no PCP como "Modelo Não Especificado - Definir Manualmente"
  return "";
}

// Extrai os cortes longitudinais especificados para Bobininha (ex: "CORTE 700-500", "CORTE 800", "CORTE 600-600", etc.)
export function extrairCortesBobininha(texto = "") {
  const str = String(texto || "");
  if (!str.trim()) return [];
  const cortes = [];

  // Match: CORTE 700-500, CORTE 600-600, CORTE 800, CORTE DE 800, CORTE 600-300-300
  const regex = /\bCORTE(?:[\s:]+|[\s:]*DE[\s:]+)([0-9]{2,4}(?:[-+/xX][0-9]{2,4})*(?:\s*MM)?)/gi;
  let match;
  while ((match = regex.exec(str)) !== null) {
    let raw = match[1].trim().replace(/\s*mm$/i, "");
    if (raw && !cortes.includes(raw)) {
      cortes.push(raw);
    }
  }

  // Fallback para LARGURA 800 ou LARG. 800
  if (cortes.length === 0) {
    const regexLarg = /\bLARG(?:URA|\.)?\s*[:=]?\s*([0-9]{2,4}(?:[-+/xX][0-9]{2,4})*)/gi;
    while ((match = regexLarg.exec(str)) !== null) {
      let v = match[1].trim();
      if (v && !cortes.includes(v)) {
        cortes.push(v);
      }
    }
  }

  return cortes;
}

// Detecta a espessura no texto (ex: "(0,43)", "0.43", "0,50", "0.65", "1,25", etc.)
export function detectarEspessura(produtoTexto = "") {
  const p = String(produtoTexto || "");
  const matchPar = p.match(/\((\d+[.,]\d+)\s*\)/);
  if (matchPar) return matchPar[1].replace(".", ",");
  const match = p.match(/(0[,.]\d{1,3}|1[,.]\d{1,3}|2[,.]\d{1,3})/);
  return match ? match[1].replace(".", ",") : "";
}

// Detecta a origem do aço exigida (Nacional / Importado / ambas)
// Regra Estrita: se contiver "importada", "imp", "importado", categoriza OBRIGATORIAMENTE como Importado (nunca Nacional).
export function detectarOrigemAco(produtoTexto = "", descricaoTexto = "") {
  const p = `${produtoTexto || ""} ${descricaoTexto || ""}`.toLowerCase();
  if (/\b(importad[ao]s?|imp\.?)\b/i.test(p) || p.includes("importad")) {
    return "Importado";
  }
  if (/\b(naciona[li]s?|nac\.?)\b/i.test(p) || p.includes("nacional")) {
    return "Nacional";
  }
  return "ambas";
}

// Detecta o tipo e espessura de EPS a partir do texto do produto, modelo ou da máquina da telha
// REGRA DE OURO: Telha simples NUNCA tem EPS. Retorna vazio se não houver indício claro de EPS.
export function detectarEPSTelha(produtoTexto = "", maquina = "") {
  let p = "";
  let m = String(maquina || "").toUpperCase();

  if (typeof produtoTexto === "object" && produtoTexto !== null) {
    p = `${produtoTexto.descricao || ""} ${produtoTexto.produto || ""} ${produtoTexto.item_produto || ""} ${produtoTexto.modelo || ""}`.toUpperCase();
    if (!m && produtoTexto.maquina) m = String(produtoTexto.maquina).toUpperCase();
  } else {
    p = String(produtoTexto || "").toUpperCase();
  }

  // Se nem o texto nem a máquina mencionam EPS/termoacústica/sanduíche/isopor/bandeja, RETORNA VAZIO!
  const temIndicioEps =
    /\b(EPS|ISOPOR|SANDU|TERMOAC|PIR|PUR|BANDEJA)\b/i.test(p) ||
    /(EPS\s*\d+|ISOPOR\s*\d+)/i.test(p) ||
    /(CORTE DE EPS|CORTE EPS|COLAGEM)/i.test(m);

  if (!temIndicioEps) {
    return "";
  }

  const espEps = extrairEspessuraEPS(p);
  const espSufixo = espEps ? ` (${espEps})` : "";
  const ehBandeja = p.includes("BANDEJA") || m.includes("BANDEJA");

  // 1. TELHA BANDEJA: EPS específico do modelo superior (Colonial, TP 25, TP 40)
  if (ehBandeja) {
    if (m.includes("COLONIAL") || p.includes("COLONIAL")) {
      return `EPS - COLONIAL BANDEJA${espSufixo}`;
    }
    if (m.includes("TP 25") || m.includes("TP-25") || m.includes("TP25") || /(TP|TR|TRAP[EÉ]ZIO)\s*[-/]?\s*25/i.test(p)) {
      return `EPS - TP 25 BANDEJA${espSufixo}`;
    }
    return `EPS - TP 40 BANDEJA${espSufixo}`;
  }

  // 2. Telhas convencionais (sem bandeja)
  if (m.includes("COLONIAL") || p.includes("COLONIAL")) return `EPS - COLONIAL${espSufixo}`;
  if (m.includes("TP 25") || m.includes("TP-25") || m.includes("TP25") || /(TP|TR|TRAP[EÉ]ZIO)\s*[-/]?\s*25/i.test(p)) return `EPS - TP 25${espSufixo}`;
  if (m.includes("TP 40") || m.includes("TP-40") || m.includes("TP40") || /(TP|TR|TRAP[EÉ]ZIO)\s*[-/]?\s*40/i.test(p)) return `EPS - TP 40${espSufixo}`;
  if (m.includes("ONDULAD") || p.includes("ONDULAD")) return `EPS - ONDULADO${espSufixo}`;

  return espEps ? `EPS ${espEps}` : "EPS";
}

import { calcularDataPrometidaSLA, toISODate } from "@/lib/sla";
import { extrairCroquiPedido } from "@/lib/croquiExtractor";
import { extrairRotuloBobinaSimplificado, extrairRotuloFaceInferior } from "@/lib/bobinaRotuloHelper";
import { detectarCorTelha } from "@/lib/bobinaValidation";

// Monta o preset completo de Nova Ordem para Telhas
export function prepararPresetNovaOrdemTelhas(pedido, item, filialAtiva) {
  const descTexto = item?.descricao || item?.observacao || pedido?.observacoes || "";
  const produtoNome = item?.produto || item?.descricao || "";
  const textoCompleto = `${produtoNome} ${descTexto}`.trim();
  const prodTipo = detectarTipoProdutoTelha(produtoNome, descTexto);
  // Prioriza a verdade técnica da descrição do vendedor sobre o produto
  const maqDetectada = detectarMaquinaTelha(produtoNome, descTexto);
  const maq = (prodTipo === "BOBININHA" || maqDetectada === "DESBOBINADOR")
    ? "DESBOBINADOR"
    : ((item?.maquina && item.maquina !== "COLAGEM") ? item.maquina : maqDetectada);
  const esp = item?.espessura ? String(item.espessura) : detectarEspessura(textoCompleto);
  const origem = item?.origem || detectarOrigemAco(textoCompleto);
  const cor = item?.cor || detectarCorTelha(produtoNome, descTexto);
  const isDuplaTelha = prodTipo === "TELHA + EPS + TELHA" || /(dupla|sanduiche|\+\s*telha)/i.test(textoCompleto);
  const isComEps = ["TELHA + EPS", "TELHA + EPS + MANTA", "TELHA + EPS + TELHA", "TELHA BANDEJA"].includes(prodTipo) ||
    /(eps|manta|sanduiche|sanduíche|isopor|termoacustica|termoacústica|bandeja)/i.test(produtoNome) ||
    /(eps|manta|sanduiche|sanduíche|isopor|termoacustica|termoacústica|bandeja)/i.test(descTexto);
  const eps = isComEps ? detectarEPSTelha(`${produtoNome} ${descTexto}`, maq) : "";

  const dataReceb = pedido?.data_recebimento ? String(pedido.data_recebimento).slice(0, 10) : new Date().toISOString().slice(0, 10);
  const dataPrevista = pedido?.data_entrega
    ? String(pedido.data_entrega).slice(0, 10)
    : toISODate(calcularDataPrometidaSLA(dataReceb, 7));

  // Extrai especificação inteligente priorizando a descrição/anotação digitada pelo vendedor
  let espTec = descTexto ? extrairEspecificacao(descTexto, item?.quantidade, item?.unidade) : null;
  if (!espTec || !espTec.tem_especificacao || (!espTec.pecas && !espTec.comprimento_mm)) {
    espTec = extrairEspecificacao(textoCompleto, item?.quantidade, item?.unidade);
  }

  // No formulário de Telhas / Desbobinador:
  // - metros = quantidade de chapas / peças / bobininhas a cortar (ex: 2)
  // - metragem_mm = comprimento unitário da telha/bobininha em mm (ex: 30000)
  // - quantidade_telhas = metragem linear total do pedido em metros (ex: 60m)
  let qtdChapas = item?.quantidade || "";
  let metragemMm = "";
  let metragemTotalLinear = item?.quantidade || "";
  let variacoesTelhasJson = "";

  if (espTec.tipo_conformacao === "bobininha" || prodTipo === "BOBININHA") {
    const qFinal = espTec.pecas || espTec.quantidade || 1;
    const totalLinearFinal = espTec.metragem_total || Number(item?.quantidade) || 1;
    const compMmFinal = espTec.comprimento_mm || Math.round((totalLinearFinal / qFinal) * 1000);

    qtdChapas = qFinal;
    metragemMm = compMmFinal;
    metragemTotalLinear = totalLinearFinal;

    const cortesDetectados = extrairCortesBobininha(textoCompleto);
    const corteVal = cortesDetectados.length > 0 ? cortesDetectados.join(" - ") : "1200";

    const varsFinal = (espTec.variacoes && espTec.variacoes.length > 0)
      ? espTec.variacoes
      : [{
          qty: qFinal,
          mm: compMmFinal,
          m: +(compMmFinal / 1000).toFixed(3),
          total_m: totalLinearFinal,
          largura_mm: 1200,
          corte: corteVal,
          cortes: cortesDetectados,
          tipo: "bobininha"
        }];

    variacoesTelhasJson = JSON.stringify(varsFinal);
  } else if (espTec.tem_especificacao) {
    if (espTec.variacoes && espTec.variacoes.length > 1) {
      qtdChapas = espTec.quantidade;
      metragemMm = espTec.comprimento_mm || "";
      metragemTotalLinear = espTec.metragem_total || item?.quantidade || "";
      variacoesTelhasJson = JSON.stringify(espTec.variacoes);
    } else if (espTec.comprimento_mm && espTec.quantidade) {
      metragemMm = espTec.comprimento_mm;
      const mmNum = Number(metragemMm) || 0;

      // Sanitização de cumeeira e telhas longas (zeros extras de float Odoo)
      if (prodTipo === "CUMEEIRA" && mmNum >= 10000) {
        metragemMm = 1000;
      } else if (mmNum >= 15000 && mmNum % 10 === 0 && (mmNum / 10) <= 14000) {
        metragemMm = mmNum / 10;
      }

      const compM = (Number(metragemMm) || 1000) / 1000;
      const uOdooNorm = String(item?.unidade || "").toUpperCase().trim();
      const ehUnidadeMetro = ["M", "MT", "MTS", "METRO", "METROS"].includes(uOdooNorm);
      const temDecimal = (Number(espTec.quantidade) || 0) % 1 !== 0;

      // 🛡️ Trava Anti-Multiplicação: Se a quantidade for alta e multiplicar por compM gera explosão (> 2.5x qNum com compM > 1.5m)
      const qNum = Number(espTec.quantidade || item?.quantidade) || 1;
      const multDistorcida = compM > 1.5 && qNum > 10 && (qNum * compM) > (qNum * 2.5);

      // Se a quantidade em Odoo for em metros lineares ou tiver decimais (ex: 387.5m c/ 6000mm) ou for distorcida
      if ((ehUnidadeMetro || temDecimal || multDistorcida) && compM > 0) {
        metragemTotalLinear = Number(item?.quantidade || espTec.quantidade);
        qtdChapas = Math.max(1, Math.round(metragemTotalLinear / compM));
      } else {
        qtdChapas = espTec.quantidade;
        metragemTotalLinear = espTec.metragem_total || +(qtdChapas * compM).toFixed(2);
      }
    } else if (espTec.quantidade) {
      qtdChapas = espTec.quantidade;
      if (espTec.comprimento_mm) metragemMm = espTec.comprimento_mm;
      metragemTotalLinear = espTec.metragem_total || item?.quantidade || "";
    }
  }

  return {
    _presets: {
      data: dataReceb,
      data_pedido: dataReceb,
      data_prevista: dataPrevista,
      numero_pedido: pedido?.numero_pedido || "",
      numero_oc: pedido?.numero_oc || "",
      cliente: pedido?.cliente_nome || "",
      vendedor: pedido?.vendedor_nome || "",
      unidade: filialAtiva || pedido?.unidade || "Matriz AJL",
      produto: prodTipo,
      produto_rotulo_pcp: produtoNome,
      maquina: maq,
      eps: eps,
      espessura_exigida: esp,
      origem_exigida: origem,
      cor_exigida: cor,
      bobina_superior: extrairRotuloBobinaSimplificado(textoCompleto, isDuplaTelha),
      bobina_inferior: isDuplaTelha ? extrairRotuloFaceInferior(textoCompleto) : "",
      rvm_superior: cor === "NATURAL" ? "Natural" : cor,
      quantidade_telhas: metragemTotalLinear,
      metros: qtdChapas,
      metragem_mm: metragemMm,
      metragem_planejada: metragemTotalLinear,
      corte: extrairCortesBobininha(textoCompleto).join(" - ") || "",
      largura_corte: extrairCortesBobininha(textoCompleto).length > 0
        ? (extrairCortesBobininha(textoCompleto).length === 1
          ? `Corte ${extrairCortesBobininha(textoCompleto)[0]}`
          : `Cortes: ${extrairCortesBobininha(textoCompleto).join(" | ")}`)
        : "Corte 1200",
      variacoes_telhas: variacoesTelhasJson,
      observacoes_odoo: descTexto,
      observacoes_encarregado: "",
      foto_pedido_url: item?.foto_url || item?.imagem_url || pedido?.foto_pedido_url || extrairCroquiPedido(pedido) || "",
      trava_produto_pcp: true,
      pedido_odoo_id: pedido?.id || "",
      of_odoo_id: pedido?.of_odoo_id || "",
      of_nome: pedido?.of_nome || "",
      item_idx: item?._idx != null ? item._idx : 0,
      item_produto: produtoNome,
    }
  };
}

// Formata o número do pedido em evidência com a OC ao lado entre parênteses: ex: "#S01173 (OC: 9842)"
export function formatarNumeroPedidoComOC(pedidoOuNumero, numeroOc = null) {
  let numPed = "";
  let oc = "";

  if (typeof pedidoOuNumero === "object" && pedidoOuNumero !== null) {
    numPed = pedidoOuNumero.numero_pedido || pedidoOuNumero.pedido || "";
    oc = pedidoOuNumero.numero_oc || pedidoOuNumero.oc || "";
  } else {
    numPed = String(pedidoOuNumero || "");
    oc = String(numeroOc || "");
  }

  const numLimpo = numPed ? (String(numPed).startsWith("#") ? String(numPed) : `#${numPed}`) : "";
  const ocLimpa = String(oc || "").trim();

  if (!ocLimpa) return numLimpo;
  const rotuloOc = /^OC[\s:-]?/i.test(ocLimpa) ? ocLimpa : `OC: ${ocLimpa}`;
  return numLimpo ? `${numLimpo} (${rotuloOc})` : `(${rotuloOc})`;
}

// Normaliza número de pedido para comparação consistente (remove '#', prefixos, espaços e símbolos)
export function normalizarNumPedido(num) {
  if (num === null || num === undefined) return "";
  return String(num)
    .replace(/^(pedido|ped|op|ordem)\s*#?/i, "")
    .replace(/^#+/, "")
    .trim()
    .toUpperCase();
}

// Compara se dois números de pedido são equivalentes
export function saoPedidosIguais(num1, num2) {
  if (!num1 || !num2) return false;
  const s1 = normalizarNumPedido(num1);
  const s2 = normalizarNumPedido(num2);
  if (!s1 || !s2) return false;
  if (s1 === s2) return true;

  // Comparação sem pontuação ou caracteres não alfanuméricos
  const clean1 = s1.replace(/[^a-zA-Z0-9]/g, "");
  const clean2 = s2.replace(/[^a-zA-Z0-9]/g, "");
  if (clean1 && clean2 && clean1 === clean2) return true;

  // Correspondência numérica com prefixos de loja ou zeros à esquerda
  // Ex: "501006" e "1006", "001006" e "1006", "501806" e "1806"
  const digits1 = clean1.replace(/\D/g, "");
  const digits2 = clean2.replace(/\D/g, "");
  if (digits1 && digits2) {
    if (digits1 === digits2) return true;
    if (parseInt(digits1, 10) === parseInt(digits2, 10)) return true;
    const dMaior = digits1.length > digits2.length ? digits1 : digits2;
    const dMenor = digits1.length > digits2.length ? digits2 : digits1;
    // Se um termina exatamente com o outro e a diferença de dígitos for <= 3 (prefixo de filial como 50, 01, 10)
    if (dMenor.length >= 3 && dMaior.endsWith(dMenor) && (dMaior.length - dMenor.length <= 3)) {
      return true;
    }
  }

  return false;
}

/**
 * Extrai a anotação/instrução real do vendedor para um item do pedido Odoo.
 * Elimina falsos positivos onde o Odoo envia o próprio nome do produto, modelo base
 * ou variantes (ex: "(Padrão KG)", "Chapa 1,25 GV") no campo de observação.
 * Se houver anotação real (ex: "1 Chapa 1,25 GV (Padrão KG) - Teste de anotação"),
 * remove o prefixo do nome do produto e retorna apenas o texto da anotação: "Teste de anotação".
 */
export function extrairAnotacaoItem(item) {
  if (!item) return "";
  const prodRaw = stripHtml(item.produto || "").trim();
  const obsRaw = stripHtml(item.observacao || "").trim();
  const descRaw = stripHtml(item.descricao || "").trim();

  // Candidato prioritário: observacao. Se não houver, usa descricao se diferente de produto
  let texto = obsRaw || (descRaw !== prodRaw ? descRaw : "");
  if (!texto) return "";

  // Helper de canonicidade para desconsiderar acentos, pontuações, variações de código
  const canonico = (s) =>
    String(s || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\[\d+\]/g, "")
      .replace(/^\s*\d+\s*[-–]?\s*/g, "")
      .replace(/\(padr[aã]o[^)]*\)/gi, "")
      .replace(/[^\w\d]/g, "")
      .trim();

  const cProd = canonico(prodRaw);
  const cTexto = canonico(texto);

  // Se o texto for idêntico ao produto ou vazio após normalização
  if (!cTexto || cTexto === cProd) {
    return "";
  }

  // Se for uma substring do produto com 6+ caracteres (ex: "Chapa 1,25 GV" dentro de "1 Chapa 1,25 GV (Padrão KG)")
  if (cProd && cProd.includes(cTexto) && cTexto.length >= 6) {
    return "";
  }

  // Se contiver quebras de linha e a primeira linha for apenas o nome do produto
  const linhas = texto.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (linhas.length > 1) {
    const primeiraLinhaCanon = canonico(linhas[0]);
    if (primeiraLinhaCanon === cProd || (cProd && cProd.includes(primeiraLinhaCanon))) {
      const resto = linhas.slice(1).join("\n").trim();
      if (resto && canonico(resto) !== cProd) {
        return resto;
      }
    }
  }

  // Se o texto começar com o nome do produto ou a versão base dele seguido de anotação:
  // Ex: "1 Chapa 1,25 GV (Padrão KG) - Teste de anotação"
  let resto = texto;
  const separadorRegex = /^[\s\-–—:;,\/]+/;

  if (prodRaw && resto.toLowerCase().startsWith(prodRaw.toLowerCase())) {
    resto = resto.slice(prodRaw.length).replace(separadorRegex, "").trim();
  } else {
    const prodBase = prodRaw
      .replace(/^\[\d+\]\s*/, "")
      .replace(/^\d+\s*[-–]\s*/, "")
      .replace(/\s*\(padr[aã]o[^)]*\)/i, "")
      .trim();

    if (prodBase && prodBase.length >= 4 && resto.toLowerCase().startsWith(prodBase.toLowerCase())) {
      resto = resto.slice(prodBase.length).replace(separadorRegex, "").trim();
    }
  }

  const cResto = canonico(resto);
  if (!cResto || cResto === cProd || (cProd && cProd.includes(cResto) && cResto.length >= 6)) {
    return "";
  }

  return resto;
}

/**
 * Retorna diagnóstico preciso do estado de execução do pedido ou OF no chão de fábrica:
 * - isConcluido: true se 100% concluído
 * - produzindoAgora: true se operador deu play e máquina está em operação ativa
 * - aguardandoInicio: true se OP já está na máquina mas aguarda play do operador
 * - pausado: true se operador pausou
 * - pendentePcp: true se ainda não foi distribuído
 */
export function obterStatusExecucaoPedido(pedido, pedidosProducao = [], ordensCD = []) {
  if (!pedido) {
    return {
      statusChave: "pendente_pcp",
      label: "Pendente",
      badgeCls: "bg-slate-100 text-slate-700",
      produzindoAgora: false,
      aguardandoInicio: false,
      isConcluido: false,
      maquinas: [],
      opsVinculadas: []
    };
  }

  const progresso = calcularProgressoRealPedido(pedido, pedidosProducao, ordensCD);
  if (progresso >= 100 || pedido.status_pcp === "concluido") {
    return {
      statusChave: "concluido",
      label: "Concluído 100%",
      badgeCls: "bg-emerald-600 text-white border-emerald-700 font-bold",
      produzindoAgora: false,
      aguardandoInicio: false,
      isConcluido: true,
      maquinas: [],
      opsVinculadas: []
    };
  }

  const grupoSetor = classGrupo(pedido);
  const numPed = String(pedido.numero_pedido || "").trim().toUpperCase();
  const ofId = String(pedido.of_odoo_id || pedido.odoo_id || "").trim().toUpperCase();
  const ofNome = String(pedido.of_nome || "").trim().toUpperCase();

  // ── BLINDAGEM TOTAL POR SETOR ──
  // OFs de Corte & Dobra NUNCA consultam pedidos de telhas (pedidosProducao), e Telhas NUNCA consultam ordensCD.
  const listaFonte = grupoSetor === "cd"
    ? (ordensCD || [])
    : grupoSetor === "telha"
    ? (pedidosProducao || [])
    : [...(pedidosProducao || []), ...(ordensCD || [])];

  const matchOp = (op) => {
    if (!op || op.status === "cancelado") return false;

    // Se a OP é de máquina de telha e o pedido é de C&D (ou vice-versa), BLOQUEIA IMEDIATAMENTE
    const opMaq = String(op.maquina || op.maquina_nome || "").toUpperCase();
    const opIsTelha = /(TP\s*-\s*25|TP\s*-\s*40|ONDULADA|COLONIAL|BANDEJA|CUMEEIRA|COLAGEM|TELHA)/i.test(opMaq) ||
                      /(TELHA|BOBININHA|CUMEEIRA)/i.test(String(op.produto || ""));
    const pedIsTelha = grupoSetor === "telha";
    const pedIsCd = grupoSetor === "cd";

    if (pedIsCd && opIsTelha) return false;
    if (pedIsTelha && !opIsTelha && /(DOBRADEIRA|GUILHOTINA|PERFIL|CHAPA|CORTE)/i.test(opMaq)) return false;

    return opDaMesmaOf(op, pedido);
  };

  const opsVinculadas = listaFonte.filter(matchOp);

  // 🛡️ Fila do PCP = pendente de distribuição E SEM nenhuma OP viva vinculada.
  // Se a OF já tem OP na máquina, a verdade operacional manda — mesmo que a
  // gravação do status_pcp tenha ficado para trás.
  if (pedido?.status_pcp === "pendente_distribuicao" && opsVinculadas.length === 0) {
    return {
      statusChave: "pendente_distribuicao",
      label: "Fila PCP — Aguardando Distribuição",
      badgeCls: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40 font-bold",
      produzindoAgora: false,
      aguardandoInicio: false,
      isConcluido: false,
      maquinas: [],
      opsVinculadas: []
    };
  }

  const temEmProducao = opsVinculadas.some(o => ["em_producao", "executando"].includes(o.status));
  const temPausado = opsVinculadas.some(o => o.status === "pausado");
  // 🛡️ VERDADE OPERACIONAL: só é "Na Fila da Máquina" se houver OP NÃO FINALIZADA
  // com máquina atribuída. OP finalizada (mesmo com maquina preenchida) NÃO conta —
  // senão o PCP diz "na fila da TP-40" com a máquina vazia na prática.
  const opsAguardandoNaMaquina = opsVinculadas.filter(o =>
    o.status !== "finalizado" && o.status !== "cancelado" && Boolean(o.maquina || o.maquina_nome)
  );
  const temPendenteMaquina = opsAguardandoNaMaquina.length > 0;

  const maquinas = Array.from(new Set(opsVinculadas.map(o => o.maquina || o.maquina_nome))).filter(Boolean);

  if (temEmProducao) {
    const maqsStr = maquinas.length > 0 ? ` (${maquinas.join(", ")})` : "";
    return {
      statusChave: "produzindo_agora",
      label: `⚡ Produzindo Agora${maqsStr}`,
      badgeCls: "bg-blue-600 hover:bg-blue-700 text-white border-blue-700 shadow-sm animate-pulse font-black",
      produzindoAgora: true,
      aguardandoInicio: false,
      isConcluido: false,
      maquinas,
      opsVinculadas
    };
  }

  if (temPausado) {
    return {
      statusChave: "pausado",
      label: "⏸️ Produção Pausada",
      badgeCls: "bg-amber-600 text-white border-amber-700 font-bold",
      produzindoAgora: false,
      aguardandoInicio: false,
      isConcluido: false,
      maquinas,
      opsVinculadas
    };
  }

  // Só está na fila da máquina se de fato houver OP NÃO FINALIZADA aguardando nela
  if (temPendenteMaquina) {
    const maqsFila = Array.from(new Set(opsAguardandoNaMaquina.map(o => o.maquina || o.maquina_nome))).filter(Boolean);
    const maqsStr = maqsFila.length > 0 ? ` (${maqsFila.join(", ")})` : "";
    return {
      statusChave: "aguardando_inicio",
      label: `⏳ Na Fila da Máquina${maqsStr}`,
      badgeCls: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40 font-bold",
      produzindoAgora: false,
      aguardandoInicio: true,
      isConcluido: false,
      maquinas: maqsFila,
      opsVinculadas
    };
  }

  if (pedido.status_pcp === "distribuido" || pedido.status_pcp === "em_producao") {
    // Busca se há máquinas gravadas diretamente no pedido ou nos seus itens roteados
    const maqsItens = [];
    if (pedido.maquina && pedido.maquina !== "Mesa PCP" && pedido.maquina !== "Galpão") {
      maqsItens.push(pedido.maquina);
    }
    const its = getItens(pedido);
    its.forEach(it => {
      if (it.maquina && it.maquina !== "Mesa PCP" && it.maquina !== "Galpão") {
        maqsItens.push(it.maquina);
      } else if (Array.isArray(it.roteiro_maquinas) && it.roteiro_maquinas[0]) {
        maqsItens.push(it.roteiro_maquinas[0]);
      } else if (typeof it.roteiro_maquinas === "string") {
        try {
          const parsed = JSON.parse(it.roteiro_maquinas);
          if (Array.isArray(parsed) && parsed[0]) maqsItens.push(parsed[0]);
        } catch {}
      }
    });

    const maqsFinais = Array.from(new Set(maqsItens)).filter(Boolean);
    if (maqsFinais.length > 0) {
      const maqsStr = ` (${maqsFinais.join(", ")})`;
      return {
        statusChave: "aguardando_inicio",
        label: `⏳ Na Fila da Máquina${maqsStr}`,
        badgeCls: "bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40 font-bold",
        produzindoAgora: false,
        aguardandoInicio: true,
        isConcluido: false,
        maquinas: maqsFinais,
        opsVinculadas
      };
    }

    return {
      statusChave: "distribuido",
      label: "📦 Distribuído",
      badgeCls: "bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/40 font-bold",
      produzindoAgora: false,
      aguardandoInicio: false,
      isConcluido: false,
      maquinas: [],
      opsVinculadas: []
    };
  }

  return {
    statusChave: "pendente_pcp",
    label: "Pendente Distribuição",
    badgeCls: "bg-slate-100 dark:bg-slate-800 text-slate-600 border-slate-300",
    produzindoAgora: false,
    aguardandoInicio: false,
    isConcluido: false,
    maquinas: [],
    opsVinculadas: []
  };
}

/**
 * Gera uma assinatura técnica única para uma OP a fim de detectar cópias idênticas reais.
 * Distingue cortes e itens diferentes do mesmo pedido por suas medidas (mm, metros, variações),
 * evitando falsos positivos quando um pedido tem múltiplos comprimentos.
 */
export function gerarAssinaturaOp(op) {
  if (!op) return "";
  const presets = op._presets || {};
  const numPed = String(op.numero_pedido || presets.numero_pedido || "").trim().toUpperCase();
  const odooId = String(op.pedido_odoo_id || presets.pedido_odoo_id || "").trim();
  const idPedido = odooId || op.of_odoo_id || op.of_nome || op.id;
  if (!idPedido) return "";

  const maquina = String(op.maquina || presets.maquina || "").trim().toUpperCase();
  const itemIdx = op.item_idx != null && op.item_idx !== "" ? String(op.item_idx) : (presets.item_idx != null && presets.item_idx !== "" ? String(presets.item_idx) : "");
  const modelo = String(op.modelo || op.produto || op.item_produto || presets.modelo || "").trim().toUpperCase();
  const metros = Number(op.metros != null ? op.metros : (presets.metros || 0));
  const mm = Number(op.metragem_mm != null ? op.metragem_mm : (presets.metragem_mm || 0));
  const qtdTelhas = Number(op.quantidade_telhas || 0);

  let varsStr = "";
  try {
    const rawVars = op.variacoes_telhas || presets.variacoes_telhas;
    if (rawVars) {
      const parsed = typeof rawVars === "string" ? JSON.parse(rawVars) : rawVars;
      if (Array.isArray(parsed) && parsed.length > 0) {
        varsStr = parsed.map(v => `${v.qty || v.qtd || v.quantidade || 0}x${v.mm || v.tamanho_m || 0}`).sort().join(";");
      }
    }
  } catch {}

  // A chave exige que coincidam: pedido, máquina, modelo, itemIdx (se houver) e medidas completas
  return `${idPedido}|${maquina}|${itemIdx}|${indicesDaOp(op).sort((a, b) => a - b).join(",")}|${modelo}|${metros}|${mm}|${qtdTelhas}|${varsStr}`;
}