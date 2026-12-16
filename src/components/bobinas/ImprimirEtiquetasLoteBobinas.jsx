import React, { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Printer, Loader2, Tag, X } from "lucide-react";
import { toast } from "sonner";
import {
  TAMANHOS_ETIQUETA,
  cssEtiquetaBobina,
  htmlEtiquetaBobina,
  imprimirEtiquetas,
} from "@/lib/etiquetaBobinaHtml";

/** Imprime, de uma vez, as etiquetas das bobinas recém-cadastradas no tamanho exato do rolo da Elgin */
export default function ImprimirEtiquetasLoteBobinas({ open, onOpenChange, bobinas = [] }) {
  const [tamanho, setTamanho] = useState(() => {
    try {
      return localStorage.getItem("ajl_etiqueta_tamanho") || "100x150";
    } catch {
      return "100x150";
    }
  });
  const [qrMap, setQrMap] = useState({});
  const [gerandoQr, setGerandoQr] = useState(false);

  const assinatura = useMemo(() => (bobinas || []).map((b) => b.id || b.codigo).join(","), [bobinas]);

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
            width: 280,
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
    () =>
      (bobinas || [])
        .map((b) => htmlEtiquetaBobina(b, { qrUrl: qrMap[b.id || b.codigo], tamanho }))
        .join(""),
    [bobinas, qrMap, tamanho]
  );

  const imprimir = () => {
    if (!bobinas.length) return;
    try {
      imprimirEtiquetas(etiquetasHtml, tamanho, `Etiquetas (${bobinas.length}) - Elgin L42PRO`);
      toast.success(`${bobinas.length} etiqueta(s) enviada(s) para a Elgin`);
    } catch (err) {
      console.error("Erro ao imprimir etiquetas:", err);
      toast.error("Não foi possível abrir a impressão. Tente novamente.");
    }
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
            {bobinas.length} bobina(s) · impressão no tamanho exato do rolo (Elgin L42 Pro Full)
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Tamanho do rolo</span>
          {TAMANHOS_ETIQUETA.map((t) => (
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
                __html: `<style>${cssEtiquetaBobina(tamanho)}</style>${etiquetasHtml}`,
              }}
            />
          )}
        </div>

        <p className="text-[11px] text-slate-500 leading-snug">
          Na janela de impressão escolha a Elgin L42 Pro Full, papel do tamanho da etiqueta (ex.: 100 x 150 mm),
          margens “Nenhuma”, cabeçalhos desmarcados e escala 100%. Cada etiqueta sai em uma página.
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