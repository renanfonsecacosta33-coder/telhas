import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';
import {
  executarBaixaBobinaDesbobinadeira,
  parseNumeroBr,
} from '../../shared/baixaBobinaCore.ts';

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);
    const user = await base44.auth.me().catch(() => null);
    const body = await req.json().catch(() => ({}));

    const ordem = body.data || body.ordem;
    const ordemId = body.event?.entity_id || body.ordem_id || ordem?.id;

    if (!ordem && !ordemId) {
      return Response.json({ error: 'Ordem não fornecida' }, { status: 400 });
    }

    // Sempre lê a versão mais fresca do servidor para garantir idempotência
    let o = ordemId
      ? await base44.asServiceRole.entities.OrdemDesbobinadeira.get(ordemId).catch(() => null)
      : null;
    if (!o && ordem) o = ordem;

    if (!o) {
      return Response.json({ error: 'Ordem não encontrada' }, { status: 404 });
    }

    if (o.status !== 'finalizado') {
      return Response.json({ success: true, message: 'Ordem não está finalizada' });
    }

    const usuario = String(user?.full_name || user?.name || user?.email || 'Desbobinadeira').trim();

    // 1. Baixa de Bobina com idempotência PRÓPRIA (separada da criação de ChapaCD!)
    const resBaixa = await executarBaixaBobinaDesbobinadeira(base44, o, { usuario });
    const descontos: any[] = [...(resBaixa.descontos || [])];
    const bobina = resBaixa.bobina;
    const pesoFinal = resBaixa.peso_calculado || 0;

    // 2. Idempotência separada para geração de ChapaCD
    const chapasExistentes = await base44.asServiceRole.entities.ChapaCD.filter({ ordem_id: o.id }).catch(() => []);
    if (chapasExistentes && chapasExistentes.length > 0) {
      return Response.json({
        success: true,
        message: resBaixa.kg_total_baixado > 0
          ? 'Chapa já existia e a baixa de KG da bobina foi concluída.'
          : 'Chapa já havia sido gerada para esta ordem.',
        chapa: chapasExistentes[0],
        descontos,
        kg_total_baixado: resBaixa.kg_total_baixado,
        sem_bobina: resBaixa.sem_bobina,
        aviso: resBaixa.aviso,
      });
    }

    // Gera código sequencial automático CH0001, CH0002...
    const todasChapas = await base44.asServiceRole.entities.ChapaCD.list("-created_date", 500).catch(() => []);
    let maxNum = 0;
    (todasChapas || []).forEach((c: any) => {
      const m = c.codigo && c.codigo.match(/^CH(\d+)$/i);
      if (m) {
        const n = parseInt(m[1], 10);
        if (n > maxNum) maxNum = n;
      }
    });
    const novoCodigo = `CH${String(maxNum + 1).padStart(4, "0")}`;

    let espessuraChapa: number | null = null;
    const rawEsp = o.espessura_utilizada || bobina?.espessura_real || bobina?.chapa;
    if (rawEsp != null) {
      const parsed = parseNumeroBr(rawEsp);
      if (parsed > 0) espessuraChapa = parsed;
    }

    const unidadeFabril = o.unidade || bobina?.unidade || "Matriz AJL";
    const larguraMm = parseNumeroBr(bobina?.largura_mm) || parseNumeroBr(o.largura_mm) || 1204;
    const qualidadeChapa = bobina?.qualidade || "GV";
    const materialChapa = bobina?.cor || bobina?.material || "Chapa lisa";

    const hist = [{
      data: new Date().toISOString(),
      usuario,
      motivo: parseNumeroBr(o.peso_real_balanca_kg) > 0
        ? "Criada com Pesagem Real na Balança"
        : "Criada com Peso Teórico (Fórmula Física)",
      qtd_antes: 0,
      qtd_depois: Number(o.quantidade) || 0,
      peso_kg: pesoFinal,
      foto_url: o.foto_finalizacao_url || null,
    }];

    const chapaCriada = await base44.asServiceRole.entities.ChapaCD.create({
      codigo: novoCodigo,
      unidade: unidadeFabril,
      origem: "desbobinadeira",
      ordem_id: o.id,
      bobina_id: o.bobina_id || (bobina ? bobina.id : null),
      bobina_descricao:
        o.bobina_descricao ||
        (bobina ? `[${bobina.codigo}] ${bobina.cor || ''} ${espessuraChapa ? espessuraChapa + 'mm' : ''}`.trim() : "Desbobinadeira"),
      qualidade: qualidadeChapa,
      material: materialChapa,
      espessura_mm: espessuraChapa,
      comprimento_mm: Number(o.comprimento_mm) || 0,
      largura_mm: larguraMm,
      quantidade_total: Number(o.quantidade) || 0,
      quantidade_disponivel: Number(o.quantidade) || 0,
      peso_kg: pesoFinal,
      destino: o.destino === "pedido_direto" ? "pedido_direto" : "estoque",
      numero_pedido: o.numero_pedido || null,
      cliente: o.cliente || null,
      data_corte: o.data_finalizacao || o.data || new Date().toISOString().split('T')[0],
      status: "disponivel",
      foto_finalizacao_url: o.foto_finalizacao_url || null,
      foto_pedido_url: o.foto_pedido_url || null,
      observacoes: o.observacoes || null,
      historico_movimentacoes: JSON.stringify(hist),
    });

    descontos.push({ tipo: 'chapa_cd_criada', id: chapaCriada.id, codigo: novoCodigo });

    if (o.destino === "pedido_direto" && o.guilhotina && chapaCriada?.id) {
      const chapaDesc = `${novoCodigo} — ${o.bobina_descricao || ""} ${o.comprimento_mm || 0}mm`.trim();
      const opCriada = await base44.asServiceRole.entities.OrdemMaquinaCD.create({
        data: o.data_finalizacao || o.data || new Date().toISOString().split('T')[0],
        unidade: unidadeFabril,
        maquina: o.guilhotina,
        chapa_cd_id: chapaCriada.id,
        chapa_descricao: chapaDesc,
        chapa_origem: "chaparia",
        tipo_peca: "Corte Guilhotina",
        dimensoes_livres: o.tamanho_corte_guilhotina ? `CORTE ${o.tamanho_corte_guilhotina}mm` : null,
        numero_pedido: o.numero_pedido || null,
        cliente: o.cliente || null,
        vendedor: o.vendedor || null,
        quantidade: Number(o.quantidade) || 0,
        status: "pendente",
        foto_pedido_url: o.foto_pedido_url || null,
        foto_material_url: o.foto_finalizacao_url || null,
        observacoes: o.observacoes
          ? `${o.observacoes}\n— OP gerada automaticamente pela Desbobinadeira (OP ${o.id.slice(-6).toUpperCase()})`
          : `OP gerada automaticamente pela Desbobinadeira (OP ${o.id.slice(-6).toUpperCase()})`,
      });
      descontos.push({ tipo: 'op_maquina_criada', id: opCriada.id, maquina: o.guilhotina });
    }

    return Response.json({
      success: true,
      chapa: chapaCriada,
      descontos,
      kg_total_baixado: resBaixa.kg_total_baixado,
      sem_bobina: resBaixa.sem_bobina,
      aviso: resBaixa.aviso,
    });
  } catch (error: any) {
    return Response.json({ error: error?.message || String(error) }, { status: 500 });
  }
});
