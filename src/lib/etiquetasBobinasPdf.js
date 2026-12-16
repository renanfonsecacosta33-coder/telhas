import { jsPDF } from "jspdf";
import QRCode from "qrcode";
import { dadosEtiquetaBobina } from "@/lib/etiquetaBobinaHtml";

const TAMANHOS = { "100x150": [100, 150], "100x75": [100, 75], "100x50": [100, 50] };
const CHAVE_TAMANHO = "ajl_etiqueta_tamanho_pdf";

export function lerTamanhoEtiquetaPdf() {
  const salvo = localStorage.getItem(CHAVE_TAMANHO);
  return TAMANHOS[salvo] ? salvo : "100x150";
}

export function salvarTamanhoEtiquetaPdf(tamanho) {
  if (TAMANHOS[tamanho]) localStorage.setItem(CHAVE_TAMANHO, tamanho);
}

function texto(pdf, valor, x, y, largura, pontos, negrito = false, maxLinhas = 1) {
  pdf.setFont("helvetica", negrito ? "bold" : "normal");
  pdf.setFontSize(pontos);
  const linhas = pdf.splitTextToSize(String(valor ?? "").replace(/[\r\n]+/g, " "), largura);
  const visiveis = linhas.slice(0, maxLinhas);
  if (linhas.length > maxLinhas) {
    let ultima = visiveis[maxLinhas - 1];
    while (ultima.length && pdf.getTextWidth(`${ultima}...`) > largura) ultima = ultima.slice(0, -1);
    visiveis[maxLinhas - 1] = `${ultima.trimEnd()}...`;
  }
  pdf.text(visiveis, x, y, { lineHeightFactor: 1.1 });
}

// Identificadores precisam sair completos, sem quebras nem reticências.
function textoIdentificador(pdf, valor, x, y, largura, pontos) {
  const conteudo = String(valor ?? "").replace(/[\r\n]+/g, " ");
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(pontos);
  const larguraTexto = pdf.getTextWidth(conteudo);
  if (larguraTexto > largura) pdf.setFontSize(pontos * largura / larguraTexto);
  pdf.text(conteudo, x, y);
}

