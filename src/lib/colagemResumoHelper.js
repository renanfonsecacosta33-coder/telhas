import { calcularMetrosPedido, calcMetrosDeKg } from "./metrosHelper";
import { detectarEPSTelha } from "./pedidoOdooHelper";
import { isTelhaBandeja } from "./bandejaHelper";
import { contabilizaNaColagem, estaProntaParaColar } from "./regrasEtapasTelhas";

// Nomes de EPS usados no estoque, na ordem em que aparecem no painel
const EPS_LABELS = {
  "EPS - TP 25": "EPS 25",
  "EPS - TP 40": "EPS 40",
  "EPS - TP 40 BANDEJA": "EPS Bandeja 40",
  "EPS - TP 25 BANDEJA": "EPS Bandeja 25",
  "EPS - COLONIAL": "EPS Colonial",
  "EPS - COLONIAL BANDEJA": "EPS Bandeja Colonial",
  "EPS - ONDULADO": "EPS Ondulado",
};
const EPS_ORDEM = Object.keys(EPS_LABELS);

/** Modelo de colagem de um pedido do chão de fábrica (null = não passa pela colagem). */
export function modeloColagem(p) {
  const prod = String(p?.produto || p?.modelo || "").toUpperCase();
  if (prod.includes("BOBININHA") || prod.includes("CUMEEIRA")) return null;
  if (isTelhaBandeja(p) || prod.includes("BANDEJA")) return "bandeja";
  if (prod.includes("MANTA")) return "manta";
  if (prod.includes("TELHA + EPS + TELHA") || /EPS\s*\+\s*TELHA/.test(prod)) return "eps_telha";
  if (prod.includes("EPS") || prod.includes("SANDU") || prod.includes("TERMO")) return "eps";
  return null;
}

/** Modelo de colagem a partir do texto de um item do Odoo (null = não passa pela colagem). */
export function modeloColagemTexto(texto) {
  const t = String(texto || "").toUpperCase();
  if (t.includes("BOBININHA") || t.includes("CUMEEIRA")) return null;
  if (t.includes("BANDEJA")) return "bandeja";
  if (t.includes("MANTA")) return "manta";
  if (/EPS\s*\+\s*TELHA|TELHA\s*\+\s*EPS\s*\+\s*TELHA|DUPLA/.test(t)) return "eps_telha";
  if (t.includes("EPS") || t.includes("SANDU") || t.includes("TERMO") || t.includes("ISOPOR")) return "eps";
  return null;
}

function chaveEps(tipo) {
  const base = String(tipo || "").split(" (")[0].trim().toUpperCase();
  return EPS_LABELS[base] ? base : "";
}

/** Metros lineares de um item de pedido Odoo (MT direto, KG convertido). */
export function metrosDoItem(it) {
  const q = Number(it?.quantidade) || 0;
  if (q <= 0) return 0;
  const u = String(it?.unidade || "").toUpperCase();
  if (u === "KG") {
    const esp = (String(it?.produto || "").match(/\((\d[,.]\d+)\)/) || [])[1];
    return calcMetrosDeKg(q, esp ? Number(String(esp).replace(",", ".")) : 0.43);
  }
  if (u === "MT" || u === "M" || u === "") return q;
  return 0;
}

/**
 * Resumo do que ainda falta colar.
 * Considera todos os pedidos distribuídos no PCP (PedidoOdoo) e as ordens já
 * abertas no chão de fábrica (Pedido), sem contar o mesmo pedido duas vezes.
 */
export const MODELO_COLAGEM_LABELS = {
  eps: "Telha + EPS",
  manta: "EPS + Manta",
  eps_telha: "EPS + Telha",
  bandeja: "Bandeja",
};

