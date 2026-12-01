import React from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Camera, CheckCircle2, Loader2 } from "lucide-react";

export default function FotoFinalizacaoColagem({ fotoUrl, uploading, inputRef, onUpload, onRemover }) {
  return (
    <div className="space-y-2 border-t pt-4">
      <div className="flex items-center justify-between">
        <Label className="text-sm font-bold flex items-center gap-1.5"><Camera className="w-4 h-4" /> Foto do Material Finalizado</Label>
        <span className="text-xs font-bold text-muted-foreground uppercase">Opcional</span>
      </div>
      <input ref={inputRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={onUpload} disabled={uploading} />
      {fotoUrl ? (
        <div className="relative rounded-xl overflow-hidden border-2 border-border">
          <img src={fotoUrl} alt="Material finalizado" className="w-full h-44 object-cover" />
          <div className="absolute bottom-2 left-2 bg-card text-card-foreground text-xs font-bold px-2 py-1 rounded flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" /> {uploading ? "Enviando foto..." : "Foto anexada"}
          </div>
          <Button type="button" variant="destructive" size="icon" disabled={uploading} onClick={onRemover} className="absolute top-2 right-2 h-7 w-7 rounded-full" aria-label="Remover foto">×</Button>
        </div>
      ) : (
        <Button type="button" variant="outline" disabled={uploading} onClick={() => inputRef.current?.click()} className="w-full gap-2 font-bold">
          {uploading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Camera className="w-4 h-4" />}
          {uploading ? "Enviando foto..." : "Abrir Câmera do Tablet"}
        </Button>
      )}
    </div>
  );
}