import { createClientFromRequest } from 'npm:@base44/sdk@0.8.64';

const DIA_MS = 86400000;
const VERSAO_SNAPSHOT = 2;
const FERIADOS_FIXOS = ['01-01', '21-04', '01-05', '07-09', '12-10', '02-11', '15-11', '20-11', '25-12'];

function isoLocal(d: Date) {
  const mes = String(d.getMonth() + 1).padStart(2, '0');
  const dia = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mes}-${dia}`;
}

/** Dias úteis reais da fábrica: Segunda a Sexta (exclui sábado, domingo e feriados). */
function ehDiaUtil(d: Date) {
  const dow = d.getDay();
  if (dow === 0 || dow === 6) return false;
  const mmdd = `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return !FERIADOS_FIXOS.includes(mmdd);
}

/** Primeiro dia da janela: o 20º dia útil (seg–sex) contando de hoje para trás. */
function inicioJanelaRitmo(dias = 20) {
  const cursor = new Date();
  let contados = 0;
  while (contados < dias) {
    if (ehDiaUtil(cursor)) contados += 1;
    if (contados < dias) cursor.setDate(cursor.getDate() - 1);
  }
  return isoLocal(cursor);
}

function normTexto(v: any) {
  return String(v || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
}

function normalizarNomeMaquina(nome: any) {
  const n = normTexto(nome);
  if (!n) return '';
  if (/^TP\s*-?\s*40$/.test(n)) return 'TP - 40';
  if (/^TP\s*-?\s*25$/.test(n)) return 'TP - 25';
  if (n.includes('ONDUL')) return 'ONDULADA';
  if (n.includes('COLON')) return 'COLONIAL';
  if (n.includes('BANDEJ')) return 'BANDEJA';
  if (n.includes('DESBOBIN') || n.includes('BOBININHA')) return 'DESBOBINADOR';
  if (n.includes('CUMEEIRA')) return 'CUMEEIRA';
  if (n.includes('COLAGEM')) return 'COLAGEM';
  return n;
}

function ehOrdemCumeeira(p: any) {
  if (!p) return false;
  if (normTexto(p.produto) === 'CUMEEIRA') return true;
  return /\bCUMEEIRA\b/.test(normTexto(`${p.item_produto || ''} ${p.modelo || ''}`));
}

function contabilizaNaPerfilagem(p: any) {
  const tipo = String(p?.tipo_componente_bandeja || '').trim().toLowerCase();
  return tipo !== 'colagem_final';
}

function contabilizaNaColagem(p: any) {
  const tipo = String(p?.tipo_componente_bandeja || '').trim().toLowerCase();
  return tipo !== 'telha_superior' && tipo !== 'bandeja_inferior';
}

function jaPerfilada(p: any) {
  if (!p) return false;
  const maq = normalizarNomeMaquina(p.maquina);
  if (p.tipo_componente_bandeja === 'colagem_final') return true;
  if (p.status === 'aguardando_colagem') return true;
  if (p.perfilacao_concluida === true) return true;
  if (maq === 'COLAGEM') return true;
  if (ehOrdemCumeeira(p) && maq === 'CUMEEIRA') return true;
  return false;
}

function passaColagem(p: any) {
  const prod = String(p?.produto || p?.modelo || '').toUpperCase();
  if (prod.includes('BOBININHA') || prod.includes('CUMEEIRA')) return false;
  if (prod.includes('BANDEJA') || prod.includes('MANTA')) return true;
  if (/EPS\s*\+\s*TELHA/.test(prod)) return true;
  if (prod.includes('EPS') || prod.includes('SANDU') || prod.includes('TERMO')) return true;
  return false;
}

function maquinaPerfilagemDaOp(p: any) {
  const maq = normalizarNomeMaquina(p?.maquina);
  const orig = normalizarNomeMaquina(p?.maquina_origem);
  if (maq && maq !== 'COLAGEM' && maq !== 'CUMEEIRA') return maq;
  if (orig && orig !== 'COLAGEM' && orig !== 'CUMEEIRA') return orig;
  if (maq === 'CUMEEIRA') return 'CUMEEIRA';
  return '';
}

/** Metros lineares reais da OP (mesma prioridade de calcularMetrosPedido). */
function metrosDaOp(p: any) {
  if (!p) return 0;
  if (Number(p.metros_retificados) > 0) return Number(p.metros_retificados);
  if (p.retificado_manualmente && Number(p.metros_totais) > 0) return Number(p.metros_totais);
  const odoo = Number(p.metros_odoo) || 0;
  if (odoo > 0) return Number(odoo.toFixed(2));
  try {
    const vars = typeof p.variacoes_telhas === 'string' ? JSON.parse(p.variacoes_telhas || '[]') : (p.variacoes_telhas || []);
    if (Array.isArray(vars) && vars.length > 0) {
      const somaVar = vars.reduce((s: number, v: any) => {
        let vMm = Number(v.mm) || 0;
        const vQty = Number(v.qty) || 0;
        if (vMm >= 15000 && vMm % 10 === 0 && vMm / 10 <= 14000) vMm = vMm / 10;
        return s + vQty * vMm;
      }, 0) / 1000;
      if (somaVar > 0) return somaVar;
    }
  } catch {}
  const pecas = Number(p.metros) || Number(p.quantidade_telhas) || 0;
  let mm = Number(p.metragem_mm) || 0;
  if (mm >= 15000 && mm % 10 === 0 && mm / 10 <= 14000) mm = mm / 10;
  if (pecas > 0 && mm > 0) return (pecas * mm) / 1000;
  if (Number(p.metros_totais) > 0) return Number(p.metros_totais);
  const utilizada = Number(p.metragem_utilizada) || 0;
  if (utilizada > 0) return utilizada;
  return pecas;
}

/** Filtro anti-outlier físico de cronômetro (mesma regra do frontend). */
function velocidadeAmostraValida(metros: number, seg: number, ehColagem: boolean) {
  if (!(metros > 0) || seg < 60 || seg > 43200) return false;
  const mh = metros / (seg / 3600);
  const maxMh = ehColagem ? 200 : 350;
  return mh >= 5 && mh <= maxMh;
}

function acumularVel(mapa: Record<string, any>, nome: string, metros: number, seg: number) {
  const b = mapa[nome] || (mapa[nome] = { nome, metros: 0, horas: 0, amostras: 0 });
  b.metros += metros;
  b.horas += seg / 3600;
  b.amostras += 1;
}

function finalizarVel(mapa: Record<string, any>) {
  return Object.values(mapa)
    .filter((b: any) => b.horas > 0 && b.amostras > 0)
    .map((b: any) => {
      const mh = Number((b.metros / b.horas).toFixed(1));
      return {
        nome: b.nome,
        metros: Math.round(b.metros),
        horas: Number(b.horas.toFixed(2)),
        amostras: b.amostras,
        metros_por_hora: mh,
        mediana_m_h: mh,
      };
    })
    .sort((a: any, b: any) => b.metros - a.metros);
}

/**
 * Recalcula o histórico de ritmo das telhas (v2):
 *  - Janela: últimos 20 dias úteis (seg–sex, sem sábado).
 *  - Perfilagem: OPs finalizadas + já perfiladas em aguardando_colagem ou na CUMEEIRA (data_perfilacao || data_finalizacao),
 *    deduplicando colagem_final de Bandeja.
 *  - Colagem: OPs finalizadas de colagem (deduplicando tríade de Bandeja).
 *  - Velocidade real saneada por máquina (Σ metros ÷ Σ horas, sem outliers), separada por filial e global.
 */
export default async function (req: Request) {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me();
    if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 });
    if (user.role !== 'admin') return Response.json({ error: 'Forbidden' }, { status: 403 });

    const inicio = inicioJanelaRitmo();
    const hoje = isoLocal(new Date());

    const porId = new Map<string, any>();

    // 1. OPs finalizadas no período
    let cursor: string | null = null;
    for (let volta = 0; volta < 8; volta++) {
      const lote: any = await base44.asServiceRole.entities.Pedido.filter(
        { status: 'finalizado', data_finalizacao: { $gte: inicio } },
        { sort: '-data_finalizacao', limit: 500, ...(cursor ? { cursor } : {}) }
      );
      const itens: any[] = Array.isArray(lote) ? lote : lote?.items || [];
      itens.forEach((p) => { if (p?.id) porId.set(p.id, p); });
      cursor = Array.isArray(lote) ? null : lote?.next_cursor || null;
      if (!cursor || itens.length === 0) break;
    }

    // 2. OPs já perfiladas na janela (aguardando colagem ou aguardando acabamento na CUMEEIRA)
    let cursorPerf: string | null = null;
    for (let volta = 0; volta < 4; volta++) {
      const lote: any = await base44.asServiceRole.entities.Pedido.filter(
        { perfilacao_concluida: true, data_perfilacao: { $gte: inicio } },
        { sort: '-data_perfilacao', limit: 500, ...(cursorPerf ? { cursor: cursorPerf } : {}) }
      );
      const itens: any[] = Array.isArray(lote) ? lote : lote?.items || [];
      itens.forEach((p) => { if (p?.id && p.status !== 'cancelado') porId.set(p.id, p); });
      cursorPerf = Array.isArray(lote) ? null : lote?.next_cursor || null;
      if (!cursorPerf || itens.length === 0) break;
    }

    const pedidos = Array.from(porId.values());
    const mapa: Record<string, any> = {};
    const velGlobal: Record<string, any> = {};
    const velPorUnidade: Record<string, Record<string, any>> = {};

    const obterDia = (data: string, unidade: string) => {
      const chave = `${data}|${unidade}`;
      return mapa[chave] || (mapa[chave] = { data, unidade, metros: 0, metros_colagem: 0, maquinas: {} });
    };

    for (const p of pedidos) {
      if (!p || p.status === 'cancelado') continue;
      const metros = metrosDaOp(p);
      if (!(metros > 0)) continue;
      const unidade = String(p.unidade || '').trim() || '—';
      const mapaUnid = velPorUnidade[unidade] || (velPorUnidade[unidade] = {});

      // Produção e velocidade de perfilagem
      if (contabilizaNaPerfilagem(p) && (p.status === 'finalizado' || jaPerfilada(p))) {
        const dataPerf = String(p.data_perfilacao || p.data_finalizacao || '').slice(0, 10);
        const maqPerf = maquinaPerfilagemDaOp(p);
        if (dataPerf && dataPerf >= inicio && dataPerf <= hoje) {
          const dia = obterDia(dataPerf, unidade);
          dia.metros += metros;
          if (maqPerf && maqPerf !== 'COLAGEM') {
            dia.maquinas[maqPerf] = (dia.maquinas[maqPerf] || 0) + metros;
          }
        }
        const segPerf = Number(p.tempo_producao_seg) || 0;
        if (maqPerf && maqPerf !== 'COLAGEM' && velocidadeAmostraValida(metros, segPerf, false)) {
          acumularVel(velGlobal, maqPerf, metros, segPerf);
          acumularVel(mapaUnid, maqPerf, metros, segPerf);
        }
      }

      // Produção e velocidade de colagem
      if (p.status === 'finalizado' && passaColagem(p) && contabilizaNaColagem(p)) {
        const dataCol = String(p.data_finalizacao || '').slice(0, 10);
        if (dataCol && dataCol >= inicio && dataCol <= hoje) {
          const dia = obterDia(dataCol, unidade);
          dia.metros_colagem += metros;
          dia.maquinas.COLAGEM = (dia.maquinas.COLAGEM || 0) + metros;
        }
        const segCol = Number(p.tempo_colagem_seg) || 0;
        if (velocidadeAmostraValida(metros, segCol, true)) {
          acumularVel(velGlobal, 'COLAGEM', metros, segCol);
          acumularVel(mapaUnid, 'COLAGEM', metros, segCol);
        }
      }
    }

    const dias: any[] = Object.values(mapa).sort((a: any, b: any) =>
      a.data < b.data ? -1 : a.data > b.data ? 1 : 0
    );
    const maquinas = finalizarVel(velGlobal);
    const maquinasPorUnidade: Record<string, any[]> = {};
    Object.entries(velPorUnidade).forEach(([u, m]) => {
      maquinasPorUnidade[u] = finalizarVel(m);
    });

    const janelaDias = Math.max(
      1,
      Math.round((Date.now() - new Date(`${inicio}T12:00:00`).getTime()) / DIA_MS) + 1
    );

    await base44.asServiceRole.entities.HistoricoRitmoTelhas.deleteMany({});
    const registro = await base44.asServiceRole.entities.HistoricoRitmoTelhas.create({
      gerado_em: new Date().toISOString(),
      janela_dias: janelaDias,
      pedidos_lidos: pedidos.length,
      dias_json: JSON.stringify({ versao: VERSAO_SNAPSHOT, inicio, dias, maquinas, maquinasPorUnidade }),
    });

    return Response.json({
      ok: true,
      versao: VERSAO_SNAPSHOT,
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
