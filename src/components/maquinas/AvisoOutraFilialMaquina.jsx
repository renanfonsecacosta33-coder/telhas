import React from "react";
import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { MapPin, ArrowRight } from "lucide-react";

const STATUS_ATIVOS = ["pendente", "em_producao", "pausado", "aguardando_material", "aguardando_colagem"];

/**
 * Garante que nenhuma OP distribuída desapareça do tablet:
 * se existirem OPs ativas desta máquina em OUTRA filial, mostra o aviso
 * com o número do pedido e um atalho para trocar de filial.
 */
export default function AvisoOutraFilialMaquina({ maquina, filialAtiva, filiaisPermitidas = [], onTrocarFilial }) {
  const { data: grupos = [] } = useQuery({
    queryKey: ["ops-outra-filial", maquina, filialAtiva],
    enabled: Boolean(maquina && filialAtiva),
    staleTime: 60000,
    retry: false,
    queryFn: async () => {
      const res = await base44.entities.Pedido.filter(
        {
          $or: [{ maquina }, { maquina_origem: maquina }],
          status: { $in: STATUS_ATIVOS },
          unidade: { $ne: filialAtiva },
        },
        { limit: 300 }
      );
      const rows = Array.isArray(res) ? res : res.items || [];
      const mapa = new Map();
      rows.forEach((p) => {
        const u = p.unidade || "Sem filial";
        if (!mapa.has(u)) mapa.set(u, []);
        mapa.get(u).push(p.numero_pedido || p.id);
      });
      return Array.from(mapa.entries()).map(([unidade, pedidos]) => ({ unidade, pedidos }));
    },
  });

  if (!grupos.length) return null;

  const total = grupos.reduce((s, g) => s + g.pedidos.length, 0);

  return (
    <div className="bg-amber-500/10 border-2 border-amber-500/40 rounded-xl p-3 flex flex-wrap items-center gap-3 text-amber-900 dark:text-amber-200 shadow-sm">
      <MapPin className="w-5 h-5 text-amber-600 shrink-0" />
      <div className="flex-1 min-w-[220px]">
        <p className="font-bold text-sm">
          {total} OP(s) da {maquina} estão em outra filial
        </p>
        <p className="text-xs text-amber-700 dark:text-amber-300">
          {grupos.map((g) => `${g.unidade}: ${g.pedidos.slice(0, 6).join(", ")}${g.pedidos.length > 6 ? "…" : ""}`).join("  ·  ")}
        </p>
      </div>
      {grupos.map((g) =>
        onTrocarFilial && filiaisPermitidas.includes(g.unidade) ? (
          <Button
            key={g.unidade}
            size="sm"
            variant="outline"
            className="font-bold text-xs gap-1.5"
            onClick={() => onTrocarFilial(g.unidade)}
          >
            Ver {g.unidade} <ArrowRight className="w-3.5 h-3.5" />
          </Button>
        ) : null
      )}
    </div>
  );
}