function desenharQr(pdf, conteudo, x, y, lado) {
  const qr = QRCode.create(conteudo, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  const modulo = lado / (n + 8);
  pdf.setFillColor(0);
  for (let linha = 0; linha < n; linha += 1) {
    for (let coluna = 0; coluna < n; coluna += 1) {
      if (!qr.modules.get(linha, coluna)) continue;
      const inicio = coluna;
      while (coluna + 1 < n && qr.modules.get(linha, coluna + 1)) coluna += 1;
      pdf.rect(x + (inicio + 4) * modulo, y + (linha + 4) * modulo, (coluna - inicio + 1) * modulo, modulo, "F");
    }
  }
}

function desenharCompleta(pdf, d, altura, rastreio) {
  const grande = altura === 150;
  const linhaTopo = grande ? 16 : 13;
  const linhaCodigo = grande ? 41 : 28;
  const topoGrade = linhaCodigo + 2;
  const topoRodape = altura - 5 - (grande ? 30 : 16);
  const alturaLinha = (topoRodape - 2 - topoGrade) / 4;
  pdf.rect(5, 5, grande ? 7 : 5, grande ? 7 : 5);
  texto(pdf, "A", grande ? 6.4 : 6, grande ? 10.5 : 9, 5, grande ? 14 : 10, true);
  texto(pdf, "AJL FERRO & AÇO", grande ? 14 : 12, grande ? 8.8 : 8, 57, grande ? 11 : 9, true);
  texto(pdf, "SISTEMA DE RASTREABILIDADE", grande ? 14 : 12, grande ? 12 : 10.5, 57, grande ? 6.2 : 5.3, true);
  texto(pdf, "ENTRADA EM", 77, 7.5, 17, grande ? 5.8 : 5, true);
  texto(pdf, d.entrada, 77, 11, 17, grande ? 7 : 6.5, true);
  pdf.line(5, linhaTopo, 95, linhaTopo);
  texto(pdf, "CÓDIGO DA BOBINA", 5, linhaTopo + 3, 65, grande ? 6.5 : 5.5, true);
  texto(pdf, d.codigo, 5, linhaCodigo - 2, 67, grande ? 40 : 25, true);
  texto(pdf, "SUB. COD.", 76, linhaTopo + 3, 18, 5.8, true);
  textoIdentificador(pdf, d.subCod, 76, linhaTopo + 7, 18, grande ? 10 : 8);
  texto(pdf, d.qualidade, 76, linhaCodigo - 1, 18, grande ? 10 : 7, true);
  pdf.line(5, linhaCodigo, 95, linhaCodigo);
  const campos = [["DIMENSÕES / LARGURA", d.largura], ["CHAPA REAL (ESPESSURA)", d.chapa], ["COR DA BOBINA", d.cor], ["QUALIDADE / MATÉRIA-PRIMA", d.qualidade], ["FORNECEDOR / USINA", d.fornecedor], ["NF DE ORIGEM", d.nf], ["PESO BRUTO (INICIAL)", d.pesoBruto], ["PESO LÍQUIDO (ESTOQUE)", d.pesoLiquido]];
  campos.forEach(([rotulo, valor], i) => {
    const x = i % 2 ? 52 : 5;
    const y = topoGrade + Math.floor(i / 2) * alturaLinha;
    if (i % 2 === 0 && i > 0) pdf.line(5, y, 95, y);
    texto(pdf, rotulo, x, y + (grande ? 4 : 1.8), 42, grande ? 6.5 : 4.8, true);
    texto(pdf, valor, x, y + (grande ? 9 : 4.4), 42, grande ? 11 : 7.2, true, grande ? 2 : 1);
  });
  pdf.line(49, topoGrade, 49, topoRodape - 2);
  pdf.line(5, topoRodape - 2, 95, topoRodape - 2);
  const ladoQr = grande ? 29 : 15;
  desenharQr(pdf, rastreio, 5, topoRodape, ladoQr);
  const xTexto = grande ? 37 : 23;
  texto(pdf, "RASTREABILIDADE DIGITAL", xTexto, topoRodape + 4, 95 - xTexto, grande ? 8 : 6.5, true);
  texto(pdf, grande ? "Aponte a câmera do celular ou o leitor 2D para consultar histórico, OPs vinculadas e consumo desta bobina." : "Aponte a câmera para consultar histórico e consumo.", xTexto, topoRodape + (grande ? 9 : 7), 95 - xTexto, grande ? 7.5 : 6, false, grande ? 4 : 2);
  texto(pdf, `SETOR: ${d.setor}`, xTexto, altura - (grande ? 9 : 5), 95 - xTexto, grande ? 7.5 : 6, true);
}

function desenharCompacta(pdf, d, rastreio) {
  texto(pdf, "CÓDIGO", 5, 7.5, 63, 5.8, true);
  texto(pdf, d.codigo, 5, 15, 65, 23, true);
  texto(pdf, d.cor, 73, 12, 21, 9, true);
  pdf.line(5, 17, 95, 17);
  const campos = [["LARGURA", d.largura], ["CHAPA", d.chapa], ["NF", d.nf], ["QUALIDADE", d.qualidade]];
  campos.forEach(([rotulo, valor], i) => {
    const x = i % 2 ? 52 : 5;
    const y = 18 + Math.floor(i / 2) * 6;
    texto(pdf, rotulo, x, y + 1.8, 42, 5.2, true);
    texto(pdf, valor, x, y + 5, 42, 8, true);
  });
  pdf.line(49, 18, 49, 30);
  pdf.line(5, 24, 95, 24);
  pdf.line(5, 31, 95, 31);
  desenharQr(pdf, rastreio, 5, 31.5, 13);
  texto(pdf, "AJL FERRO & AÇO", 21, 36, 72, 8, true);
  texto(pdf, d.setor, 21, 40, 72, 6, true);
  pdf.line(5, 44.5, 95, 44.5);
  texto(pdf, `PESO ATUAL: ${d.pesoLiquido}`, 21, 47, 72, 7.5, true);
}

/** Desenho vetorial em coordenadas físicas. Não captura nem redimensiona HTML. */
export function gerarPdfEtiquetasBobinas(bobinas, tamanho = "100x150", baseUrl = window.location.origin) {
  if (!bobinas.length) throw new Error("Nenhuma bobina selecionada.");
  const dimensoes = TAMANHOS[tamanho];
  if (!dimensoes) throw new Error("Tamanho de etiqueta inválido.");
  const [largura, altura] = dimensoes;
  const orientacao = largura > altura ? "landscape" : "portrait";
  const pdf = new jsPDF({ orientation: orientacao, unit: "mm", format: dimensoes, compress: true, precision: 4 });
  pdf.setProperties({ title: `Etiquetas Bobinas ${tamanho} mm`, creator: "AJL" });
  pdf.viewerPreferences({ PrintScaling: "None", PickTrayByPDFSize: true, NumCopies: 1 });
  bobinas.forEach((bobina, i) => {
    if (i) pdf.addPage(dimensoes, orientacao);
    pdf.setDrawColor(0);
    pdf.setTextColor(0);
    pdf.setLineWidth(0.25);
    pdf.rect(3, 3, largura - 6, altura - 6);
    const rastreio = `${baseUrl.replace(/\/$/, "")}/bobina-qr/${encodeURIComponent(bobina.id || bobina.codigo || "")}`;
    const dados = dadosEtiquetaBobina(bobina);
    if (altura === 50) desenharCompacta(pdf, dados, rastreio);
    else desenharCompleta(pdf, dados, altura, rastreio);
  });
  return pdf;
}