import { base44 } from "@/api/base44Client";
import { sanitizarMetrosAnormais, calcKgDeMetros } from "@/lib/metrosHelper";
import { extrairEspecificacao } from "@/lib/descricaoExtractor";

/**
 * 🛡️ AUTO-CORREÇÃO SILENCIOSA DE METRAGENS ANORMAIS
 * 
 * Varre ordens finalizadas de telhas, detecta discrepâncias matemáticas
 * (metros ao quadrado, cumeeiras com 60m, telhas com 69m por erro de escala de float)
 * e persiste a retificação definitiva no banco de dados.
 */
// OPs já retificadas nesta sessão do navegador. A marca de retificação não é um campo
// persistido no banco, então sem esta trava a mesma ordem era regravada a cada varredura
// do painel (centenas de gravações por minuto), saturando a API e derrubando as
// finalizações feitas nos tablets.
const jaReparadas = new Set();
const LIMITE_POR_PASSADA = 40;

export async function executarAutoReparoMetragens(ordens = []) {
  if (!Array.isArray(ordens) || ordens.length === 0) return 0;

  let corrigidas = 0;

  for (const o of ordens) {
    if (!o || !o.id) continue;
    if (jaReparadas.has(o.id)) continue;
    if (corrigidas >= LIMITE_POR_PASSADA) break;
    jaReparadas.add(o.id);

    const pesoAtual = Number(o.peso_kg || o.kg_total || o.peso_real || 0);
    const espessura = parseFloat(o.espessura || o.chapa) || 0.43;
    const prodStr = String(o.produto || o.modelo || "").toUpperCase();
    const isBobininha = /(bobininha|bobina|fita|desbobinador)/i.test(`${prodStr} ${o.maquina || ""}`);
    const largMm = isBobininha ? 300 : 1200;

    // Se já foi retificado: verifica se foi um falso-positivo do auto-reparo antigo
    // (onde o peso de aço em KG é muito maior do que os metros retificados)
    if (o.retificado_manualmente || Number(o.metros_retificados) > 0) {
      const mAtual = Number(o.metros_retificados || o.metros_totais || 0);
      const kgEstimadoMAtual = calcKgDeMetros(mAtual, espessura, largMm);
      // Se peso for > 1000kg e mAtual foi cortado para menos de 40% do peso, precisa ser desfeito/restaurado
      const precisaRestaurar = pesoAtual >= 1000 && kgEstimadoMAtual > 0 && pesoAtual > kgEstimadoMAtual * 2.5;
      const precisaReparoPecasPrioritario = Number(o.quantidade) >= 400 || Number(o.metros) >= 400;
      if (!precisaRestaurar && !precisaReparoPecasPrioritario) {
        continue;
      }
    }

    const pecasAtuais = Number(o.quantidade) || Number(o.metros) || Number(o.quantidade_telhas) || 0;
    const metrosAtuais = Number(o.metros_retificados || o.metros_totais || o.metragem_planejada || o.metros || 0);
    const textoCortes = `${o.observacoes || ""} ${o.observacoes_odoo || ""} ${o.descricao || ""}`.trim();
    const specObs = textoCortes ? extrairEspecificacao(textoCortes, metrosAtuais, "M") : null;
    const temMedidasAvulsas = Boolean(specObs && specObs.variacoes && specObs.variacoes.length > 1);

    const pecasAbsurdas = pecasAtuais >= 400 && metrosAtuais > 0 && metrosAtuais < 300 && (pecasAtuais / metrosAtuais) > 5;
    const precisaReparoPecas = pecasAbsurdas && temMedidasAvulsas;

    const metrosSugeridos = sanitizarMetrosAnormais(o);
    if ((metrosSugeridos !== null && metrosSugeridos >= 0) || precisaReparoPecas) {
      const novosMetros = Number((metrosSugeridos !== null ? metrosSugeridos : (specObs?.metragem_total || metrosAtuais)).toFixed(2));
      const mmAtual = Number(o.metragem_mm) || 0;
      let compMmNovo = mmAtual;

      // Corrige escala de mm se tinha zero extra
      if ((prodStr.includes("CUMEEIRA") || o.maquina === "CUMEEIRA") && mmAtual >= 10000) {
        compMmNovo = 1000;
      } else if (mmAtual >= 15000 && mmAtual % 10 === 0 && (mmAtual / 10) <= 14000) {
        compMmNovo = mmAtual / 10;
      }

      // 🛡️ Verifica se há variações completas na observação/descrição (ex: 5 X 10400 M / 10 X 4500 M ou 11 cortes em mm)
      const temVariacoesMultiplas = Boolean(specObs && specObs.variacoes && specObs.variacoes.length > 1 && Math.abs(specObs.metragem_total - novosMetros) < 1.0);

      // Calcula peças coerentes com a metragem real
      let pecasNovas = Number(o.quantidade) || Number(o.metros) || 1;
      if (temVariacoesMultiplas) {
        pecasNovas = specObs.quantidade;
        compMmNovo = specObs.comprimento_mm;
      } else if (compMmNovo > 0) {
        pecasNovas = Math.max(1, Math.round(novosMetros / (compMmNovo / 1000)));
      }

      const pesoCalculadoFisico = Number(calcKgDeMetros(novosMetros, espessura, largMm).toFixed(1));
      // Se pesoAtual foi inflado pelo erro de metros ao quadrado (ex: 5856kg para 139m), restaura peso físico real
      const novoKg = (pesoAtual > 0 && pesoAtual <= pesoCalculadoFisico * 2.2) ? pesoAtual : pesoCalculadoFisico;

      const varsFinal = temVariacoesMultiplas ? specObs.variacoes : [{
        qty: pecasNovas,
        mm: compMmNovo,
        m: +(compMmNovo / 1000).toFixed(3),
        total_m: novosMetros,
      }];

      const payload = {
        metros_retificados: novosMetros,
        metros_totais: novosMetros,
        metros: pecasNovas,
        quantidade: pecasNovas,
        quantidade_telhas: novosMetros,
        metragem_planejada: novosMetros,
        metragem_mm: compMmNovo,
        kg_total: novoKg,
        peso_kg: novoKg,
        retificado_manualmente: true,
        variacoes_telhas: JSON.stringify(varsFinal),
      };

      try {
        await base44.entities.Pedido.update(o.id, payload);
        corrigidas++;
        console.log(`[AutoReparoMetragens] Ordem #${o.numero_pedido || o.id} restaurada para ${novosMetros}m (${pecasNovas} pçs x ${compMmNovo}mm, ${novoKg}kg).`);
      } catch (err) {
        console.warn(`[AutoReparoMetragens] Falha ao atualizar ordem ${o.id}:`, err);
      }
    }
  }

  return corrigidas;
}