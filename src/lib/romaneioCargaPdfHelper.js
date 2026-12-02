import { base44 } from "@/api/base44Client";
import { toast } from "sonner";
import {
  buscarMapaPedidosPdf,
  chavePedidoPdf,
  deduplicarItensRomaneio,
  ehAssinaturaPdf,
  ehUrlPdfValida,
  numeroOdooRota,
  resolverPdfItem,
} from "@/lib/pedidoPdfHelper";

/**
 * Helper de Impressão e Geração de PDF Oficial do Romaneio AJL
 *
 * REGRAS:
 * - PÁGINA 1: Foto original da folha de rota.
 * - PÁGINAS SEGUINTES: PDFs oficiais dos pedidos na ordem do manifesto,
 *   lidos da fonte unificada (item.pdf_url -> PedidoPdf -> PedidoOdoo estrito)
 *   e SEMPRE deduplicados por número canônico e pdf_url.
 * - NUNCA exibe toast.success silencioso se houver pedidos sem PDF ou falhas de leitura.
 */

async function carregarPdfLibDinamico() {
  if (typeof window !== "undefined" && window.PDFLib) {
    return window.PDFLib;
  }
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js";
    script.async = true;
    script.onload = () => {
      if (window.PDFLib) {
        resolve(window.PDFLib);
      } else {
        reject(new Error("pdf-lib carregado mas objeto window.PDFLib não encontrado"));
      }
    };
    script.onerror = () =>
      reject(new Error("Não foi possível carregar a biblioteca de PDF no navegador."));
    document.head.appendChild(script);
  });
}

function base64ToUint8Array(base64Str) {
  const base64Data = base64Str.includes(",") ? base64Str.split(",")[1] : base64Str;
  const binaryString = atob(base64Data);
  const len = binaryString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }
  return bytes;
}

async function fetchBinaryData(url) {
  if (!url) return null;
  if (url.startsWith("data:")) {
    return base64ToUint8Array(url);
  }
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`Falha ao baixar arquivo: HTTP ${resp.status}`);
  }
  const buffer = await resp.arrayBuffer();
  return new Uint8Array(buffer);
}

async function embedImageSafely(pdfDoc, imageBytes) {
  const isPng =
    imageBytes.length >= 4 &&
    imageBytes[0] === 0x89 &&
    imageBytes[1] === 0x50 &&
    imageBytes[2] === 0x4e &&
    imageBytes[3] === 0x47;

  if (isPng) {
    try {
      return await pdfDoc.embedPng(imageBytes);
    } catch {
      return await pdfDoc.embedJpg(imageBytes);
    }
  }
  try {
    return await pdfDoc.embedJpg(imageBytes);
  } catch {
    return await pdfDoc.embedPng(imageBytes);
  }
}

export function montarMapaPedidoOdooEstrito(itens = [], infoPedidosMap = {}) {
  const mapa = {};
  for (const it of Array.isArray(itens) ? itens : []) {
    const canonico = numeroOdooRota(it);
    const numPedTrim = String(it?.numero_pedido || "").trim();
    const info =
      (canonico && infoPedidosMap?.[canonico]) ||
      (numPedTrim && infoPedidosMap?.[numPedTrim]) ||
      null;
    if (!info?.matchExatoNumero || !ehUrlPdfValida(info?.pedidoOdoo?.pdf_pedido_url)) continue;
    const chaveItem = chavePedidoPdf(canonico);
    const chaveOdoo = chavePedidoPdf(info.pedidoOdoo.numero_pedido);
    if (canonico && chaveItem && chaveOdoo === chaveItem && !mapa[canonico]) {
      mapa[canonico] = info.pedidoOdoo;
    }
  }
  return mapa;
}

/**
 * Emite feedback explícito ao usuário.
 * Nunca mostra toast.success quando sem_pdf ou falhas não forem vazios.
 */
