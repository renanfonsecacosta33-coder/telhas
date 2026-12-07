import { getItens } from "@/lib/pedidoOdooHelper";
import { calcularMetrosPedido, calcularKgPedido } from "@/lib/metrosHelper";
import { formatarDataHoraBrasilia, timestampOrdenacao } from "@/lib/auditoriaHistoricoPcpHelper";
import {
  LOGO_AJL_PUBLIC_PATH,
  LOGO_AJL_ZPL_100X70,
  LOGO_AJL_ZPL_100X150,
} from "@/lib/logoAjlZpl";

export const TAMANHO_ETIQUETA_PADRAO = "100x70";
export const STORAGE_KEY_TAMANHO_ETIQUETA = "ajl_etiqueta_produto_tamanho";

export const TAMANHOS_ETIQUETA = {
  "100x70": {
    id: "100x70",
    label: "100 × 70 mm",
    sublabel: "Padrão",
    widthMm: 100,
    heightMm: 70,
    zplWidthDots: 800,
    zplHeightDots: 560,
  },
  "100x150": {
    id: "100x150",
    label: "100 × 150 mm",
    sublabel: "Grande (bobina aço)",
    widthMm: 100,
    heightMm: 150,
    zplWidthDots: 800,
    zplHeightDots: 1200,
  },
};

export function lerTamanhoEtiquetaSalvo() {
  try {
    if (typeof window === "undefined" || !window.localStorage) return TAMANHO_ETIQUETA_PADRAO;
    const val = window.localStorage.getItem(STORAGE_KEY_TAMANHO_ETIQUETA);
    return val === "100x150" ? "100x150" : "100x70";
  } catch {
    return TAMANHO_ETIQUETA_PADRAO;
  }
}

export function salvarTamanhoEtiqueta(tamanho) {
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      window.localStorage.setItem(
        STORAGE_KEY_TAMANHO_ETIQUETA,
        tamanho === "100x150" ? "100x150" : "100x70"
      );
    }
  } catch {
    // ignora storage bloqueado
  }
}

