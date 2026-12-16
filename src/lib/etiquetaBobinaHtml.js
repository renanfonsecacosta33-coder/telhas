/**
 * Etiqueta de bobina em MILÍMETROS — a mesma saída na tela e na impressora.
 * Calibrada para a Elgin L42 Pro Full (térmica, rolos 100x50 / 100x75 / 100x150 mm).
 * Nada de px: o navegador imprime exatamente o tamanho físico do rolo.
 */

const num = (v, dec = 0) =>
  Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: dec, maximumFractionDigits: dec });

const dataBR = (iso) => {
  if (!iso) return "—";
  const [ano, mes, dia] = String(iso).slice(0, 10).split("-");
  return dia ? `${dia}/${mes}/${ano}` : "—";
};

export const TAMANHOS_ETIQUETA = [
  { id: "100x150", label: "100 x 150 mm" },
  { id: "100x75", label: "100 x 75 mm" },
  { id: "100x50", label: "100 x 50 mm" },
];

export const dadosEtiquetaBobina = (b) => {
  const isCD = b?.setor === "corte_dobra";
  return {
    codigo: b?.codigo || "BOBINA",
    subCod: b?.sub_cod || "—",
    qualidade: b?.qualidade || "—",
    largura: b?.largura_mm ? `${b.largura_mm} mm` : "—",
    chapa: b?.chapa ? `${b.chapa} mm` : "—",
    cor: (isCD ? b?.espessura_utilizada || b?.chapa : b?.cor) || "—",
    fornecedor: (b?.fornecedor || "").trim() || "NÃO INFORMADO",
    nf: b?.nf || "—",
    pesoBruto: `${num(b?.peso_inicial ?? b?.peso_kg, 1)} kg`,
    pesoLiquido: `${num(b?.peso_kg, 1)} kg`,
    entrada: dataBR(b?.data_recebimento),
    setor: isCD ? "CORTE E DOBRA" : "TELHAS METÁLICAS",
  };
};

