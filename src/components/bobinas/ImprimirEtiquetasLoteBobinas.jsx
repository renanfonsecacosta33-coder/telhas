import React, { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Printer, Loader2, Tag, X } from "lucide-react";
import { toast } from "sonner";

const TAMANHOS = [
  { id: "100x50", label: "100 x 50 mm" },
  { id: "100x75", label: "100 x 75 mm" },
  { id: "100x150", label: "100 x 150 mm" },
];

const num = (v, dec = 0) =>
  Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: dec, maximumFractionDigits: dec });

const dataBR = (iso) => {
  if (!iso) return "—";
  const [ano, mes, dia] = String(iso).slice(0, 10).split("-");
  return dia ? `${dia}/${mes}/${ano}` : "—";
};

const dados = (b) => {
  const isCD = b?.setor === "corte_dobra";
  return {
    codigo: b?.codigo || "BOBINA",
    largura: b?.largura_mm ? `${b.largura_mm} mm` : "—",
    chapa: b?.chapa ? `${b.chapa} mm` : "—",
    cor: (isCD ? b?.espessura_utilizada || b?.chapa : b?.cor) || "—",
    nf: b?.nf || "—",
    qualidade: b?.qualidade || "—",
    origem: b?.origem || "—",
    fornecedor: b?.fornecedor || "—",
    recebimento: dataBR(b?.data_recebimento),
    peso: `${num(b?.peso_kg, 1)} kg`,
  };
};

/** CSS em milímetros: a etiqueta sai no tamanho exato configurado na Elgin L42 Pro Full */
const cssEtiquetas = (tamanho) => {
  const [w, h] = tamanho.split("x").map(Number);
  const compacto = h <= 50;
  return `
    .etq-bobina { width:${w}mm; height:${h}mm; padding:${compacto ? 2 : 3}mm; box-sizing:border-box;
      display:flex; flex-direction:column; overflow:hidden; background:#fff; color:#000;
      font-family:Arial, Helvetica, sans-serif; border:${compacto ? "0.3mm" : "0.4mm"} solid #000;
      page-break-after:always; break-after:page; }
    .etq-bobina:last-child { page-break-after:auto; break-after:auto; }
    .etq-bobina .topo { display:flex; justify-content:space-between; align-items:flex-end;
      border-bottom:0.5mm solid #000; padding-bottom:1mm; gap:2mm; }
    .etq-bobina .cod { font-size:${compacto ? 7 : 9}mm; font-weight:900; line-height:1; letter-spacing:-0.2mm; }
    .etq-bobina .marca { font-size:${compacto ? 2.6 : 3.2}mm; font-weight:900; text-align:right; line-height:1.1; }
    .etq-bobina .corpo { display:flex; gap:2mm; flex:1; padding-top:1.2mm; min-height:0; }
    .etq-bobina .info { flex:1; display:grid; grid-template-columns:1fr 1fr; gap:0.6mm 2mm; align-content:start; }
    .etq-bobina .info span { display:block; font-size:${compacto ? 1.9 : 2.3}mm; font-weight:700;
      text-transform:uppercase; letter-spacing:0.1mm; color:#333; }
    .etq-bobina .info b { display:block; font-size:${compacto ? 2.9 : 3.4}mm; font-weight:800; line-height:1.15;
      white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .etq-bobina .qr { width:${compacto ? 15 : 22}mm; height:${compacto ? 15 : 22}mm; flex-shrink:0; align-self:center; }
    .etq-bobina .qr img { width:100%; height:100%; display:block; }
    .etq-bobina .peso { margin-top:1mm; background:#000; color:#fff; display:flex; justify-content:space-between;
      align-items:center; padding:0.7mm 2mm; border-radius:0.6mm; }
    .etq-bobina .peso span { font-size:${compacto ? 2.2 : 2.6}mm; font-weight:800; letter-spacing:0.2mm; }
    .etq-bobina .peso b { font-size:${compacto ? 3.5 : 4.2}mm; font-weight:900; }
  `;
};

const htmlEtiqueta = (b, qrUrl, tamanho) => {
  const d = dados(b);
  const compacto = Number(tamanho.split("x")[1]) <= 50;
  const extras = compacto
    ? ""
    : `<div><span>Qualidade</span><b>${d.qualidade}</b></div>
       <div><span>Origem</span><b>${d.origem}</b></div>
       <div><span>Fornecedor</span><b>${d.fornecedor}</b></div>
       <div><span>Recebido</span><b>${d.recebimento}</b></div>`;
  return `
    <div class="etq-bobina">
      <div class="topo">
        <div class="cod">${d.codigo}</div>
        <div class="marca">AJL FERRO &amp; AÇO</div>
      </div>
      <div class="corpo">
        <div class="info">
          <div><span>Largura</span><b>${d.largura}</b></div>
          <div><span>Chapa</span><b>${d.chapa}</b></div>
          <div><span>Cor</span><b>${d.cor}</b></div>
          <div><span>NF</span><b>${d.nf}</b></div>
          ${extras}
        </div>
        ${qrUrl ? `<div class="qr"><img src="${qrUrl}" alt="QR ${d.codigo}" /></div>` : ""}
      </div>
      <div class="peso"><span>PESO ATUAL</span><b>${d.peso}</b></div>
    </div>`;
};

