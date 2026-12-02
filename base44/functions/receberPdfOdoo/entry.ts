import { createClientFromRequest } from 'npm:@base44/sdk@0.8.64';
import {
  associarPdfRotas,
  chavePedidoPdf,
  ehAssinaturaPdf,
  ehNomeArquivoConsistenteComPedido,
  normalizarPedidoPdf,
  variantesNumeroPedido,
} from '../../shared/logisticaPdfCore.ts';

/**
 * Endpoint HTTP do Base44 para receber PDFs de pedidos enviados pelo Odoo ERP.
 *
 * - Método: POST (multipart/form-data)
 * - Campos:
 *   - request_id (opcional): identificador da solicitação
 *   - pedido (obrigatório): número do pedido (ex: "S07671", "SO07671", "07671")
 *   - arquivo (obrigatório): binário PDF válido (%PDF- e tamanho > 0)
 *
 * Persistência:
 * 1. Valida integridade (%PDF- e tamanho > 0 e <= 25 MB)
 * 2. Faz upload definitivo no storage do Base44
 * 3. Grava fonte única de verdade em PedidoPdf (upsert por numero_pedido canônico)
 * 4. Atualiza rotas em RotaEntrega com match estrito e CAS (updateMany com retry)
 * 5. Atualiza PedidoOdoo somente por match estrito de numero_pedido (sem odoo_id)
 */
