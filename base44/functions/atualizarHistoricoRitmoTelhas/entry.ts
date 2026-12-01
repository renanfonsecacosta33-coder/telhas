import { createClientFromRequest } from 'npm:@base44/sdk@0.8.64';

const DIA_MS = 86400000;

function isoLocal(d: Date) {
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mes}-${dia}`;
}

const FERIADOS_FIXOS = ['01-01', '21-04', '01-05', '07-09', '12-10', '02-11', '15-11', '20-11', '25-12'];

/** Mesma regra da tela: domingo e feriado nacional não contam como dia útil. */
function ehDiaUtil(d: Date) {
  if (d.getDay() === 0) return false;
  const mmdd = `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return !FERIADOS_FIXOS.includes(mmdd);
}

/** Primeiro dia da janela: o 20º dia útil contando de hoje para trás. */
function inicioJanelaRitmo(dias = 20) {
  const cursor = new Date();
  let contados = 0;
  while (contados < dias) {
    if (ehDiaUtil(cursor)) contados += 1;
    if (contados < dias) cursor.setDate(cursor.getDate() - 1);
  }
  return isoLocal(cursor);
}

// Mesma regra da tela: quais produtos passam pela colagem
function passaColagem(p: any) {
  const prod = String(p?.produto || p?.modelo || '').toUpperCase();
  if (prod.includes('BOBININHA') || prod.includes('CUMEEIRA')) return false;
  if (prod.includes('BANDEJA') || prod.includes('MANTA')) return true;
  if (/EPS\s*\+\s*TELHA/.test(prod)) return true;
  if (prod.includes('EPS') || prod.includes('SANDU') || prod.includes('TERMO')) return true;
  return false;
}

/** Tempo em que a máquina realmente rodou naquele pedido (colagem usa o tempo da colagem). */
function segundosDeProducao(p: any) {
  const colagem = String(p?.maquina || '').toUpperCase().trim() === 'COLAGEM';
  const seg = colagem
    ? Number(p.tempo_colagem_seg) || Number(p.tempo_producao_seg) || 0
    : Number(p.tempo_producao_seg) || Number(p.tempo_colagem_seg) || 0;
  return seg;
}

/**
 * Metros lineares reais da OP: a quantidade herdada do Odoo manda; sem ela,
 * peças × medida; por último a metragem apontada pelo operador.
 */
function metrosDaOp(p: any) {
  const odoo = Number(p?.metros_odoo) || 0;
  if (odoo > 0) return odoo;
  const pecas = Number(p?.metros) || Number(p?.quantidade_telhas) || 0;
  const mm = Number(p?.metragem_mm) || 0;
  if (pecas > 0 && mm > 0) return (pecas * mm) / 1000;
  const utilizada = Number(p?.metragem_utilizada) || 0;
  if (utilizada > 0) return utilizada;
  return pecas;
}

function mediana(valores: number[]) {
  if (!valores.length) return 0;
  const ordenados = [...valores].sort((a, b) => a - b);
  const meio = Math.floor(ordenados.length / 2);
  return ordenados.length % 2 ? ordenados[meio] : (ordenados[meio - 1] + ordenados[meio]) / 2;
}

/**
 * Recalcula o histórico de ritmo das telhas:
 *  - metros tirados e colados por dia, por unidade e por máquina;
 *  - velocidade real de cada máquina (m/h) medida pelo tempo de produção dos pedidos,
 *    ignorando o tempo em que a máquina ficou sem pedido para fazer.
 * Janela: os últimos 20 dias úteis.
 * Roda todo dia às 05h pelo workflow "Histórico de Ritmo Telhas".
 */
export default async function (req: Request) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 });

    const inicio = inicioJanelaRitmo();

    // Lê todas as OPs finalizadas do período (paginado, sem perder pedido no corte de 1000)
    const pedidos: any[] = [];
    let cursor: string | null = null;
    for (let volta = 0; volta < 8; volta++) {
      const lote: any = await base44.asServiceRole.entities.Pedido.filter(
        { status: 'finalizado', data_finalizacao: { $gte: inicio } },
        { sort: '-data_finalizacao', limit: 500, ...(cursor ? { cursor } : {}) }
      );
      const itens: any[] = Array.isArray(lote) ? lote : lote?.items || [];
      pedidos.push(...itens);
      cursor = Array.isArray(lote) ? null : lote?.next_cursor || null;
      if (!cursor || itens.length === 0) break;
    }

    const mapa: Record<string, any> = {};
    const velPorMaquina: Record<string, any> = {};

    for (const p of pedidos) {
      const data = String(p.data_finalizacao || '').slice(0, 10);
      const metros = metrosDaOp(p);
      const maquina = String(p.maquina || p.maquina_origem || '').trim();

      if (data) {
        const unidade = String(p.unidade || '').trim() || '—';
        const chave = `${data}|${unidade}`;
        const dia = mapa[chave] || (mapa[chave] = { data, unidade, metros: 0, metros_colagem: 0, maquinas: {} });
        dia.metros += metros;
        if (passaColagem(p)) dia.metros_colagem += metros;
        if (maquina) dia.maquinas[maquina] = (dia.maquinas[maquina] || 0) + metros;
      }

      // Velocidade: metros divididos pelas horas com a máquina rodando naquele pedido
      const seg = segundosDeProducao(p);
      if (maquina && metros > 0 && seg >= 60) {
        const b =
          velPorMaquina[maquina] ||
          (velPorMaquina[maquina] = { nome: maquina, metros: 0, horas: 0, velocidades: [] });
        b.metros += metros;
        b.horas += seg / 3600;
        b.velocidades.push(metros / (seg / 3600));
      }
    }

    const dias: any[] = Object.values(mapa).sort((a: any, b: any) =>
      a.data < b.data ? -1 : a.data > b.data ? 1 : 0
    );
    const maquinas: any[] = Object.values(velPorMaquina)
      .map((b: any) => ({
        nome: b.nome,
        metros: Math.round(b.metros),
        horas: Number(b.horas.toFixed(2)),
        amostras: b.velocidades.length,
        mediana_m_h: Number(mediana(b.velocidades).toFixed(1)),
      }))
      .sort((a: any, b: any) => b.metros - a.metros);

    const janelaDias = Math.max(
      1,
      Math.round((Date.now() - new Date(`${inicio}T12:00:00`).getTime()) / DIA_MS) + 1
    );

    // Um único snapshot vigente: limpa os anteriores e grava o novo
    await base44.asServiceRole.entities.HistoricoRitmoTelhas.deleteMany({});
    const registro = await base44.asServiceRole.entities.HistoricoRitmoTelhas.create({
      gerado_em: new Date().toISOString(),
      janela_dias: janelaDias,
      pedidos_lidos: pedidos.length,
      dias_json: JSON.stringify({ inicio, dias, maquinas }),
    });

    return Response.json({
      ok: true,
      id: registro.id,
      pedidos: pedidos.length,
      dias: dias.length,
      maquinas: maquinas.length,
      inicio,
    });
  } catch (error: any) {
    return Response.json({ error: error?.message || 'erro' }, { status: 500 });
  }
}