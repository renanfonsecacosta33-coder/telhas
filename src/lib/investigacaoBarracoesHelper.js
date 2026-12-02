import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { chavePedidoPdf } from "@/lib/pedidoPdfHelper";

/**
 * Normaliza qualquer formato válido de número de pedido para chave numérica canônica:
 * "#299065", "299065", "S00299065", "SO05129", "S5129", " 299065-01 " -> "299065" / "5129"
 * Rejeita explicitamente "NT" e códigos de OF como "WH/MO/080" -> "".
 */
export function limparNumeroPedido(num) {
  return chavePedidoPdf(num);
}

/**
 * Retorna a lista estrita de chaves para indexação e busca por número de pedido.
 */
export function extrairChavesPedido(num) {
  const c1 = limparNumeroPedido(num);
  return c1 ? [c1] : [];
}

/**
 * Classifica um conjunto de pedidos cruzando com as bases de Telhas e Corte & Dobra
 */
export function processarMapaBarracoes({
  pedidosTelhas = [],
  ordensCD = [],
  ordensDesbob = [],
  pedidosOdoo = [],
}) {
  const mapa = {};

  const registrarNoMapa = (item, chaves) => {
    chaves.forEach((k) => {
      if (!mapa[k]) {
        mapa[k] = item;
      }
    });
  };

  // 1. Processa pedidos de Telhas (OPs nas máquinas perfiladeiras)
  pedidosTelhas.forEach((p) => {
    if (p.status === "cancelado") return;
    const chave = limparNumeroPedido(p.numero_pedido);
    if (!chave) return;

    if (!mapa[chave]) {
      mapa[chave] = {
        chave,
        numero_original: p.numero_pedido,
        cliente: p.cliente || "",
        temTelhas: false,
        temCD: false,
        statusTelhas: null,
        statusCD: null,
        maquinasTelhas: [],
        maquinasCD: [],
        produtosTelhas: [],
        produtosCD: [],
      };
    }

    mapa[chave].temTelhas = true;
    if (p.cliente && !mapa[chave].cliente) mapa[chave].cliente = p.cliente;
    if (p.maquina && !mapa[chave].maquinasTelhas.includes(p.maquina)) {
      mapa[chave].maquinasTelhas.push(p.maquina);
    }
    if (p.produto) mapa[chave].produtosTelhas.push(p.produto);

    const stAtual = mapa[chave].statusTelhas;
    const stNovo = p.status;
    if (!stAtual || stNovo === "em_producao" || (stNovo === "pausado" && stAtual !== "em_producao")) {
      mapa[chave].statusTelhas = stNovo;
    } else if (stAtual === "finalizado" && stNovo !== "finalizado") {
      mapa[chave].statusTelhas = stNovo;
    }
  });

  // 2. Processa ordens de Corte & Dobra (Guilhotinas, Dobradeiras, etc.)
  ordensCD.forEach((o) => {
    if (o.status === "cancelado") return;
    const chave = limparNumeroPedido(o.numero_pedido);
    if (!chave) return;

    if (!mapa[chave]) {
      mapa[chave] = {
        chave,
        numero_original: o.numero_pedido,
        cliente: o.cliente || "",
        temTelhas: false,
        temCD: false,
        statusTelhas: null,
        statusCD: null,
        maquinasTelhas: [],
        maquinasCD: [],
        produtosTelhas: [],
        produtosCD: [],
      };
    }

    mapa[chave].temCD = true;
    if (o.cliente && !mapa[chave].cliente) mapa[chave].cliente = o.cliente;
    if (o.maquina && !mapa[chave].maquinasCD.includes(o.maquina)) {
      mapa[chave].maquinasCD.push(o.maquina);
    }
    if (o.descricao_peca || o.produto) {
      mapa[chave].produtosCD.push(o.descricao_peca || o.produto);
    }

    const stAtual = mapa[chave].statusCD;
    const stNovo = o.status;
    if (!stAtual || stNovo === "em_producao" || (stNovo === "pausado" && stAtual !== "em_producao")) {
      mapa[chave].statusCD = stNovo;
    } else if (stAtual === "finalizado" && stNovo !== "finalizado") {
      mapa[chave].statusCD = stNovo;
    }
  });

  // 3. Processa ordens da Desbobinadeira (Slitter / Chapas)
  ordensDesbob.forEach((o) => {
    if (o.status === "cancelado") return;
    const chave = limparNumeroPedido(o.numero_pedido);
    if (!chave) return;

    if (!mapa[chave]) {
      mapa[chave] = {
        chave,
        numero_original: o.numero_pedido,
        cliente: o.cliente || "",
        temTelhas: false,
        temCD: false,
        statusTelhas: null,
        statusCD: null,
        maquinasTelhas: [],
        maquinasCD: [],
        produtosTelhas: [],
        produtosCD: [],
      };
    }

    mapa[chave].temCD = true;
    if (o.cliente && !mapa[chave].cliente) mapa[chave].cliente = o.cliente;
    if (!mapa[chave].maquinasCD.includes("DESBOBINADEIRA")) {
      mapa[chave].maquinasCD.push("DESBOBINADEIRA");
    }

    const stAtual = mapa[chave].statusCD;
    const stNovo = o.status;
    if (!stAtual || stNovo === "em_producao") {
      mapa[chave].statusCD = stNovo;
    }
  });

  // 4. Cruza com PedidoOdoo SOMENTE pela chave canônica de numero_pedido
  // (nunca indexar por odoo_id, of_odoo_id ou of_nome, que colidem com números de outros pedidos)
  pedidosOdoo.forEach((p) => {
    const cPed = limparNumeroPedido(p.numero_pedido);
    if (!cPed) return;
    const chavePrincipal = cPed;

    let temTelhaOdoo = (p.itens_telha_count || 0) > 0;
    let temCdOdoo = (p.itens_cd_count || 0) > 0;

    // Varredura profunda no texto de itens_json, produto, descrição e OF
    const textToScan = [
      p.itens_json || "",
      p.produto || "",
      p.descricao || "",
      p.of_nome || "",
      p.identificacao_1 || "",
      p.identificacao_2 || ""
    ].join(" ").toLowerCase();

    if (/(telha|tp\s*-?\s*25|tp\s*-?\s*40|termoac|sandu[ií]|eps|manta|cumeeir|ondulad|coloni|bandej|bobinin|bobina|fita|desbobin|calha|rufo|pingadeir|isopor)/i.test(textToScan)) {
      temTelhaOdoo = true;
    }
    if (/(chapa|perfil|dobra|corte|guilhot|tubo|barra|cantoneira|slitter)/i.test(textToScan)) {
      temCdOdoo = true;
    }

    const anexos = [p.anexo_1_url, p.anexo_2_url, p.anexo_3_url, p.anexo_4_url, p.anexo_5_url].filter(Boolean);
    const numOdooFinal = p.numero_pedido || "";

    const itemExistente = mapa[chavePrincipal] || null;

    if (!itemExistente) {
      mapa[chavePrincipal] = {
        chave: chavePrincipal,
        numero_original: p.numero_pedido || "",
        numero_odoo: numOdooFinal,
        cliente: p.cliente || p.cliente_nome || "",
        vendedor: p.vendedor_nome || p.vendedor || "",
        temTelhas: temTelhaOdoo,
        temCD: temCdOdoo,
        statusTelhas: temTelhaOdoo ? (p.status_pcp || "pendente") : null,
        statusCD: temCdOdoo ? (p.status_pcp || "pendente") : null,
        maquinasTelhas: [],
        maquinasCD: [],
        produtosTelhas: [],
        produtosCD: [],
        foto_pedido_url: p.foto_pedido_url || p.anexo_1_url || "",
        anexos,
        pedidoOdoo: p,
        matchExatoNumero: true,
      };
    } else {
      if (temTelhaOdoo) itemExistente.temTelhas = true;
      if (temCdOdoo) itemExistente.temCD = true;
      if ((p.cliente || p.cliente_nome) && !itemExistente.cliente) {
        itemExistente.cliente = p.cliente || p.cliente_nome;
      }
      if ((p.vendedor_nome || p.vendedor) && !itemExistente.vendedor) {
        itemExistente.vendedor = p.vendedor_nome || p.vendedor;
      }
      if (numOdooFinal && !itemExistente.numero_odoo) {
        itemExistente.numero_odoo = numOdooFinal;
      }
      if (!itemExistente.foto_pedido_url && (p.foto_pedido_url || p.anexo_1_url)) {
        itemExistente.foto_pedido_url = p.foto_pedido_url || p.anexo_1_url;
      }
      if (!itemExistente.anexos || itemExistente.anexos.length === 0) {
        itemExistente.anexos = anexos;
      }
      if (!itemExistente.pedidoOdoo) {
        itemExistente.pedidoOdoo = p;
      } else if (!itemExistente.pedidoOdoo.pdf_pedido_url && p.pdf_pedido_url) {
        // Mesma venda com múltiplas OFs: preserva referência com pdf_pedido_url preenchido
        itemExistente.pedidoOdoo = {
          ...itemExistente.pedidoOdoo,
          pdf_pedido_url: p.pdf_pedido_url,
          pdf_pedido_nome: p.pdf_pedido_nome || itemExistente.pedidoOdoo.pdf_pedido_nome,
        };
      }
      itemExistente.matchExatoNumero = true;
    }
  });

  // 5. Finaliza a classificação de cada pedido
  Object.values(mapa).forEach((item) => {
    if (item.temTelhas && item.temCD) {
      item.barracao = "ambos";
      item.barracaoLabel = "Ambos os Barracões";
      item.barracaoIcon = "📦";
      item.barracaoBadgeClass = "bg-purple-100 text-purple-800 border-purple-300 dark:bg-purple-950 dark:text-purple-300";
    } else if (item.temTelhas) {
      item.barracao = "telhas";
      item.barracaoLabel = "Telhas";
      item.barracaoIcon = "🏠";
      item.barracaoBadgeClass = "bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-950 dark:text-blue-300";
    } else if (item.temCD) {
      item.barracao = "corte_dobra";
      item.barracaoLabel = "Corte & Dobra";
      item.barracaoIcon = "🏗️";
      item.barracaoBadgeClass = "bg-orange-100 text-orange-800 border-orange-300 dark:bg-orange-950 dark:text-orange-300";
    } else {
      item.barracao = "aguardando";
      item.barracaoLabel = "Aguardando Entrada";
      item.barracaoIcon = "⏳";
      item.barracaoBadgeClass = "bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300";
    }

    const statuses = [item.statusTelhas, item.statusCD].filter(Boolean);
    if (statuses.some((s) => s === "em_producao" || s === "produzindo")) {
      item.statusGeral = "produzindo";
      item.statusGeralLabel = "⚡ Em Produção";
      item.statusGeralBadge = "bg-amber-100 text-amber-800 border-amber-300 dark:bg-amber-950 dark:text-amber-300";
    } else if (statuses.some((s) => s === "pausado")) {
      item.statusGeral = "pausado";
      item.statusGeralLabel = "⏸️ Pausado";
      item.statusGeralBadge = "bg-orange-100 text-orange-800 border-orange-300";
    } else if (statuses.length > 0 && statuses.every((s) => s === "finalizado" || s === "pronto")) {
      item.statusGeral = "pronto";
      item.statusGeralLabel = "✓ Pronto";
      item.statusGeralBadge = "bg-green-100 text-green-800 border-green-300 dark:bg-green-950 dark:text-green-300";
    } else if (statuses.length > 0) {
      item.statusGeral = "pendente";
      item.statusGeralLabel = "⏳ Pendente";
      item.statusGeralBadge = "bg-slate-100 text-slate-700 border-slate-300";
    } else {
      item.statusGeral = "aguardando";
      item.statusGeralLabel = "⏳ Aguardando Entrada";
      item.statusGeralBadge = "bg-slate-100 text-slate-700 border-slate-300";
    }

    // 6. Apontamento Inteligente de Tablet e Localização Física em Tempo Real (Logística)
    const todasMaquinas = Array.from(new Set([...item.maquinasTelhas, ...item.maquinasCD])).filter(Boolean);
    const maqTexto = todasMaquinas.length > 0 ? todasMaquinas.join(", ") : "";

    if (item.statusGeral === "produzindo") {
      item.tabletLocal = {
        label: `⚡ No Tablet: ${maqTexto || "Máquinas"} (Produzindo)`,
        curto: `⚡ Tablet: ${maqTexto || "Produzindo"}`,
        local: `Chão de Fábrica — Máquina ${maqTexto || "em Produção"}`,
        badgeClass: "bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-950 dark:text-amber-200 animate-pulse font-bold"
      };
    } else if (item.statusGeral === "pausado") {
      item.tabletLocal = {
        label: `⏸️ No Tablet: ${maqTexto || "Máquinas"} (Pausado)`,
        curto: `⏸️ Tablet: ${maqTexto || "Pausado"}`,
        local: `Chão de Fábrica — Máquina ${maqTexto || "Pausado"}`,
        badgeClass: "bg-orange-100 text-orange-900 border-orange-300 font-bold"
      };
    } else if (item.statusGeral === "pronto") {
      item.tabletLocal = {
        label: "📦 Pronto no Box da Expedição",
        curto: "📦 Box Expedição",
        local: "Box de Expedição / Pátio de Carregamento",
        badgeClass: "bg-emerald-100 text-emerald-900 border-emerald-300 dark:bg-emerald-950 dark:text-emerald-200 font-bold"
      };
    } else if (item.statusGeral === "pendente") {
      item.tabletLocal = {
        label: maqTexto ? `📱 No Tablet da ${maqTexto} (Fila)` : "📱 No Tablet da Máquina (Fila)",
        curto: maqTexto ? `📱 Tablet: ${maqTexto}` : "📱 Fila Máquina",
        local: maqTexto ? `Fila da Máquina: ${maqTexto}` : "Fila da Máquina",
        badgeClass: "bg-blue-100 text-blue-900 border-blue-300 dark:bg-blue-950 dark:text-blue-200 font-bold"
      };
    } else {
      item.tabletLocal = {
        label: "⏳ Aguardando Entrada no PCP",
        curto: "⏳ PCP (Aguardando)",
        local: "Central PCP — Mesa de Planejamento",
        badgeClass: "bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 font-medium"
      };
    }
  });

  // Indexa aliases em chaves secundárias (ex: 29824901 e 298249)
  const todasEntradas = Object.entries(mapa);
  todasEntradas.forEach(([k, item]) => {
    const aliases = extrairChavesPedido(item.numero_original);
    aliases.forEach((alias) => {
      if (!mapa[alias]) {
        mapa[alias] = item;
      }
    });
  });

  return mapa;
}

