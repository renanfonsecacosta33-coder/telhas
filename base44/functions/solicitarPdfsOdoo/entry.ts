import { createClientFromRequest } from 'npm:@base44/sdk@0.8.64';
import {
  chavePedidoPdf,
  ehUrlPdfValida,
  normalizarPedidoPdf,
  numeroOdooRota,
  variantesNumeroPedido,
} from '../../shared/logisticaPdfCore.ts';

type TipoErroOdoo =
  | 'nao_encontrado'
  | 'rate_limit'
  | 'erro_servidor_odoo'
  | 'timeout'
  | 'erro_rede'
  | 'erro_http';

interface FalhaSolicitacao {
  pedido: string;
  status_odoo: number;
  tipo_erro: TipoErroOdoo;
  motivo: string;
}

function classificarErro(status: number, motivo: string): TipoErroOdoo {
  if (status === 404) return 'nao_encontrado';
  if (status === 429) return 'rate_limit';
  if (status >= 500) return 'erro_servidor_odoo';
  if (status >= 400) return 'erro_http';
  const texto = (motivo || '').toLowerCase();
  if (texto.includes('timeout') || texto.includes('timed out') || texto.includes('aborted') || texto.includes('tempo esgotado')) {
    return 'timeout';
  }
  return 'erro_rede';
}

function descreverFalhaCurta(f: FalhaSolicitacao): string {
  switch (f.tipo_erro) {
    case 'nao_encontrado':
      return `${f.pedido} (não encontrado - HTTP 404)`;
    case 'rate_limit':
      return `${f.pedido} (limite de requisições Odoo - HTTP 429)`;
    case 'erro_servidor_odoo':
      return `${f.pedido} (erro interno Odoo - HTTP ${f.status_odoo})`;
    case 'timeout':
      return `${f.pedido} (tempo esgotado)`;
    case 'erro_rede':
      return `${f.pedido} (falha de conexão)`;
    default:
      return `${f.pedido} (HTTP ${f.status_odoo || '?'})`;
  }
}

function montarMensagemResultado(enviados: string[], falhas: FalhaSolicitacao[], total: number): string {
  if (falhas.length === 0) {
    return `Solicitação de ${enviados.length} PDF(s) enviada ao Odoo com sucesso.`;
  }

  const naoEncontrados = falhas.filter((f) => f.tipo_erro === 'nao_encontrado');
  const errosTecnicos = falhas.filter((f) => f.tipo_erro !== 'nao_encontrado');
  const partes: string[] = [];

  if (naoEncontrados.length > 0) {
    partes.push(`não encontrados no Odoo: ${naoEncontrados.map((f) => f.pedido).join(', ')}`);
  }
  if (errosTecnicos.length > 0) {
    partes.push(`falhas de integração/tempo: ${errosTecnicos.map(descreverFalhaCurta).join(', ')}`);
  }

  if (enviados.length === 0) {
    return `Nenhum PDF pôde ser solicitado (${total} tentados) — ${partes.join('; ')}.`;
  }
  return `${enviados.length} de ${total} PDF(s) solicitados — ${partes.join('; ')}.`;
}

/**
 * Função de Solicitação de PDFs ao Odoo ERP (Base44 -> Odoo)
 *
 * Parâmetros aceitos (JSON):
 * - rota_id?: string       — solicita PDFs dos pedidos da rota
 * - pedidos?: string[]     — lista específica (inclusive pedido individual)
 * - forcar?: boolean       — se true, solicita novamente mesmo se já houver PDF salvo
 * - odoo_webhook_url?: string
 * - request_id?: string
 */
