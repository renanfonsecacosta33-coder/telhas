import { calcularMetrosPedido, calcMetrosDeKg } from "./metrosHelper";
import { metrosDoItem } from "./colagemResumoHelper";
import {
  jaPerfilada,
  ehCumeeiraAguardandoAcabamento,
  contabilizaNaPerfilagem,
  maquinaPerfilagemDaOp,
  maquinaDoModeloTelha,
  normalizarNomeMaquina,
} from "./regrasEtapasTelhas";

const norm = (v) =>
  String(v || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .trim();

const CORES_CONHECIDAS = [
  "NATURAL", "BRANCO", "BRANCA", "BCO", "PRETO", "PRETA", "GRAFITE",
  "CINZA", "VERMELHO", "VERMELHA", "AZUL", "VERDE", "AMARELO", "AMARELA",
  "CERAMICA", "MARROM", "BEGE", "PALHA", "TERRACOTA", "OFF WHITE",
];

const ORIGEM_ORDEM = ["Nacional", "Importada", "Pré Pintada", "Qualquer origem", "A definir"];
const MODELO_ORDEM = ["TP-40", "TP-25", "Ondulada", "Colonial", "Bandeja", "Bobininha", "Cumeeira", "Painel", "Outros"];
const NAO_E_TELHA = /(PERFIL|CHAPA|BLANK|DOBRA|TIRA|RETALHO|CANTONEIRA|TUBO|BARRA)/;

export function normalizarCor(valor) {
  const c = norm(valor).replace(/\s+/g, " ");
  if (!c) return "A definir";
  if (c === "BCO" || c === "BRANCA") return "BRANCO";
  if (c === "PRETA") return "PRETO";
  if (c === "VERMELHA") return "VERMELHO";
  if (c === "AMARELA") return "AMARELO";
  return c;
}

export function normalizarOrigem(valor) {
  const o = norm(valor);
  if (o === "AMBAS") return "Qualquer origem";
  if (!o) return "A definir";
  if (o.includes("IMPORT")) return "Importada";
  if (o.includes("NACIONAL")) return "Nacional";
  return "A definir";
}

const PRE_PINTADA = /PRE\s*-?\s*PINTAD/;

/**
 * Origem de produção do item: aço pré-pintado tem grupo próprio (cor aplicada de fábrica),
 * independente da origem exigida pelo pedido.
 */
export function origemDeProducao(texto, origemExigida) {
  if (PRE_PINTADA.test(norm(texto))) return "Pré Pintada";
  return normalizarOrigem(origemExigida);
}

/** Bobina pré-pintada: tem cor/RVM definida (não é natural/galvalume). */
export function ehBobinaPrePintada(bobina) {
  const cor = norm(bobina?.cor);
  if (!cor) return false;
  return !/^(NATURAL|GALVALUME|GALVANIZAD|CRU|A DEFINIR)/.test(cor);
}

export function modeloDeTelha(texto) {
  const t = norm(texto);
  if (t.includes("CUMEEIRA")) return "Cumeeira";
  if (t.includes("BOBININHA") || t.includes("DESBOBINAD")) return "Bobininha";
  if (t.includes("COLONIAL")) return "Colonial";
  if (t.includes("ONDULAD")) return "Ondulada";
  if (t.includes("BANDEJA")) return "Bandeja";
  if (/TP\s*-?\s*40/.test(t)) return "TP-40";
  if (/TP\s*-?\s*25/.test(t)) return "TP-25";
  if (t.includes("PAINEL")) return "Painel";
  return "Outros";
}

function corDeTexto(texto) {
  const t = norm(texto);
  for (const cor of CORES_CONHECIDAS) {
    if (new RegExp(`\\b${cor}\\b`).test(t)) return normalizarCor(cor);
  }
  return "";
}

/** Metros lineares ainda disponíveis na bobina (restante real ou estimado pelo peso). */
export function metrosDisponiveisBobina(b) {
  if (!b) return 0;
  const restante = Number(b.metragem_restante) || 0;
  if (restante > 0) return restante;
  const kg = Number(b.peso_kg) || 0;
  if (kg <= 0) return 0;
  const chapa = parseFloat(String(b.chapa || "").replace(",", ".")) || 0.43;
  const largura = Number(b.largura_mm) || 1200;
  return calcMetrosDeKg(kg, chapa, largura);
}

function modeloDaMaquinaPerfiladeira(maq) {
  const m = normalizarNomeMaquina(maq);
  if (m === "TP - 40") return "TP-40";
  if (m === "TP - 25") return "TP-25";
  if (m === "ONDULADA") return "Ondulada";
  if (m === "COLONIAL") return "Colonial";
  if (m === "BANDEJA") return "Bandeja";
  if (m === "DESBOBINADOR") return "Bobininha";
  if (m === "CUMEEIRA") return "Cumeeira";
  return "";
}

/**
 * Resumo dos metros de telha que ainda faltam produzir (perfilar), por modelo, máquina,
 * origem e cor, comparando com os metros e bobinas realmente disponíveis no estoque de telhas.
 *
 * Regras industriais:
 * - Pedidos já perfilados (aguardando_colagem, perfilacao_concluida, COLAGEM, colagem_final)
 *   NÃO entram em "Telhas a Produzir" (não consomem mais bobina nem fila de perfiladeira).
 * - Cumeeira integrada já perfilada aguardando na máquina CUMEEIRA sai de "Telhas a Produzir"
 *   e é separada em `acabamentoCumeeira` (e aparece em `porMaquina` com tipo "acabamento").
 * - Na tríade da Telha Bandeja, `telha_superior` entra na perfiladeira real dela e
 *   `bandeja_inferior` na BANDEJA; `colagem_final` nunca entra na perfilagem.
 */
export function resumirTelhasAProduzir({ pedidos = [], pedidosOdoo = [], bobinas = [] } = {}) {
  const modelos = {};
  const maquinas = {};
  const origens = {};
  const cores = {};
  const acabamentoCumeeira = { nome: "CUMEEIRA", metros: 0, qtd: 0, itens: [], tipo: "acabamento" };
  let total = 0;
  let qtd = 0;

  const bucket = (mapa, chave) =>
    mapa[chave] || (mapa[chave] = { metros: 0, estoque: 0, bobinas: 0, itens: [] });

  const bucketModelo = (chave) =>
    modelos[chave] || (modelos[chave] = { metros: 0, qtd: 0, itens: [] });

  const bucketMaquina = (chave) =>
    maquinas[chave] || (maquinas[chave] = { nome: chave, metros: 0, qtd: 0, itens: [], tipo: "perfilagem" });

  const somar = (modelo, maquinaNome, origem, cor, metros, item) => {
    if (!(metros > 0)) return;
    total += metros;
    qtd += 1;
    const bMod = bucketModelo(modelo);
    bMod.metros += metros;
    bMod.qtd += 1;
    const maqFinal = normalizarNomeMaquina(maquinaNome) || maquinaDoModeloTelha(modelo) || "OUTRAS";
    const bMaq = bucketMaquina(maqFinal);
    bMaq.metros += metros;
    bMaq.qtd += 1;
    const bOrigem = bucket(origens, origem);
    const bCor = bucket(cores, cor);
    bOrigem.metros += metros;
    bCor.metros += metros;
    if (item) {
      const itemComMaquina = { ...item, maquina: maqFinal };
      bMod.itens.push(itemComMaquina);
      bMaq.itens.push(itemComMaquina);
      bOrigem.itens.push(itemComMaquina);
      bCor.itens.push(itemComMaquina);
    }
  };

  // PDF do pedido (o mesmo da Central PCP) indexado por OF e por pedido, para abrir no detalhe do card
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

  // 1. Chão de fábrica (verdade física da produção)
  const ofsComPedido = new Set();
  (pedidos || []).forEach((p) => {
    if (!p) return;
    if (p.pedido_odoo_id) ofsComPedido.add(p.pedido_odoo_id);
    if (p.of_odoo_id) ofsComPedido.add(`of:${p.of_odoo_id}`);
    if (p.status === "finalizado" || p.status === "cancelado") return;
    if (!contabilizaNaPerfilagem(p)) return;

    const texto = `${p.produto || ""} ${p.modelo || ""} ${p.item_produto || ""}`;
    const metros = calcularMetrosPedido(p);
    if (metros <= 0) return;

    // Cumeeira já perfilada na máquina de telha e agora aguardando acabamento na máquina CUMEEIRA:
    // não entra em "Telhas a Produzir" (bobina já foi consumida), mas entra na fila de acabamento da CUMEEIRA.
    if (ehCumeeiraAguardandoAcabamento(p)) {
      acabamentoCumeeira.metros += metros;
      acabamentoCumeeira.qtd += 1;
      acabamentoCumeeira.itens.push({
        id: p.id,
        numero_pedido: p.numero_pedido || p.numero_oc || "",
        cliente: p.cliente || "",
        produto: p.produto || p.modelo || "CUMEEIRA",
        modelo: "Cumeeira",
        maquina: "CUMEEIRA",
        metros,
        status: p.status || "",
        unidade: p.unidade || "",
        data_prevista: p.data_prevista || p.data || "",
        pdf_url: pdfDoPedido(p),
      });
      return;
    }

    // Qualquer outra OP já perfilada (aguardando_colagem, perfilacao_concluida, COLAGEM)
    // pertence ao card "Falta Colar", não a "Telhas a Produzir".
    if (jaPerfilada(p)) return;

    const tipoComp = String(p.tipo_componente_bandeja || "").trim().toLowerCase();
    const modeloBase =
      tipoComp === "telha_superior"
        ? modeloDaMaquinaPerfiladeira(p.maquina || p.maquina_origem) || modeloDeTelha(texto)
        : tipoComp === "bandeja_inferior"
          ? "Bandeja"
          : modeloDeTelha(texto);
    const maquinaNome = maquinaPerfilagemDaOp(p, modeloBase);

    const cor = normalizarCor(p.cor_exigida || p.rvm_superior || p.rvm_inferior || "") === "A definir"
      ? (corDeTexto(texto) || "A definir")
      : normalizarCor(p.cor_exigida || p.rvm_superior || p.rvm_inferior);

    somar(modeloBase, maquinaNome, origemDeProducao(texto, p.origem_exigida), cor, metros, {
      id: p.id,
      numero_pedido: p.numero_pedido || p.numero_oc || "",
      cliente: p.cliente || "",
      produto: p.produto || p.modelo || "",
      modelo: modeloBase,
      metros,
      status: p.status || "",
      unidade: p.unidade || "",
      data_prevista: p.data_prevista || p.data || "",
      pdf_url: pdfDoPedido(p),
    });
  });

  // 2. Pedidos distribuídos que ainda não chegaram ao chão de fábrica
  (pedidosOdoo || []).forEach((p) => {
    if (!p || !["distribuido", "em_producao"].includes(p.status_pcp)) return;
    if (ofsComPedido.has(p.id)) return;
    if (p.of_odoo_id && ofsComPedido.has(`of:${p.of_odoo_id}`)) return;

    let itens = [];
    try {
      itens = JSON.parse(p.itens_json || "[]");
    } catch {
      itens = [];
    }

    (Array.isArray(itens) ? itens : []).forEach((it, idx) => {
      if (!it || it.concluido || it.status === "cancelado") return;
      const produto = String(it.produto || "");
      if (NAO_E_TELHA.test(norm(`${produto} ${it.descricao || ""}`))) return;
      const metros = metrosDoItem(it);
      if (metros <= 0) return;

      const modelo = modeloDeTelha(produto);
      const maqItem = normalizarNomeMaquina(it.maquina) || maquinaDoModeloTelha(modelo) || "OUTRAS";
      somar(
        modelo,
        maqItem,
        origemDeProducao(`${produto} ${it.descricao || ""}`, produto),
        corDeTexto(produto) || "A definir",
        metros,
        {
          id: `${p.id}#${idx}`,
          numero_pedido: p.numero_pedido || p.numero_oc || "",
          cliente: p.cliente_nome || "",
          produto,
          modelo,
          metros,
          status: p.status_pcp || "",
          unidade: p.unidade || "",
          data_prevista: p.data_entrega || "",
          pdf_url: p.pdf_pedido_url || p.pdf_url || "",
        }
      );
    });
  });

  // 3. Estoque de bobinas de telhas (metros e quantidade por origem/cor)
  let estoqueMetros = 0;
  let estoqueBobinas = 0;
  (bobinas || []).forEach((b) => {
    if (!b || b.arquivada || b.setor === "corte_dobra") return;
    const metros = metrosDisponiveisBobina(b);
    estoqueMetros += metros;
    estoqueBobinas += 1;
    const origemBobina = ehBobinaPrePintada(b) ? "Pré Pintada" : normalizarOrigem(b.origem);
    bucket(origens, origemBobina).estoque += metros;
    bucket(origens, origemBobina).bobinas += 1;
    bucket(cores, normalizarCor(b.cor)).estoque += metros;
    bucket(cores, normalizarCor(b.cor)).bobinas += 1;
  });

  const porModelo = Object.entries(modelos)
    .map(([label, v]) => ({ label, metros: v.metros, qtd: v.qtd, itens: v.itens }))
    .sort((a, b) => {
      const ia = MODELO_ORDEM.indexOf(a.label);
      const ib = MODELO_ORDEM.indexOf(b.label);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });

  const porMaquina = Object.values(maquinas).sort((a, b) => b.metros - a.metros);
  if (acabamentoCumeeira.metros > 0) {
    const existente = porMaquina.find((m) => m.nome === "CUMEEIRA");
    if (existente) {
      existente.metros += acabamentoCumeeira.metros;
      existente.qtd += acabamentoCumeeira.qtd;
      existente.itens.push(...acabamentoCumeeira.itens);
      existente.tipo = "acabamento";
    } else {
      porMaquina.push(acabamentoCumeeira);
    }
  }

  const porOrigem = ORIGEM_ORDEM
    .map((label) => ({ label, ...(origens[label] || { metros: 0, estoque: 0, bobinas: 0, itens: [] }) }))
    .filter((o) => o.metros > 0 || o.estoque > 0);

  const porCor = Object.entries(cores)
    .map(([label, v]) => ({ label, ...v }))
    .sort((a, b) => b.metros - a.metros);

  return {
    total,
    qtd,
    porModelo,
    porMaquina,
    acabamentoCumeeira,
    porOrigem,
    porCor,
    estoqueMetros,
    estoqueBobinas,
    faltandoMetros: Math.max(0, total - estoqueMetros),
  };
}