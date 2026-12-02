import React, { useState, useRef, useMemo, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  FileText,
  ExternalLink,
  Download,
  Upload,
  RefreshCw,
  FileUp
} from 'lucide-react';
import { base44 } from '@/api/base44Client';
import { toast } from 'react-hot-toast';
import {
  atualizarPedidosOdooComPdf,
  ehUrlPdfValida,
  normalizarPedidoPdf,
  upsertPedidoPdf,
  useMapaPedidosPdf,
  validarArquivoPdfLocal,
} from '@/lib/pedidoPdfHelper';

export default function VisualizadorPdfModal({
  open,
  onOpenChange,
  pedido,
  pdfUrl: pdfUrlProp,
  numeroPedido: numeroPedidoProp,
  onPdfUploaded
}) {
  const [uploading, setUploading] = useState(false);
  const [urlAtual, setUrlAtual] = useState(null);
  const fileInputRef = useRef(null);
  const queryClient = useQueryClient();

  // Determina número do pedido e cliente
  const numeroPedido = numeroPedidoProp || pedido?.numero_pedido || pedido?.numero || '';
  const numeroCanonico = normalizarPedidoPdf(numeroPedido);
  const clienteNome = pedido?.cliente_nome || pedido?.cliente || '';
  const ofsList = useMemo(() => {
    if (Array.isArray(pedido?.ofs)) return pedido.ofs;
    if (pedido?.id) return [pedido];
    return [];
  }, [pedido]);

  // Limpa override local ao trocar de pedido ou fechar modal
  useEffect(() => {
    setUrlAtual(null);
  }, [numeroPedido, open]);

  // Lê da entidade dedicada PedidoPdf (fonte única de verdade)
  const pedidosConsulta = useMemo(
    () => (open && numeroCanonico ? [numeroCanonico] : []),
    [open, numeroCanonico]
  );
  const { mapaPedidoPdf } = useMapaPedidosPdf(pedidosConsulta);

  // Busca a URL oficial do PDF (upload nesta sessão > PedidoPdf [fonte única] > prop > pedido/OFs).
  // NUNCA faz fallback para croquis em anexo_1..10.
  const pdfUrl = useMemo(() => {
    if (ehUrlPdfValida(urlAtual)) return urlAtual.trim();

    const regPdf = numeroCanonico ? mapaPedidoPdf?.[numeroCanonico] : null;
    if (ehUrlPdfValida(regPdf?.pdf_url)) return regPdf.pdf_url.trim();

    if (ehUrlPdfValida(pdfUrlProp)) return pdfUrlProp.trim();

    if (ehUrlPdfValida(pedido?.pdf_pedido_url)) return pedido.pdf_pedido_url.trim();

    const ofComPdf = ofsList.find((o) => ehUrlPdfValida(o?.pdf_pedido_url));
    if (ofComPdf?.pdf_pedido_url) return ofComPdf.pdf_pedido_url.trim();

    return '';
  }, [urlAtual, pdfUrlProp, numeroCanonico, mapaPedidoPdf, pedido, ofsList]);

  const nomeArquivo = useMemo(() => {
    const regPdf = numeroCanonico ? mapaPedidoPdf?.[numeroCanonico] : null;
    if (regPdf?.pdf_nome) return regPdf.pdf_nome;
    if (pedido?.pdf_pedido_nome) return pedido.pdf_pedido_nome;
    return numeroCanonico ? `${numeroCanonico}.pdf` : numeroPedido ? `Pedido_${numeroPedido}.pdf` : 'Pedido.pdf';
  }, [numeroCanonico, mapaPedidoPdf, pedido, numeroPedido]);

  // Handler de upload manual de PDF (valida %PDF-, sincroniza em PedidoPdf e PedidoOdoo)
  const handleSelecionarArquivo = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const validacao = await validarArquivoPdfLocal(file);
    if (!validacao.valido) {
      toast.error(validacao.motivo || 'Por favor selecione um arquivo no formato PDF válido.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    setUploading(true);
    try {
      const res = await base44.integrations.Core.UploadFile({ file });
      if (!res?.file_url) throw new Error('Falha ao obter URL do arquivo.');

      setUrlAtual(res.file_url);

      if (numeroPedido) {
        // 1. Sincroniza na entidade dedicada PedidoPdf (fonte única de verdade)
        await upsertPedidoPdf({
          numeroPedido,
          pdfUrl: res.file_url,
          pdfNome: file.name,
          tamanhoBytes: file.size,
          origem: 'manual',
        });

        // 2. Atualiza todos os registros PedidoOdoo correspondentes por match estrito
        await atualizarPedidosOdooComPdf({
          numeroPedido,
          pdfUrl: res.file_url,
          pdfNome: file.name,
        });
      }

      queryClient.invalidateQueries({ queryKey: ['pedidos-pdf'] });
      queryClient.invalidateQueries({ queryKey: ['pedidos-odoo'] });
      queryClient.invalidateQueries({ queryKey: ['rotas-entrega'] });

      toast.success('PDF do pedido anexado com sucesso!');
      onPdfUploaded?.(res.file_url, file.name);
    } catch (err) {
      console.error('[VisualizadorPdfModal] Erro no upload:', err);
      toast.error('Erro ao enviar PDF: ' + (err?.message || 'Tente novamente.'));
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl w-[96vw] sm:max-w-5xl h-[92vh] flex flex-col p-0 gap-0 overflow-hidden bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 shadow-2xl rounded-2xl">
        {/* Cabeçalho */}
        <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 bg-slate-50/90 dark:bg-slate-900/90 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-red-100 dark:bg-red-950/60 border border-red-200 dark:border-red-900 flex items-center justify-center shrink-0 text-red-600 dark:text-red-400 shadow-xs">
              <FileText className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-base sm:text-lg font-black text-slate-900 dark:text-slate-100 flex items-center gap-2 truncate">
                <span>PDF do Pedido #{numeroPedido || '—'}</span>
                {pdfUrl ? (
                  <Badge variant="outline" className="bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-400 border-emerald-300 dark:border-emerald-800 text-[10px] font-bold">
                    Disponível
                  </Badge>
                ) : (
                  <Badge variant="outline" className="bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-400 border-amber-300 dark:border-amber-800 text-[10px] font-bold">
                    Pendente
                  </Badge>
                )}
              </DialogTitle>
              <DialogDescription className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {clienteNome ? `Cliente: ${clienteNome}` : 'Visualização da ordem oficial do Odoo ERP'}
                {ofsList.length > 0 && ` · ${ofsList.length} OF(s)`}
              </DialogDescription>
            </div>
          </div>

          {/* Ações do Topo */}
          <div className="flex items-center gap-1.5 shrink-0">
            {pdfUrl && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  asChild
                  className="h-8 gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                  title="Abrir PDF em tela cheia numa nova aba"
                >
                  <a href={pdfUrl} target="_blank" rel="noopener noreferrer">
                    <ExternalLink className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                    <span className="hidden sm:inline">Nova Aba</span>
                  </a>
                </Button>

                <Button
                  variant="outline"
                  size="sm"
                  asChild
                  className="h-8 gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                  title="Baixar arquivo PDF para o computador"
                >
                  <a href={pdfUrl} download={nomeArquivo}>
                    <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span className="hidden sm:inline">Baixar</span>
                  </a>
                </Button>
              </>
            )}

            {/* Input escondido para upload manual */}
            <input
              type="file"
              ref={fileInputRef}
              accept="application/pdf"
              className="hidden"
              onChange={handleSelecionarArquivo}
            />

            <Button
              variant="outline"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploading}
              className="h-8 gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              title={pdfUrl ? "Substituir PDF manualmente" : "Enviar PDF manualmente"}
            >
              {uploading ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin text-orange-600" />
              ) : (
                <Upload className="w-3.5 h-3.5 text-slate-600 dark:text-slate-300" />
              )}
              <span className="hidden md:inline">{pdfUrl ? "Substituir" : "Anexar PDF"}</span>
            </Button>
          </div>
        </div>

        {/* Corpo do Modal: Visualizador ou Estado Vazio */}
        <div className="flex-1 min-h-0 bg-slate-100 dark:bg-slate-950 flex flex-col relative overflow-hidden">
          {pdfUrl ? (
            <div className="w-full h-full flex flex-col">
              <iframe
                src={`${pdfUrl}#toolbar=1&navpanes=0`}
                className="w-full flex-1 border-0"
                title={`PDF do Pedido #${numeroPedido}`}
              />
              <div className="px-4 py-2 bg-slate-50 dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span className="truncate">
                  📄 {nomeArquivo}
                </span>
                <a
                  href={pdfUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-blue-600 dark:text-blue-400 font-semibold hover:underline shrink-0 ml-2"
                >
                  Abrir diretamente caso não renderize no seu navegador
                </a>
              </div>
            </div>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
              <div className="w-20 h-20 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border-2 border-amber-200 dark:border-amber-900 flex items-center justify-center text-amber-600 dark:text-amber-400 mb-4 shadow-inner">
                <FileText className="w-10 h-10 stroke-[1.5]" />
              </div>
              <h4 className="text-lg font-extrabold text-slate-900 dark:text-slate-100 mb-1">
                Nenhum PDF disponível para o Pedido #{numeroPedido || '—'}
              </h4>
              <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mb-6 leading-relaxed">
                O arquivo PDF ainda não foi enviado pelo Odoo ERP para este pedido. Você pode reenviar pelo botão de envio no Odoo ou fazer o upload do documento manualmente abaixo.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-3">
                <Button
                  onClick={() => fileInputRef.current?.click()}
                  disabled={uploading}
                  className="bg-orange-600 hover:bg-orange-700 text-white font-bold gap-2 shadow-sm"
                >
                  {uploading ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      Enviando PDF...
                    </>
                  ) : (
                    <>
                      <FileUp className="w-4 h-4" />
                      Fazer Upload Manual do PDF
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
