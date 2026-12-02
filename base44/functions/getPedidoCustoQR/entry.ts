import { createClientFromRequest } from 'npm:@base44/sdk@0.8.31';

const CHAVE_QR_CUSTO = "qr_custo_etiqueta";

const PADROES = {
  aco_gl_kg: 7.2,
  aco_gv_kg: 7.1,
  aco_pp_kg: 8.65,
  aco_ff_kg: 6.8,
  aco_fq_kg: 6.7,
  aco_padrao_kg: 7.2,
  ipi_aco_pct: 3.25,
  eps_30mm_m: 13.5,
  eps_50mm_m: 19.5,
  eps_bandeja_m: 14.5,
  cola_pu_m: 4.2,
  operacional_hora: 60.0,
  operacional_metro: 0.85,
  custo_hora_maquina_cd: 85.0,
};

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function verificarSenha(senhaDigitada: string, senhaHashArmazenado: string): Promise<boolean> {
  if (!senhaHashArmazenado || !senhaHashArmazenado.includes(":")) return false;
  const idx = senhaHashArmazenado.indexOf(":");
  const saltHex = senhaHashArmazenado.slice(0, idx);
  const hashEsperado = senhaHashArmazenado.slice(idx + 1);
  if (!saltHex || !hashEsperado) return false;
  const encoded = new TextEncoder().encode(`${saltHex}:${senhaDigitada}`);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  const hashCalculado = toHex(digest);
  return timingSafeEqualStr(hashCalculado, hashEsperado);
}

