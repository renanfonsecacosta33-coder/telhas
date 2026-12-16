import React from "react";
import { Loader2 } from "lucide-react";

export default function EtiquetaBobinaPdfPreview({ url, erro, tamanho }) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="min-h-[280px] flex-1 overflow-hidden rounded-xl border border-border bg-muted">
        {erro ? <p role="alert" className="p-5 text-sm text-destructive">{erro}</p> : url ? (
          <iframe title={`Prévia do PDF das etiquetas ${tamanho} mm`} src={`${url}#toolbar=0&navpanes=0&view=FitH`} className="h-[48vh] min-h-[280px] w-full border-0" />
        ) : (
          <p role="status" className="flex items-center justify-center gap-2 p-10 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Preparando PDF...</p>
        )}
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">
        PDF com uma etiqueta por página de <strong className="text-foreground">{tamanho.replace("x", " × ")} mm</strong>.
        {" "}Ao imprimir, selecione esse mesmo papel nas preferências da Elgin, <strong className="text-foreground">{tamanho === "100x150" ? "retrato" : "paisagem"}, tamanho real (100%) e 1 página por folha</strong>.
        {" "}Não use A4, ajuste à página ou várias páginas por folha. O aplicativo não altera as preferências da impressora.
      </p>
    </div>
  );
}