/** CSS completo da etiqueta, em milímetros, para o tamanho escolhido */
export function cssEtiquetaBobina(tamanho = "100x150") {
  const [w, h] = String(tamanho).split("x").map(Number);
  const grande = h >= 140;
  const medio = h >= 70 && h < 140;
  const f = {
    pad: grande ? 3 : medio ? 2.5 : 2,
    marca: grande ? 3.6 : medio ? 3 : 2.5,
    sub: grande ? 2 : medio ? 1.8 : 1.7,
    rotulo: grande ? 2.1 : medio ? 1.9 : 1.8,
    valor: grande ? 3.6 : medio ? 3.1 : 2.8,
    codigo: grande ? 15 : medio ? 9 : 6.8,
    qr: grande ? 30 : medio ? 20 : 14,
    texto: grande ? 2.2 : medio ? 1.9 : 1.7,
  };
  return `
    .etqb {
      width:${w}mm; height:${h}mm; box-sizing:border-box; padding:${f.pad}mm;
      display:flex; flex-direction:column; overflow:hidden; background:#fff; color:#000;
      font-family:Arial, Helvetica, sans-serif; border:0.4mm solid #000;
      page-break-after:always; break-after:page; page-break-inside:avoid; break-inside:avoid;
    }
    .etqb:last-child { page-break-after:auto; break-after:auto; }
    .etqb * { box-sizing:border-box; }
    .etqb-topo { display:flex; align-items:center; justify-content:space-between; gap:2mm;
      border-bottom:0.6mm solid #000; padding-bottom:1mm; }
    .etqb-topo-esq { display:flex; align-items:center; gap:1.6mm; min-width:0; }
    .etqb-logo { width:${grande ? 7 : 5.5}mm; height:${grande ? 7 : 5.5}mm; border:0.4mm solid #000;
      display:flex; align-items:center; justify-content:center; font-weight:900;
      font-size:${grande ? 4 : 3.2}mm; line-height:1; flex-shrink:0; }
    .etqb-marca { font-size:${f.marca}mm; font-weight:900; letter-spacing:0.1mm; line-height:1.05; }
    .etqb-sub { font-size:${f.sub}mm; font-weight:800; letter-spacing:0.2mm; }
    .etqb-entrada { text-align:right; font-size:${f.sub}mm; font-weight:800; line-height:1.25; flex-shrink:0; }
    .etqb-entrada b { display:block; font-size:${f.rotulo + 0.6}mm; }
    .etqb-codigo { display:flex; align-items:flex-end; justify-content:space-between; gap:2mm;
      padding:1mm 0 1.2mm; border-bottom:0.4mm solid #000; }
    .etqb-codigo .rot { font-size:${f.rotulo}mm; font-weight:800; letter-spacing:0.2mm; text-transform:uppercase; }
    .etqb-codigo .cod { font-size:${f.codigo}mm; font-weight:900; line-height:0.9; letter-spacing:-0.2mm; }
    .etqb-codigo .dir { text-align:right; }
    .etqb-codigo .dir .val { font-size:${f.valor}mm; font-weight:900; line-height:1.1; }
    .etqb-badge { display:inline-block; border:0.3mm solid #000; padding:0.3mm 1mm; margin-top:0.6mm;
      font-size:${f.rotulo + 0.2}mm; font-weight:900; letter-spacing:0.2mm; }
    .etqb-grade { display:grid; grid-template-columns:1fr 1fr; grid-auto-rows:1fr; flex:1;
      border-bottom:0.4mm solid #000; }
    .etqb-campo { display:flex; flex-direction:column; justify-content:center;
      padding:1mm 0.6mm 1.2mm; min-width:0; }
    .etqb-campo:nth-child(odd) { border-right:0.4mm solid #000; padding-right:1.6mm; }
    .etqb-campo:nth-child(even) { padding-left:1.6mm; }
    .etqb-campo:nth-child(n+3) { border-top:0.4mm solid #000; }
    .etqb-campo .rot { display:block; font-size:${f.rotulo}mm; font-weight:800; text-transform:uppercase;
      letter-spacing:0.15mm; color:#111; }
    .etqb-campo .val { display:block; font-size:${f.valor}mm; font-weight:900; line-height:1.15;
      white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .etqb-rodape { margin-top:auto; display:flex; align-items:center; gap:2.5mm; padding-top:1.4mm; }
    .etqb-qr { width:${f.qr}mm; height:${f.qr}mm; flex-shrink:0; }
    .etqb-qr img { width:100%; height:100%; display:block; }
    .etqb-rastreio { flex:1; min-width:0; }
    .etqb-rastreio .titulo { font-size:${f.rotulo + 0.4}mm; font-weight:900; letter-spacing:0.2mm; }
    .etqb-rastreio .txt { font-size:${f.texto}mm; font-weight:600; line-height:1.25; }
    .etqb-rastreio .setor { margin-top:0.8mm; font-size:${f.texto}mm; font-weight:900; letter-spacing:0.2mm; }
    .etqb-peso { display:flex; justify-content:space-between; align-items:center; gap:2mm;
      margin-top:1.2mm; background:#000; color:#fff; padding:0.8mm 2mm; border-radius:0.6mm; }
    .etqb-peso span { font-size:${f.rotulo + 0.2}mm; font-weight:800; letter-spacing:0.2mm; }
    .etqb-peso b { font-size:${f.valor}mm; font-weight:900; }
  `;
}

