import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';
import { executarBaixaBobinaPedido } from '../../shared/baixaBobinaCore.ts';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);
    if (!user) {
      return Response.json({ error: 'Não autenticado' }, { status: 401 });
    }
    const body = await req.json().catch(() => ({}));

    const pedido = body.pedido;
    const pedidoId = body.pedido_id || pedido?.id;
    const metragemReal = body.metragem_real ?? body.metragemReal;
    const etapa = body.etapa || "completa";
    const baixarInsumos = Boolean(body.baixar_insumos);

    if (!pedido && !pedidoId) {
      return Response.json({ error: 'Pedido não fornecido' }, { status: 400 });
    }

    // Relê sempre a versão fresca do banco para garantir idempotência real
    let ped = pedidoId
      ? await base44.asServiceRole.entities.Pedido.get(pedidoId).catch(() => null)
      : null;
    if (!ped && pedido) ped = pedido;

    if (!ped) {
      return Response.json({ error: 'Pedido não encontrado' }, { status: 404 });
    }

    const usuario = String(user?.full_name || user?.name || user?.email || 'Operador').trim();
    const resultado = await executarBaixaBobinaPedido(base44, ped, {
      metragemReal,
      etapa,
      usuario,
      baixarInsumos,
    });

    if (!ped.data_finalizacao && String(ped.status || '').toLowerCase() === 'finalizado') {
      await base44.asServiceRole.entities.Pedido.update(ped.id, {
        data_finalizacao: new Date().toISOString().split('T')[0],
      }).catch(() => {});
    }

    return Response.json(resultado);
  } catch (error: any) {
    return Response.json({ error: error?.message || String(error) }, { status: 500 });
  }
});