/**
 * Busca informações de barracão/produção de um pedido no mapa.
 * - Match ESTRITO por chave canônica de número de pedido (sem substring bidirecional).
 * - NUNCA usa fallback por Cliente + Vendedor para retornar pedidoOdoo ou pdf_pedido_url
 *   de outro pedido (evita trocar PDFs quando o mesmo cliente tem vários pedidos na carga).
 */
export function buscarInfoPedidoNoMapa(
  mapa = {},
  numPedido,
  obsTexto = "",
  tituloRota = "",
  numOdoo = "",
  clienteNome = "",
  vendedorNome = ""
) {
  const chavesOdoo =
    numOdoo && String(numOdoo).trim().toUpperCase() !== "NT"
      ? extrairChavesPedido(numOdoo)
      : [];
  const chavesPed = extrairChavesPedido(numPedido);
  const chavePrincipal = chavesOdoo[0] || chavesPed[0] || "SEM_NUM";
  const temNumeroValido = chavesOdoo.length > 0 || chavesPed.length > 0;

  let encontrado = null;
  let matchExatoNumero = false;

  // 1. Busca ESTRITA por Nº Odoo (quando válido e != 'NT')
  for (const k of chavesOdoo) {
    if (mapa[k]) {
      encontrado = mapa[k];
      matchExatoNumero = true;
      break;
    }
  }

  // 2. Busca ESTRITA por Nº Pedido convencional
  if (!encontrado) {
    for (const k of chavesPed) {
      if (mapa[k]) {
        encontrado = mapa[k];
        matchExatoNumero = true;
        break;
      }
    }
  }

  // 3. Fallback por Cliente + Vendedor APENAS para inferência de barracão de itens SEM número válido
  // e NUNCA retornando pedidoOdoo, pdf_pedido_url, anexos ou foto_pedido_url de outro pedido.
  if (!encontrado && !temNumeroValido && clienteNome) {
    const cNomeNorm = String(clienteNome)
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^\w\s]/g, "")
      .trim();

    const vNomeNorm = String(vendedorNome || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^\w\s]/g, "")
      .trim();

    if (cNomeNorm.length >= 4) {
      const vistos = new Set();
      let candidatoBarracao = null;
      for (const item of Object.values(mapa)) {
        if (!item || vistos.has(item)) continue;
        vistos.add(item);

        const iCli = String(item.cliente || "")
          .toLowerCase()
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .replace(/[^\w\s]/g, "")
          .trim();

        if (iCli && (iCli.includes(cNomeNorm) || cNomeNorm.includes(iCli))) {
          if (vNomeNorm && item.vendedor) {
            const iVend = String(item.vendedor)
              .toLowerCase()
              .normalize("NFD")
              .replace(/[\u0300-\u036f]/g, "")
              .trim();
            if (iVend.includes(vNomeNorm) || vNomeNorm.includes(iVend)) {
              candidatoBarracao = item;
              break;
            }
          }
          if (!candidatoBarracao) candidatoBarracao = item;
        }
      }

      if (candidatoBarracao) {
        encontrado = {
          ...candidatoBarracao,
          pedidoOdoo: null,
          anexos: [],
          foto_pedido_url: "",
          matchExatoNumero: false,
        };
      }
    }
  }

  if (encontrado && (encontrado.temTelhas || encontrado.temCD)) {
    return matchExatoNumero ? { ...encontrado, matchExatoNumero: true } : encontrado;
  }

  // Inferência por observação se não encontrado no mapa ainda
  const textoAnalise = ((obsTexto || "") + " " + (tituloRota || "")).toLowerCase();
  const temCDObs = /(corte|dobra|chaparia|chapa|slitter|perfil|barra|tubo|cantoneira)/i.test(textoAnalise);
  const temTelhasObs = /(telha|sandu[ií]|eps|isopor|manta|cumeeir|ondulad|coloni|bandej|bobinin|bobina|fita|desbobin|calha|rufo|pingadeir|perfiladeir)/i.test(textoAnalise);

  let barracao = "aguardando";
  let barracaoLabel = "Aguardando Entrada";
  let barracaoIcon = "⏳";
  let barracaoBadgeClass = "bg-slate-100 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300";
  let statusGeralLabel = "⏳ Aguardando Entrada";

  if (temCDObs && temTelhasObs) {
    barracao = "ambos";
    barracaoLabel = "Ambos os Barracões";
    barracaoIcon = "📦";
    barracaoBadgeClass = "bg-purple-100 text-purple-800 border-purple-300 dark:bg-purple-950 dark:text-purple-300";
    statusGeralLabel = "⏳ Aguardando Entrada (Ambos)";
  } else if (temCDObs) {
    barracao = "corte_dobra";
    barracaoLabel = "Corte & Dobra";
    barracaoIcon = "🏗️";
    barracaoBadgeClass = "bg-orange-100 text-orange-800 border-orange-300 dark:bg-orange-950 dark:text-orange-300";
    statusGeralLabel = "⏳ Aguardando Entrada (C&D)";
  } else if (temTelhasObs) {
    barracao = "telhas";
    barracaoLabel = "Telhas";
    barracaoIcon = "🏠";
    barracaoBadgeClass = "bg-blue-100 text-blue-800 border-blue-300 dark:bg-blue-950 dark:text-blue-300";
    statusGeralLabel = "⏳ Aguardando Entrada (Telhas)";
  }

  if (encontrado) {
    return {
      ...encontrado,
      matchExatoNumero,
      barracao: encontrado.barracao !== "aguardando" ? encontrado.barracao : barracao,
      barracaoLabel: encontrado.barracao !== "aguardando" ? encontrado.barracaoLabel : barracaoLabel,
      barracaoIcon: encontrado.barracao !== "aguardando" ? encontrado.barracaoIcon : barracaoIcon,
      barracaoBadgeClass: encontrado.barracao !== "aguardando" ? encontrado.barracaoBadgeClass : barracaoBadgeClass,
    };
  }

  return {
    chave: chavePrincipal,
    numero_original: numPedido || numOdoo || "",
    numero_odoo: numOdoo || "",
    temTelhas: temTelhasObs,
    temCD: temCDObs,
    barracao,
    barracaoLabel,
    barracaoIcon,
    barracaoBadgeClass,
    statusGeral: "aguardando",
    statusGeralLabel,
    statusGeralBadge: "bg-slate-100 text-slate-700 border-slate-300",
    maquinasTelhas: [],
    maquinasCD: [],
    pedidoOdoo: null,
    matchExatoNumero: false,
  };
}