export function normalizarNumeroPedidoEtiqueta(raw) {
  return String(raw || "")
    .trim()
    .replace(/^#+/, "")
    .toUpperCase();
}

export function sanitizarZpl(texto = "") {
  return String(texto || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\^~]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function escapeHtml(texto = "") {
  return String(texto || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function truncar(texto, max) {
  const s = String(texto || "").trim();
  if (!s) return "";
  return s.length > max ? `${s.slice(0, Math.max(0, max - 1))}…` : s;
}

function formatarNumeroBr(val, casas = 1) {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return "";
  return n.toLocaleString("pt-BR", {
    minimumFractionDigits: casas > 0 && n % 1 !== 0 ? casas : 0,
    maximumFractionDigits: casas,
  });
}

function formatarDataCurtaBr(dataStr) {
  if (!dataStr) return "";
  const s = String(dataStr).trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  return s;
}

function formatarVariacoesCortes(variacoes) {
  let arr = variacoes;
  if (typeof arr === "string" && arr.trim()) {
    try {
      arr = JSON.parse(arr);
    } catch {
      arr = [];
    }
  }
  if (!Array.isArray(arr) || arr.length === 0) return "";
  return arr
    .map((v) => {
      const q = Number(v?.qtd || v?.quantidade || 0);
      const c = Number(v?.comprimento || v?.comp || 0);
      if (q > 0 && c > 0) {
        return `${q}× ${c.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}m`;
      }
      return "";
    })
    .filter(Boolean)
    .join(" · ");
}

function isRetiraPuro(pedido) {
  if (!pedido) return false;
  return Boolean(
    pedido.prioridade_nivel === "RETIRA_AGORA" ||
      pedido.tipo_prioridade === "RETIRA_AGORA" ||
      pedido.cliente_retira_agora === true ||
      pedido.retira_agora === true ||
      pedido.cliente_retira === true ||
      pedido.retira === true
  );
}

function isRotaPuro(pedido) {
  if (!pedido || isRetiraPuro(pedido)) return false;
  return Boolean(
    pedido.prioridade_nivel === "ROTA" ||
      pedido.tipo_prioridade === "ROTA" ||
      pedido.is_rota === true ||
      pedido.rota === true ||
      pedido.carga_rota ||
      pedido.romaneio_id ||
      pedido.nome_rota
  );
}

/**
 * Determina o badge de destino do pedido (NUNCA exibe a palavra "PRIORIDADE").
 */
export function obterBadgeDestinoPedido(ofs = []) {
  const lista = Array.isArray(ofs) ? ofs : [ofs].filter(Boolean);
  if (lista.some((o) => isRetiraPuro(o))) {
    return "RETIRA BALCÃO";
  }
  if (lista.some((o) => isRotaPuro(o))) {
    return "ROTA DE ENTREGA";
  }
  return "EXPEDIÇÃO";
}

function encontrarOpsDoItem(ofItem, itemIdx, pedidosProducao = [], ordensCD = []) {
  const numPed = normalizarNumeroPedidoEtiqueta(ofItem?.numero_pedido);
  const ofId = ofItem?.id ? String(ofItem.id) : "";
  const ofOdooId = ofItem?.of_odoo_id ? String(ofItem.of_odoo_id) : "";

  const casar = (op) => {
    if (!op || String(op.status || "").toLowerCase() === "cancelado") return false;
    const opPedOdooId = op.pedido_odoo_id ? String(op.pedido_odoo_id) : "";
    const opOfOdooId = op.of_odoo_id ? String(op.of_odoo_id) : "";

    let matchVinculo = false;
    if (opPedOdooId || opOfOdooId) {
      // Quando a OP tem vinculo explicito com uma OF, nunca cruza com outra OF do mesmo pedido
      matchVinculo =
        (Boolean(ofId) && opPedOdooId === ofId) ||
        (Boolean(ofOdooId) && opOfOdooId === ofOdooId);
    } else {
      matchVinculo = Boolean(numPed) && normalizarNumeroPedidoEtiqueta(op.numero_pedido) === numPed;
    }
    if (!matchVinculo) return false;

    if (op.item_idx !== undefined && op.item_idx !== null && op.item_idx !== "") {
      return Number(op.item_idx) === Number(itemIdx);
    }
    return true;
  };

  const telhas = (pedidosProducao || []).filter(casar);
  const cds = (ordensCD || []).filter(casar);
  return { telhas, cds, todas: [...telhas, ...cds] };
}

function extrairDataHoraConclusaoParts(valorIso) {
  if (!valorIso) {
    return { completo: "", dataCurta: "", hora: "" };
  }
  const completo = formatarDataHoraBrasilia(valorIso, "");
  const m = completo.match(/^(\d{2}\/\d{2}\/\d{4})(?:\s+às\s+(\d{2}:\d{2}))?/);
  if (m) {
    return {
      completo,
      dataCurta: m[1] || "",
      hora: m[2] || "",
    };
  }
  return { completo, dataCurta: completo, hora: "" };
}

function extrairUltimaConclusaoHistorico(ofItem) {
  const hist = Array.isArray(ofItem?.historico_log) ? ofItem.historico_log : [];
  const eventos = hist
    .filter((h) => {
      const acao = String(h?.acao || "").toLowerCase();
      return (
        acao === "concluido" ||
        acao === "finalizado_manual_pcp" ||
        acao === "concluido_100" ||
        acao.includes("conclui")
      );
    })
    .sort((a, b) => timestampOrdenacao(b?.data) - timestampOrdenacao(a?.data));

  if (eventos.length > 0) {
    return {
      data: eventos[0].data || ofItem?.data_conclusao || ofItem?.updated_date || "",
      operador: eventos[0].usuario || "",
    };
  }
  return {
    data: ofItem?.data_conclusao || ofItem?.updated_date || "",
    operador: "",
  };
}

/**
 * Extrai a lista de produtos finalizados de um pedido/grupo para emissão de etiquetas individuais.
 */
export function extrairProdutosParaEtiqueta({
  grupo = null,
  pedido = null,
  ofs = null,
  pedidosProducao = [],
  ordensCD = [],
} = {}) {
  const listaOfs = Array.isArray(ofs) && ofs.length > 0
    ? ofs
    : Array.isArray(grupo?.ofs) && grupo.ofs.length > 0
      ? grupo.ofs
      : pedido
        ? [pedido]
        : [];

  if (listaOfs.length === 0) return [];

  const ref = listaOfs[0];
  const numeroPedido = normalizarNumeroPedidoEtiqueta(
    grupo?.numero_pedido || ref?.numero_pedido || ref?.of_nome || ref?.id
  );
  const clienteNome = String(
    grupo?.cliente_nome || ref?.cliente_nome || ref?.cliente || "CLIENTE NÃO INFORMADO"
  ).trim();
  const vendedorNome = String(
    grupo?.vendedor_nome || ref?.vendedor_nome || ref?.vendedor || ""
  ).trim();
  const filial = String(grupo?.unidade || ref?.unidade || "Matriz AJL").trim();
  const dataEntrega = formatarDataCurtaBr(
    grupo?.data_entrega || ref?.data_previsao_fabrica || ref?.data_entrega || ""
  );
  const destinoBadge = obterBadgeDestinoPedido(listaOfs);

  const produtosBrutos = [];

  for (const ofItem of listaOfs) {
    const itens = getItens(ofItem);
    const histConcl = extrairUltimaConclusaoHistorico(ofItem);

    if (Array.isArray(itens) && itens.length > 0) {
      itens.forEach((it, idx) => {
        const { telhas, cds, todas } = encontrarOpsDoItem(ofItem, idx, pedidosProducao, ordensCD);
        const opPrincipal = todas[0] || null;
        const opTelha = telhas[0] || null;
        const opCd = cds[0] || null;

        const metrosOp = telhas.reduce((s, o) => s + (calcularMetrosPedido(o) || 0), 0);
        const kgOp = todas.reduce((s, o) => {
          const kgT = calcularKgPedido(o) || 0;
          const kgC = Number(o.peso_kg || o.kg_estimado || 0) || 0;
          return s + (kgT > 0 ? kgT : kgC);
        }, 0);

        const qtdNum = Number(it.quantidade || opPrincipal?.qtd_telhas || opPrincipal?.quantidade || 0);
        const unidadeItem = String(it.unidade || (metrosOp > 0 ? "m" : "pçs")).trim();
        const isUnidadeMetro = /^(m|mt|mts|metro|metros)$/i.test(unidadeItem);

        let quantidadeTexto = "";
        if (qtdNum > 0 && metrosOp > 0 && !isUnidadeMetro) {
          quantidadeTexto = `${formatarNumeroBr(qtdNum, 0)} ${unidadeItem} / ${formatarNumeroBr(metrosOp, 1)} m`;
        } else if (metrosOp > 0) {
          quantidadeTexto = `${formatarNumeroBr(metrosOp, 1)} m`;
        } else if (qtdNum > 0) {
          quantidadeTexto = `${formatarNumeroBr(qtdNum, 2)} ${isUnidadeMetro ? "m" : unidadeItem}`;
        } else {
          quantidadeTexto = "1 un";
        }

        const cortesVariacoes = formatarVariacoesCortes(opTelha?.variacoes_telhas);
        const medidasTexto =
          cortesVariacoes ||
          String(
            it.medida ||
              it.descricao ||
              opCd?.dimensoes_livres ||
              opCd?.desenvolvimento_descricao ||
              opTelha?.observacoes ||
              ""
          ).trim();

        const espessura = String(
          it.espessura || it.chapa || opTelha?.espessura_exigida || opPrincipal?.espessura || ""
        ).trim();
        const cor = String(
          it.cor || opTelha?.rvm_superior || opPrincipal?.cor || ""
        ).trim();
        const chapaCorTexto = [espessura, cor].filter(Boolean).join(" · ") || "Padrão";

        const maquinasEncontradas = Array.from(
          new Set(
            todas
              .map((o) => String(o.maquina || "").trim())
              .filter(Boolean)
          )
        );
        const maquinaTexto =
          maquinasEncontradas.join(" / ") ||
          String(it.maquina || ofItem.categoria || "PCP").trim();

        const setorTexto =
          cds.length > 0 && telhas.length === 0
            ? "Corte & Dobra"
            : telhas.length > 0 && cds.length === 0
              ? "Telhas"
              : String(it.categoria || ofItem.categoria || "Produção").trim();

        const operadorTexto =
          String(
            opPrincipal?.operador ||
              opPrincipal?.finalizado_por ||
              opPrincipal?.concluido_por ||
              histConcl.operador ||
              "Equipe PCP"
          ).trim();

        const dataConclusaoRaw =
          opPrincipal?.data_conclusao ||
          histConcl.data ||
          ofItem?.data_conclusao ||
          opPrincipal?.updated_date ||
          ofItem?.updated_date ||
          "";
        const conclParts = extrairDataHoraConclusaoParts(dataConclusaoRaw);

        const nomeProduto = String(
          it.produto ||
            it.nome ||
            opTelha?.modelo ||
            opTelha?.produto ||
            opCd?.tipo_peca ||
            ofItem.descricao ||
            ofItem.of_nome ||
            "Produto Finalizado"
        ).trim();

        produtosBrutos.push({
          key: `${ofItem.id || ofItem.of_nome || "of"}_i${idx}`,
          pedidoOdooId: ofItem.id || "",
          ofNome: String(ofItem.of_nome || "").trim(),
          ofOdooId: String(ofItem.of_odoo_id || "").trim(),
          itemIdxOriginal: idx,
          numeroPedido,
          clienteNome,
          vendedorNome,
          filial,
          setor: setorTexto,
          dataEntrega,
          destinoBadge,
          produtoNome: nomeProduto,
          medidasCortes: medidasTexto,
          quantidadeTexto,
          pesoTexto: kgOp > 0 ? `${formatarNumeroBr(kgOp, 1)} kg` : "—",
          pesoKg: kgOp,
          metros: metrosOp,
          chapaCorTexto,
          maquinaTexto,
          operadorTexto,
          dataConclusaoIso: dataConclusaoRaw,
          dataConclusaoTexto: conclParts.completo,
          dataConclusaoCurta: conclParts.dataCurta,
          horaConclusaoTexto: conclParts.hora,
          selecionado: true,
          volumes: 1,
        });
      });
    } else {
      const { telhas, cds, todas } = encontrarOpsDoItem(ofItem, 0, pedidosProducao, ordensCD);
      const opPrincipal = todas[0] || null;
      const metrosOp = telhas.reduce((s, o) => s + (calcularMetrosPedido(o) || 0), 0);
      const kgOp = todas.reduce((s, o) => {
        const kgT = calcularKgPedido(o) || 0;
        const kgC = Number(o.peso_kg || o.kg_estimado || 0) || 0;
        return s + (kgT > 0 ? kgT : kgC);
      }, 0);

      const dataConclusaoUnicoRaw =
        opPrincipal?.data_conclusao ||
        histConcl.data ||
        ofItem?.data_conclusao ||
        opPrincipal?.updated_date ||
        ofItem?.updated_date ||
        "";
      const conclUnicoParts = extrairDataHoraConclusaoParts(dataConclusaoUnicoRaw);

      produtosBrutos.push({
        key: `${ofItem.id || ofItem.of_nome || "of"}_unico`,
        pedidoOdooId: ofItem.id || "",
        ofNome: String(ofItem.of_nome || "").trim(),
        ofOdooId: String(ofItem.of_odoo_id || "").trim(),
        itemIdxOriginal: 0,
        numeroPedido,
        clienteNome,
        vendedorNome,
        filial,
        setor: cds.length > 0 && telhas.length === 0 ? "Corte & Dobra" : String(ofItem.categoria || "Produção"),
        dataEntrega,
        destinoBadge,
        produtoNome: String(
          opPrincipal?.modelo ||
            opPrincipal?.produto ||
            ofItem.descricao ||
            ofItem.of_nome ||
            `Pedido #${numeroPedido}`
        ).trim(),
        medidasCortes: formatarVariacoesCortes(opPrincipal?.variacoes_telhas) || String(ofItem.descricao || "").trim(),
        quantidadeTexto: metrosOp > 0 ? `${formatarNumeroBr(metrosOp, 1)} m` : "1 lote",
        pesoTexto: kgOp > 0 ? `${formatarNumeroBr(kgOp, 1)} kg` : "—",
        pesoKg: kgOp,
        metros: metrosOp,
        chapaCorTexto: [opPrincipal?.espessura_exigida, opPrincipal?.rvm_superior].filter(Boolean).join(" · ") || "Padrão",
        maquinaTexto: String(opPrincipal?.maquina || ofItem.categoria || "PCP").trim(),
        operadorTexto: String(opPrincipal?.operador || histConcl.operador || "Equipe PCP").trim(),
        dataConclusaoIso: dataConclusaoUnicoRaw,
        dataConclusaoTexto: conclUnicoParts.completo,
        dataConclusaoCurta: conclUnicoParts.dataCurta,
        horaConclusaoTexto: conclUnicoParts.hora,
        selecionado: true,
        volumes: 1,
      });
    }
  }

  const totalItens = produtosBrutos.length;
  return produtosBrutos.map((p, index) => ({
    ...p,
    itemNumero: index + 1,
    totalItens,
  }));
}

/**
 * Expande cada produto selecionado em `volumes` etiquetas (Vol 1/N .. N/N).
 */
export function expandirEtiquetasPorVolume(produtos = []) {
  const resultado = [];
  for (const prod of produtos || []) {
    if (prod?.selecionado === false) continue;
    const totalVols = Math.max(1, Math.min(50, parseInt(prod?.volumes, 10) || 1));
    for (let v = 1; v <= totalVols; v++) {
      const codigoEtiqueta = `ETQ-${prod.numeroPedido || "PED"}-I${prod.itemNumero || 1}-V${v}`;
      resultado.push({
        ...prod,
        volumeAtual: v,
        volumeTotal: totalVols,
        codigoEtiqueta,
      });
    }
  }
  return resultado;
}

/**
 * Monta a URL protegida por senha do QR Code de Custos de Produção.
 */
export function montarUrlQrCustoEtiqueta(etiqueta, baseOrigin = "") {
  const origin =
    String(baseOrigin || "").trim().replace(/\/+$/, "") ||
    (typeof window !== "undefined" && window.location?.origin
      ? window.location.origin
      : "https://fabricas.base44.app");

  const pedidoEnc = encodeURIComponent(normalizarNumeroPedidoEtiqueta(etiqueta?.numeroPedido));
  const params = new URLSearchParams();
  if (etiqueta?.itemNumero) params.set("item", String(etiqueta.itemNumero));
  if (etiqueta?.volumeAtual && etiqueta?.volumeTotal) {
    params.set("vol", `${etiqueta.volumeAtual}/${etiqueta.volumeTotal}`);
  }
  if (etiqueta?.ofNome) params.set("of", String(etiqueta.ofNome));
  const qs = params.toString();
  return `${origin}/etiqueta-custo/${pedidoEnc}${qs ? `?${qs}` : ""}`;
}

/**
 * Gera ZPL nativo (203 DPI) para impressoras térmicas Elgin L42PRO / Zebra / Argox.
 * Inclui logo oficial AJL em gráfico monocromático (^GFA), SEM a palavra PRIORIDADE,
 * e QR Code apontando para a tela de custos protegida por senha.
 */
export function gerarZplEtiquetas(etiquetas = [], tamanho = TAMANHO_ETIQUETA_PADRAO, baseOrigin = "") {
  const fmt = tamanho === "100x150" ? "100x150" : "100x70";
  const blocos = (etiquetas || []).map((etq) => {
    const qrUrl = montarUrlQrCustoEtiqueta(etq, baseOrigin);
    const ped = sanitizarZpl(`#${etq.numeroPedido}`);
    const destino = sanitizarZpl(etq.destinoBadge || "EXPEDICAO");
    const filialSetor = sanitizarZpl(`${etq.filial || "MATRIZ AJL"} - ${etq.setor || "PRODUCAO"}`).toUpperCase();
    const cliente = sanitizarZpl(truncar(etq.clienteNome, 32)).toUpperCase();
    const subCliente = sanitizarZpl(
      [
        etq.vendedorNome ? `Vend: ${etq.vendedorNome}` : "",
        etq.ofNome ? `OF: ${etq.ofNome}` : "",
        etq.dataConclusaoCurta ? `Fin: ${etq.dataConclusaoCurta}` : "",
      ]
        .filter(Boolean)
        .join(" | ")
    );
    const produto = sanitizarZpl(truncar(etq.produtoNome, 54)).toUpperCase();
    const cortes = sanitizarZpl(truncar(etq.medidasCortes || "Conforme especificacao do pedido", 56));
    const qtd = sanitizarZpl(etq.quantidadeTexto || "1 un");
    const peso = sanitizarZpl(etq.pesoTexto || "-");
    const chapa = sanitizarZpl(truncar(etq.chapaCorTexto || "Padrao", 16)).toUpperCase();
    const maq = sanitizarZpl(truncar(etq.maquinaTexto || "PCP", 22)).toUpperCase();
    const op = sanitizarZpl(truncar(etq.operadorTexto || "EQUIPE PCP", 18)).toUpperCase();
    const concl = sanitizarZpl(etq.dataConclusaoTexto || "");
    const volStr = `${etq.volumeAtual || 1}/${etq.volumeTotal || 1}`;
    const itemStr = `ITEM ${etq.itemNumero || 1} DE ${etq.totalItens || 1}`;
    const codEtq = sanitizarZpl(etq.codigoEtiqueta || "");

    if (fmt === "100x150") {
      return [
        "^XA",
        "^CI28",
        "^PW800",
        "^LL1200",
        "^LH0,0",
        // Borda externa
        "^FO16,16^GB768,1168,4^FS",
        // Cabeçalho com Logo oficial AJL
        `^FO34,28${LOGO_AJL_ZPL_100X150.command}^FS`,
        `^FO34,108^A0N,20,20^FDPRODUTO FINALIZADO - ${truncar(filialSetor, 36)}^FS`,
        "^FO540,32^A0N,18,18^FDFINALIZADO EM^FS",
        `^FO540,56^A0N,30,30^FD${sanitizarZpl(etq.dataConclusaoCurta || "-")}^FS`,
        ...(etq.horaConclusaoTexto
          ? [`^FO540,90^A0N,20,20^FDas ${sanitizarZpl(etq.horaConclusaoTexto)}^FS`]
          : []),
        // Faixa preta Pedido + Destino (sem Prioridade)
        "^FO16,142^GB768,128,128^FS",
        "^FO36,154^FR^A0N,20,20^FDPEDIDO DE VENDA^FS",
        `^FO36,182^FR^A0N,74,74^FD${ped}^FS`,
        "^FO500,162^FR^GB260,88,3^FS",
        `^FO512,178^FR^A0N,26,26^FB236,1,0,C^FD${destino}^FS`,
        `^FO512,212^FR^A0N,20,20^FB236,1,0,C^FD${itemStr}^FS`,
        // Cliente
        "^FO34,290^A0N,18,18^FDCLIENTE / DESTINATARIO^FS",
        `^FO34,314^A0N,38,38^FB732,1,0,L^FD${cliente}^FS`,
        `^FO34,360^A0N,22,22^FB732,1,0,L^FD${truncar(subCliente, 58)}^FS`,
        "^FO34,394^GB732,3,3^FS",
        // Produto + Cortes
        "^FO34,412^A0N,18,18^FDESPECIFICACAO DO PRODUTO^FS",
        `^FO34,438^A0N,32,32^FB732,2,4,L^FD${produto}^FS`,
        "^FO34,518^GB732,58,2^FS",
        `^FO46,534^A0N,22,22^FB708,1,0,L^FDCortes/Medidas: ${cortes}^FS`,
        // 3 Cards
        "^FO34,598^GB234,92,3^FS",
        "^FO46,608^A0N,18,18^FDQUANTIDADE^FS",
        `^FO46,638^A0N,28,28^FB210,1,0,L^FD${truncar(qtd, 16)}^FS`,
        "^FO282,598^GB234,92,3^FS",
        "^FO294,608^A0N,18,18^FDPESO EST.^FS",
        `^FO294,638^A0N,28,28^FB210,1,0,L^FD${peso}^FS`,
        "^FO530,598^GB236,92,3^FS",
        "^FO542,608^A0N,18,18^FDCHAPA / COR^FS",
        `^FO542,638^A0N,26,26^FB212,1,0,L^FD${chapa}^FS`,
        // Conferência Expedição
        "^FO34,712^GB732,64,2^FS",
        "^FO46,734^A0N,22,22^FDCONFERENCIA: [ ] PECAS OK   [ ] CARREGADO   VISTO: _________^FS",
        // Linha separadora
        "^FO34,804^GB732,3,3^FS",
        // Volume + QR Code protegido por senha
        "^FO34,832^GB420,256,4^FS",
        "^FO34,832^GB420,44,44^FS",
        "^FO34,844^FR^A0N,22,22^FB420,1,0,C^FDIDENTIFICACAO DE VOLUME^FS",
        `^FO34,904^A0N,74,74^FB420,1,0,C^FDVOL ${volStr}^FS`,
        "^FO34,1028^GB420,2,2^FS",
        `^FO34,1044^A0N,24,24^FB420,1,0,C^FD${itemStr} DO PEDIDO^FS`,
        `^FO518,828^BQN,2,6^FDQA,${qrUrl}^FS`,
        `^FO478,1048^A0N,18,18^FB290,1,0,C^FD${codEtq}^FS`,
        "^FO492,1072^GB262,28,2^FS",
        "^FO492,1078^A0N,16,16^FB262,1,0,C^FDCUSTOS - ACESSO COM SENHA^FS",
        // Rodapé
        "^FO16,1124^GB768,3,3^FS",
        `^FO30,1142^A0N,20,20^FDMAQ: ${maq}^FS`,
        `^FO320,1142^A0N,20,20^FDOP: ${op}^FS`,
        `^FO560,1142^A0N,20,20^FD${concl}^FS`,
        "^XZ",
      ].join("\n");
    }

    // Padrão 100 × 70 mm (800 × 560 dots @ 203 DPI)
    return [
      "^XA",
      "^CI28",
      "^PW800",
      "^LL560",
      "^LH0,0",
      // Borda externa
      "^FO12,12^GB776,536,4^FS",
      // Topo esquerdo: Logo AJL + Filial
      `^FO38,20${LOGO_AJL_ZPL_100X70.command}^FS`,
      `^FO20,78^A0N,16,16^FB194,1,0,C^FD${truncar(filialSetor, 22)}^FS`,
      "^FO218,12^GB3,92,3^FS",
      // Topo meio+direito: Faixa preta Pedido + Destino (sem Prioridade)
      "^FO221,12^GB567,92,92^FS",
      "^FO238,22^FR^A0N,16,16^FDPEDIDO DE VENDA^FS",
      `^FO238,44^FR^A0N,50,50^FD${ped}^FS`,
      "^FO572,28^FR^GB200,58,3^FS",
      `^FO576,46^FR^A0N,22,22^FB192,1,0,C^FD${destino}^FS`,
      // Linha topo
      "^FO12,104^GB776,3,3^FS",
      // Divisória vertical coluna direita
      "^FO598,104^GB3,396,3^FS",
      // Cliente
      "^FO26,116^A0N,16,16^FDCLIENTE / DESTINATARIO^FS",
      `^FO26,136^A0N,30,30^FB560,1,0,L^FD${cliente}^FS`,
      `^FO26,170^A0N,18,18^FB560,1,0,L^FD${truncar(subCliente, 52)}^FS`,
      "^FO26,196^GB560,2,2^FS",
      // Produto + Cortes
      "^FO26,208^A0N,16,16^FDPRODUTO FINALIZADO^FS",
      `^FO26,228^A0N,26,26^FB560,2,3,L^FD${produto}^FS`,
      "^FO26,294^GB560,46,2^FS",
      `^FO36,308^A0N,19,19^FB540,1,0,L^FDMedidas: ${truncar(cortes, 44)}^FS`,
      // 3 Cards
      "^FO26,356^GB180,68,3^FS",
      "^FO36,364^A0N,15,15^FDQUANTIDADE^FS",
      `^FO36,386^A0N,22,22^FB162,1,0,L^FD${truncar(qtd, 14)}^FS`,
      "^FO216,356^GB180,68,3^FS",
      "^FO226,364^A0N,15,15^FDPESO EST.^FS",
      `^FO226,386^A0N,22,22^FB162,1,0,L^FD${peso}^FS`,
      "^FO406,356^GB180,68,3^FS",
      "^FO416,364^A0N,15,15^FDCHAPA / COR^FS",
      `^FO416,386^A0N,22,22^FB162,1,0,L^FD${truncar(chapa, 13)}^FS`,
      // Coluna Direita: Volume + QR Code protegido por senha
      "^FO614,118^GB160,104,3^FS",
      "^FO614,118^GB160,28,28^FS",
      "^FO614,124^FR^A0N,16,16^FB160,1,0,C^FDVOLUME^FS",
      `^FO614,154^A0N,34,34^FB160,1,0,C^FD${volStr}^FS`,
      "^FO614,194^GB160,2,2^FS",
      `^FO614,200^A0N,15,15^FB160,1,0,C^FD${itemStr}^FS`,
      `^FO632,248^BQN,2,4^FDQA,${qrUrl}^FS`,
      `^FO608,430^A0N,14,14^FB172,1,0,C^FD${codEtq}^FS`,
      "^FO616,450^GB156,24,2^FS",
      "^FO616,455^A0N,14,14^FB156,1,0,C^FDCUSTOS - SENHA^FS",
      // Rodapé
      "^FO12,500^GB776,3,3^FS",
      `^FO24,514^A0N,17,17^FDMAQ: ${maq}^FS`,
      `^FO310,514^A0N,17,17^FDOP: ${op}^FS`,
      `^FO540,514^A0N,17,17^FD${concl}^FS`,
      "^XZ",
    ].join("\n");
  });

  return blocos.join("\n\n");
}

/**
 * Gera documento HTML completo pronto para impressão térmica direta (100x70mm ou 100x150mm).
 */
export function gerarHtmlImpressaoEtiquetas(
  etiquetas = [],
  { tamanho = TAMANHO_ETIQUETA_PADRAO, qrMap = {}, logoUrl = LOGO_AJL_PUBLIC_PATH } = {}
) {
  const fmt = tamanho === "100x150" ? "100x150" : "100x70";
  const spec = TAMANHOS_ETIQUETA[fmt];
  const logoSrc = escapeHtml(logoUrl || LOGO_AJL_PUBLIC_PATH);

  const paginasHtml = (etiquetas || [])
    .map((etq, idx) => {
      const qrImg = qrMap[etq.codigoEtiqueta] || "";
      const ped = escapeHtml(`#${etq.numeroPedido}`);
      const destino = escapeHtml(etq.destinoBadge || "EXPEDIÇÃO");
      const filialSetor = escapeHtml(`${etq.filial || "MATRIZ AJL"} · ${etq.setor || "PRODUÇÃO"}`).toUpperCase();
      const cli = escapeHtml(etq.clienteNome || "CLIENTE NÃO INFORMADO");
      const subCli = escapeHtml(
        [
          etq.vendedorNome ? `Vendedor: ${etq.vendedorNome}` : "",
          etq.ofNome ? `OF: ${etq.ofNome}` : "",
          etq.dataConclusaoTexto
            ? `Finalizado: ${etq.dataConclusaoTexto}`
            : etq.dataConclusaoCurta
              ? `Finalizado: ${etq.dataConclusaoCurta}`
              : "",
        ]
          .filter(Boolean)
          .join(" · ")
      );
      const prod = escapeHtml(etq.produtoNome || "Produto Finalizado");
      const cortes = escapeHtml(etq.medidasCortes || "Conforme especificação do pedido");
      const qtd = escapeHtml(etq.quantidadeTexto || "1 un");
      const peso = escapeHtml(etq.pesoTexto || "—");
      const chapa = escapeHtml(etq.chapaCorTexto || "Padrão");
      const maq = escapeHtml(etq.maquinaTexto || "PCP");
      const op = escapeHtml(etq.operadorTexto || "Equipe PCP");
      const concl = escapeHtml(etq.dataConclusaoTexto || "");
      const vol = `${etq.volumeAtual || 1} / ${etq.volumeTotal || 1}`;
      const itemTxt = `ITEM ${etq.itemNumero || 1} DE ${etq.totalItens || 1}`;
      const codEtq = escapeHtml(etq.codigoEtiqueta || "");
      const pageBreakClass = idx < etiquetas.length - 1 ? "page-break" : "";

      if (fmt === "100x150") {
        return `
          <div class="sheet sheet-150 ${pageBreakClass}">
            <div class="label label-150">
              <div class="hdr-150">
                <div class="hdr-brand-150">
                  <img class="logo-150" src="${logoSrc}" alt="AJL Ferro e Aço" />
                  <div class="sub-150">PRODUTO FINALIZADO · ${filialSetor}</div>
                </div>
                <div class="ent-150">
                  <div class="lbl">FINALIZADO EM</div>
                  <div class="ent-val-150">${escapeHtml(etq.dataConclusaoCurta || "—")}</div>
                  ${etq.horaConclusaoTexto ? `<div class="ent-hora-150">às ${escapeHtml(etq.horaConclusaoTexto)}</div>` : ""}
                </div>
              </div>
              <div class="hero-150">
                <div>
                  <div class="hero-lbl">PEDIDO DE VENDA</div>
                  <div class="hero-num">${ped}</div>
                </div>
                <div class="hero-badge">
                  <div class="hero-badge-main">${destino}</div>
                  <div class="hero-badge-sub">${itemTxt}</div>
                </div>
              </div>
              <div class="content-150">
                <div class="box-line">
                  <div class="lbl">CLIENTE / DESTINATÁRIO</div>
                  <div class="cli-150">${cli}</div>
                  <div class="sub-cli-150">${subCli}</div>
                </div>
                <div>
                  <div class="lbl">ESPECIFICAÇÃO DO PRODUTO</div>
                  <div class="prod-150">${prod}</div>
                  <div class="cortes-150">Cortes / Medidas: ${cortes}</div>
                </div>
                <div class="grid3">
                  <div class="card"><div class="lbl">QUANTIDADE</div><div class="card-val-150">${qtd}</div></div>
                  <div class="card"><div class="lbl">PESO EST.</div><div class="card-val-150">${peso}</div></div>
                  <div class="card"><div class="lbl">CHAPA / COR</div><div class="card-val-150">${chapa}</div></div>
                </div>
                <div class="conf-150">
                  <span>CONFERÊNCIA:</span>
                  <span>[ &nbsp; ] PEÇAS OK &nbsp; [ &nbsp; ] CARREGADO &nbsp; VISTO: _______</span>
                </div>
                <div class="bottom-150">
                  <div class="vol-big">
                    <div class="vol-big-top">IDENTIFICAÇÃO DE VOLUME</div>
                    <div class="vol-big-num">VOL ${vol}</div>
                    <div class="vol-big-sub">${itemTxt} DO PEDIDO</div>
                  </div>
                  <div class="qr-box">
                    ${qrImg ? `<img class="qr-150" src="${qrImg}" alt="QR Custos" />` : ""}
                    <div class="qr-txt">${codEtq}</div>
                    <div class="qr-lock">CUSTOS · ACESSO COM SENHA</div>
                  </div>
                </div>
              </div>
              <div class="ftr-150">
                <span>MÁQ.: ${maq}</span>
                <span>OP.: ${op}</span>
                <span>${concl}</span>
              </div>
            </div>
          </div>`;
      }

      return `
        <div class="sheet sheet-70 ${pageBreakClass}">
          <div class="label label-70">
            <div class="top-70">
              <div class="brand-70">
                <img class="logo-70" src="${logoSrc}" alt="AJL Ferro e Aço" />
                <div class="filial-70">${filialSetor}</div>
              </div>
              <div class="ped-70">
                <div class="ped-lbl-70">PEDIDO DE VENDA</div>
                <div class="ped-num-70">${ped}</div>
              </div>
              <div class="dest-70">
                <div class="dest-badge-70">${destino}</div>
              </div>
            </div>
            <div class="body-70">
              <div class="info-70">
                <div class="cli-row-70">
                  <div class="lbl-70">CLIENTE / DESTINATÁRIO</div>
                  <div class="cli-70">${cli}</div>
                  <div class="vend-70">${subCli}</div>
                </div>
                <div class="prod-box-70">
                  <div class="lbl-70">PRODUTO FINALIZADO</div>
                  <div class="prod-70">${prod}</div>
                  <div class="cortes-70">Medidas / Cortes: ${cortes}</div>
                </div>
                <div class="metrics-70">
                  <div class="m-card-70"><div class="lbl-70">QUANTIDADE</div><div class="m-val-70">${qtd}</div></div>
                  <div class="m-card-70"><div class="lbl-70">PESO EST.</div><div class="m-val-70">${peso}</div></div>
                  <div class="m-card-70"><div class="lbl-70">CHAPA / COR</div><div class="m-val-70">${chapa}</div></div>
                </div>
              </div>
              <div class="right-70">
                <div class="vol-70">
                  <div class="vol-top-70">VOLUME</div>
                  <div class="vol-num-70">${vol}</div>
                  <div class="item-70">${itemTxt}</div>
                </div>
                <div class="qr-wrap-70">
                  ${qrImg ? `<img class="qr-70" src="${qrImg}" alt="QR Custos" />` : ""}
                  <div class="qr-code-70">${codEtq}</div>
                  <div class="qr-lock-70">CUSTOS · SENHA</div>
                </div>
              </div>
            </div>
            <div class="ftr-70">
              <span>MÁQ.: ${maq}</span>
              <span>OP.: ${op}</span>
              <span>${concl}</span>
            </div>
          </div>
        </div>`;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8" />
<title>Etiquetas AJL (${spec.label})</title>
<style>
  @page { size: ${spec.widthMm}mm ${spec.heightMm}mm; margin: 0; }
  * { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  html, body { background: #fff; font-family: 'Segoe UI', Arial, Helvetica, sans-serif; color: #000; }
  .page-break { page-break-after: always; break-after: page; }
  .sheet-70 { width: 100mm; height: 70mm; padding: 1.8mm; }
  .label-70 { width: 100%; height: 100%; border: 0.7mm solid #000; border-radius: 1.8mm; display: flex; flex-direction: column; overflow: hidden; }
  .top-70 { display: flex; align-items: stretch; border-bottom: 0.6mm solid #000; min-height: 11.5mm; }
  .brand-70 { width: 27mm; padding: 1mm 1.6mm; border-right: 0.6mm solid #000; display: flex; flex-direction: column; align-items: center; justify-content: center; background: #fff; }
  .logo-70 { max-width: 23.5mm; max-height: 6.8mm; object-fit: contain; filter: grayscale(100%) contrast(185%) brightness(0.92); }
  .filial-70 { font-size: 5.5pt; font-weight: 900; margin-top: 0.5mm; text-align: center; }
  .ped-70 { flex: 1; background: #000; color: #fff; padding: 1mm 2.2mm; display: flex; flex-direction: column; justify-content: center; }
  .ped-lbl-70 { font-size: 5.5pt; font-weight: 700; letter-spacing: 0.3mm; }
  .ped-num-70 { font-size: 19pt; font-weight: 900; line-height: 1; }
  .dest-70 { background: #000; color: #fff; padding: 1mm 2mm; display: flex; align-items: center; justify-content: center; border-left: 0.3mm solid #444; }
  .dest-badge-70 { border: 0.5mm solid #fff; border-radius: 1mm; padding: 1mm 1.8mm; font-size: 7pt; font-weight: 900; white-space: nowrap; }
  .body-70 { flex: 1; display: flex; padding: 1.5mm 2mm; gap: 1.8mm; min-height: 0; }
  .info-70 { flex: 1; display: flex; flex-direction: column; justify-content: space-between; min-width: 0; }
  .lbl-70 { font-size: 5.2pt; font-weight: 800; letter-spacing: 0.2mm; text-transform: uppercase; }
  .cli-row-70 { border-bottom: 0.4mm solid #000; padding-bottom: 1mm; }
  .cli-70 { font-size: 11.5pt; font-weight: 900; line-height: 1.1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .vend-70 { font-size: 6.2pt; font-weight: 700; margin-top: 0.5mm; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .prod-box-70 { display: flex; flex-direction: column; gap: 0.8mm; }
  .prod-70 { font-size: 9pt; font-weight: 900; line-height: 1.15; }
  .cortes-70 { font-size: 6.8pt; font-weight: 800; padding: 0.9mm 1.4mm; border: 0.35mm dashed #000; border-radius: 1mm; }
  .metrics-70 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 1.2mm; }
  .m-card-70 { border: 0.45mm solid #000; border-radius: 1mm; padding: 0.8mm 1.2mm; }
  .m-val-70 { font-size: 7.8pt; font-weight: 900; margin-top: 0.3mm; }
  .right-70 { width: 22mm; border-left: 0.4mm solid #000; padding-left: 1.8mm; display: flex; flex-direction: column; align-items: center; justify-content: space-between; }
  .vol-70 { width: 100%; border: 0.5mm solid #000; border-radius: 1mm; text-align: center; overflow: hidden; }
  .vol-top-70 { background: #000; color: #fff; font-size: 5.8pt; font-weight: 900; padding: 0.5mm; }
  .vol-num-70 { font-size: 12pt; font-weight: 900; padding: 0.5mm; line-height: 1.05; }
  .item-70 { border-top: 0.35mm solid #000; font-size: 5.5pt; font-weight: 800; padding: 0.4mm; }
  .qr-wrap-70 { display: flex; flex-direction: column; align-items: center; }
  .qr-70 { width: 17.5mm; height: 17.5mm; border: 0.3mm solid #000; padding: 0.3mm; }
  .qr-code-70 { font-family: Consolas, monospace; font-size: 4.8pt; font-weight: 800; margin-top: 0.5mm; }
  .qr-lock-70 { font-size: 4.8pt; font-weight: 900; border: 0.3mm solid #000; border-radius: 0.6mm; padding: 0.2mm 1mm; margin-top: 0.3mm; }
  .ftr-70 { border-top: 0.5mm solid #000; padding: 1mm 2mm; display: flex; justify-content: space-between; font-size: 6pt; font-weight: 800; }

  .sheet-150 { width: 100mm; height: 150mm; padding: 2mm; }
  .label-150 { width: 100%; height: 100%; border: 0.75mm solid #000; border-radius: 2mm; display: flex; flex-direction: column; overflow: hidden; }
  .hdr-150 { padding: 1.8mm 2.8mm; border-bottom: 0.55mm solid #000; display: flex; justify-content: space-between; align-items: center; flex-shrink: 0; }
  .hdr-brand-150 { display: flex; flex-direction: column; gap: 0.6mm; }
  .logo-150 { max-width: 38mm; max-height: 9.2mm; object-fit: contain; filter: grayscale(100%) contrast(185%) brightness(0.92); }
  .sub-150 { font-size: 6pt; font-weight: 900; }
  .ent-150 { text-align: right; flex-shrink: 0; }
  .ent-val-150 { font-size: 10pt; font-weight: 900; line-height: 1.05; }
  .ent-hora-150 { font-size: 6.8pt; font-weight: 800; margin-top: 0.3mm; }
  .hero-150 { background: #000; color: #fff; padding: 2mm 2.8mm; display: flex; justify-content: space-between; align-items: center; flex-shrink: 0; }
  .hero-lbl { font-size: 6pt; font-weight: 700; letter-spacing: 0.3mm; }
  .hero-num { font-size: 25pt; font-weight: 900; line-height: 1; }
  .hero-badge { border: 0.5mm solid #fff; border-radius: 1.2mm; padding: 1.2mm 2.2mm; text-align: center; }
  .hero-badge-main { font-size: 8.8pt; font-weight: 900; }
  .hero-badge-sub { font-size: 6pt; font-weight: 700; margin-top: 0.3mm; }
  .content-150 { flex: 1; min-height: 0; padding: 2.2mm 2.8mm; display: flex; flex-direction: column; gap: 2mm; overflow: hidden; }
  .lbl { font-size: 5.8pt; font-weight: 800; text-transform: uppercase; letter-spacing: 0.25mm; }
  .box-line { border-bottom: 0.4mm solid #000; padding-bottom: 1.4mm; }
  .cli-150 { font-size: 13pt; font-weight: 900; line-height: 1.1; margin-top: 0.3mm; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .sub-cli-150 { font-size: 7pt; font-weight: 700; margin-top: 0.6mm; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .prod-150 { font-size: 10.5pt; font-weight: 900; line-height: 1.16; margin-top: 0.5mm; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .cortes-150 { margin-top: 1.1mm; padding: 1.2mm 1.8mm; border: 0.4mm dashed #000; border-radius: 1.2mm; font-size: 7.2pt; font-weight: 800; line-height: 1.2; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .grid3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 1.5mm; }
  .card { border: 0.5mm solid #000; border-radius: 1.3mm; padding: 1.2mm 1.6mm; min-width: 0; }
  .card-val-150 { font-size: 9.2pt; font-weight: 900; margin-top: 0.3mm; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .conf-150 { border: 0.4mm solid #000; border-radius: 1.2mm; padding: 1.4mm 1.8mm; display: flex; justify-content: space-between; align-items: center; font-size: 6.2pt; font-weight: 800; white-space: nowrap; }
  .bottom-150 { margin-top: auto; display: flex; align-items: center; justify-content: space-between; gap: 2.5mm; border-top: 0.45mm solid #000; padding-top: 2mm; flex-shrink: 0; }
  .vol-big { flex: 1; border: 0.55mm solid #000; border-radius: 1.4mm; overflow: hidden; text-align: center; }
  .vol-big-top { background: #000; color: #fff; font-size: 6.8pt; font-weight: 900; padding: 0.9mm; }
  .vol-big-num { font-size: 19pt; font-weight: 900; padding: 1.8mm 1mm; line-height: 1; }
  .vol-big-sub { border-top: 0.4mm solid #000; padding: 1mm; font-size: 7pt; font-weight: 900; }
  .qr-box { text-align: center; display: flex; flex-direction: column; align-items: center; flex-shrink: 0; }
  .qr-150 { width: 24mm; height: 24mm; border: 0.4mm solid #000; padding: 0.4mm; }
  .qr-txt { font-family: Consolas, monospace; font-size: 5.8pt; font-weight: 800; margin-top: 0.6mm; }
  .qr-lock { font-size: 5.3pt; font-weight: 900; margin-top: 0.5mm; padding: 0.35mm 1.3mm; border: 0.35mm solid #000; border-radius: 0.8mm; }
  .ftr-150 { border-top: 0.55mm solid #000; padding: 1.5mm 2.8mm; font-size: 6.4pt; font-weight: 800; display: flex; justify-content: space-between; flex-shrink: 0; }
</style>
</head>
<body>
${paginasHtml}
</body>
</html>`;
}

/**
 * Lê o historico_log das OFs do pedido para informar se as etiquetas já foram impressas.
 */
export function obterInfoImpressaoEtiquetas(ofs = []) {
  const lista = Array.isArray(ofs) ? ofs : [ofs].filter(Boolean);
  const eventos = [];

  for (const ofItem of lista) {
    const hist = Array.isArray(ofItem?.historico_log) ? ofItem.historico_log : [];
    for (const ev of hist) {
      if (String(ev?.acao || "").toLowerCase() === "etiquetas_impressas") {
        eventos.push(ev);
      }
    }
  }

  if (eventos.length === 0) {
    return {
      jaImpressa: false,
      totalImpressoes: 0,
      ultimaData: "",
      ultimaDataFormatada: "",
      ultimoUsuario: "",
      ultimaDetalhes: "",
    };
  }

  eventos.sort((a, b) => timestampOrdenacao(b?.data) - timestampOrdenacao(a?.data));
  const ultimo = eventos[0];

  return {
    jaImpressa: true,
    totalImpressoes: eventos.length,
    ultimaData: ultimo?.data || "",
    ultimaDataFormatada: ultimo?.data ? formatarDataHoraBrasilia(ultimo.data, "") : "",
    ultimoUsuario: String(ultimo?.usuario || "").trim(),
    ultimaDetalhes: String(ultimo?.detalhes || "").trim(),
  };
}
