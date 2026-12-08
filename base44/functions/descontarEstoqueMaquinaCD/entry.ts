import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';
import { executarBaixaMaquinaCD } from '../../shared/baixaBobinaCore.ts';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);
    if (!user) {
      return Response.json({ error: 'Não autenticado' }, { status: 401 });
    }
    const body = await req.json().catch(() => ({}));

    const ordem = body.data || body.ordem;
    const ordemId = body.event?.entity_id || body.ordem_id || ordem?.id;

    if (!ordem && !ordemId) {
      return Response.json({ error: 'Ordem não fornecida' }, { status: 400 });
    }

    let o = ordemId
      ? await base44.asServiceRole.entities.OrdemMaquinaCD.get(ordemId).catch(() => null)
      : null;
    if (!o && ordem) o = ordem;

    if (!o) {
      return Response.json({ error: 'Ordem não encontrada' }, { status: 404 });
    }

    if (o.status !== 'finalizado') {
      return Response.json({ success: true, message: 'Ordem não está finalizada' });
    }

    const usuario = String(user?.full_name || user?.name || user?.email || 'Máquina C&D').trim();
    const resultado = await executarBaixaMaquinaCD(base44, o, { usuario });
    return Response.json(resultado);
  } catch (error: any) {
    return Response.json({ error: error?.message || String(error) }, { status: 500 });
  }
});