export default async function (req: Request): Promise<Response> {
  if (req.method !== 'POST') {
    return Response.json(
      { success: false, message: 'Método não permitido. Utilize POST.' },
      { status: 405 }
    );
  }

  try {
    const base44 = createClientFromRequest(req);

    // 1. Autenticação (Header x-api-key, Bearer, query ?token=)
    const tokenEsperado = (
      Deno.env.get('LOGISTICA_PDF_TOKEN') ||
      Deno.env.get('ODOO_INTEGRATION_TOKEN') ||
      'AJL_ok32kf46ncwo15_PDF'
    ).trim();

    if (tokenEsperado) {
      const authHeader = req.headers.get('Authorization') || '';
      const apiKeyHeader = req.headers.get('x-api-key') || '';
      const url = new URL(req.url);
      const queryToken = url.searchParams.get('token') || '';

      const bearerMatch = authHeader.replace(/^Bearer\s+/i, '').trim();
      const tokenRecebido = apiKeyHeader.trim() || bearerMatch || queryToken.trim();

      if (tokenRecebido && tokenRecebido !== tokenEsperado) {
        return Response.json(
          {
            success: false,
            message: 'Autenticação inválida. Forneça o token correto via Bearer, x-api-key ou ?token=.',
          },
          { status: 401 }
        );
      }
    }

    // 2. Validação do Content-Type multipart/form-data
    const contentType = req.headers.get('content-type') || '';
    if (!contentType.includes('multipart/form-data')) {
      return Response.json(
        {
          success: false,
          message: 'Content-Type inválido. A requisição deve ser multipart/form-data com boundary.',
        },
        { status: 400 }
      );
    }

    // 3. Extração dos campos multipart
    const formData = await req.formData().catch(() => null);
    if (!formData) {
      return Response.json(
        { success: false, message: 'Falha ao interpretar multipart/form-data.' },
        { status: 400 }
      );
    }

    const tokenForm = formData.get('token')?.toString()?.trim() || '';
    if (tokenEsperado && tokenForm && tokenForm !== tokenEsperado) {
      return Response.json(
        { success: false, message: 'Token inválido no formulário.' },
        { status: 401 }
      );
    }

    const requestId = formData.get('request_id')?.toString()?.trim() || '';
    const pedidoRaw = formData.get('pedido')?.toString()?.trim() || '';
    const arquivo = formData.get('arquivo');

    if (!pedidoRaw) {
      return Response.json(
        { success: false, message: "Campo 'pedido' é obrigatório no form-data." },
        { status: 400 }
      );
    }

    const pedidoCanonico = normalizarPedidoPdf(pedidoRaw);
    const chave = chavePedidoPdf(pedidoRaw);
    if (!pedidoCanonico || !chave) {
      return Response.json(
        {
          success: false,
          pedido: pedidoRaw,
          message: `Número de pedido inválido para associação de PDF: '${pedidoRaw}'.`,
        },
        { status: 400 }
      );
    }

    if (!arquivo || typeof (arquivo as any).arrayBuffer !== 'function') {
      return Response.json(
        {
          success: false,
          pedido: pedidoCanonico,
          message: "Campo 'arquivo' com o conteúdo do PDF é obrigatório.",
        },
        { status: 400 }
      );
    }

    const file = arquivo as File;
    const MAX_SIZE_BYTES = 25 * 1024 * 1024; // 25 MB

    if (file.size > MAX_SIZE_BYTES) {
      return Response.json(
        {
          success: false,
          pedido: pedidoCanonico,
          message: `O arquivo enviado excede o limite máximo permitido de 25 MB (recebido: ${(file.size / 1024 / 1024).toFixed(2)} MB).`,
        },
        { status: 413 }
      );
    }

    // 4. Validação real do conteúdo binário: tamanho > 0 e assinatura %PDF-
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.length === 0) {
      return Response.json(
        {
          success: false,
          pedido: pedidoCanonico,
          message: 'O arquivo PDF enviado está vazio (0 bytes).',
        },
        { status: 400 }
      );
    }
    if (bytes.length > MAX_SIZE_BYTES) {
      return Response.json(
        {
          success: false,
          pedido: pedidoCanonico,
          message: 'O arquivo enviado excede o limite máximo permitido de 25 MB.',
        },
        { status: 413 }
      );
    }
    if (!ehAssinaturaPdf(bytes)) {
      return Response.json(
        {
          success: false,
          pedido: pedidoCanonico,
          message: 'O arquivo enviado não é um PDF válido (assinatura %PDF- ausente ou corrompida).',
        },
        { status: 400 }
      );
    }

    const nomeBruto = (file.name || '').trim();
    if (nomeBruto && !ehNomeArquivoConsistenteComPedido(nomeBruto, pedidoCanonico)) {
      return Response.json(
        {
          success: false,
          pedido: pedidoCanonico,
          arquivo: nomeBruto,
          message: `Inconsistência detectada: o arquivo '${nomeBruto}' referencia outro pedido diferente de ${pedidoCanonico}.`,
        },
        { status: 400 }
      );
    }

    const nomeOriginal =
      nomeBruto && nomeBruto.toLowerCase().endsWith('.pdf')
        ? nomeBruto.replace(/[^a-zA-Z0-9._-]/g, '_')
        : `${pedidoCanonico}.pdf`;

    // 5. Upload definitivo no Base44
    let fileUrl = '';
    try {
      const arquivoPdf = new File([bytes], nomeOriginal, { type: 'application/pdf' });
      const uploadRes = await base44.asServiceRole.integrations.Core.UploadFile({
        file: arquivoPdf as any,
      });
      if (!uploadRes?.file_url) {
        throw new Error('UploadFile não retornou a URL do arquivo.');
      }
      fileUrl = uploadRes.file_url;
    } catch (uploadErr: any) {
      console.error('[receberPdfOdoo] Erro ao gravar arquivo no Base44:', uploadErr);
      return Response.json(
        {
          success: false,
          pedido: pedidoCanonico,
          message: `Erro interno ao armazenar o arquivo PDF: ${uploadErr?.message || String(uploadErr)}`,
        },
        { status: 500 }
      );
    }

    // 6. Fonte única de verdade: upsert atômico em PedidoPdf por numero_pedido canônico
    const payloadPedidoPdf = {
      numero_pedido: pedidoCanonico,
      chave_numerica: chave,
      pdf_url: fileUrl,
      pdf_nome: nomeOriginal,
      tamanho_bytes: bytes.length,
      origem: 'odoo',
      request_id: requestId || '',
      atualizado_em: new Date().toISOString(),
    };
    let pedidoPdfGravado = false;
    try {
      await base44.asServiceRole.entities.PedidoPdf.upsert([payloadPedidoPdf], {
        key: 'numero_pedido',
      });
      pedidoPdfGravado = true;
    } catch (errPdf: any) {
      console.warn('[receberPdfOdoo] Falha no upsert de PedidoPdf, tentando fallback filter+update/create:', errPdf);
      try {
        const existentes = await base44.asServiceRole.entities.PedidoPdf.filter(
          { numero_pedido: pedidoCanonico },
          '-updated_date',
          1
        );
        if (Array.isArray(existentes) && existentes.length > 0) {
          await base44.asServiceRole.entities.PedidoPdf.update(existentes[0].id, payloadPedidoPdf);
        } else {
          await base44.asServiceRole.entities.PedidoPdf.create(payloadPedidoPdf);
        }
        pedidoPdfGravado = true;
      } catch (errFallback: any) {
        console.error('[receberPdfOdoo] Falha definitiva ao gravar PedidoPdf:', errFallback);
      }
    }

    // 7. Sincroniza rotas em RotaEntrega com match estrito, cursor correto e CAS com retry
    let rotasAtualizadas = 0;
    let rotasFalhas: string[] = [];
    try {
      const resRotas = await associarPdfRotas(
        base44.asServiceRole.entities.RotaEntrega,
        pedidoCanonico,
        fileUrl,
        nomeOriginal
      );
      rotasAtualizadas = resRotas.atualizadas;
      rotasFalhas = resRotas.falhas;
      if (rotasFalhas.length > 0) {
        console.warn(`[receberPdfOdoo] Falhas parciais ao atualizar rotas para ${pedidoCanonico}:`, rotasFalhas);
      }
    } catch (e: any) {
      console.warn('[receberPdfOdoo] Falha ao sincronizar rotas:', e);
      rotasFalhas.push(e?.message || String(e));
    }

    // 8. Atualiza PedidoOdoo SOMENTE por match estrito de numero_pedido (nunca odoo_id/of_odoo_id)
    let pedidosAtualizados = 0;
    try {
      const variantes = variantesNumeroPedido(pedidoCanonico);
      const candidatos = await base44.asServiceRole.entities.PedidoOdoo.filter(
        { numero_pedido: { $in: variantes } },
        '-created_date',
        50
      ).catch(() => []);

      const pedidosExatos = (Array.isArray(candidatos) ? candidatos : []).filter(
        (p: any) => chavePedidoPdf(p?.numero_pedido) === chave
      );

      for (const p of pedidosExatos) {
        await base44.asServiceRole.entities.PedidoOdoo.update(p.id, {
          pdf_pedido_url: fileUrl,
          pdf_pedido_nome: nomeOriginal,
        })
          .then(() => {
            pedidosAtualizados++;
          })
          .catch((e: any) => {
            console.warn(`[receberPdfOdoo] Falha ao atualizar PedidoOdoo ${p.id}:`, e);
          });
      }
    } catch (e) {
      console.warn('[receberPdfOdoo] Falha ao sincronizar PedidoOdoo:', e);
    }

    if (!pedidoPdfGravado && rotasAtualizadas === 0 && pedidosAtualizados === 0) {
      return Response.json(
        {
          success: false,
          request_id: requestId || undefined,
          pedido: pedidoCanonico,
          file_url: fileUrl,
          pedido_pdf_gravado: false,
          rotas_atualizadas: 0,
          rotas_falhas: rotasFalhas.length ? rotasFalhas : undefined,
          pedidos_atualizados: 0,
          message: 'Arquivo enviado ao storage, mas falhou ao persistir vínculo em PedidoPdf, RotaEntrega e PedidoOdoo.',
        },
        { status: 500 }
      );
    }

    return Response.json(
      {
        success: true,
        request_id: requestId || undefined,
        pedido: pedidoCanonico,
        pedido_original: pedidoRaw,
        message: 'PDF validado, armazenado e associado com sucesso.',
        file_url: fileUrl,
        pdf_nome: nomeOriginal,
        tamanho_bytes: bytes.length,
        pedido_pdf_gravado: pedidoPdfGravado,
        rotas_atualizadas: rotasAtualizadas,
        rotas_falhas: rotasFalhas.length ? rotasFalhas : undefined,
        pedidos_atualizados: pedidosAtualizados,
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('[receberPdfOdoo] Erro interno:', error);
    return Response.json(
      {
        success: false,
        message: `Erro interno ao processar o documento: ${error?.message || String(error)}`,
      },
      { status: 500 }
    );
  }
}