/** Imprime, de uma vez, as etiquetas das bobinas recém-cadastradas no tamanho exato da Elgin L42 Pro Full */
export default function ImprimirEtiquetasLoteBobinas({ open, onOpenChange, bobinas = [] }) {
  const [tamanho, setTamanho] = useState(() => {
    try {
      return localStorage.getItem("ajl_etiqueta_tamanho") || "100x50";
    } catch {
      return "100x50";
    }
  });
  const [qrMap, setQrMap] = useState({});
  const [gerandoQr, setGerandoQr] = useState(false);

  const assinatura = useMemo(
    () => (bobinas || []).map((b) => b.id || b.codigo).join(","),
    [bobinas]
  );

  useEffect(() => {
    if (!open || !assinatura) return;
    let ativo = true;
    setGerandoQr(true);
    const base = window.location.origin;
    Promise.all(
      (bobinas || []).map(async (b) => {
        const chave = b.id || b.codigo;
        try {
          const url = await QRCode.toDataURL(`${base}/bobina-qr/${b.id || b.codigo || ""}`, {
            width: 260,
            margin: 0,
            errorCorrectionLevel: "M",
            color: { dark: "#000000", light: "#ffffff" },
          });
          return [chave, url];
        } catch {
          return [chave, ""];
        }
      })
    ).then((pares) => {
      if (!ativo) return;
      setQrMap(Object.fromEntries(pares));
      setGerandoQr(false);
    });
    return () => {
      ativo = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, assinatura]);

  const mudarTamanho = (novo) => {
    setTamanho(novo);
    try {
      localStorage.setItem("ajl_etiqueta_tamanho", novo);
    } catch {
      /* ignora */
    }
  };

  const etiquetasHtml = useMemo(
    () => (bobinas || []).map((b) => htmlEtiqueta(b, qrMap[b.id || b.codigo], tamanho)).join(""),
    [bobinas, qrMap, tamanho]
  );

  const imprimir = () => {
    if (!bobinas.length) return;
    const [w, h] = tamanho.split("x");
    const doc = `<!DOCTYPE html>
      <html lang="pt-BR"><head><meta charset="utf-8" />
      <title>Etiquetas Bobinas - Elgin L42 Pro Full</title>
      <style>
        @page { size: ${w}mm ${h}mm; margin: 0 !important; }
        * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        html, body { margin:0 !important; padding:0 !important; background:#fff !important; }
        ${cssEtiquetas(tamanho)}
        @media print { .etq-bobina { height:${(Number(h) - 0.8).toFixed(1)}mm !important; } }
      </style></head>
      <body>${etiquetasHtml}</body></html>`;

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
    const d = win.document;
    d.open();
    d.write(doc);
    d.close();

    const imprimirAgora = () => {
      try {
        win.focus();
        win.print();
        toast.success(`${bobinas.length} etiqueta(s) enviada(s) para a Elgin`);
      } catch (err) {
        console.error("Erro ao imprimir etiquetas:", err);
        toast.error("Não foi possível abrir a impressão. Tente novamente.");
      }
      win.onafterprint = remover;
      setTimeout(remover, 60000);
    };

    // Espera as imagens (QR) carregarem antes de mandar para a impressora
    const imagens = Array.from(d.images || []);
    const prontas = imagens.map(
      (img) =>
        new Promise((res) => {
          if (img.complete) return res();
          img.onload = res;
          img.onerror = res;
        })
    );
    Promise.all(prontas).then(() => setTimeout(imprimirAgora, 250));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
              <Tag className="w-4 h-4" />
            </span>
            Etiquetas das bobinas cadastradas
          </DialogTitle>
          <DialogDescription>
            {bobinas.length} bobina(s) · imprimindo no tamanho exato da etiqueta (Elgin L42 Pro Full)
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Tamanho da etiqueta</span>
          {TAMANHOS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => mudarTamanho(t.id)}
              className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition-colors ${
                tamanho === t.id
                  ? "bg-emerald-600 border-emerald-600 text-white"
                  : "bg-white border-slate-200 text-slate-600 hover:border-emerald-300"
              }`}
            >
              {t.label}
            </button>
          ))}
          {gerandoQr && (
            <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-500">
              <Loader2 className="w-3.5 h-3.5 animate-spin" /> gerando QR...
            </span>
          )}
        </div>

        <div className="flex-1 overflow-y-auto bg-slate-100 rounded-xl p-4">
          {bobinas.length === 0 ? (
            <p className="text-sm text-slate-500 text-center py-10">Nenhuma bobina para imprimir.</p>
          ) : (
            <div
              className="flex flex-col items-center gap-3"
              dangerouslySetInnerHTML={{
                __html: `<style>${cssEtiquetas(tamanho)}</style>${etiquetasHtml}`,
              }}
            />
          )}
        </div>

        <p className="text-[11px] text-slate-500 leading-snug">
          Na janela de impressão escolha a Elgin L42 Pro Full, papel no mesmo tamanho da etiqueta, margens
          “Nenhuma” e escala 100%. O sistema já envia cada etiqueta em uma página separada, sem cortar.
        </p>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <Button variant="outline" onClick={() => onOpenChange(false)} className="gap-1.5">
            <X className="w-4 h-4" /> Fechar
          </Button>
          <Button
            onClick={imprimir}
            disabled={!bobinas.length || gerandoQr}
            className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
          >
            <Printer className="w-4 h-4" /> Imprimir {bobinas.length} etiqueta(s)
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}