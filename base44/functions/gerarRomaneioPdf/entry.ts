import { createClientFromRequest } from 'npm:@base44/sdk@0.8.64';
import { PDFDocument } from 'npm:pdf-lib@1.17.1';
import {
  chavePedidoPdf,
  deduplicarItensRomaneio,
  ehAssinaturaPdf,
  ehUrlPdfValida,
  normalizarPedidoPdf,
  numeroOdooRota,
  resolverPdfItem,
  variantesNumeroPedido,
} from '../../shared/logisticaPdfCore.ts';

// A4 deitado em pontos: a foto da folha de rota ocupa a primeira página.
const A4 = { largura: 841.89, altura: 595.28 };
const MAX_BYTES = 25 * 1024 * 1024;

const ehPng = (b: Uint8Array) => b.length >= 4 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
const ehJpg = (b: Uint8Array) => b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

async function baixar(url: string): Promise<Uint8Array | null> {
  try {
    const resposta = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!resposta.ok) return null;
    const bytes = new Uint8Array(await resposta.arrayBuffer());
    return bytes.length > 0 && bytes.length <= MAX_BYTES ? bytes : null;
  } catch {
    return null;
  }
}

/**
 * Monta o romaneio de impressão de uma rota: foto original da rota na
 * primeira página e, em seguida, os PDFs oficiais dos pedidos na ordem do manifesto,
 * lidos da fonte unificada (item.pdf_url -> PedidoPdf -> PedidoOdoo estrito) e
 * sempre deduplicados por número canônico e URL.
 */