/**
 * Hook em tempo real para investigar os pedidos da rota nos 2 barracões.
 * Atualiza automaticamente a cada 45s: se um pedido for cadastrado depois da rota,
 * ele é detectado dinamicamente!
 */
export function useInvestigacaoBarracoes(filialAtiva) {
  const query = useQuery({
    queryKey: ["investigacao-barracoes-realtime-global"],
    queryFn: async () => {
      // PedidoOdoo e ordens das fábricas são pesquisados globalmente para permitir que rotas de qualquer cidade
      // encontrem os pedidos gerados na Matriz AJL ou filiais.
      // Limite otimizado (400) para economizar dados e respeitar o rate-limit do Base44.
      let [pedidosTelhas, ordensCD, ordensDesbob, pedidosOdoo] = await Promise.all([
        base44.entities.Pedido.filter({}, "-created_date", 400).catch(() => []),
        base44.entities.OrdemMaquinaCD.filter({}, "-created_date", 400).catch(() => []),
        base44.entities.OrdemDesbobinadeira.filter({}, "-created_date", 400).catch(() => []),
        base44.entities.PedidoOdoo.filter({}, "-created_date", 400).catch(() => []),
      ]);

      return processarMapaBarracoes({
        pedidosTelhas,
        ordensCD,
        ordensDesbob,
        pedidosOdoo,
      });
    },
    placeholderData: (prev) => prev,
    refetchInterval: () => (typeof document !== "undefined" && document.hidden ? false : 45000),
    staleTime: 30000,
    refetchOnWindowFocus: false,
  });

  const mapa = query.data || {};

  const getInfoPedido = (numPedido, obsTexto = "", tituloRota = "", numOdoo = "", clienteNome = "", vendedorNome = "") =>
    buscarInfoPedidoNoMapa(mapa, numPedido, obsTexto, tituloRota, numOdoo, clienteNome, vendedorNome);

  return {
    mapa,
    isLoading: query.isLoading,
    refetch: query.refetch,
    getInfoPedido,
  };
}

/**
 * Investigação pontual durante a extração da imagem da rota
 */
export async function investigarBarracoesParaPedidos(listaNumeros = [], filialAtiva) {
  if (!listaNumeros || listaNumeros.length === 0) return {};
  const filialQuery = filialAtiva ? { unidade: filialAtiva } : {};

  try {
    let [pedidosTelhas, ordensCD, ordensDesbob, pedidosOdoo] = await Promise.all([
      base44.entities.Pedido.filter({}, "-created_date", 800).catch(() => []),
      base44.entities.OrdemMaquinaCD.filter({}, "-created_date", 800).catch(() => []),
      base44.entities.OrdemDesbobinadeira.filter({}, "-created_date", 800).catch(() => []),
      base44.entities.PedidoOdoo.filter({}, "-created_date", 1000).catch(() => []),
    ]);

    return processarMapaBarracoes({
      pedidosTelhas,
      ordensCD,
      ordensDesbob,
      pedidosOdoo,
    });
  } catch (e) {
    console.error("[investigarBarracoesParaPedidos] erro:", e);
    return {};
  }
}
