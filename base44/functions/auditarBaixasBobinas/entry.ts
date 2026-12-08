import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';
import {
  executarBaixaBobinaPedido,
  executarBaixaBobinaDesbobinadeira,
  executarBaixaMaquinaCD,
  resolverKgParaBaixaTelha,
  resolverKgParaBaixaDesbobinadeira,
  resolverKgParaBaixaMaquinaCD,
  round1,
} from '../../shared/baixaBobinaCore.ts';

const ROLES_PERMITIDAS = new Set(["admin", "super_admin", "gestor", "encarregado", "diretoria"]);

function extrairRole(user: any): string {
  return String(user?.role || user?.cargo || user?.perfil || "").trim().toLowerCase();
}

function dentroDosUltimosDias(dataStr: unknown, cutoffIso: string): boolean {
  if (!dataStr) return false;
  const s = String(dataStr).trim().slice(0, 10);
  return s >= cutoffIso;
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);
    if (!user) {
      return Response.json({ error: "Não autenticado." }, { status: 401 });
    }
    if (!ROLES_PERMITIDAS.has(extrairRole(user))) {
      return Response.json(
        { error: "Apenas Admin, Gestor ou Encarregado pode acessar a Auditoria de Baixas." },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const acao = String(body?.acao || "listar").trim().toLowerCase();
    const usuario = String(user?.full_name || user?.name || user?.email || "Gestor").trim();

    if (acao === "listar") {
      const dias = Math.max(1, Math.min(60, parseInt(String(body?.dias || "15"), 10) || 15));
      const setorFiltro = String(body?.setor || "ambos").trim().toLowerCase(); // telhas | corte_dobra | ambos
      const unidade = body?.unidade && body.unidade !== "todas" ? String(body.unidade).trim() : null;

      const cutoffDate = new Date(Date.now() - dias * 24 * 60 * 60 * 1000);
      const cutoffIso = cutoffDate.toISOString().slice(0, 10);

      const filtroBase: any = { status: "finalizado" };
      if (unidade) filtroBase.unidade = unidade;

      const pendentes: any[] = [];

      // Cache de bobinas e slitters para não fazer N+1 consultas
      const bobinasTodas = await base44.asServiceRole.entities.Bobina.list("-updated_date", 1000).catch(() => []);
      const slittersTodos = await base44.asServiceRole.entities.Slitter.list("-updated_date", 500).catch(() => []);
      const bobMapId = new Map<string, any>();
      const bobMapCod = new Map<string, any>();
      for (const b of bobinasTodas || []) {
        if (b?.id) bobMapId.set(String(b.id), b);
        if (b?.codigo) bobMapCod.set(String(b.codigo).toUpperCase(), b);
      }
      const slitMapId = new Map<string, any>();
      const slitMapCod = new Map<string, any>();
      for (const s of slittersTodos || []) {
        if (s?.id) slitMapId.set(String(s.id), s);
        if (s?.codigo) slitMapCod.set(String(s.codigo).toUpperCase(), s);
      }
      const findBob = (idOuCod: unknown) => {
        const raw = String(idOuCod || "").trim();
        if (!raw) return null;
        return bobMapId.get(raw) || bobMapCod.get(raw.toUpperCase()) || null;
      };
      const findSlit = (idOuCod: unknown) => {
        const raw = String(idOuCod || "").trim();
        if (!raw) return null;
        return slitMapId.get(raw) || slitMapCod.get(raw.toUpperCase()) || null;
      };

      // 1. Telhas (Pedido)
      if (setorFiltro === "ambos" || setorFiltro === "telhas") {
        const opsTelha = await base44.asServiceRole.entities.Pedido.filter(filtroBase, "-updated_date", 250).catch(() => []);
        for (const p of opsTelha || []) {
          if (p.estoque_bobina_baixado === true) continue;
          if (p.estoque_baixa_status === "ignorado_inventario") continue;
          const dataRef = p.data_finalizacao || p.data_perfilacao || p.updated_date || p.data;
          if (!dentroDosUltimosDias(dataRef, cutoffIso)) continue;

          const bobSup = findBob(p.bobina_superior_id);
          const bobInf = findBob(p.bobina_inferior_id);
          const bobSec = findBob(p.bobina_secundaria_id);
          const temBobina = Boolean(bobSup || bobInf || bobSec);
          const calc = resolverKgParaBaixaTelha(p, bobSup, bobInf, bobSec, { etapa: "completa" });

          const cods = [bobSup?.codigo, bobInf?.codigo, bobSec?.codigo].filter(Boolean);
          pendentes.push({
            entidade: "Pedido",
            id: p.id,
            setor: "telhas",
            unidade: p.unidade || "Matriz AJL",
            numero_pedido: p.numero_pedido || p.id.slice(-6),
            cliente: p.cliente || "",
            maquina: p.maquina_origem || p.maquina || "Telhas",
            produto: p.modelo || p.produto || "Telha",
            data_finalizacao: String(dataRef || "").slice(0, 10),
            bobina_label: cods.length > 0 ? cods.join(" + ") : (p.bobina_superior || "Sem bobina vinculada"),
            tem_bobina: temBobina,
            kg_estimado_baixa: calc.kgTotal,
            status_baixa: temBobina ? "pendente" : "sem_bobina",
          });
        }
      }

      // 2. Corte & Dobra — Desbobinadeira + Máquinas C&D
      if (setorFiltro === "ambos" || setorFiltro === "corte_dobra") {
        const opsDesb = await base44.asServiceRole.entities.OrdemDesbobinadeira.filter(filtroBase, "-updated_date", 250).catch(() => []);
        for (const o of opsDesb || []) {
          if (o.estoque_bobina_baixado === true) continue;
          if (o.estoque_baixa_status === "ignorado_inventario") continue;
          const dataRef = o.data_finalizacao || o.updated_date || o.data;
          if (!dentroDosUltimosDias(dataRef, cutoffIso)) continue;

          const bob = findBob(o.bobina_id);
          const { kg } = resolverKgParaBaixaDesbobinadeira(o, bob);
          pendentes.push({
            entidade: "OrdemDesbobinadeira",
            id: o.id,
            setor: "corte_dobra",
            unidade: o.unidade || "Matriz AJL",
            numero_pedido: o.numero_pedido || o.id.slice(-6),
            cliente: o.cliente || "",
            maquina: o.maquina || "DESBOBINADEIRA",
            produto: o.tipo_peca || o.produto || "Desbobinadeira",
            data_finalizacao: String(dataRef || "").slice(0, 10),
            bobina_label: bob?.codigo || o.bobina_descricao || "Sem bobina vinculada",
            tem_bobina: Boolean(bob),
            kg_estimado_baixa: kg,
            status_baixa: bob ? "pendente" : "sem_bobina",
          });
        }

        const opsCd = await base44.asServiceRole.entities.OrdemMaquinaCD.filter(filtroBase, "-updated_date", 250).catch(() => []);
        for (const o of opsCd || []) {
          if (o.estoque_bobina_baixado === true) continue;
          if (o.estoque_baixa_status === "ignorado_inventario") continue;
          const ehRelevanteBobina =
            Boolean(o.bobina_id) ||
            o.chapa_origem === "direto" ||
            String(o.maquina || "").toUpperCase().includes("PERFIL");
          if (!ehRelevanteBobina) continue;

          const dataRef = o.data_finalizacao || o.updated_date || o.data;
          if (!dentroDosUltimosDias(dataRef, cutoffIso)) continue;

          const bob = findBob(o.bobina_id);
          const slit = bob ? null : findSlit(o.bobina_id);
          const refMat = bob || slit;
          const { kg } = resolverKgParaBaixaMaquinaCD(o, refMat);

          pendentes.push({
            entidade: "OrdemMaquinaCD",
            id: o.id,
            setor: "corte_dobra",
            unidade: o.unidade || "Matriz AJL",
            numero_pedido: o.numero_pedido || o.id.slice(-6),
            cliente: o.cliente || "",
            maquina: o.maquina || "Máquina C&D",
            produto: o.tipo_peca || o.produto || "Corte & Dobra",
            data_finalizacao: String(dataRef || "").slice(0, 10),
            bobina_label: bob?.codigo || (slit ? `Slitter ${slit.codigo}` : "Sem bobina/slitter vinculada"),
            tem_bobina: Boolean(refMat),
            kg_estimado_baixa: kg,
            status_baixa: refMat ? "pendente" : "sem_bobina",
          });
        }
      }

      pendentes.sort((a, b) => String(b.data_finalizacao || "").localeCompare(String(a.data_finalizacao || "")));

      const totalKgPendente = round1(
        pendentes.filter((x) => x.tem_bobina).reduce((acc, x) => acc + (Number(x.kg_estimado_baixa) || 0), 0)
      );

      return Response.json({
        pendentes,
        resumo: {
          total_ops: pendentes.length,
          com_bobina: pendentes.filter((x) => x.tem_bobina).length,
          sem_bobina: pendentes.filter((x) => !x.tem_bobina).length,
          total_kg_estimado: totalKgPendente,
          dias,
        },
      });
    }

    if (acao === "aplicar") {
      const itens: Array<{ entidade: string; id: string }> = Array.isArray(body?.itens) ? body.itens : [];
      if (itens.length === 0) {
        return Response.json({ error: "Selecione ao menos uma OP para aplicar a baixa." }, { status: 400 });
      }

      let aplicadas = 0;
      let kgTotal = 0;
      const detalhes: any[] = [];

      for (const item of itens) {
        try {
          if (item.entidade === "Pedido") {
            const ped = await base44.asServiceRole.entities.Pedido.get(item.id).catch(() => null);
            if (!ped) continue;
            const r = await executarBaixaBobinaPedido(base44, ped, { etapa: "completa", usuario: `${usuario} (Auditoria)` });
            if (r.kg_total_baixado > 0) {
              aplicadas++;
              kgTotal = round1(kgTotal + r.kg_total_baixado);
            }
            detalhes.push({ id: item.id, entidade: item.entidade, ...r });
          } else if (item.entidade === "OrdemDesbobinadeira") {
            const ord = await base44.asServiceRole.entities.OrdemDesbobinadeira.get(item.id).catch(() => null);
            if (!ord) continue;
            const r = await executarBaixaBobinaDesbobinadeira(base44, ord, { usuario: `${usuario} (Auditoria)` });
            if (r.kg_total_baixado > 0) {
              aplicadas++;
              kgTotal = round1(kgTotal + r.kg_total_baixado);
            }
            detalhes.push({ id: item.id, entidade: item.entidade, ...r });
          } else if (item.entidade === "OrdemMaquinaCD") {
            const ord = await base44.asServiceRole.entities.OrdemMaquinaCD.get(item.id).catch(() => null);
            if (!ord) continue;
            const r = await executarBaixaMaquinaCD(base44, ord, { usuario: `${usuario} (Auditoria)` });
            if (r.kg_total_baixado > 0) {
              aplicadas++;
              kgTotal = round1(kgTotal + r.kg_total_baixado);
            }
            detalhes.push({ id: item.id, entidade: item.entidade, ...r });
          }
        } catch (errItem: any) {
          detalhes.push({ id: item.id, entidade: item.entidade, error: errItem?.message || String(errItem) });
        }
      }

      return Response.json({ ok: true, aplicadas, kg_total_baixado: kgTotal, detalhes });
    }

    if (acao === "ignorar") {
      const itens: Array<{ entidade: string; id: string }> = Array.isArray(body?.itens) ? body.itens : [];
      if (itens.length === 0) {
        return Response.json({ error: "Selecione ao menos uma OP." }, { status: 400 });
      }
      let ignoradas = 0;
      const agoraIso = new Date().toISOString();
      for (const item of itens) {
        if (!["Pedido", "OrdemDesbobinadeira", "OrdemMaquinaCD"].includes(item.entidade)) continue;
        try {
          await base44.asServiceRole.entities[item.entidade].update(item.id, {
            estoque_baixa_status: "ignorado_inventario",
            estoque_baixado_em: agoraIso,
            estoque_baixa_detalhes: `Marcado como já acertado no inventário por ${usuario}`,
          });
          ignoradas++;
        } catch {}
      }
      return Response.json({ ok: true, ignoradas });
    }

    return Response.json({ error: "Ação inválida." }, { status: 400 });
  } catch (error: any) {
    return Response.json({ error: error?.message || String(error) }, { status: 500 });
  }
});
