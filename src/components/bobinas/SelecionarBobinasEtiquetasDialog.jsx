import React, { useEffect, useMemo, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Printer, Search, Tag, CheckCheck, X } from "lucide-react";

/** Escolhe quais bobinas terão a etiqueta impressa, para imprimir todas de uma vez */
export default function SelecionarBobinasEtiquetasDialog({ open, onOpenChange, bobinas = [], onConfirm }) {
  const [busca, setBusca] = useState("");
  const [selecionadas, setSelecionadas] = useState([]);

  useEffect(() => {
    if (open) {
      setBusca("");
      setSelecionadas([]);
    }
  }, [open]);

  const lista = useMemo(() => {
    const base = [...bobinas].sort((a, b) =>
      (b.codigo || "").localeCompare(a.codigo || "", undefined, { numeric: true })
    );
    const q = busca.trim().toLowerCase();
    if (!q) return base;
    return base.filter((b) =>
      [b.codigo, b.cor, b.chapa, b.qualidade, b.fornecedor, b.nf, b.unidade]
        .some((v) => String(v || "").toLowerCase().includes(q))
    );
  }, [bobinas, busca]);

  const alternar = (id) =>
    setSelecionadas((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const todasMarcadas = lista.length > 0 && lista.every((b) => selecionadas.includes(b.id));

  const marcarTodas = () =>
    setSelecionadas(todasMarcadas ? [] : Array.from(new Set([...selecionadas, ...lista.map((b) => b.id)])));

  const confirmar = () => {
    const escolhidas = bobinas.filter((b) => selecionadas.includes(b.id));
    if (!escolhidas.length) return;
    onConfirm(escolhidas);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <span className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-600">
              <Tag className="w-4 h-4" />
            </span>
            Selecionar bobinas para imprimir
          </DialogTitle>
          <DialogDescription>
            Marque as bobinas desejadas e imprima todas as etiquetas de uma só vez.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              placeholder="Buscar por código, cor, chapa, NF..."
              className="pl-9"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
            />
          </div>
          <Button variant="outline" onClick={marcarTodas} disabled={!lista.length} className="gap-2 shrink-0">
            <CheckCheck className="w-4 h-4" />
            {todasMarcadas ? "Desmarcar todas" : `Selecionar todas (${lista.length})`}
          </Button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto border border-border rounded-xl divide-y divide-border">
          {lista.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">Nenhuma bobina encontrada.</p>
          ) : (
            lista.map((b) => {
              const marcada = selecionadas.includes(b.id);
              return (
                <label
                  key={b.id}
                  className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer transition-colors ${
                    marcada ? "bg-emerald-50 dark:bg-emerald-950/30" : "hover:bg-muted/50"
                  }`}
                >
                  <Checkbox checked={marcada} onCheckedChange={() => alternar(b.id)} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold leading-tight truncate">
                      {b.codigo || "—"}
                      <span className="ml-2 font-semibold text-muted-foreground">{b.cor || "—"}</span>
                    </p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      Chapa {b.chapa || "—"} mm · {Number(b.peso_kg || 0).toLocaleString("pt-BR")} kg
                      {b.qualidade ? ` · ${b.qualidade}` : ""}
                      {b.unidade ? ` · ${b.unidade}` : ""}
                    </p>
                  </div>
                </label>
              );
            })
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-border">
          <p className="text-sm font-semibold">
            {selecionadas.length} bobina(s) selecionada(s)
          </p>
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => onOpenChange(false)} className="gap-1.5">
              <X className="w-4 h-4" /> Cancelar
            </Button>
            <Button
              onClick={confirmar}
              disabled={!selecionadas.length}
              className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
            >
              <Printer className="w-4 h-4" /> Gerar etiquetas ({selecionadas.length})
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}