export default async function (req: Request): Promise<Response> {
  try {
    const base44 = createClientFromRequest(req);
    const usuario = await base44.auth
      .me()
      .catch((e: any) => (e?.status === 401 ? null : Promise.reject(e)));
    if (!usuario) return Response.json({ error: 'Não autenticado' }, { status: 401 });

    const { rota_id } = await req.json().catch(() => ({}));
    if (!rota_id) return Response.json({ error: 'rota_id é obrigatório' }, { status: 400 });

    const rota = await base44.entities.RotaEntrega.get(rota_id).catch((e: any) =>
      e?.status === 404 ? null : Promise.reject(e)
    );
    if (!rota) return Response.json({ error: 'Rota não encontrada' }, { status: 404 });

    let itens: any[] = [];
    try {
      itens = JSON.parse(rota.itens_json || '[]');
    } catch {
      itens = [];
    }

    const canonicos = [...new Set(itens.map(numeroOdooRota).filter(Boolean))];
    const todasVariantes = [...new Set(canonicos.flatMap((c) => variantesNumeroPedido(c)))];

    const [regsPdf, regsOdoo] = await Promise.all([
      canonicos.length > 0
        ? base44.asServiceRole.entities.PedidoPdf.filter(
            { numero_pedido: { $in: canonicos } },
            '-updated_date',
            200
          ).catch(() => [])
        : Promise.resolve([]),
      todasVariantes.length > 0
        ? base44.asServiceRole.entities.PedidoOdoo.filter(
            { numero_pedido: { $in: todasVariantes } },
            '-created_date',
            300
          ).catch(() => [])
        : Promise.resolve([]),
    ]);

    const mapaPedidoPdf: Record<string, any> = {};
    for (const reg of Array.isArray(regsPdf) ? regsPdf : []) {
      const canonico = normalizarPedidoPdf(reg?.numero_pedido);
      if (canonico && ehUrlPdfValida(reg?.pdf_url) && !mapaPedidoPdf[canonico]) {
        mapaPedidoPdf[canonico] = reg;
      }
    }

    const chavesAlvo = new Set(canonicos.map(chavePedidoPdf).filter(Boolean));
    const mapaPedidoOdoo: Record<string, any> = {};
    for (const reg of Array.isArray(regsOdoo) ? regsOdoo : []) {
      const chaveReg = chavePedidoPdf(reg?.numero_pedido);
      if (!chaveReg || !chavesAlvo.has(chaveReg) || !ehUrlPdfValida(reg?.pdf_pedido_url)) continue;
      const canonico = normalizarPedidoPdf(reg.numero_pedido);
      if (canonico && !mapaPedidoOdoo[canonico]) {
        mapaPedidoOdoo[canonico] = reg;
      }
    }

    const { incluir, sem_pdf, duplicados_ignorados, conflitos_pdf } = deduplicarItensRomaneio(itens, (item) =>
      resolverPdfItem({ item, mapaPedidoPdf, mapaPedidoOdoo })
    );

    const documento = await PDFDocument.create();
    let fotoIncluida = false;
    let pdfsIncluidos = 0;
    const falhas: Array<{ documento: string; motivo: string }> = conflitos_pdf.map((c) => ({
      documento: c.pedido,
      motivo: `PDF duplicado com #${c.conflito_com} (re-puxe este pedido)`,
    }));

    if (rota.rota_imagem_url) {
      const bytes = await baixar(rota.rota_imagem_url);
      if (bytes) {
        try {
          const imagem = ehPng(bytes)
            ? await documento.embedPng(bytes)
            : ehJpg(bytes)
            ? await documento.embedJpg(bytes)
            : null;
          if (imagem) {
            const pagina = documento.addPage([A4.largura, A4.altura]);
            const escala = Math.min((A4.largura - 36) / imagem.width, (A4.altura - 36) / imagem.height);
            pagina.drawImage(imagem, {
              x: (A4.largura - imagem.width * escala) / 2,
              y: (A4.altura - imagem.height * escala) / 2,
              width: imagem.width * escala,
              height: imagem.height * escala,
            });
            fotoIncluida = true;
          } else {
            falhas.push({ documento: 'Foto da rota', motivo: 'Formato de imagem não suportado (esperado PNG ou JPG)' });
          }
        } catch {
          falhas.push({ documento: 'Foto da rota', motivo: 'Formato de imagem não suportado' });
        }
      } else {
        falhas.push({ documento: 'Foto da rota', motivo: 'Não foi possível baixar a imagem da rota' });
      }
    }

    // Baixa e mescla cada PDF único na ordem exata do manifesto (lotes de 4).
    for (let inicio = 0; inicio < incluir.length; inicio += 4) {
      const fatia = incluir.slice(inicio, inicio + 4);
      const lote = await Promise.allSettled(
        fatia.map(async (entrada) => {
          const bytes = await baixar(entrada.pdf_url);
          if (!bytes) throw new Error('Falha ao baixar o arquivo PDF');
          if (!ehAssinaturaPdf(bytes)) throw new Error('Arquivo inválido (sem assinatura %PDF-)');
          const origem = await PDFDocument.load(bytes, { ignoreEncryption: true });
          return { entrada, origem };
        })
      );

      for (let i = 0; i < lote.length; i++) {
        const resultado = lote[i];
        const entrada = fatia[i];
        if (resultado.status === 'rejected') {
          falhas.push({
            documento: entrada.identificador,
            motivo: resultado.reason?.message || 'PDF ilegível',
          });
          continue;
        }
        const paginas = await documento.copyPages(
          resultado.value.origem,
          resultado.value.origem.getPageIndices()
        );
        paginas.forEach((pagina) => documento.addPage(pagina));
        pdfsIncluidos++;
      }
    }

    if (documento.getPageCount() === 0) {
      return Response.json(
        {
          success: false,
          message: 'Esta rota não tem foto nem PDFs válidos para imprimir.',
          sem_pdf,
          duplicados_ignorados,
          conflitos_pdf,
          falhas,
        },
        { status: 400 }
      );
    }

    const nome = `Romaneio_${(rota.titulo || 'Rota').replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
    const arquivo = new File([await documento.save()], nome, { type: 'application/pdf' });
    const { file_url } = await base44.asServiceRole.integrations.Core.UploadFile({ file: arquivo });

    return Response.json({
      success: true,
      file_url,
      paginas: documento.getPageCount(),
      foto_incluida: fotoIncluida,
      pdfs_incluidos: pdfsIncluidos,
      total_pedidos_unicos: incluir.length + sem_pdf.length + conflitos_pdf.length,
      sem_pdf,
      duplicados_ignorados,
      conflitos_pdf,
      falhas,
    });
  } catch (error: any) {
    return Response.json({ error: error?.message || String(error) }, { status: 500 });
  }
}
