const SENTINELAS_INVALIDAS = new Set([
  '',
  'NT',
  'N/T',
  'S/N',
  'SN',
  'SEM NUMERO',
  'SEM NÚMERO',
  'NONE',
  'NULL',
  'UNDEFINED',
  '-',
  '—',
]);

const PREFIXO_ORDEM_FABRICACAO = /^(?:WH\/MO|MO\/|OF[\s/-])/;

export function ehAssinaturaPdf(bytes: Uint8Array | null | undefined): boolean {
  if (!bytes || bytes.length < 5) return false;
  return (
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 && // F
    bytes[4] === 0x2d    // -
  );
}

export function ehUrlPdfValida(url: unknown): url is string {
  if (typeof url !== 'string') return false;
  const limpa = url.trim();
  if (!limpa) return false;
  return (
    limpa.startsWith('https://') ||
    limpa.startsWith('http://') ||
    limpa.toLowerCase().startsWith('data:application/pdf')
  );
}

/**
 * Extrai a chave numérica canônica de um número de pedido de venda.
 * Trata formatos como "SO05129", "S5129", "S05129-01", "#05129", "302304".
 * Rejeita explicitamente sentinelas ("NT") e códigos de OF ("WH/MO/080", "OF 456").
 */
export function chavePedidoPdf(valor: unknown): string {
  const bruto = String(valor ?? '').trim().toUpperCase();
  const semHash = bruto.replace(/^#+\s*/, '').trim();
  if (!semHash || SENTINELAS_INVALIDAS.has(semHash)) return '';
  if (PREFIXO_ORDEM_FABRICACAO.test(semHash)) return '';

  const semPrefixo = semHash.replace(/^(?:PEDIDO|PED|SO|S)[\s.\-:/]*/, '').trim();
  if (!semPrefixo) return '';

  // Formato com ano explícito: ex. "SO-2026-283427" -> "283427"
  // Sufixos de revisão permitidos apenas com hífen ou barra de 1-2 dígitos (ex: -01, /2),
  // nunca ponto com 3 dígitos (ex: "5.129" ou "302.304" não pode truncar para "5" ou "302").
  const matchAno = semPrefixo.match(/^\d{4}-(\d{4,})(?:[-/]\d{1,2})?$/);
  const digitosPrincipais = matchAno
    ? matchAno[1]
    : (semPrefixo.match(/^(\d+)(?:[-/]\d{1,2})?$/)?.[1] ?? '');

  if (!digitosPrincipais) return '';
  const semZeros = digitosPrincipais.replace(/^0+/, '');
  return semZeros || '';
}

/**
 * Verifica se o nome do arquivo PDF enviado pelo Odoo contradiz explicitamente
 * o número de pedido informado (ex: pedido="S05129", arquivo="S05130.pdf").
 * Nomes genéricos sem código S/SO (ex: "report.pdf", "pedido.pdf") são aceitos.
 */
export function ehNomeArquivoConsistenteComPedido(nomeArquivo: unknown, pedido: unknown): boolean {
  const chaveAlvo = chavePedidoPdf(pedido);
  if (!chaveAlvo) return false;
  const nome = String(nomeArquivo ?? '').trim().toUpperCase();
  if (!nome) return true;

  const encontrados = [...nome.matchAll(/(?:^|[^A-Z0-9])(SO?-?\d{4,})(?:[^A-Z0-9]|$)/g)]
    .map((m) => chavePedidoPdf(m[1]))
    .filter(Boolean);

  if (encontrados.length === 0) return true;
  return encontrados.includes(chaveAlvo);
}

/**
 * Normaliza qualquer número de pedido válido para a forma canônica "S0xxxx"
 * (mínimo de 5 dígitos após "S"; números maiores como 6 dígitos preservam todos os dígitos).
 */
export function normalizarPedidoPdf(valor: unknown): string {
  const chave = chavePedidoPdf(valor);
  if (!chave) return '';
  return `S${chave.padStart(5, '0')}`;
}

/**
 * Gera variantes estritas do mesmo número de pedido para consulta em bases legadas
 * (somente no campo numero_pedido — nunca em odoo_id ou of_odoo_id).
 */
export function variantesNumeroPedido(valor: unknown): string[] {
  const chave = chavePedidoPdf(valor);
  if (!chave) return [];
  const canonico = `S${chave.padStart(5, '0')}`;
  const pad5 = chave.padStart(5, '0');
  const variantes = new Set<string>([
    canonico,
    chave,
    pad5,
    `S${chave}`,
    `SO${pad5}`,
    `SO${chave}`,
  ]);
  const bruto = String(valor ?? '').trim();
  if (bruto && chavePedidoPdf(bruto) === chave) {
    variantes.add(bruto);
    variantes.add(bruto.toUpperCase());
  }
  return Array.from(variantes);
}

/**
 * Retorna o número canônico Odoo de um item de rota.
 * Prioriza numero_odoo quando válido; se numero_odoo for "NT" ou vazio,
 * usa numero_pedido quando válido.
 */
export function numeroOdooRota(item: any): string {
  if (!item || typeof item !== 'object') return '';
  const candidatos = [item.numero_odoo, item.numero_pedido];
  for (const candidato of candidatos) {
    const canonico = normalizarPedidoPdf(candidato);
    if (canonico) return canonico;
  }
  return '';
}

/**
 * Verifica correspondência ESTRITA entre um item de rota e um número de pedido.
 * Nunca usa endsWith ou substring.
 */
export function itemCorrespondeAoPedido(item: any, pedido: unknown): boolean {
  const chaveAlvo = chavePedidoPdf(pedido);
  if (!chaveAlvo) return false;
  const chaveItem = chavePedidoPdf(numeroOdooRota(item));
  return Boolean(chaveItem && chaveItem === chaveAlvo);
}

export interface PdfResolvidoItem {
  url: string;
  nome: string;
  origem: 'rota' | 'pedido_pdf' | 'pedido_odoo' | null;
  canonico: string;
}

/**
 * Regra única de resolução de PDF usada pela tela e pelo gerador de Romaneio:
 * 1. Override/vínculo direto no item da rota (it.pdf_url)
 * 2. Entidade dedicada PedidoPdf (chave canônica S0xxxx)
 * 3. PedidoOdoo.pdf_pedido_url por correspondência estrita de numero_pedido
 * Nunca consulta croquis (anexo_1..10) nem fallback por Cliente/Vendedor.
 */
export function resolverPdfItem({
  item,
  mapaPedidoPdf = {},
  mapaPedidoOdoo = {},
}: {
  item: any;
  mapaPedidoPdf?: Record<string, any>;
  mapaPedidoOdoo?: Record<string, any>;
}): PdfResolvidoItem {
  const canonico = numeroOdooRota(item);
  const nomePadrao = canonico
    ? `${canonico}.pdf`
    : `Pedido_${String(item?.numero_pedido || 'sem_numero').trim()}.pdf`;

  if (ehUrlPdfValida(item?.pdf_url)) {
    return {
      url: item.pdf_url.trim(),
      nome: item.pdf_nome || nomePadrao,
      origem: 'rota',
      canonico,
    };
  }

  if (canonico) {
    const regPdf = mapaPedidoPdf?.[canonico];
    if (ehUrlPdfValida(regPdf?.pdf_url)) {
      return {
        url: regPdf.pdf_url.trim(),
        nome: regPdf.pdf_nome || nomePadrao,
        origem: 'pedido_pdf',
        canonico,
      };
    }

    const regOdoo = mapaPedidoOdoo?.[canonico];
    if (ehUrlPdfValida(regOdoo?.pdf_pedido_url)) {
      return {
        url: regOdoo.pdf_pedido_url.trim(),
        nome: regOdoo.pdf_pedido_nome || nomePadrao,
        origem: 'pedido_odoo',
        canonico,
      };
    }
  }

  return { url: '', nome: '', origem: null, canonico };
}

export interface EntradaRomaneio {
  item: any;
  canonico: string;
  identificador: string;
  pdf_url: string;
  pdf_nome: string;
  origem: PdfResolvidoItem['origem'];
}

export interface ConflitoPdfRomaneio {
  pedido: string;
  canonico: string;
  conflito_com: string;
  pdf_url: string;
}

export interface ResultadoDeduplicacaoRomaneio {
  incluir: EntradaRomaneio[];
  sem_pdf: string[];
  duplicados_ignorados: string[];
  conflitos_pdf: ConflitoPdfRomaneio[];
}

/**
 * Deduplica os itens do Romaneio na ordem do manifesto por número canônico e por pdf_url.
 * Garante que cada pedido e cada PDF saiam no máximo uma única vez.
 * Quando dois pedidos DISTINTOS apontam para a mesma pdf_url, o PDF não é duplicado
 * no documento, mas o conflito é registrado explicitamente em conflitos_pdf para alerta.
 */
export function deduplicarItensRomaneio(
  itens: any[],
  resolverFn: (item: any) => PdfResolvidoItem
): ResultadoDeduplicacaoRomaneio {
  const incluir: EntradaRomaneio[] = [];
  const sem_pdf: string[] = [];
  const duplicados_ignorados: string[] = [];
  const conflitos_pdf: ConflitoPdfRomaneio[] = [];

  const pedidosVistos = new Set<string>();
  const urlsVistas = new Map<string, string>();

  for (const item of Array.isArray(itens) ? itens : []) {
    const resolvido = resolverFn(item);
    const canonico = resolvido.canonico || numeroOdooRota(item);
    const identificador =
      canonico ||
      String(item?.numero_pedido || item?.numero_odoo || '').trim() ||
      'SEM_NUMERO';
    const chaveUnica = canonico || identificador.toUpperCase();

    if (chaveUnica && chaveUnica !== 'SEM_NUMERO') {
      if (pedidosVistos.has(chaveUnica)) {
        duplicados_ignorados.push(identificador);
        continue;
      }
      pedidosVistos.add(chaveUnica);
    }

    if (resolvido.url) {
      const pedidoAnterior = urlsVistas.get(resolvido.url);
      if (pedidoAnterior) {
        duplicados_ignorados.push(`${identificador} (PDF já incluído em #${pedidoAnterior})`);
        conflitos_pdf.push({
          pedido: identificador,
          canonico,
          conflito_com: pedidoAnterior,
          pdf_url: resolvido.url,
        });
        continue;
      }
      urlsVistas.set(resolvido.url, identificador);
      incluir.push({
        item,
        canonico,
        identificador,
        pdf_url: resolvido.url,
        pdf_nome: resolvido.nome,
        origem: resolvido.origem,
      });
    } else {
      sem_pdf.push(identificador);
    }
  }

  return { incluir, sem_pdf, duplicados_ignorados, conflitos_pdf };
}

const esperarPadrao = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Associa o PDF recebido a todas as rotas que contenham exatamente o pedido informado.
 * - Match estrito (sem endsWith ou substring).
 * - Paginação com cursor sem reenviar sort/fields a partir da página 2 (requisito do SDK Base44).
 * - Atualização otimista (CAS via updateMany) com retry e backoff para evitar race conditions.
 */
export async function associarPdfRotas(
  entidade: any,
  pedido: string,
  fileUrl: string,
  nomeOriginal: string,
  opcoes: { maxTentativas?: number; esperar?: (ms: number) => Promise<void> } = {}
) {
  const chave = chavePedidoPdf(pedido);
  const resultado = { atualizadas: 0, falhas: [] as string[] };
  if (!chave || !ehUrlPdfValida(fileUrl)) return resultado;

  const maxTentativas = opcoes.maxTentativas ?? 6;
  const esperar = opcoes.esperar ?? esperarPadrao;

  let cursor: string | null = null;
  let primeiraPagina = true;
  let paginasLidas = 0;
  const MAX_PAGINAS = 40;

  do {
    const cursorAtual = cursor;
    const opcoesPagina = primeiraPagina
      ? { sort: '-created_date', limit: 50, fields: ['id', 'itens_json'] }
      : { cursor: cursorAtual, limit: 50 };
    primeiraPagina = false;
    paginasLidas++;

    const pagina = await entidade.filter({ itens_json: { $regex: chave } }, opcoesPagina);
    const registros = Array.isArray(pagina?.items) ? pagina.items : Array.isArray(pagina) ? pagina : [];

    for (let i = 0; i < registros.length; i += 4) {
      await Promise.all(
        registros.slice(i, i + 4).map(async (original: any) => {
          let rota = original;
          for (let tentativa = 0; tentativa < maxTentativas; tentativa++) {
            let itens: any[] = [];
            try {
              itens = JSON.parse(rota?.itens_json || '[]');
            } catch {
              return;
            }
            if (!Array.isArray(itens) || !itens.some((item) => itemCorrespondeAoPedido(item, pedido))) {
              return;
            }

            const novos = itens.map((item) =>
              itemCorrespondeAoPedido(item, pedido)
                ? { ...item, pdf_url: fileUrl, pdf_nome: nomeOriginal }
                : item
            );
            const json = JSON.stringify(novos);
            if (json === rota.itens_json) {
              resultado.atualizadas++;
              return;
            }

            const gravacao = await entidade.updateMany(
              { id: rota.id, itens_json: rota.itens_json },
              { $set: { itens_json: json } }
            );
            if (gravacao?.updated === 1) {
              resultado.atualizadas++;
              return;
            }

            // Conflito de concorrência (outro callback atualizou itens_json): aguarda e relê antes de mesclar.
            const atrasoMs = 70 * (tentativa + 1) + Math.floor(Math.random() * 60);
            await esperar(atrasoMs);
            rota = await entidade.get(rota.id);
          }
          throw new Error(`Conflito persistente ao associar PDF na rota ${rota?.id || ''}.`);
        }).map(async (operacao: Promise<void>) => {
          try {
            await operacao;
          } catch (erro: any) {
            resultado.falhas.push(erro?.message || String(erro));
          }
        })
      );
    }

    const proximoCursor = pagina?.has_more && pagina?.next_cursor ? pagina.next_cursor : null;
    cursor = proximoCursor && proximoCursor !== cursorAtual && paginasLidas < MAX_PAGINAS ? proximoCursor : null;
  } while (cursor);

  return resultado;
}