/** HTML de uma etiqueta (mesmo desenho na prévia e na impressão) */
export function htmlEtiquetaBobina(bobina, { qrUrl = "", tamanho = "100x150" } = {}) {
  const d = dadosEtiquetaBobina(bobina);
  const h = Number(String(tamanho).split("x")[1]);
  const grande = h >= 140;

  if (h < 70) {
    // 100x50 — ultra compacto
    return `
      <div class="etqb">
        <div class="etqb-topo">
          <div class="etqb-codigo" style="border:0;padding:0;flex:1;align-items:center;">
            <div>
              <div class="rot">Código</div>
              <div class="cod">${d.codigo}</div>
            </div>
            <div class="dir"><div class="val">${d.cor}</div></div>
          </div>
        </div>
        <div class="etqb-grade" style="margin-top:0.6mm;">
          <div class="etqb-campo"><span class="rot">Largura</span><span class="val">${d.largura}</span></div>
          <div class="etqb-campo"><span class="rot">Chapa</span><span class="val">${d.chapa}</span></div>
          <div class="etqb-campo"><span class="rot">NF</span><span class="val">${d.nf}</span></div>
          <div class="etqb-campo"><span class="rot">Qualidade</span><span class="val">${d.qualidade}</span></div>
        </div>
        <div class="etqb-rodape" style="padding-top:1mm;">
          ${qrUrl ? `<div class="etqb-qr"><img src="${qrUrl}" alt="QR ${d.codigo}" /></div>` : ""}
          <div class="etqb-rastreio">
            <div class="titulo">AJL FERRO &amp; AÇO</div>
            <div class="txt">${d.setor}</div>
          </div>
        </div>
        <div class="etqb-peso"><span>PESO ATUAL</span><b>${d.pesoLiquido}</b></div>
      </div>`;
  }

  return `
    <div class="etqb">
      <div class="etqb-topo">
        <div class="etqb-topo-esq">
          <div class="etqb-logo">A</div>
          <div>
            <div class="etqb-marca">AJL FERRO &amp; AÇO</div>
            <div class="etqb-sub">SISTEMA DE RASTREABILIDADE</div>
          </div>
        </div>
        <div class="etqb-entrada">ENTRADA EM<b>${d.entrada}</b></div>
      </div>

      <div class="etqb-codigo">
        <div>
          <div class="rot">Código da bobina</div>
          <div class="cod">${d.codigo}</div>
        </div>
        <div class="dir">
          <div class="rot">Sub. cod.</div>
          <div class="val">${d.subCod}</div>
          <div class="etqb-badge">${d.qualidade}</div>
        </div>
      </div>

      <div class="etqb-grade">
        <div class="etqb-campo"><span class="rot">Dimensões / largura</span><span class="val">${d.largura}</span></div>
        <div class="etqb-campo"><span class="rot">Chapa real (espessura)</span><span class="val">${d.chapa}</span></div>
        <div class="etqb-campo"><span class="rot">Cor da bobina</span><span class="val">${d.cor}</span></div>
        <div class="etqb-campo"><span class="rot">Qualidade / matéria-prima</span><span class="val">${d.qualidade}</span></div>
        <div class="etqb-campo"><span class="rot">Fornecedor / usina</span><span class="val">${d.fornecedor}</span></div>
        <div class="etqb-campo"><span class="rot">NF de origem</span><span class="val">${d.nf}</span></div>
        <div class="etqb-campo"><span class="rot">Peso bruto (inicial)</span><span class="val">${d.pesoBruto}</span></div>
        <div class="etqb-campo"><span class="rot">Peso líquido (estoque)</span><span class="val">${d.pesoLiquido}</span></div>
      </div>

      <div class="etqb-rodape">
        ${qrUrl ? `<div class="etqb-qr"><img src="${qrUrl}" alt="QR ${d.codigo}" /></div>` : ""}
        <div class="etqb-rastreio">
          <div class="titulo">RASTREABILIDADE DIGITAL</div>
          <div class="txt">${grande ? "Aponte a câmera do celular ou o leitor 2D para consultar histórico, OPs vinculadas e consumo desta bobina." : "Aponte a câmera para consultar histórico e consumo."}</div>
          <div class="setor">SETOR: ${d.setor}</div>
        </div>
      </div>
    </div>`;
}

/** Documento pronto para impressão: uma etiqueta por página, no tamanho exato do rolo */
export function docEtiquetasHtml(etiquetasHtml, tamanho = "100x150", titulo = "Etiquetas Bobinas") {
  const [w, h] = String(tamanho).split("x");
  return `<!DOCTYPE html>
    <html lang="pt-BR"><head><meta charset="utf-8" /><title>${titulo}</title>
    <style>
      @page { size: ${w}mm ${h}mm; margin: 0 !important; }
      * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
      html, body { margin:0 !important; padding:0 !important; background:#fff !important; }
      ${cssEtiquetaBobina(tamanho)}
      @media print { .etqb { height:${(Number(h) - 0.6).toFixed(1)}mm !important; } }
    </style></head>
    <body>${etiquetasHtml}</body></html>`;
}

/** Manda o documento para a impressora via iframe oculto (sem bloqueio de pop-up) */
export function imprimirEtiquetas(etiquetasHtml, tamanho = "100x150", titulo = "Etiquetas Bobinas") {
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  iframe.setAttribute("aria-hidden", "true");
  document.body.appendChild(iframe);

  const remover = () => {
    try {
      document.body.removeChild(iframe);
    } catch {
      /* já removido */
    }
  };

  const win = iframe.contentWindow;
  const doc = win.document;
  doc.open();
  doc.write(docEtiquetasHtml(etiquetasHtml, tamanho, titulo));
  doc.close();

  const disparar = () => {
    win.focus();
    win.print();
    win.onafterprint = remover;
    setTimeout(remover, 60000);
  };

  const imagens = Array.from(doc.images || []).map(
    (img) =>
      new Promise((res) => {
        if (img.complete) return res();
        img.onload = res;
        img.onerror = res;
      })
  );
  Promise.all(imagens).then(() => setTimeout(disparar, 250));
}