export function notificarResultadoRomaneio({
  acao = "gerar",
  sem_pdf = [],
  falhas = [],
  duplicados_ignorados = [],
  toastId,
}) {
  const listaSemPdf = Array.isArray(sem_pdf) ? sem_pdf.filter(Boolean) : [];
  const listaFalhas = Array.isArray(falhas) ? falhas.filter(Boolean) : [];
  const listaDup = Array.isArray(duplicados_ignorados) ? duplicados_ignorados.filter(Boolean) : [];

  if (listaSemPdf.length === 0 && listaFalhas.length === 0) {
    const sufixoDup = listaDup.length > 0 ? ` (${listaDup.length} duplicado(s) removido(s))` : "";
    const msgSucesso =
      acao === "baixar"
        ? `Download do Romaneio PDF iniciado!${sufixoDup}`
        : `Romaneio PDF gerado com sucesso!${sufixoDup}`;
    toast.success(msgSucesso, { id: toastId, duration: 5000 });
    return { completo: true, mensagem: msgSucesso };
  }

  const detalhes = [];
  if (listaSemPdf.length > 0) {
    detalhes.push(`Sem PDF (${listaSemPdf.length}): ${listaSemPdf.map((p) => `#${p}`).join(", ")}`);
  }
  if (listaFalhas.length > 0) {
    const textosFalhas = listaFalhas.map((f) =>
      typeof f === "string"
        ? f
        : `${f.documento || "Documento"}${f.motivo ? ` (${f.motivo})` : ""}`
    );
    detalhes.push(`Falhas (${listaFalhas.length}): ${textosFalhas.join(", ")}`);
  }

  const prefixo =
    acao === "baixar"
      ? "Romaneio baixado com pendências"
      : "Romaneio gerado com pendências";
  const mensagem = `${prefixo} — ${detalhes.join(" | ")}`;
  toast.warning(mensagem, { id: toastId, duration: 12000 });
  return { completo: false, mensagem };
}

/**
 * Fallback client-side usando a mesma fonte unificada e deduplicação do backend.
 */
async function gerarRomaneioPdfClientSide(rota, opcoes = {}) {
  const PDFLib = await carregarPdfLibDinamico();
  const { PDFDocument } = PDFLib;

  let itens = [];
  try {
    itens = typeof rota.itens_json === "string" ? JSON.parse(rota.itens_json || "[]") : rota.itens_json || [];
  } catch {
    itens = [];
  }

  const mapaPedidoPdf =
    opcoes.mapaPedidoPdf || (await buscarMapaPedidosPdf(itens).catch(() => ({})));
  const mapaPedidoOdoo =
    opcoes.mapaPedidoOdoo || montarMapaPedidoOdooEstrito(itens, opcoes.infoPedidosMap || {});

  const { incluir, sem_pdf, duplicados_ignorados, conflitos_pdf } = deduplicarItensRomaneio(itens, (item) =>
    resolverPdfItem({ item, mapaPedidoPdf, mapaPedidoOdoo })
  );

  const pdfDoc = await PDFDocument.create();
  const falhas = conflitos_pdf.map((c) => ({
    documento: c.pedido,
    motivo: `PDF duplicado com #${c.conflito_com} (re-puxe este pedido)`,
  }));

  // 1. PÁGINA 1: FOTO ORIGINAL DA ROTA
  const rotaFotoUrl = rota.rota_imagem_url || rota.foto_folha_url || rota.imagem_folha_url;
  if (rotaFotoUrl) {
    try {
      const imgBytes = await fetchBinaryData(rotaFotoUrl);
      if (imgBytes && imgBytes.length > 0) {
        const embeddedImg = await embedImageSafely(pdfDoc, imgBytes);
        if (embeddedImg) {
          const a4Width = 841.89;
          const a4Height = 595.28;
          const page = pdfDoc.addPage([a4Width, a4Height]);

          const scale = Math.min(
            (a4Width - 40) / embeddedImg.width,
            (a4Height - 40) / embeddedImg.height
          );
          const scaledW = embeddedImg.width * scale;
          const scaledH = embeddedImg.height * scale;
          page.drawImage(embeddedImg, {
            x: (a4Width - scaledW) / 2,
            y: (a4Height - scaledH) / 2,
            width: scaledW,
            height: scaledH,
          });
        }
      }
    } catch (e) {
      console.warn("Falha ao incorporar foto da rota no client:", e);
      falhas.push({ documento: "Foto da rota", motivo: "Não foi possível ler a imagem" });
    }
  }

  // 2. PÁGINAS SEGUINTES: PDFs ÚNICOS NA ORDEM DO MANIFESTO
  for (const entrada of incluir) {
    try {
      const pdfBytes = await fetchBinaryData(entrada.pdf_url);
      if (!pdfBytes || !ehAssinaturaPdf(pdfBytes)) {
        throw new Error("Arquivo inválido (sem assinatura %PDF-)");
      }
      const donorDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
      const copiedPages = await pdfDoc.copyPages(donorDoc, donorDoc.getPageIndices());
      copiedPages.forEach((cp) => pdfDoc.addPage(cp));
    } catch (err) {
      console.warn(`Erro ao mesclar PDF do pedido ${entrada.identificador}:`, err);
      falhas.push({
        documento: entrada.identificador,
        motivo: err?.message || "PDF ilegível",
      });
    }
  }

  if (pdfDoc.getPageCount() === 0) {
    throw new Error("Esta rota não possui foto nem PDFs válidos para gerar o romaneio.");
  }

  const pdfBytes = await pdfDoc.save();
  return {
    blob: new Blob([pdfBytes], { type: "application/pdf" }),
    sem_pdf,
    falhas,
    duplicados_ignorados,
    conflitos_pdf,
  };
}

/**
 * Abre o Romaneio PDF diretamente no navegador (Aba de Leitura / Impressão Nativa)
 */
export async function imprimirRomaneioHtml(rota, opcoes = {}) {
  const toastId = toast.loading("Gerando Romaneio PDF (Foto da Rota + PDFs dos Pedidos)...");
  const win = window.open("", "_blank");

  try {
    let resultadoBackend = null;
    try {
      const res = await base44.functions.invoke("gerarRomaneioPdf", { rota_id: rota.id });
      const data = res?.data || res;
      if (data?.success && data?.file_url) {
        resultadoBackend = data;
      }
    } catch (fnErr) {
      console.warn("Base44 function gerarRomaneioPdf falhou, tentando fallback client:", fnErr);
    }

    if (resultadoBackend?.file_url) {
      notificarResultadoRomaneio({
        acao: "gerar",
        sem_pdf: resultadoBackend.sem_pdf || [],
        falhas: resultadoBackend.falhas || [],
        duplicados_ignorados: resultadoBackend.duplicados_ignorados || [],
        toastId,
      });

      if (win) {
        win.location.href = resultadoBackend.file_url;
      } else {
        window.open(resultadoBackend.file_url, "_blank");
      }
      return resultadoBackend;
    }

    const fallback = await gerarRomaneioPdfClientSide(rota, opcoes);
    const blobUrl = URL.createObjectURL(fallback.blob);

    notificarResultadoRomaneio({
      acao: "gerar",
      sem_pdf: fallback.sem_pdf,
      falhas: fallback.falhas,
      duplicados_ignorados: fallback.duplicados_ignorados,
      toastId,
    });

    if (win) {
      win.location.href = blobUrl;
    } else {
      const link = document.createElement("a");
      link.href = blobUrl;
      const nomeLimpo = (rota.titulo || "Romaneio").replace(/[^a-zA-Z0-9_-]/g, "_");
      link.download = `Romaneio_${nomeLimpo}.pdf`;
      link.click();
    }
    return fallback;
  } catch (error) {
    if (win) win.close();
    console.error("Erro ao gerar Romaneio PDF:", error);
    toast.error("Erro ao gerar Romaneio PDF: " + (error?.message || "Tente novamente."), {
      id: toastId,
    });
    return null;
  }
}

/**
 * Dispara o download automático do Romaneio PDF unificado
 */
export async function baixarRomaneioPdf(rota, opcoes = {}) {
  const toastId = toast.loading("Preparando download do Romaneio PDF unificado...");
  try {
    let resultadoBackend = null;
    try {
      const res = await base44.functions.invoke("gerarRomaneioPdf", { rota_id: rota.id });
      const data = res?.data || res;
      if (data?.success && data?.file_url) {
        resultadoBackend = data;
      }
    } catch (fnErr) {
      console.warn("Base44 function gerarRomaneioPdf falhou no download, tentando fallback client:", fnErr);
    }

    const nomeLimpo = (rota.titulo || "Romaneio").replace(/[^a-zA-Z0-9_-]/g, "_");

    if (resultadoBackend?.file_url) {
      const link = document.createElement("a");
      link.href = resultadoBackend.file_url;
      link.target = "_blank";
      link.download = `Romaneio_${nomeLimpo}.pdf`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);

      notificarResultadoRomaneio({
        acao: "baixar",
        sem_pdf: resultadoBackend.sem_pdf || [],
        falhas: resultadoBackend.falhas || [],
        duplicados_ignorados: resultadoBackend.duplicados_ignorados || [],
        toastId,
      });
      return resultadoBackend;
    }

    const fallback = await gerarRomaneioPdfClientSide(rota, opcoes);
    const blobUrl = URL.createObjectURL(fallback.blob);
    const link = document.createElement("a");
    link.href = blobUrl;
    link.download = `Romaneio_${nomeLimpo}.pdf`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
    notificarResultadoRomaneio({
      acao: "baixar",
      sem_pdf: fallback.sem_pdf,
      falhas: fallback.falhas,
      duplicados_ignorados: fallback.duplicados_ignorados,
      toastId,
    });
    return fallback;
  } catch (error) {
    console.error("Erro ao baixar Romaneio PDF:", error);
    toast.error("Erro ao baixar Romaneio PDF: " + (error?.message || "Tente novamente."), {
      id: toastId,
    });
    return null;
  }
}
