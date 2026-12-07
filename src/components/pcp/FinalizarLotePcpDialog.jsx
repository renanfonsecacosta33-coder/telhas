import React from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { CheckCircle2, Loader2, AlertTriangle } from "lucide-react";

export default function FinalizarLotePcpDialog({ open, onOpenChange, pedidos = [], processando = false, onConfirmar }) {
  const total = pedidos.length;

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!processando) onOpenChange(v); }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400">
            <CheckCircle2 className="w-5 h-5" />
            Finalizar {total} pedido(s) em 100%
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-3 text-sm">
          <p className="text-muted-foreground">
            Os pedidos abaixo serão marcados como 100% concluídos, as OPs das máquinas serão encerradas e o status será enviado ao Odoo.
          </p>

          <div className="max-h-52 overflow-y-auto rounded-lg border border-border divide-y divide-border">
            {pedidos.map((p) => (
              <div key={p.id} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                <span className="font-bold whitespace-nowrap">#{p.numero_pedido}</span>
                <span className="truncate text-muted-foreground">{p.cliente_nome || "—"}</span>
              </div>
            ))}
          </div>

          <div className="flex items-start gap-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>Esta ação é definitiva e não pode ser desfeita.</span>
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={processando}>
            Cancelar
          </Button>
          <Button
            onClick={onConfirmar}
            disabled={processando || total === 0}
            className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold gap-2"
          >
            {processando ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
            {processando ? "Finalizando..." : `Finalizar ${total} pedido(s)`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}