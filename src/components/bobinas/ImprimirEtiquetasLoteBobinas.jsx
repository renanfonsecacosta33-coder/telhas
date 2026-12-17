import React, { useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Printer, Download, Tag, X } from "lucide-react";
import { toast } from "sonner";
import { TAMANHOS_ETIQUETA } from "@/lib/etiquetaBobinaHtml";
import { lerTamanhoEtiquetaPdf, salvarTamanhoEtiquetaPdf } from "@/lib/etiquetasBobinasPdf";
import useEtiquetasBobinasPdf from "@/components/bobinas/useEtiquetasBobinasPdf";
import EtiquetaBobinaPdfPreview from "@/components/bobinas/EtiquetaBobinaPdfPreview";

/** Imprime, de uma vez, as etiquetas das bobinas recém-cadastradas no tamanho exato do rolo da Elgin */
export default function ImprimirEtiquetasLoteBobinas({ open, onOpenChange, bobinas = [] }) {
  const [tamanho, setTamanho] = useState(lerTamanhoEtiquetaPdf);
  const { pdfUrl, pdfErro, baixarPdf, imprimirPdf } = useEtiquetasBobinasPdf(bobinas, tamanho, open);

  const mudarTamanho = (novo) => {
    setTamanho(novo);
    salvarTamanhoEtiquetaPdf(novo);
  };

  const imprimir = () => {
    if (!imprimirPdf()) {
      toast.error("As etiquetas ainda estão sendo geradas. Aguarde um instante e tente novamente.");
      return;
    }
    toast.info("Janela de impressão aberta. Imprima em tamanho real (100%), uma página por folha.");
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
            {bobinas.length} bobina(s) · PDF no formato do rolo, sem imprimir a página do navegador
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
        </div>

        {bobinas.length ? (
          <EtiquetaBobinaPdfPreview url={pdfUrl} erro={pdfErro} tamanho={tamanho} />
        ) : <p className="py-10 text-center text-sm text-muted-foreground">Nenhuma bobina para imprimir.</p>}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
          <Button variant="outline" onClick={() => onOpenChange(false)} className="gap-1.5">
            <X className="w-4 h-4" /> Fechar
          </Button>
          <Button variant="outline" onClick={baixarPdf} disabled={!pdfUrl} className="gap-1.5">
            <Download className="w-4 h-4" /> Baixar PDF
          </Button>
          <Button
            onClick={imprimir}
            disabled={!pdfUrl}
            className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
          >
            <Printer className="w-4 h-4" /> Imprimir agora
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}