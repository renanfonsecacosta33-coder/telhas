import React, { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Send, RefreshCw, Trash2, CheckCircle2 } from "lucide-react";
import { useToast } from "@/components/ui/use-toast";
import FinalizarLotePcpDialog from "@/components/pcp/FinalizarLotePcpDialog";
import { finalizarPedidos100Pcp } from "@/lib/finalizarPedidos100Pcp";
import { obterLoginUsuarioAtual } from "@/lib/auditoriaHistoricoPcpHelper";

export default function BarraAcoesLotePcp({
  quantidade,
  pedidosSelecionados = [],
  podeFinalizar,
  distribuindo,
  onDistribuir,
  onPrioridade,
  sincronizandoOdoo,
  onSincronizar,
  excluindo,
  onExcluir,
  onDesmarcar,
  usuario,
}) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [finalizarLote, setFinalizarLote] = useState({ aberto: false, lista: [] });
  const [finalizando, setFinalizando] = useState(false);

  if (!quantidade) return null;

  const solicitarFinalizar = () => {
    const lista = (pedidosSelecionados || []).filter((p) => (podeFinalizar ? podeFinalizar(p) : true));
    if (!lista.length) {
      toast({ title: "Nenhuma das ordens selecionadas pode ser finalizada." });
      return;
    }
    setFinalizarLote({ aberto: true, lista });
  };

  const confirmarFinalizar = async () => {
    if (!finalizarLote.lista.length) return;
    setFinalizando(true);
    try {
      const { label: loginReal } = await obterLoginUsuarioAtual(usuario);
      const total = await finalizarPedidos100Pcp(finalizarLote.lista, { usuario: loginReal });
      toast({
        title: `${total} pedido(s) finalizado(s) em 100%!`,
        description: "Status enviado ao Odoo e OPs das máquinas encerradas.",
      });
      ["pedidos-odoo-pcp", "pedidos", "pedidos-producao-todos", "ordens-cd-todos", "ordens-maquinas-cd"].forEach((k) =>
        queryClient.invalidateQueries({ queryKey: [k] })
      );
      setFinalizarLote({ aberto: false, lista: [] });
      onDesmarcar?.();
    } catch (e) {
      toast({ title: "Erro ao finalizar em lote", description: e.message, variant: "destructive" });
    } finally {
      setFinalizando(false);
    }
  };

  return (
    <>
      <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-40 bg-slate-900/95 dark:bg-slate-900/95 backdrop-blur-md text-white px-4 py-2.5 rounded-2xl shadow-2xl border border-slate-700 flex items-center gap-2.5 animate-in fade-in slide-in-from-bottom-5 duration-200 max-w-4xl w-[94%] sm:w-auto flex-wrap sm:flex-nowrap justify-between">
        <div className="flex items-center gap-2 pr-3 border-r border-slate-700">
          <span className="w-2 h-2 rounded-full bg-orange-500 animate-ping" />
          <span className="text-xs font-bold text-slate-200 whitespace-nowrap">
            {quantidade} {quantidade === 1 ? "selecionada" : "selecionadas"}
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <Button
            size="sm"
            disabled={distribuindo}
            onClick={onDistribuir}
            className="bg-orange-500 hover:bg-orange-600 text-white text-xs h-7 px-2.5 font-bold gap-1"
            title="Distribuir ordens pendentes selecionadas para produção"
          >
            <Send className="w-3 h-3" />
            <span>Distribuir</span>
          </Button>

          <Button
            size="sm"
            disabled={finalizando}
            onClick={solicitarFinalizar}
            className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs h-7 px-2.5 font-bold gap-1"
            title="Finalizar todas as selecionadas em 100% e enviar ao Odoo"
          >
            <CheckCircle2 className="w-3 h-3" />
            <span>Finalizar 100%</span>
          </Button>

          <Button
            size="sm"
            variant="outline"
            onClick={() => onPrioridade?.("RETIRA_AGORA")}
            className="bg-red-600/30 hover:bg-red-600/50 text-red-200 border-red-500/60 text-xs h-7 px-2.5 font-bold animate-pulse"
            title="Definir CLIENTE RETIRA AGORA para as selecionadas"
          >
            ⚡ Retira Agora
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => onPrioridade?.("ROTA")}
            className="bg-indigo-500/20 hover:bg-indigo-500/30 text-indigo-300 border-indigo-500/40 text-xs h-7 px-2.5 font-bold"
            title="Definir ROTA para as selecionadas"
          >
            🚚 Rota
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => onPrioridade?.("PRIORIDADE")}
            className="bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 border-amber-500/40 text-xs h-7 px-2.5 font-bold"
            title="Definir PRIORIDADE para as selecionadas"
          >
            ⭐ Prioridade
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => onPrioridade?.(null)}
            className="bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700 text-xs h-7 px-2 font-bold"
            title="Remover prioridade (Fila Normal)"
          >
            Normal
          </Button>

          <Button
            size="sm"
            variant="outline"
            disabled={sincronizandoOdoo}
            onClick={onSincronizar}
            className="bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border-emerald-500/40 text-xs h-7 px-2 font-bold gap-1"
            title="Sincronizar status das selecionadas com o Odoo"
          >
            <RefreshCw className={`w-3 h-3 ${sincronizandoOdoo ? "animate-spin" : ""}`} />
            <span>Odoo</span>
          </Button>

          <Button
            size="sm"
            variant="destructive"
            disabled={excluindo}
            onClick={onExcluir}
            className="bg-red-600 hover:bg-red-700 text-white text-xs h-7 px-2 font-bold"
            title="Excluir selecionadas"
          >
            <Trash2 className="w-3 h-3" />
          </Button>

          <Button
            size="sm"
            variant="ghost"
            onClick={onDesmarcar}
            className="text-slate-400 hover:text-white text-xs h-7 px-2"
          >
            Desmarcar
          </Button>
        </div>
      </div>

      <FinalizarLotePcpDialog
        open={finalizarLote.aberto}
        onOpenChange={(v) => { if (!v) setFinalizarLote({ aberto: false, lista: [] }); }}
        pedidos={finalizarLote.lista}
        processando={finalizando}
        onConfirmar={confirmarFinalizar}
      />
    </>
  );
}