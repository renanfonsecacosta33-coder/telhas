import { useQuery } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";

const EMPTY_MAP = Object.freeze({});
const ZERO = Object.freeze({ kg: 0, metros: 0, ops: [], disponivelReal: 0, pctComprometido: 0 });

/**
 * Status em tempo real das bobinas (em uso / pausada na máquina).
 * A pré-baixa (reserva virtual de KG) foi desativada: o estoque só é descontado
 * na baixa real, feita no momento em que o operador finaliza a OP.
 */
export function usePreBaixaBobinas(setor, filiais = null) {
  const filialKey = filiais ? filiais.join(",") : "all";

  const { data = EMPTY_MAP, isLoading } = useQuery({
    queryKey: ["pre-baixa-bobinas-v2", setor, filialKey],
    queryFn: async () => {
      const statusMap = {};

      const filialMatch = (unidade) => {
        if (!filiais || filiais.length === 0) return true;
        if (!unidade) return true;
        return filiais.some(f => String(f).trim().toLowerCase() === String(unidade).trim().toLowerCase());
      };

      // Mapa CÓDIGO -> ID para reconhecer a bobina citada em texto nas OPs
      let bobinas = [];
      try {
        const page = await base44.entities.Bobina.filter(
          { arquivada: { $ne: true } },
          { sort: "-created_date", limit: 1000, fields: ["id", "codigo"] }
        );
        bobinas = page.items || [];
      } catch {
        bobinas = [];
      }
      const idPorCodigo = {};
      bobinas.forEach(b => {
        if (b.codigo) idPorCodigo[String(b.codigo).trim().toUpperCase()] = b.id;
      });
      const resolveId = (id, texto) =>
        id || (texto ? idPorCodigo[String(texto).trim().toUpperCase()] || null : null);

      const addStatus = (bobinaId, maquina, status, numeroPedido = null) => {
        if (!bobinaId) return;
        const existing = statusMap[bobinaId];
        const statusClean = String(status || "").toLowerCase();
        const isProduzindo = ["em_producao", "produzindo", "iniciado"].includes(statusClean);
        const isPausado = statusClean === "pausado";
        const pedClean = numeroPedido ? String(numeroPedido).replace(/^#/, "").trim() : null;

        if (existing) {
          if (isProduzindo) {
            statusMap[bobinaId] = { maquina, status: "em_producao", numero_pedido: pedClean || existing.numero_pedido };
          } else if (existing.status === "em_producao") {
            return;
          } else if (isPausado && existing.status !== "pausado") {
            statusMap[bobinaId] = { maquina, status: "pausado", numero_pedido: pedClean || existing.numero_pedido };
          }
        } else {
          statusMap[bobinaId] = {
            maquina,
            status: isProduzindo ? "em_producao" : (isPausado ? "pausado" : "programado"),
            numero_pedido: pedClean,
          };
        }
      };

      // ── A. TELHAS ──────────────────────────────────────────────
      if (!setor || setor === "telhas" || setor === "todos") {
        let pedidos = [];
        try {
          const page = await base44.entities.Pedido.filter(
            { status: { $nin: ["finalizado", "cancelado"] } },
            { sort: "-data", limit: 500, fields: [
              "variacoes_telhas", "numero_pedido", "maquina", "status", "unidade",
              "bobina_superior_id", "bobina_superior", "bobina_inferior_id", "bobina_inferior",
              "bobina_secundaria_id", "bobina_secundaria"
            ] }
          );
          pedidos = page.items || [];
        } catch {
          pedidos = [];
        }

        pedidos.forEach(p => {
          if (!filialMatch(p.unidade)) return;
          const maquina = p.maquina || "Produção";
          let vars = [];
          try { vars = JSON.parse(p.variacoes_telhas || "[]"); } catch { vars = []; }

          if (Array.isArray(vars) && vars.length > 0) {
            vars.forEach(v => {
              if (v.finalizado) return;
              addStatus(resolveId(v.bobina_id, v.bobina_desc), maquina, p.status, p.numero_pedido);
              addStatus(resolveId(v.bobina_inf_id, v.bobina_inf_desc), maquina, p.status, p.numero_pedido);
            });
          } else {
            addStatus(resolveId(p.bobina_superior_id, p.bobina_superior), maquina, p.status, p.numero_pedido);
            addStatus(resolveId(p.bobina_inferior_id, p.bobina_inferior), maquina, p.status, p.numero_pedido);
            addStatus(resolveId(p.bobina_secundaria_id, p.bobina_secundaria), maquina, p.status, p.numero_pedido);
          }
        });
      }

      // ── B. CORTE E DOBRA ───────────────────────────────────────
      if (!setor || setor === "corte_dobra" || setor === "todos") {
        let ordensDesb = [];
        try {
          const page = await base44.entities.OrdemDesbobinadeira.filter(
            { status: { $nin: ["finalizado", "cancelado"] } },
            { sort: "-created_date", limit: 500, fields: ["bobina_id", "bobina_codigo", "codigo_bobina", "numero_pedido", "status", "unidade"] }
          );
          ordensDesb = page.items || [];
        } catch {
          ordensDesb = [];
        }
        ordensDesb.forEach(o => {
          if (!filialMatch(o.unidade)) return;
          addStatus(resolveId(o.bobina_id, o.bobina_codigo || o.codigo_bobina), "Desbobinadeira", o.status, o.numero_pedido);
        });

        let ordensMaq = [];
        try {
          const page = await base44.entities.OrdemMaquinaCD.filter(
            { status: { $nin: ["finalizado", "cancelado"] } },
            { sort: "-created_date", limit: 500, fields: ["bobina_id", "bobina_codigo", "codigo_bobina", "numero_pedido", "maquina", "status", "unidade"] }
          );
          ordensMaq = page.items || [];
        } catch {
          ordensMaq = [];
        }
        ordensMaq.forEach(o => {
          if (!filialMatch(o.unidade)) return;
          addStatus(resolveId(o.bobina_id, o.bobina_codigo || o.codigo_bobina), o.maquina || "Máquina CD", o.status, o.numero_pedido);
        });
      }

      return { statusMap };
    },
    staleTime: 120000,
    refetchInterval: 180000,
    refetchIntervalInBackground: false,
  });

  return {
    preBaixaMap: EMPTY_MAP,
    preBaixaMetrosMap: EMPTY_MAP,
    preBaixaOpsMap: EMPTY_MAP,
    statusMap: data.statusMap || {},
    totalPreBaixaKg: 0,
    totalPreBaixaMetros: 0,
    getPreBaixa: () => ZERO,
    isLoading,
  };
}