function normalizarNumeroPedido(raw: unknown): string {
  return String(raw || "")
    .trim()
    .replace(/^#+/, "")
    .toUpperCase();
}

function parseNumero(val: unknown): number {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (val === null || val === undefined || val === "") return 0;
  const limpo = String(val)
    .replace(/R\$/gi, "")
    .replace(/\s+/g, "")
    .trim();
  // Trata "1.234,56" ou "1234.56"
  const normalizado = limpo.includes(",") && limpo.includes(".")
    ? limpo.replace(/\./g, "").replace(",", ".")
    : limpo.replace(",", ".");
  const n = parseFloat(normalizado);
  return Number.isFinite(n) ? n : 0;
}

function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function round4(n: number): number {
  return Math.round((Number(n) || 0) * 10000) / 10000;
}

function parseItensOdoo(ofItem: any): any[] {
  if (!ofItem) return [];
  if (Array.isArray(ofItem.itens)) return ofItem.itens;
  if (typeof ofItem.itens_json === "string" && ofItem.itens_json.trim()) {
    try {
      const parsed = JSON.parse(ofItem.itens_json);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      return [];
    }
  }
  return [];
}

function calcularMetrosOp(ordem: any): number {
  if (!ordem) return 0;
  if (Array.isArray(ordem.variacoes_telhas) && ordem.variacoes_telhas.length > 0) {
    const soma = ordem.variacoes_telhas.reduce(
      (acc: number, v: any) => acc + parseNumero(v?.qtd) * parseNumero(v?.comprimento),
      0
    );
    if (soma > 0) return round2(soma);
  }
  if (typeof ordem.variacoes_telhas === "string" && ordem.variacoes_telhas.trim()) {
    try {
      const arr = JSON.parse(ordem.variacoes_telhas);
      if (Array.isArray(arr) && arr.length > 0) {
        const soma = arr.reduce(
          (acc: number, v: any) => acc + parseNumero(v?.qtd) * parseNumero(v?.comprimento),
          0
        );
        if (soma > 0) return round2(soma);
      }
    } catch {}
  }
  const metragemDireta = parseNumero(ordem.metros || ordem.metragem || ordem.metros_lineares || ordem.total_metros);
  if (metragemDireta > 0) return round2(metragemDireta);

  const qtd = parseNumero(ordem.qtd_telhas || ordem.quantidade);
  const comp = parseNumero(ordem.comp_telhas || ordem.comprimento || ordem.comprimento_m);
  if (qtd > 0 && comp > 0) return round2(qtd * comp);

  const compMm = parseNumero(ordem.comprimento_mm);
  if (qtd > 0 && compMm > 0) return round2((qtd * compMm) / 1000);

  return 0;
}

function calcularKgOp(ordem: any): number {
  if (!ordem) return 0;
  const candidatos = [
    ordem.kg_consumido,
    ordem.peso_real_kg,
    ordem.peso_kg,
    ordem.kg_total,
    ordem.kg_estimado,
    ordem.kg,
    ordem.peso_estimado,
  ];
  for (const c of candidatos) {
    const n = parseNumero(c);
    if (n > 0) return round2(n);
  }
  const kgSup = parseNumero(ordem.kg_superior);
  const kgInf = parseNumero(ordem.kg_inferior);
  const kgSec = parseNumero(ordem.kg_secundaria);
  const soma = kgSup + kgInf + kgSec;
  return soma > 0 ? round2(soma) : 0;
}

function montarParametrosCusto(paramFilial: any) {
  const p = paramFilial || {};
  const colaPreco = parseNumero(p.cola_preco_kg);
  const colaConsumo = parseNumero(p.cola_consumo_kg_m);
  const colaFator = parseNumero(p.cola_fator_sanduiche) || 2;
  const colaPuM = colaPreco > 0 && colaConsumo > 0 ? round2(colaPreco * colaConsumo * colaFator) : PADROES.cola_pu_m;

  return {
    aco_gl_kg: parseNumero(p.aco_gl_kg) || PADROES.aco_gl_kg,
    aco_gv_kg: parseNumero(p.aco_gv_kg) || PADROES.aco_gv_kg,
    aco_pp_kg: parseNumero(p.aco_pp_kg) || PADROES.aco_pp_kg,
    aco_ff_kg: PADROES.aco_ff_kg,
    aco_fq_kg: PADROES.aco_fq_kg,
    aco_padrao_kg: parseNumero(p.aco_gl_kg) || PADROES.aco_padrao_kg,
    ipi_aco_pct: p.ipi_aco_pct !== undefined && p.ipi_aco_pct !== null ? parseNumero(p.ipi_aco_pct) : PADROES.ipi_aco_pct,
    eps_30mm_m: parseNumero(p.eps_30mm_m) || PADROES.eps_30mm_m,
    eps_50mm_m: parseNumero(p.eps_50mm_m) || PADROES.eps_50mm_m,
    eps_bandeja_m: parseNumero(p.eps_bandeja_m) || PADROES.eps_bandeja_m,
    cola_pu_m: colaPuM,
    operacional_hora: parseNumero(p.operacional_hora) || PADROES.operacional_hora,
    operacional_metro: parseNumero(p.operacional_metro) || PADROES.operacional_metro,
    custo_hora_maquina_cd: parseNumero(p.custo_hora_maquina_cd) || PADROES.custo_hora_maquina_cd,
  };
}

function apurarCustoItem(ordem: any, bobinaMap: Record<string, any>, params: ReturnType<typeof montarParametrosCusto>, isCD = false) {
  const metros = calcularMetrosOp(ordem);
  const kgGravado = calcularKgOp(ordem);

  const bobId =
    ordem.bobina_id ||
    ordem.bobina_superior_id ||
    ordem.bobina_inferior_id ||
    null;
  const bobObj = bobId && bobinaMap[bobId] ? bobinaMap[bobId] : null;

  let custoKgBase = params.aco_padrao_kg;
  let origemCustoAco = "Tabela padrão da filial";

  if (bobObj) {
    const raw = bobObj.custo ?? bobObj.custo_kg;
    const num = parseNumero(raw);
    if (num > 0) {
      custoKgBase = num;
      origemCustoAco = `Bobina real ${bobObj.codigo || ""}`.trim();
    } else if (parseNumero(bobObj.custo_total) > 0 && parseNumero(bobObj.peso_kg) > 0) {
      custoKgBase = round4(parseNumero(bobObj.custo_total) / parseNumero(bobObj.peso_kg));
      origemCustoAco = `NF da bobina ${bobObj.codigo || ""}`.trim();
    }
  } else {
    const texto = `${ordem.produto || ""} ${ordem.modelo || ""} ${ordem.descricao || ""} ${ordem.cor || ""} ${ordem.bobina_superior || ""} ${ordem.bobina_descricao || ""}`.toUpperCase();
    if (texto.includes("PINTAD") || texto.includes("BRANC") || texto.includes("PRE-PINT") || texto.includes("PP")) {
      custoKgBase = params.aco_pp_kg;
      origemCustoAco = "Tabela Pré-Pintado (filial)";
    } else if (texto.includes("GALVALUME") || texto.includes("GL") || texto.includes("ZINCALUME")) {
      custoKgBase = params.aco_gl_kg;
      origemCustoAco = "Tabela Galvalume (filial)";
    } else if (texto.includes("GALVANIZAD") || texto.includes("GV")) {
      custoKgBase = params.aco_gv_kg;
      origemCustoAco = "Tabela Galvanizado (filial)";
    } else if (texto.includes("FF")) {
      custoKgBase = params.aco_ff_kg;
      origemCustoAco = "Tabela Fina a Frio";
    } else if (texto.includes("FQ")) {
      custoKgBase = params.aco_fq_kg;
      origemCustoAco = "Tabela Fina a Quente";
    }
  }

  const aliquotaIpi = params.ipi_aco_pct;
  const valorIpiKg = round4(custoKgBase * (aliquotaIpi / 100));
  const custoKgAco = round4(custoKgBase + valorIpiKg);

  const prod = String(ordem.produto || ordem.modelo || ordem.tipo_peca || "").toUpperCase();
  const maq = String(ordem.maquina || "").toUpperCase();
  const isBobininha = /(bobininha|bobina|fita|desbobinador)/i.test(`${prod} ${maq}`);
  const isCumeeira = prod.includes("CUMEEIRA") || maq === "CUMEEIRA";
  const largMm = isBobininha ? 300 : isCumeeira ? 600 : 1200;
  const espessura = parseNumero(ordem.espessura || ordem.chapa || ordem.espessura_exigida) || 0.43;

  const kgTeorico = metros > 0 ? Math.round(metros * (espessura * 7.85 * (largMm / 1000)) * 10) / 10 : 0;
  let kgAco = kgGravado;
  let discrepanciaPeso = false;

  if (!isCD && metros > 0 && kgTeorico > 0) {
    if (kgGravado > kgTeorico * 2.5 || (kgGravado > 0 && kgGravado < kgTeorico * 0.35)) {
      discrepanciaPeso = true;
      if (!ordem.peso_confirmado_balanca) {
        kgAco = kgTeorico;
      }
    }
  }
  if (kgAco <= 0 && kgTeorico > 0) {
    kgAco = kgTeorico;
  }

  const custoAco = round2(kgAco * custoKgAco);

  // EPS / Isopor + Cola PU (Telhas termoacústicas)
  const isTermoacustica = !isCD && (/(EPS|ISOPOR|SANDU|TERMO|MANTA|COLAGEM)/i.test(`${prod} ${ordem.modelo || ""}`) || maq === "COLAGEM");
  let custoEps = 0;
  let custoCola = 0;
  if (isTermoacustica && metros > 0) {
    const txtEps = `${prod} ${ordem.modelo || ""} ${ordem.descricao || ""}`.toUpperCase();
    const is50mm = txtEps.includes("50MM") || txtEps.includes("50 MM") || txtEps.includes("EPS50") || txtEps.includes("EPS 50");
    const is30mm = txtEps.includes("30MM") || txtEps.includes("30 MM") || txtEps.includes("EPS30") || txtEps.includes("EPS 30");
    const valorMetroEps = is50mm ? params.eps_50mm_m : is30mm ? params.eps_30mm_m : params.eps_bandeja_m;
    custoEps = round2(metros * valorMetroEps);

    const isColagem =
      txtEps.includes("SANDU") ||
      txtEps.includes("COLAGEM") ||
      txtEps.includes("TELHA + EPS + TELHA") ||
      maq === "COLAGEM";
    if (isColagem) {
      custoCola = round2(metros * params.cola_pu_m);
    }
  }

  // Operacional
  let custoOperacional = 0;
  const tempoSegundos = parseNumero(ordem.tempo_producao_segundos);
  const taxaHora = isCD ? params.custo_hora_maquina_cd : params.operacional_hora;
  if (tempoSegundos > 0) {
    custoOperacional = round2((tempoSegundos / 3600) * taxaHora);
  } else if (metros > 0) {
    custoOperacional = round2(metros * params.operacional_metro);
  } else if (isCD && kgAco > 0) {
    // Estimativa conservadora para C&D sem cronômetro
    custoOperacional = round2(kgAco * 0.65);
  }

  const custoMateriaPrima = round2(custoAco + custoEps + custoCola);
  const custoTotal = round2(custoMateriaPrima + custoOperacional);
  const custoPorMetro = metros > 0 ? round2(custoTotal / metros) : 0;
  const custoPorKg = kgAco > 0 ? round2(custoTotal / kgAco) : 0;

  const bobinaCodigo =
    bobObj?.codigo ||
    ordem.bobina_numero ||
    ordem.bobina_superior ||
    ordem.bobina_descricao ||
    "";

  return {
    id: ordem.id || null,
    setor: isCD ? "Corte & Dobra" : "Telhas",
    produto: ordem.modelo || ordem.produto || ordem.tipo_peca || ordem.desenvolvimento_descricao || "Produto",
    descricao: ordem.descricao || ordem.observacoes || ordem.dimensoes_livres || "",
    of_nome: ordem.of_nome || "",
    maquina: ordem.maquina || (isCD ? "Corte & Dobra" : "Telhas"),
    operador: ordem.operador || ordem.finalizado_por || ordem.concluido_por || "",
    status: ordem.status || "",
    metros,
    kgAco,
    kgGravado,
    kgTeorico,
    discrepanciaPeso,
    espessura,
    bobinaCodigo,
    origemCustoAco,
    custoKgBase,
    aliquotaIpi,
    valorIpiKg,
    custoKgAco,
    custoAco,
    custoEps,
    custoCola,
    custoOperacional,
    custoMateriaPrima,
    custoTotal,
    custoPorMetro,
    custoPorKg,
    tempoSegundos,
    isTermoacustica,
    item_idx: ordem.item_idx ?? null,
    of_odoo_id: ordem.of_odoo_id || null,
    pedido_odoo_id: ordem.pedido_odoo_id || null,
  };
}

Deno.serve(async (req) => {
  try {
    const base44 = createClientFromRequest(req);

    let body: any = {};
    try {
      body = await req.json();
    } catch {
      body = {};
    }

    const url = new URL(req.url);
    const acao = String(body?.acao || url.searchParams.get("acao") || "consultar").trim().toLowerCase();

    const configs = await base44.asServiceRole.entities.ConfiguracaoSegurancaQR.filter(
      { chave: CHAVE_QR_CUSTO },
      "-updated_date",
      5
    ).catch(() => []);
    const configAtual = Array.isArray(configs) && configs.length > 0 ? configs[0] : null;
    const configurada = Boolean(configAtual?.senha_hash);

    if (acao === "verificar_configuracao") {
      return Response.json({ configurada });
    }

    if (!configurada) {
      return Response.json(
        {
          error: "Acesso bloqueado: a senha do QR Code de Custos ainda não foi cadastrada. Solicite ao Admin ou Gestor para definir em Configurações.",
          codigo: "SENHA_NAO_CONFIGURADA",
          configurada: false,
        },
        { status: 423 }
      );
    }

    const senhaDigitada = String(body?.senha || "").trim();
    if (!senhaDigitada) {
      return Response.json(
        { error: "Informe a senha gerencial para acessar os custos de produção.", codigo: "SENHA_OBRIGATORIA" },
        { status: 401 }
      );
    }

    const senhaValida = await verificarSenha(senhaDigitada, String(configAtual.senha_hash));
    if (!senhaValida) {
      return Response.json(
        { error: "Senha incorreta. Tente novamente.", codigo: "SENHA_INCORRETA" },
        { status: 401 }
      );
    }

    // ✅ Senha validada no servidor! Agora busca os dados do pedido e calcula os custos reais.
    const pedidoParam = normalizarNumeroPedido(body?.pedido || url.searchParams.get("pedido"));
    const ofParam = String(body?.of || url.searchParams.get("of") || "").trim();
    const itemParam = parseInt(String(body?.item || url.searchParams.get("item") || "0"), 10) || 0;
    const volParam = String(body?.vol || url.searchParams.get("vol") || "").trim();

    if (!pedidoParam) {
      return Response.json({ error: "Número do pedido não informado no QR Code." }, { status: 400 });
    }

    // Busca OFs do pedido em PedidoOdoo (testa com e sem # e variação exata)
    const tentativas = Array.from(new Set([pedidoParam, `#${pedidoParam}`]));
    let ofsOdoo: any[] = [];
    for (const num of tentativas) {
      const encontrados = await base44.asServiceRole.entities.PedidoOdoo.filter(
        { numero_pedido: num },
        "-created_date",
        100
      ).catch(() => []);
      if (Array.isArray(encontrados) && encontrados.length > 0) {
        ofsOdoo = ofsOdoo.concat(encontrados);
      }
    }
    // Deduplica por id
    const seenOf = new Set<string>();
    ofsOdoo = ofsOdoo.filter((o) => {
      if (!o?.id || seenOf.has(o.id)) return false;
      seenOf.add(o.id);
      return true;
    });

    // Busca OPs de Telhas (Pedido) e Corte & Dobra (OrdemMaquinaCD + OrdemDesbobinadeira)
    let opsTelhas: any[] = [];
    let opsCDMaquina: any[] = [];
    let opsCDDesbob: any[] = [];

    for (const num of tentativas) {
      const t = await base44.asServiceRole.entities.Pedido.filter({ numero_pedido: num }, "-created_date", 100).catch(() => []);
      if (Array.isArray(t)) opsTelhas = opsTelhas.concat(t);

      const m = await base44.asServiceRole.entities.OrdemMaquinaCD.filter({ numero_pedido: num }, "-created_date", 100).catch(() => []);
      if (Array.isArray(m)) opsCDMaquina = opsCDMaquina.concat(m);

      const d = await base44.asServiceRole.entities.OrdemDesbobinadeira.filter({ numero_pedido: num }, "-created_date", 100).catch(() => []);
      if (Array.isArray(d)) opsCDDesbob = opsCDDesbob.concat(d);
    }

    const dedup = (arr: any[]) => {
      const s = new Set<string>();
      return arr.filter((x) => {
        if (!x?.id || s.has(x.id)) return false;
        s.add(x.id);
        return true;
      });
    };
    opsTelhas = dedup(opsTelhas).filter((x) => String(x.status || "").toLowerCase() !== "cancelado");
    opsCDMaquina = dedup(opsCDMaquina).filter((x) => String(x.status || "").toLowerCase() !== "cancelado");
    opsCDDesbob = dedup(opsCDDesbob).filter((x) => String(x.status || "").toLowerCase() !== "cancelado");

    if (ofsOdoo.length === 0 && opsTelhas.length === 0 && opsCDMaquina.length === 0 && opsCDDesbob.length === 0) {
      return Response.json(
        { error: `Pedido #${pedidoParam} não encontrado no sistema.` },
        { status: 404 }
      );
    }

    // Filial do pedido + parâmetros gerenciais da filial
    const refPrincipal = ofsOdoo[0] || opsTelhas[0] || opsCDMaquina[0] || opsCDDesbob[0];
    const unidade = String(refPrincipal?.unidade || "Matriz AJL").trim();

    let paramFilial: any = null;
    try {
      const paramsList = await base44.asServiceRole.entities.ParametroGerenciaTelha.filter({ unidade }, "-updated_date", 5);
      if (Array.isArray(paramsList) && paramsList.length > 0) {
        paramFilial = paramsList[0];
      }
    } catch {}
    const paramsCusto = montarParametrosCusto(paramFilial);

    // Coleta apenas os IDs de bobinas realmente usadas nessas OPs
    const bobinaIds = new Set<string>();
    [...opsTelhas, ...opsCDMaquina, ...opsCDDesbob].forEach((op) => {
      [op.bobina_id, op.bobina_superior_id, op.bobina_inferior_id, op.bobina_secundaria_id].forEach((bid) => {
        if (bid) bobinaIds.add(String(bid));
      });
    });

    const bobinaMap: Record<string, any> = {};
    await Promise.all(
      Array.from(bobinaIds).map(async (bid) => {
        try {
          const b = await base44.asServiceRole.entities.Bobina.get(bid);
          if (b?.id) bobinaMap[b.id] = b;
        } catch {}
      })
    );

    // Apura cada OP real
    const itensCustos: any[] = [];
    for (const op of opsTelhas) {
      itensCustos.push(apurarCustoItem(op, bobinaMap, paramsCusto, false));
    }
    for (const op of opsCDMaquina) {
      itensCustos.push(apurarCustoItem(op, bobinaMap, paramsCusto, true));
    }
    for (const op of opsCDDesbob) {
      itensCustos.push(apurarCustoItem(op, bobinaMap, paramsCusto, true));
    }

    // Fallback: se o pedido só existir em PedidoOdoo (sem OP criada nos galpões), estima a partir dos itens do PedidoOdoo
    if (itensCustos.length === 0 && ofsOdoo.length > 0) {
      for (const ofItem of ofsOdoo) {
        const subItens = parseItensOdoo(ofItem);
        if (subItens.length > 0) {
          subItens.forEach((it, idx) => {
            itensCustos.push(
              apurarCustoItem(
                {
                  id: `${ofItem.id}_i${idx}`,
                  of_nome: ofItem.of_nome || "",
                  of_odoo_id: ofItem.of_odoo_id || null,
                  pedido_odoo_id: ofItem.id,
                  item_idx: idx,
                  produto: it.produto || it.nome || "Produto",
                  modelo: it.produto || it.nome || "",
                  descricao: it.descricao || it.medida || "",
                  maquina: it.maquina || ofItem.categoria || "PCP",
                  espessura: it.espessura || it.chapa,
                  cor: it.cor || "",
                  quantidade: it.quantidade,
                  metros: it.unidade === "m" || it.unidade === "M" ? it.quantidade : 0,
                  peso_kg: it.peso_kg || 0,
                  status: ofItem.status || "concluido",
                },
                bobinaMap,
                paramsCusto,
                String(it.categoria || ofItem.categoria || "").toLowerCase().includes("corte")
              )
            );
          });
        } else {
          itensCustos.push(
            apurarCustoItem(
              {
                id: ofItem.id,
                of_nome: ofItem.of_nome || "",
                produto: ofItem.descricao || ofItem.of_nome || `Pedido #${pedidoParam}`,
                maquina: ofItem.categoria || "PCP",
                peso_kg: ofItem.peso_total || ofItem.peso_kg || 0,
                metros: ofItem.metros_total || 0,
                status: ofItem.status || "concluido",
              },
              bobinaMap,
              paramsCusto,
              false
            )
          );
        }
      }
    }

    // Totais consolidados do pedido inteiro
    const totais = itensCustos.reduce(
      (acc, it) => ({
        custoTotal: round2(acc.custoTotal + it.custoTotal),
        custoAco: round2(acc.custoAco + it.custoAco),
        custoEps: round2(acc.custoEps + it.custoEps),
        custoCola: round2(acc.custoCola + it.custoCola),
        custoOperacional: round2(acc.custoOperacional + it.custoOperacional),
        custoMateriaPrima: round2(acc.custoMateriaPrima + it.custoMateriaPrima),
        kgAco: round2(acc.kgAco + it.kgAco),
        metros: round2(acc.metros + it.metros),
        tempoSegundos: acc.tempoSegundos + (it.tempoSegundos || 0),
      }),
      {
        custoTotal: 0,
        custoAco: 0,
        custoEps: 0,
        custoCola: 0,
        custoOperacional: 0,
        custoMateriaPrima: 0,
        kgAco: 0,
        metros: 0,
        tempoSegundos: 0,
      }
    );

    // Valor de venda do pedido (pega maior valor consolidado nas OFs/OPs para não duplicar por OF)
    let precoVenda = 0;
    const valoresOdoo = ofsOdoo
      .map((o) => parseNumero(o.valor_total || o.total_geral || o.valor_venda))
      .filter((v) => v > 0);
    if (valoresOdoo.length > 0) {
      // Se todas as OFs repetem o mesmo valor_total do pedido de venda, usa o máximo (evita multiplicar por N OFs)
      const unicos = Array.from(new Set(valoresOdoo.map((v) => round2(v))));
      precoVenda = unicos.length === 1 ? unicos[0] : round2(Math.max(...valoresOdoo));
    } else {
      const valoresOps = [...opsTelhas, ...opsCDMaquina, ...opsCDDesbob]
        .map((o) => parseNumero(o.valor_total || o.total_geral || o.valor_venda))
        .filter((v) => v > 0);
      if (valoresOps.length > 0) {
        precoVenda = round2(Math.max(...valoresOps));
      }
    }

    const lucroBruto = precoVenda > 0 ? round2(precoVenda - totais.custoTotal) : null;
    const margemBrutaPct =
      precoVenda > 0 ? Math.round(((precoVenda - totais.custoTotal) / precoVenda) * 1000) / 10 : null;

    // Identifica item destacado da etiqueta
    let itemDestaqueIndex = 0;
    if (itensCustos.length > 1) {
      if (ofParam) {
        const matchOf = itensCustos.findIndex(
          (it) =>
            String(it.of_nome || "").toLowerCase() === ofParam.toLowerCase() &&
            (itemParam <= 0 || Number(it.item_idx ?? -1) === itemParam - 1)
        );
        if (matchOf >= 0) itemDestaqueIndex = matchOf;
      }
      if (itemDestaqueIndex === 0 && itemParam > 0 && itemParam <= itensCustos.length) {
        itemDestaqueIndex = itemParam - 1;
      }
    }

    return Response.json({
      pedido: {
        numero_pedido: pedidoParam,
        cliente_nome: refPrincipal?.cliente_nome || refPrincipal?.cliente || "Cliente não informado",
        vendedor_nome: refPrincipal?.vendedor_nome || refPrincipal?.vendedor || "",
        unidade,
        data_entrega: refPrincipal?.data_entrega || refPrincipal?.data || "",
        of_consultada: ofParam || null,
        item_consultado: itemParam || null,
        vol_consultado: volParam || null,
        qtd_ofs: ofsOdoo.length,
        qtd_ops: itensCustos.length,
      },
      resumoFinanceiro: {
        ...totais,
        custoPorMetro: totais.metros > 0 ? round2(totais.custoTotal / totais.metros) : 0,
        custoPorKg: totais.kgAco > 0 ? round2(totais.custoTotal / totais.kgAco) : 0,
        aliquotaIpi: paramsCusto.ipi_aco_pct,
        precoVenda,
        lucroBruto,
        margemBrutaPct,
      },
      itemDestaqueIndex,
      itens: itensCustos,
      consultadoEm: new Date().toISOString(),
    });
  } catch (error: any) {
    return Response.json(
      { error: error?.message || "Erro interno ao apurar custos do pedido." },
      { status: 500 }
    );
  }
});