export default async function (req: Request): Promise<Response> {
  try {
    const base44 = createClientFromRequest(req);
    const usuario = await base44.auth
      .me()
      .catch((e: any) => (e?.status === 401 ? null : Promise.reject(e)));
    if (!usuario) {
      return Response.json({ success: false, message: 'Não autenticado.' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const rotaId = String(body.rota_id || '').trim();
    const pedidosEntrada = Array.isArray(body.pedidos) ? body.pedidos : [];
    const forcar = Boolean(body.forcar);
    const urlDestinoManual = String(body.odoo_webhook_url || '').trim();

    let rota: any = null;
    let rotaTitulo = String(body.rota_titulo || '').trim();
    let itensRota: any[] = [];

    if (rotaId) {
      rota = await base44.entities.RotaEntrega.get(rotaId).catch((e: any) =>
        e?.status === 404 ? null : Promise.reject(e)
      );
      if (!rota) {
        return Response.json({ success: false, message: 'Rota não encontrada.' }, { status: 404 });
      }
      rotaTitulo = rota.titulo || rotaTitulo;
      try {
        itensRota = JSON.parse(rota.itens_json || '[]');
      } catch {
        itensRota = [];
      }
    }

    // Define os pedidos candidatos (lista explícita tem precedência para suportar re-busca individual)
    const candidatosBrutos =
      pedidosEntrada.length > 0
        ? pedidosEntrada
        : itensRota.map((item) => numeroOdooRota(item)).filter(Boolean);

    const pedidosUnicos = [...new Set(candidatosBrutos.map(normalizarPedidoPdf).filter(Boolean))];
    if (pedidosUnicos.length === 0) {
      return Response.json(
        {
          success: false,
          message: 'Nenhum número de pedido Odoo válido para solicitar.',
        },
        { status: 400 }
      );
    }

    // Quando !forcar, consulta RotaEntrega + PedidoPdf + PedidoOdoo (match estrito)
    // para pular apenas pedidos que já possuem PDF válido.
    let pedidosParaSolicitar = [...pedidosUnicos];
    const pulados: string[] = [];

    if (!forcar) {
      const jaComPdf = new Set<string>();

      for (const item of itensRota) {
        const canonico = numeroOdooRota(item);
        if (canonico && ehUrlPdfValida(item?.pdf_url)) {
          jaComPdf.add(canonico);
        }
      }

      const [regsPdf, regsOdoo] = await Promise.all([
        base44.asServiceRole.entities.PedidoPdf.filter(
          { numero_pedido: { $in: pedidosUnicos } },
          '-updated_date',
          200
        ).catch(() => []),
        (async () => {
          const todasVariantes = [
            ...new Set(pedidosUnicos.flatMap((p) => variantesNumeroPedido(p))),
          ];
          if (todasVariantes.length === 0) return [];
          return base44.asServiceRole.entities.PedidoOdoo.filter(
            { numero_pedido: { $in: todasVariantes } },
            '-created_date',
            300
          ).catch(() => []);
        })(),
      ]);

      for (const reg of Array.isArray(regsPdf) ? regsPdf : []) {
        const canonico = normalizarPedidoPdf(reg?.numero_pedido);
        if (canonico && ehUrlPdfValida(reg?.pdf_url)) {
          jaComPdf.add(canonico);
        }
      }

      const chavesAlvo = new Set(pedidosUnicos.map(chavePedidoPdf).filter(Boolean));
      for (const reg of Array.isArray(regsOdoo) ? regsOdoo : []) {
        const chaveReg = chavePedidoPdf(reg?.numero_pedido);
        if (chaveReg && chavesAlvo.has(chaveReg) && ehUrlPdfValida(reg?.pdf_pedido_url)) {
          const canonico = normalizarPedidoPdf(reg.numero_pedido);
          if (canonico) jaComPdf.add(canonico);
        }
      }

      pedidosParaSolicitar = pedidosUnicos.filter((p) => {
        if (jaComPdf.has(p)) {
          pulados.push(p);
          return false;
        }
        return true;
      });

      if (pedidosParaSolicitar.length === 0) {
        return Response.json({
          success: true,
          forcar: false,
          total_pedidos: 0,
          enviados: 0,
          pedidos: [],
          pulados,
          falhas: [],
          ja_disponiveis: true,
          message: 'Todos os PDFs desta seleção já estão disponíveis.',
        });
      }
    }

    const agora = new Date();
    const dataStr = agora.toISOString().slice(0, 10).replace(/-/g, '');
    const randSuffix = Math.floor(1000 + Math.random() * 9000);
    const requestId = body.request_id || `LOG-${dataStr}-${randSuffix}`;

    const odooWebhookUrl = (
      urlDestinoManual ||
      Deno.env.get('ODOO_WEBHOOK_PDFS_URL') ||
      Deno.env.get('ODOO_PDF_WEBHOOK_URL') ||
      'https://ajlferroeaco.odoo.com/web/hook/4c36f83e-8eae-4949-8f3e-0a515fc158a3'
    ).trim();

    const tokenOdoo = (
      Deno.env.get('LOGISTICA_PDF_TOKEN') ||
      'AJL_ok32kf46ncwo15_PDF'
    ).trim();

    const hostReq = req.headers.get('host') || '6a0467e5d5ff5dda4351d2c3.base44.app';
    const callbackUrl = `https://${hostReq}/api/functions/receberPdfOdoo`;

    const payloadBase = {
      request_id: requestId,
      pedidos: pedidosParaSolicitar,
      token: tokenOdoo,
      timestamp: agora.toISOString(),
      rota_id: rotaId || undefined,
      rota_titulo: rotaTitulo || undefined,
      forcar,
      callback_url: callbackUrl,
      webhook_url: callbackUrl,
    };

    if (!odooWebhookUrl) {
      return Response.json(
        {
          success: false,
          config_pendente: true,
          request_id: requestId,
          pedidos: pedidosParaSolicitar,
          payload_preparado: payloadBase,
          message:
            'A URL do Webhook do Odoo não está configurada (ODOO_WEBHOOK_PDFS_URL).',
        },
        { status: 200 }
      );
    }

    // Cadenciamento seguro: concorrência baixa (2) + intervalo curto entre pedidos
    // evita 429 (rate-limit) no Odoo e respeita o limite de tempo do runtime.
    const CONCORRENCIA = 2;
    const TENTATIVAS = 3;
    const PRAZO_MS = 48000;
    const INTERVALO_ENTRE_PEDIDOS_MS = 350;
    const inicio = Date.now();

    const pedirPdf = async (pedido: string) => {
      let status = 0;
      let motivo = '';

      for (let tentativa = 1; tentativa <= TENTATIVAS; tentativa++) {
        const restanteMs = PRAZO_MS - (Date.now() - inicio);
        if (restanteMs <= 4500) {
          return {
            pedido,
            ok: false,
            status,
            tipo_erro: 'timeout' as TipoErroOdoo,
            motivo: motivo || 'tempo esgotado antes de concluir todas as tentativas',
          };
        }

        const timeoutReqMs = Math.max(3000, Math.min(22000, restanteMs - 1500));
        try {
          const resp = await fetch(odooWebhookUrl, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Authorization: `Bearer ${tokenOdoo}`,
              'x-api-key': tokenOdoo,
            },
            body: JSON.stringify({
              ...payloadBase,
              request_id: `${requestId}-${pedido}`,
              pedidos: [pedido],
            }),
            signal: AbortSignal.timeout(timeoutReqMs),
          });

          const texto = (await resp.text()).slice(0, 240);
          if (resp.ok) {
            return { pedido, ok: true, status: resp.status, tipo_erro: null, motivo: '' };
          }

          status = resp.status;
          motivo = texto || `HTTP ${resp.status}`;

          if (tentativa < TENTATIVAS && (resp.status === 429 || resp.status >= 500)) {
            const espera = Math.min(4000, 1200 * tentativa);
            if (Date.now() - inicio + espera + 4500 < PRAZO_MS) {
              await new Promise((r) => setTimeout(r, espera));
              continue;
            }
          }
          return {
            pedido,
            ok: false,
            status,
            tipo_erro: classificarErro(status, motivo),
            motivo,
          };
        } catch (err: any) {
          status = 0;
          motivo = String(err?.message || err || 'erro de rede');
          const espera = Math.min(3500, 1000 * tentativa);
          if (tentativa < TENTATIVAS && Date.now() - inicio + espera + 4500 < PRAZO_MS) {
            await new Promise((r) => setTimeout(r, espera));
            continue;
          }
        }
      }

      return {
        pedido,
        ok: false,
        status,
        tipo_erro: classificarErro(status, motivo),
        motivo: motivo || 'falha após todas as tentativas',
      };
    };

    console.log(
      `[solicitarPdfsOdoo] ${requestId}: solicitando ${pedidosParaSolicitar.length} PDF(s) (forcar=${forcar}, pulados=${pulados.length})...`
    );

    const fila = [...pedidosParaSolicitar];
    const resultados: Array<{
      pedido: string;
      ok: boolean;
      status: number;
      tipo_erro: TipoErroOdoo | null;
      motivo: string;
    }> = [];

    await Promise.all(
      Array.from({ length: Math.min(CONCORRENCIA, fila.length) }, async (_, workerIdx) => {
        if (workerIdx > 0) {
          await new Promise((r) => setTimeout(r, 200 * workerIdx));
        }
        while (fila.length > 0) {
          const pedido = fila.shift() as string;
          resultados.push(await pedirPdf(pedido));
          if (fila.length > 0 && Date.now() - inicio < PRAZO_MS - 3000) {
            await new Promise((r) => setTimeout(r, INTERVALO_ENTRE_PEDIDOS_MS));
          }
        }
      })
    );

    const enviados = resultados.filter((r) => r.ok).map((r) => r.pedido);
    const falhas: FalhaSolicitacao[] = resultados
      .filter((r) => !r.ok)
      .map((r) => ({
        pedido: r.pedido,
        status_odoo: r.status,
        tipo_erro: r.tipo_erro || classificarErro(r.status, r.motivo),
        motivo: r.motivo,
      }));

    const mensagem = montarMensagemResultado(enviados, falhas, pedidosParaSolicitar.length);

    if (enviados.length === 0) {
      const statusIntegracao = falhas.find((f) => f.status_odoo >= 500 || f.status_odoo === 429)?.status_odoo;
      console.error(`[solicitarPdfsOdoo] ${requestId}: nenhum PDF aceito.`, JSON.stringify(falhas).slice(0, 500));
      return Response.json(
        {
          success: false,
          forcar,
          request_id: requestId,
          status_odoo: statusIntegracao,
          total_pedidos: pedidosParaSolicitar.length,
          enviados: 0,
          pedidos: pedidosParaSolicitar,
          pulados,
          falhas,
          message: mensagem,
        },
        { status: 200 }
      );
    }

    return Response.json(
      {
        success: true,
        forcar,
        request_id: requestId,
        total_pedidos: pedidosParaSolicitar.length,
        enviados: enviados.length,
        pedidos: enviados,
        pulados,
        falhas,
        message: mensagem,
      },
      { status: 200 }
    );
  } catch (err: any) {
    console.error('[solicitarPdfsOdoo] Erro fatal:', err);
    return Response.json(
      {
        success: false,
        message: `Erro interno ao solicitar PDFs ao Odoo: ${err?.message || String(err)}`,
      },
      { status: 500 }
    );
  }
}
