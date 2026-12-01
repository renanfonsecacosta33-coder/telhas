import React, { useEffect, useMemo, useState } from "react";
import { base44 } from "@/api/base44Client";
import { Button } from "@/components/ui/button";
import { MapPin, ArrowRight, CalendarDays } from "lucide-react";
import { formatarDataSegura } from "@/lib/formatData";

const apenasDigitos = (v) => String(v || "").replace(/\D/g, "");
const normMaq = (m) => String(m || "").replace(/[^a-zA-Z0-9]/g, "").toUpperCase();

const STATUS_LABEL = {
  pendente: "aguardando produção",
  em_producao: "em produção",
  pausado: "pausado",
  aguardando_colagem: "aguardando colagem",
  aguardando_material: "aguardando material",
  finalizado: "finalizado",
  cancelado: "cancelado",
};

/**
 * Quando a busca por número não encontra nada na fila atual, mostra onde o pedido
 * realmente está: outra máquina, outro dia ou outra filial. Evita o "não encontrado"
 * quando o pedido foi distribuído para a filial errada na tela aberta.
 */
export default function PedidoLocalizadorAviso({
  termo,
  maquina,
  filialAtiva,
  filiaisPermitidas = [],
  onTrocarFilial,
  onIrParaDia,
}) {
  const busca = String(termo || "").trim();
  const chave = (apenasDigitos(busca) || busca).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const [achados, setAchados] = useState([]);
  const [carregando, setCarregando] = useState(false);

  useEffect(() => {
    let cancelado = false;
    if (busca.length < 3) {
      setAchados([]);
      return;
    }
    const timer = setTimeout(async () => {
      setCarregando(true);
      try {
        const res = await base44.entities.Pedido.filter(
          { $or: [{ numero_pedido: { $regex: chave } }, { numero_oc: { $regex: chave } }], status: { $ne: "cancelado" } },
          { sort: "-created_date", limit: 20 }
        );
        const rows = Array.isArray(res) ? res : res.items;
        if (!cancelado) setAchados(rows || []);
      } catch {
        if (!cancelado) setAchados([]);
      } finally {
        if (!cancelado) setCarregando(false);
      }
    }, 450);
    return () => {
      cancelado = true;
      clearTimeout(timer);
    };
  }, [busca, chave]);

  const encontrados = useMemo(() => {
    if (!achados.length) return [];
    const dig = apenasDigitos(busca);
    const relevantes = dig
      ? achados.filter((p) => {
          const num = apenasDigitos(p.numero_pedido);
          const oc = apenasDigitos(p.numero_oc);
          return num.includes(dig) || oc.includes(dig);
        })
      : achados;
    const lista = (relevantes.length ? relevantes : achados).slice(0, 3);
    return lista.map((p) => ({
      id: p.id,
      numero: p.numero_pedido || p.numero_oc || "",
      cliente: p.cliente || "",
      unidade: p.unidade || "",
      maquina: p.maquina || p.maquina_origem || "",
      status: STATUS_LABEL[p.status] || p.status || "",
      data: p.data || p.data_perfilacao || "",
      mesmaFilial: (p.unidade || "") === filialAtiva,
      mesmaMaquina: normMaq(p.maquina || p.maquina_origem) === normMaq(maquina),
    }));
  }, [achados, busca, filialAtiva, maquina]);

  if (carregando || encontrados.length === 0) return null;

  return (
    <div className="rounded-xl border-2 border-amber-400/60 bg-amber-50 dark:bg-amber-950/30 px-3 py-2.5 space-y-2">
      <p className="text-xs font-black uppercase tracking-wide text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
        <MapPin className="w-3.5 h-3.5" /> Pedido localizado fora desta fila
      </p>
      {encontrados.map((p) => {
        const podeIrFilial = !p.mesmaFilial && filiaisPermitidas.includes(p.unidade) && onTrocarFilial;
        const podeIrDia = p.mesmaFilial && p.mesmaMaquina && p.data && onIrParaDia;
        return (
          <div
            key={p.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-card border border-border px-3 py-2"
          >
            <div className="min-w-0">
              <p className="text-sm font-bold text-foreground">
                #{p.numero} <span className="font-normal text-muted-foreground">· {p.cliente}</span>
              </p>
              <p className="text-[11px] text-muted-foreground">
                {p.maquina || "sem máquina"} · {p.unidade || "sem filial"} · {p.status}
                {p.data ? ` · ${formatarDataSegura(p.data)}` : ""}
              </p>
            </div>
            {podeIrFilial ? (
              <Button
                size="sm"
                className="h-7 gap-1 text-[11px] font-bold"
                onClick={() => onTrocarFilial(p.unidade)}
              >
                Abrir filial {p.unidade} <ArrowRight className="w-3 h-3" />
              </Button>
            ) : podeIrDia ? (
              <Button
                size="sm"
                variant="outline"
                className="h-7 gap-1 text-[11px] font-bold"
                onClick={() => onIrParaDia(p.data)}
              >
                <CalendarDays className="w-3 h-3" /> Abrir {formatarDataSegura(p.data)}
              </Button>
            ) : (
              <span className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                {p.mesmaFilial ? "Está em outra máquina" : "Está em outra filial"}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}