export function resumirColagem({ pedidos = [], pedidosOdoo = [] } = {}) {
  const porModelo = { eps: 0, manta: 0, eps_telha: 0, bandeja: 0 };
  const eps = {};
  const itens = [];
  const pedidosUnicos = new Set();
  const assinaturas = new Set();
  let total = 0;
  let prontos = 0;
  let qtd = 0;

  // PDF do pedido (o mesmo da Central PCP), indexado por pedido Odoo e por OF
  const pdfPorPedidoOdoo = new Map();
  const pdfPorOfOdoo = new Map();
  (pedidosOdoo || []).forEach((o) => {
    if (!o) return;
    const url = o.pdf_pedido_url || o.pdf_url || "";
    if (!url) return;
    pdfPorPedidoOdoo.set(o.id, url);
    if (o.of_odoo_id) pdfPorOfOdoo.set(`of:${o.of_odoo_id}`, url);
  });
  const pdfDoPedido = (p) =>
    pdfPorPedidoOdoo.get(p?.pedido_odoo_id) || pdfPorOfOdoo.get(`of:${p?.of_odoo_id}`) || "";

  // A Central PCP manda: OF concluída ou item já concluído no PCP não entra em "falta colar"
  const ofPorId = new Map();
  const ofPorOfOdoo = new Map();
  (pedidosOdoo || []).forEach((o) => {
    if (!o) return;
    ofPorId.set(o.id, o);
    if (o.of_odoo_id) ofPorOfOdoo.set(`of:${o.of_odoo_id}`, o);
  });
  const ofDoPedido = (p) => ofPorId.get(p?.pedido_odoo_id) || ofPorOfOdoo.get(`of:${p?.of_odoo_id}`) || null;

  const itemConcluidoNoPcp = (p, of) => {
    if (!of) return false;
    if (of.status_pcp === "concluido") return true;
    let itensOf = [];
    try {
      itensOf = JSON.parse(of.itens_json || "[]");
    } catch {
      itensOf = [];
    }
    if (!Array.isArray(itensOf) || itensOf.length === 0) return false;
    let indices = null;
    try {
      indices = JSON.parse(p.itens_indices || "null");
    } catch {
      indices = null;
    }
    if (!Array.isArray(indices) || indices.length === 0) {
      indices = Number.isInteger(p.item_idx) ? [p.item_idx] : [];
    }
    if (indices.length === 0) return false;
    return indices.every((idx) => {
      const it = itensOf[idx];
      return !!it && (it.concluido === true || String(it.status || "").toLowerCase() === "concluido");
    });
  };

  const somar = (modelo, metros, tipoEps, pronto, item) => {
    if (!modelo || metros <= 0) return;
    // Mesmo pedido + produto + metragem = mesma necessidade física: o Odoo às vezes
    // abre mais de uma OF para o mesmo item e não pode ser somado duas vezes.
    const numeroPedido = String(item.numero_pedido || "").trim();
    const assinatura = [
      (numeroPedido || item.id || "").toUpperCase(),
      String(item.produto || "").trim().toUpperCase(),
      metros.toFixed(2),
      modelo,
    ].join("|");
    if (assinaturas.has(assinatura)) return;
    assinaturas.add(assinatura);
    pedidosUnicos.add(numeroPedido || item.id || assinatura);
    porModelo[modelo] += metros;
    total += metros;
    qtd += 1;
    if (pronto) prontos += metros;
    const chave = tipoEps || "OUTROS";
    eps[chave] = eps[chave] || { metros: 0 };
    eps[chave].metros += metros;
    itens.push({
      ...item,
      modeloKey: modelo,
      modelo: MODELO_COLAGEM_LABELS[modelo] || modelo,
      metros,
      tipoEps: chave,
      pronto,
    });
  };

  // 1. Chão de fábrica: verdade física da produção
  const ofsComPedido = new Set();
  (pedidos || []).forEach((p) => {
    if (!p) return;
    if (p.pedido_odoo_id) ofsComPedido.add(p.pedido_odoo_id);
    if (p.of_odoo_id) ofsComPedido.add(`of:${p.of_odoo_id}`);
    if (p.status === "finalizado" || p.status === "cancelado") return;
    // OP já encerrada na Central PCP (OF concluída ou item concluído) não está mais "falta colar"
    if (itemConcluidoNoPcp(p, ofDoPedido(p))) return;
    // Na tríade da Telha Bandeja, ignora telha_superior e bandeja_inferior para não contar 3x
    if (!contabilizaNaColagem(p)) return;
    const modelo = modeloColagem(p);
    if (!modelo) return;
    const tipoEps = chaveEps(detectarEPSTelha(`${p.produto || ""} ${p.modelo || ""}`, p.maquina));
    const pronto = estaProntaParaColar(p);
    const maquina = p.maquina_origem || p.maquina || "";
    somar(modelo, calcularMetrosPedido(p), tipoEps, pronto, {
      id: `chao:${p.id}`,
      numero_pedido: p.numero_pedido || p.numero_oc || "",
      cliente: p.cliente || "",
      produto: p.produto || p.modelo || "",
      status: p.status || "",
      unidade: p.unidade || "",
      maquina,
      local: pronto
        ? `Aguardando colagem${maquina ? ` · ${maquina}` : ""}`
        : `Fila de perfilagem${maquina ? ` · ${maquina}` : ""}`,
      data_prevista: p.data_prevista || p.data || "",
      pdf_url: pdfDoPedido(p),
    });
  });

  // 2. Pedidos distribuídos que ainda não chegaram ao chão de fábrica
  (pedidosOdoo || []).forEach((p) => {
    if (!p || !["distribuido", "em_producao"].includes(p.status_pcp)) return;
    if (ofsComPedido.has(p.id)) return;
    if (p.of_odoo_id && ofsComPedido.has(`of:${p.of_odoo_id}`)) return;
    let itensOf = [];
    try {
      itensOf = JSON.parse(p.itens_json || "[]");
    } catch {
      itensOf = [];
    }
    (Array.isArray(itensOf) ? itensOf : []).forEach((it, idx) => {
      if (!it || it.concluido || it.status === "cancelado") return;
      const texto = `${it.produto || ""} ${it.descricao || ""} ${it.observacao || ""}`;
      const modelo = modeloColagemTexto(texto);
      if (!modelo) return;
      const maquina = it.maquina || "";
      somar(modelo, metrosDoItem(it), chaveEps(detectarEPSTelha(texto, it.maquina)), false, {
        id: `odoo:${p.id}#${idx}`,
        numero_pedido: p.numero_pedido || p.numero_oc || "",
        cliente: p.cliente_nome || "",
        produto: it.produto || "",
        status: p.status_pcp || "",
        unidade: p.unidade || "",
        maquina,
        local: `Fila de perfilagem${maquina ? ` · ${maquina}` : ""}`,
        data_prevista: p.data_entrega || "",
        pdf_url: p.pdf_pedido_url || p.pdf_url || "",
      });
    });
  });

  const porEps = Object.entries(eps)
    .map(([chave, v]) => ({
      chave,
      label: EPS_LABELS[chave] || "EPS a definir",
      metros: v.metros,
      pecas: Math.ceil(v.metros / 2),
    }))
    .sort((a, b) => {
      const ia = EPS_ORDEM.indexOf(a.chave);
      const ib = EPS_ORDEM.indexOf(b.chave);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });

  return { total, prontos, qtd: pedidosUnicos.size, ops: qtd, porModelo, porEps, itens };
}