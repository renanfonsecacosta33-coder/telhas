import { createClientFromRequest } from 'npm:@base44/sdk@0.8.64';

const JANELA_DIAS = 45;
const DIA_MS = 86400000;

// Mesma regra da tela: quais produtos passam pela colagem
function passaColagem(p) {
  const prod = String(p?.produto || p?.modelo || '').toUpperCase();
  if (prod.includes('BOBININHA') || prod.includes('CUMEEIRA')) return false;
  if (prod.includes('BANDEJA') || prod.includes('MANTA')) return true;
  if (/EPS\s*\+\s*TELHA/.test(prod)) return true;
  if (prod.includes('EPS') || prod.includes('SANDU') || prod.includes('TERMO')) return true;
  return false;
}

/**
 * Recalcula o histórico de ritmo das telhas (metros tirados e colados por dia,
 * por unidade e por máquina) e grava um único snapshot lido pelo dashboard.
 * Roda todo dia às 05h pelo workflow "Histórico de Ritmo Telhas".
 */
export default async function (req) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch((e) => (e.status === 401 ? null : Promise.reject(e)));
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 });

    const corte = new Date(Date.now() - JANELA_DIAS * DIA_MS).toISOString().slice(0, 10);

    const pagina = await base44.asServiceRole.entities.Pedido.filter(
      { status: 'finalizado', data_finalizacao: { $gte: corte } },
      { sort: '-data_finalizacao', limit: 1000 }
    );
    const pedidos = Array.isArray(pagina) ? pagina : pagina?.items || [];

    const mapa = {};
    for (const p of pedidos) {
      const data = String(p.data_finalizacao || '').slice(0, 10);
      if (!data) continue;
      const unidade = String(p.unidade || '').trim() || '—';
      const chave = `${data}|${unidade}`;
      const dia = mapa[chave] || (mapa[chave] = { data, unidade, metros: 0, metros_colagem: 0, maquinas: {} });
      const m = Number(p.metros) || Number(p.metragem_utilizada) || 0;
      dia.metros += m;
      if (passaColagem(p)) dia.metros_colagem += m;
      const maquina = String(p.maquina || p.maquina_origem || '').trim();
      if (maquina) dia.maquinas[maquina] = (dia.maquinas[maquina] || 0) + m;
    }

    const dias = Object.values(mapa).sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : 0));

    // Um único snapshot vigente: limpa os anteriores e grava o novo
    await base44.asServiceRole.entities.HistoricoRitmoTelhas.deleteMany({});
    const registro = await base44.asServiceRole.entities.HistoricoRitmoTelhas.create({
      gerado_em: new Date().toISOString(),
      janela_dias: JANELA_DIAS,
      pedidos_lidos: pedidos.length,
      dias_json: JSON.stringify(dias),
    });

    return Response.json({ ok: true, id: registro.id, pedidos: pedidos.length, dias: dias.length });
  } catch (error) {
    return Response.json({ error: error.message }, { status: 500 });
  }
}