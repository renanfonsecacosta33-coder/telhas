import React, { useEffect, useMemo, useState, useCallback } from "react";
import QRCode from "qrcode";
import jsPDF from "jspdf";
import html2canvas from "html2canvas";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Printer,
  FileDown,
  Code2,
  CheckCircle2,
  Minus,
  Plus,
  Tag,
  Lock,
  Loader2,
  CheckSquare,
  Square,
  ExternalLink,
} from "lucide-react";
import { toast } from "sonner";
import { base44 } from "@/api/base44Client";
import { obterLoginUsuarioAtual } from "@/lib/auditoriaHistoricoPcpHelper";
import { LOGO_AJL_PUBLIC_PATH } from "@/lib/logoAjlZpl";
import {
  TAMANHOS_ETIQUETA,
  lerTamanhoEtiquetaSalvo,
  salvarTamanhoEtiqueta,
  extrairProdutosParaEtiqueta,
  expandirEtiquetasPorVolume,
  montarUrlQrCustoEtiqueta,
  gerarZplEtiquetas,
  gerarHtmlImpressaoEtiquetas,
  obterInfoImpressaoEtiquetas,
} from "@/lib/etiquetaProdutoFinalizadoHelper";

function PreviewEtiquetaTermica({ etiqueta, tamanho, qrDataUrl }) {
  if (!etiqueta) {
    return (
      <div className="flex flex-col items-center justify-center h-64 text-slate-400 text-xs border border-dashed border-slate-700 rounded-xl p-6 text-center">
        Selecione ao menos um produto à esquerda para visualizar a etiqueta térmica.
      </div>
    );
  }

  const filialSetor = `${etiqueta.filial || "MATRIZ AJL"} · ${etiqueta.setor || "PRODUÇÃO"}`.toUpperCase();
  const subCliente = [
    etiqueta.vendedorNome ? `Vendedor: ${etiqueta.vendedorNome}` : "",
    etiqueta.ofNome ? `OF: ${etiqueta.ofNome}` : "",
    etiqueta.dataConclusaoTexto
      ? `Finalizado: ${etiqueta.dataConclusaoTexto}`
      : etiqueta.dataConclusaoCurta
        ? `Finalizado: ${etiqueta.dataConclusaoCurta}`
        : "",
  ]
    .filter(Boolean)
    .join(" · ");

  if (tamanho === "100x150") {
    return (
      <div className="w-full max-w-[360px] mx-auto bg-white text-black border-[3px] border-black rounded-lg shadow-lg overflow-hidden select-none">
        {/* Header Logo AJL */}
        <div className="px-3 py-2 border-b-2 border-black flex items-center justify-between gap-2">
          <div className="flex flex-col gap-0.5 min-w-0">
            <img
              src={LOGO_AJL_PUBLIC_PATH}
              alt="AJL Ferro e Aço"
              className="h-9 w-auto max-w-[160px] object-contain object-left"
              style={{ filter: "grayscale(100%) contrast(180%) brightness(0.92)" }}
            />
            <span className="text-[8px] font-black tracking-wide truncate">
              PRODUTO FINALIZADO · {filialSetor}
            </span>
          </div>
          <div className="text-right shrink-0">
            <div className="text-[7px] font-extrabold uppercase">FINALIZADO EM</div>
            <div className="text-xs font-black leading-tight">{etiqueta.dataConclusaoCurta || "—"}</div>
            {etiqueta.horaConclusaoTexto && (
              <div className="text-[9px] font-extrabold text-neutral-700">
                às {etiqueta.horaConclusaoTexto}
              </div>
            )}
          </div>
        </div>

        {/* Hero Preto Pedido + Destino (sem Prioridade) */}
        <div className="bg-black text-white px-3 py-2.5 flex items-center justify-between gap-2">
          <div>
            <div className="text-[7.5px] font-bold tracking-widest opacity-80">PEDIDO DE VENDA</div>
            <div className="text-3xl font-black leading-none">#{etiqueta.numeroPedido}</div>
          </div>
          <div className="border-2 border-white rounded px-2.5 py-1.5 text-center shrink-0">
            <div className="text-[11px] font-black leading-tight">{etiqueta.destinoBadge}</div>
            <div className="text-[8px] font-bold opacity-90">
              ITEM {etiqueta.itemNumero} DE {etiqueta.totalItens}
            </div>
          </div>
        </div>

        <div className="p-3 space-y-2.5">
          <div className="border-b-2 border-black pb-2">
            <div className="text-[7.5px] font-extrabold uppercase tracking-wider text-neutral-700">
              Cliente / Destinatário
            </div>
            <div className="text-base font-black leading-tight truncate">{etiqueta.clienteNome}</div>
            <div className="text-[9.5px] font-bold mt-0.5 truncate">{subCliente}</div>
          </div>

          <div>
            <div className="text-[7.5px] font-extrabold uppercase tracking-wider text-neutral-700">
              Especificação do Produto
            </div>
            <div className="text-sm font-black leading-snug mt-0.5">{etiqueta.produtoNome}</div>
            <div className="mt-1.5 px-2 py-1 border border-dashed border-black rounded text-[9.5px] font-extrabold bg-neutral-50">
              Cortes / Medidas: {etiqueta.medidasCortes || "Conforme pedido"}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <div className="border-2 border-black rounded p-1.5">
              <div className="text-[7px] font-extrabold uppercase">Quantidade</div>
              <div className="text-xs font-black truncate">{etiqueta.quantidadeTexto}</div>
            </div>
            <div className="border-2 border-black rounded p-1.5">
              <div className="text-[7px] font-extrabold uppercase">Peso Est.</div>
              <div className="text-xs font-black truncate">{etiqueta.pesoTexto}</div>
            </div>
            <div className="border-2 border-black rounded p-1.5">
              <div className="text-[7px] font-extrabold uppercase">Chapa / Cor</div>
              <div className="text-xs font-black truncate">{etiqueta.chapaCorTexto}</div>
            </div>
          </div>

          <div className="border border-black rounded px-2 py-1.5 flex items-center justify-between text-[8.5px] font-extrabold bg-neutral-50">
            <span>CONFERÊNCIA:</span>
            <span>[ ] PEÇAS OK · [ ] CARREGADO · VISTO: _____</span>
          </div>

          <div className="border-t-2 border-black pt-2.5 flex items-center justify-between gap-3">
            <div className="flex-1 border-2 border-black rounded overflow-hidden text-center">
              <div className="bg-black text-white text-[8px] font-black py-1 tracking-wider">
                IDENTIFICAÇÃO DE VOLUME
              </div>
              <div className="text-2xl font-black py-2 leading-none">
                VOL {etiqueta.volumeAtual} / {etiqueta.volumeTotal}
              </div>
              <div className="border-t border-black text-[8.5px] font-black py-1 bg-neutral-100">
                ITEM {etiqueta.itemNumero} DE {etiqueta.totalItens} DO PEDIDO
              </div>
            </div>
            <div className="flex flex-col items-center shrink-0">
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="QR Custos"
                  className="w-24 h-24 border border-black p-0.5 bg-white"
                />
              ) : (
                <div className="w-24 h-24 border border-black flex items-center justify-center text-[9px]">
                  QR
                </div>
              )}
              <div className="font-mono text-[7.5px] font-bold mt-1">{etiqueta.codigoEtiqueta}</div>
              <div className="text-[7px] font-black border border-black rounded px-1.5 py-0.5 mt-0.5">
                CUSTOS · ACESSO COM SENHA
              </div>
            </div>
          </div>
        </div>

        <div className="border-t-2 border-black px-3 py-1.5 bg-neutral-100 flex items-center justify-between text-[8.5px] font-extrabold">
          <span className="truncate">MÁQ.: {etiqueta.maquinaTexto}</span>
          <span className="truncate">OP.: {etiqueta.operadorTexto}</span>
          <span className="shrink-0">{etiqueta.dataConclusaoTexto}</span>
        </div>
      </div>
    );
  }

  // Padrão 100 × 70 mm
  return (
    <div className="w-full max-w-[490px] mx-auto bg-white text-black border-[3px] border-black rounded-lg shadow-lg overflow-hidden select-none">
      {/* Top Bar */}
      <div className="flex items-stretch border-b-2 border-black min-h-[54px]">
        <div className="w-[136px] shrink-0 px-2 py-1.5 border-r-2 border-black flex flex-col items-center justify-center bg-white">
          <img
            src={LOGO_AJL_PUBLIC_PATH}
            alt="AJL Ferro e Aço"
            className="h-8 w-auto max-w-[118px] object-contain"
            style={{ filter: "grayscale(100%) contrast(180%) brightness(0.92)" }}
          />
          <span className="text-[7px] font-black tracking-wide uppercase mt-0.5 truncate max-w-full">
            {filialSetor}
          </span>
        </div>
        <div className="flex-1 bg-black text-white px-3 py-1 flex flex-col justify-center min-w-0">
          <div className="text-[7px] font-bold tracking-widest opacity-80">PEDIDO DE VENDA</div>
          <div className="text-2xl font-black leading-none truncate">#{etiqueta.numeroPedido}</div>
        </div>
        <div className="bg-black text-white px-2.5 py-1.5 border-l border-neutral-700 flex items-center justify-center shrink-0">
          <div className="border-2 border-white rounded px-2 py-1 text-[9.5px] font-black whitespace-nowrap">
            {etiqueta.destinoBadge}
          </div>
        </div>
      </div>

      {/* Body */}
      <div className="flex p-2.5 gap-2.5">
        <div className="flex-1 flex flex-col justify-between gap-2 min-w-0">
          <div className="border-b-2 border-black pb-1.5">
            <div className="text-[7px] font-extrabold uppercase tracking-wider text-neutral-700">
              Cliente / Destinatário
            </div>
            <div className="text-base font-black leading-tight truncate">{etiqueta.clienteNome}</div>
            <div className="text-[8.5px] font-bold mt-0.5 truncate">{subCliente}</div>
          </div>

          <div className="space-y-1">
            <div className="text-[7px] font-extrabold uppercase tracking-wider text-neutral-700">
              Produto Finalizado
            </div>
            <div className="text-xs font-black leading-snug line-clamp-2">{etiqueta.produtoNome}</div>
            <div className="px-2 py-1 border border-dashed border-black rounded text-[8.5px] font-extrabold bg-neutral-50 truncate">
              Medidas / Cortes: {etiqueta.medidasCortes || "Conforme pedido"}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <div className="border-2 border-black rounded px-1.5 py-1">
              <div className="text-[6.5px] font-extrabold uppercase">Quantidade</div>
              <div className="text-[11px] font-black truncate">{etiqueta.quantidadeTexto}</div>
            </div>
            <div className="border-2 border-black rounded px-1.5 py-1">
              <div className="text-[6.5px] font-extrabold uppercase">Peso Est.</div>
              <div className="text-[11px] font-black truncate">{etiqueta.pesoTexto}</div>
            </div>
            <div className="border-2 border-black rounded px-1.5 py-1">
              <div className="text-[6.5px] font-extrabold uppercase">Chapa / Cor</div>
              <div className="text-[11px] font-black truncate">{etiqueta.chapaCorTexto}</div>
            </div>
          </div>
        </div>

        {/* Coluna direita Volume + QR */}
        <div className="w-[106px] shrink-0 border-l-2 border-black pl-2.5 flex flex-col items-center justify-between gap-2">
          <div className="w-full border-2 border-black rounded overflow-hidden text-center">
            <div className="bg-black text-white text-[7.5px] font-black py-0.5">VOLUME</div>
            <div className="text-lg font-black py-0.5 leading-none">
              {etiqueta.volumeAtual} / {etiqueta.volumeTotal}
            </div>
            <div className="border-t border-black text-[7.5px] font-extrabold py-0.5 bg-neutral-100">
              ITEM {etiqueta.itemNumero} DE {etiqueta.totalItens}
            </div>
          </div>

          <div className="flex flex-col items-center">
            {qrDataUrl ? (
              <img
                src={qrDataUrl}
                alt="QR Custos"
                className="w-[82px] h-[82px] border border-black p-0.5 bg-white"
              />
            ) : (
              <div className="w-[82px] h-[82px] border border-black flex items-center justify-center text-[9px]">
                QR
              </div>
            )}
            <div className="font-mono text-[6.5px] font-bold mt-0.5">{etiqueta.codigoEtiqueta}</div>
            <div className="text-[6.5px] font-black border border-black rounded px-1 py-0.5 mt-0.5">
              CUSTOS · SENHA
            </div>
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="border-t-2 border-black px-2.5 py-1 bg-neutral-100 flex items-center justify-between text-[8px] font-extrabold gap-2">
        <span className="truncate">MÁQ.: {etiqueta.maquinaTexto}</span>
        <span className="truncate">OP.: {etiqueta.operadorTexto}</span>
        <span className="shrink-0">{etiqueta.dataConclusaoTexto}</span>
      </div>
    </div>
  );
}

export default function EtiquetasPedidoFinalizadoModal({
  open,
  onOpenChange,
  alvo, // { grupo, pedido, ofs }
  pedidosProducao = [],
  ordensCD = [],
  onEtiquetasImpressas,
}) {
  const [tamanho, setTamanho] = useState(() => lerTamanhoEtiquetaSalvo());
  const [produtos, setProdutos] = useState([]);
  const [previewKey, setPreviewKey] = useState("");
  const [qrMap, setQrMap] = useState({});
  const [processando, setProcessando] = useState(false);

  const listaOfs = useMemo(() => {
    if (!alvo) return [];
    if (Array.isArray(alvo.ofs) && alvo.ofs.length > 0) return alvo.ofs;
    if (Array.isArray(alvo.grupo?.ofs) && alvo.grupo.ofs.length > 0) return alvo.grupo.ofs;
    if (alvo.pedido) return [alvo.pedido];
    return [];
  }, [alvo]);

  const infoImpressao = useMemo(() => obterInfoImpressaoEtiquetas(listaOfs), [listaOfs]);

  useEffect(() => {
    if (!open || !alvo) return;
    const extraidos = extrairProdutosParaEtiqueta({
      grupo: alvo.grupo || null,
      pedido: alvo.pedido || null,
      ofs: listaOfs,
      pedidosProducao,
      ordensCD,
    });
    setProdutos(extraidos);
    setPreviewKey(extraidos[0]?.key || "");
  }, [open, alvo, listaOfs, pedidosProducao, ordensCD]);

  const handleTrocarTamanho = (novo) => {
    const val = novo === "100x150" ? "100x150" : "100x70";
    setTamanho(val);
    salvarTamanhoEtiqueta(val);
  };

  const toggleProduto = (key) => {
    setProdutos((prev) =>
      prev.map((p) => (p.key === key ? { ...p, selecionado: !p.selecionado } : p))
    );
  };

  const alterarVolumes = (key, delta) => {
    setProdutos((prev) =>
      prev.map((p) => {
        if (p.key !== key) return p;
        const novoVol = Math.max(1, Math.min(50, (Number(p.volumes) || 1) + delta));
        return { ...p, volumes: novoVol, selecionado: true };
      })
    );
  };

  const selecionarTodos = (marcar) => {
    setProdutos((prev) => prev.map((p) => ({ ...p, selecionado: marcar })));
  };

  const etiquetasSelecionadas = useMemo(
    () => expandirEtiquetasPorVolume(produtos),
    [produtos]
  );

  const etiquetaEmPreview = useMemo(() => {
    const escolhido = produtos.find((p) => p.key === previewKey) || produtos[0];
    if (!escolhido) return null;
    return expandirEtiquetasPorVolume([{ ...escolhido, selecionado: true }])[0] || null;
  }, [produtos, previewKey]);

  // Gera QR Code real para preview + todas as etiquetas selecionadas
  useEffect(() => {
    if (!open) return;
    const alvos = [];
    if (etiquetaEmPreview) alvos.push(etiquetaEmPreview);
    etiquetasSelecionadas.forEach((e) => {
      if (!alvos.some((a) => a.codigoEtiqueta === e.codigoEtiqueta)) alvos.push(e);
    });
    if (alvos.length === 0) return;

    let cancelado = false;
    (async () => {
      const novoMap = {};
      for (const etq of alvos) {
        const url = montarUrlQrCustoEtiqueta(etq);
        try {
          novoMap[etq.codigoEtiqueta] = await QRCode.toDataURL(url, {
            width: 280,
            margin: 1,
            errorCorrectionLevel: "M",
            color: { dark: "#000000", light: "#ffffff" },
          });
        } catch {
          novoMap[etq.codigoEtiqueta] = "";
        }
      }
      if (!cancelado) setQrMap((prev) => ({ ...prev, ...novoMap }));
    })();

    return () => {
      cancelado = true;
    };
  }, [open, etiquetaEmPreview, etiquetasSelecionadas]);

  const registrarAuditoriaImpressao = useCallback(
    async (etiquetasEmitidas, modo) => {
      const ofPrincipal = listaOfs[0];
      if (!ofPrincipal?.id) return;
      try {
        const loginUsuario = await obterLoginUsuarioAtual();
        const histAtual = Array.isArray(ofPrincipal.historico_log) ? ofPrincipal.historico_log : [];
        const resumoItens = Array.from(new Set(etiquetasEmitidas.map((e) => `Item ${e.itemNumero}`))).join(", ");
        const novoEvento = {
          data: new Date().toISOString(),
          acao: "etiquetas_impressas",
          usuario: loginUsuario || "Usuário PCP",
          detalhes: `${etiquetasEmitidas.length} etiqueta(s) (${TAMANHOS_ETIQUETA[tamanho].label}) via ${modo} — ${resumoItens}`,
        };
        await base44.entities.PedidoOdoo.update(ofPrincipal.id, {
          historico_log: [...histAtual, novoEvento],
        });
        if (typeof onEtiquetasImpressas === "function") {
          onEtiquetasImpressas(ofPrincipal.id, novoEvento);
        }
      } catch (err) {
        console.warn("[EtiquetasPedidoFinalizadoModal] Falha ao registrar log de impressão:", err);
      }
    },
    [listaOfs, tamanho, onEtiquetasImpressas]
  );

  const garantirQrMap = async (listaEtiquetas) => {
    const mapa = { ...qrMap };
    for (const etq of listaEtiquetas) {
      if (!mapa[etq.codigoEtiqueta]) {
        const url = montarUrlQrCustoEtiqueta(etq);
        mapa[etq.codigoEtiqueta] = await QRCode.toDataURL(url, {
          width: 280,
          margin: 1,
          errorCorrectionLevel: "M",
          color: { dark: "#000000", light: "#ffffff" },
        });
      }
    }
    return mapa;
  };

  const imprimirLista = async (listaEtiquetas) => {
    if (!listaEtiquetas || listaEtiquetas.length === 0) {
      toast.warning("Selecione ao menos um produto para imprimir.");
      return;
    }
    setProcessando(true);
    try {
      const mapaQr = await garantirQrMap(listaEtiquetas);
      const logoAbsoluta = `${window.location.origin}${LOGO_AJL_PUBLIC_PATH}`;
      const html = gerarHtmlImpressaoEtiquetas(listaEtiquetas, {
        tamanho,
        qrMap: mapaQr,
        logoUrl: logoAbsoluta,
      });

      const win = window.open("", "_blank", "width=860,height=720");
      if (!win) {
        toast.error("Pop-up bloqueado pelo navegador. Libere pop-ups para imprimir as etiquetas.");
        return;
      }
      win.document.open();
      win.document.write(html);
      win.document.close();

      win.onload = () => {
        setTimeout(() => {
          win.focus();
          win.print();
        }, 250);
      };

      await registrarAuditoriaImpressao(listaEtiquetas, "Impressão Térmica");
      toast.success(`${listaEtiquetas.length} etiqueta(s) enviadas para impressão!`);
    } catch (e) {
      toast.error(`Erro ao imprimir etiquetas: ${e?.message || "tente novamente"}`);
    } finally {
      setProcessando(false);
    }
  };

  const baixarPdfLista = async () => {
    if (etiquetasSelecionadas.length === 0) {
      toast.warning("Selecione ao menos um produto para gerar o PDF.");
      return;
    }
    setProcessando(true);
    try {
      const mapaQr = await garantirQrMap(etiquetasSelecionadas);
      const spec = TAMANHOS_ETIQUETA[tamanho];
      const logoAbsoluta = `${window.location.origin}${LOGO_AJL_PUBLIC_PATH}`;
      const html = gerarHtmlImpressaoEtiquetas(etiquetasSelecionadas, {
        tamanho,
        qrMap: mapaQr,
        logoUrl: logoAbsoluta,
      });

      // Renderiza em iframe oculto para capturar cada folha em alta resolução
      const iframe = document.createElement("iframe");
      iframe.style.position = "fixed";
      iframe.style.left = "-9999px";
      iframe.style.top = "0";
      iframe.style.width = `${spec.widthMm * 4}px`;
      iframe.style.height = `${spec.heightMm * 4}px`;
      document.body.appendChild(iframe);

      await new Promise((resolve) => {
        iframe.onload = resolve;
        iframe.contentDocument.open();
        iframe.contentDocument.write(html);
        iframe.contentDocument.close();
        setTimeout(resolve, 350);
      });

      const sheets = Array.from(iframe.contentDocument.querySelectorAll(".sheet"));
      const pdf = new jsPDF({
        orientation: spec.widthMm > spec.heightMm ? "landscape" : "portrait",
        unit: "mm",
        format: [spec.widthMm, spec.heightMm],
      });

      for (let i = 0; i < sheets.length; i++) {
        if (i > 0) pdf.addPage([spec.widthMm, spec.heightMm], spec.widthMm > spec.heightMm ? "landscape" : "portrait");
        const canvas = await html2canvas(sheets[i], {
          scale: 2.5,
          backgroundColor: "#ffffff",
          useCORS: true,
        });
        const imgData = canvas.toDataURL("image/jpeg", 0.95);
        pdf.addImage(imgData, "JPEG", 0, 0, spec.widthMm, spec.heightMm);
      }

      document.body.removeChild(iframe);
      const numPed = produtos[0]?.numeroPedido || "PEDIDO";
      pdf.save(`Etiquetas_${numPed}_${tamanho}.pdf`);

      await registrarAuditoriaImpressao(etiquetasSelecionadas, "PDF");
      toast.success(`PDF gerado com ${etiquetasSelecionadas.length} etiqueta(s)!`);
    } catch (e) {
      toast.error(`Erro ao gerar PDF: ${e?.message || "tente novamente"}`);
    } finally {
      setProcessando(false);
    }
  };

  const copiarZpl = async () => {
    if (etiquetasSelecionadas.length === 0) {
      toast.warning("Selecione ao menos um produto para gerar o ZPL.");
      return;
    }
    try {
      const zpl = gerarZplEtiquetas(etiquetasSelecionadas, tamanho);
      await navigator.clipboard.writeText(zpl);
      await registrarAuditoriaImpressao(etiquetasSelecionadas, "ZPL Térmico");
      toast.success(
        `ZPL copiado (${etiquetasSelecionadas.length} etiqueta(s) · ${TAMANHOS_ETIQUETA[tamanho].label})!`
      );
    } catch (e) {
      toast.error(`Não foi possível copiar o ZPL: ${e?.message || ""}`);
    }
  };

  const refProd = produtos[0];
  const qrPreviewUrl = etiquetaEmPreview ? montarUrlQrCustoEtiqueta(etiquetaEmPreview) : "";

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl max-h-[92vh] overflow-hidden flex flex-col bg-slate-950 border-slate-800 text-slate-100 p-0">
        <DialogHeader className="px-5 py-4 border-b border-slate-800 bg-slate-900/80">
          <div className="flex flex-wrap items-center justify-between gap-3 pr-6">
            <div>
              <DialogTitle className="flex items-center gap-2 text-lg font-black text-white">
                <Tag className="w-5 h-5 text-emerald-400" />
                Etiquetas de Produto Finalizado
                {refProd?.numeroPedido && (
                  <Badge className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-mono text-sm">
                    #{refProd.numeroPedido}
                  </Badge>
                )}
              </DialogTitle>
              <p className="text-xs text-slate-400 mt-0.5">
                {refProd?.clienteNome || "Pedido concluído 100%"} · {produtos.length} produto(s) no pedido ·{" "}
                <span className="text-emerald-400 font-semibold">
                  QR Code com senha para custos de produção
                </span>
              </p>
            </div>

            {/* Seletor de tamanho térmico */}
            <div className="flex items-center gap-1.5 bg-slate-950 border border-slate-800 p-1 rounded-lg">
              {Object.values(TAMANHOS_ETIQUETA).map((fmt) => (
                <button
                  key={fmt.id}
                  type="button"
                  onClick={() => handleTrocarTamanho(fmt.id)}
                  className={`px-3 py-1.5 rounded-md text-xs font-bold transition-all ${
                    tamanho === fmt.id
                      ? "bg-emerald-600 text-white shadow"
                      : "text-slate-400 hover:text-white hover:bg-slate-800"
                  }`}
                >
                  {fmt.label}
                  <span className="ml-1 text-[10px] opacity-80">({fmt.sublabel})</span>
                </button>
              ))}
            </div>
          </div>

          {infoImpressao.jaImpressa && (
            <div className="mt-2.5 flex items-center gap-2 text-xs bg-emerald-950/50 border border-emerald-700/50 text-emerald-300 px-3 py-1.5 rounded-lg">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                <strong>Etiquetas já impressas</strong> ({infoImpressao.totalImpressoes}×) · Última emissão por{" "}
                <strong>{infoImpressao.ultimoUsuario || "PCP"}</strong> em{" "}
                <strong>{infoImpressao.ultimaDataFormatada || "data registrada"}</strong>
              </span>
            </div>
          )}
        </DialogHeader>

        {/* Corpo dividido: Lista de produtos (esq) + Preview térmico (dir) */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-0 divide-y lg:divide-y-0 lg:divide-x divide-slate-800">
          {/* Coluna Esquerda: Produtos & Volumes */}
          <div className="lg:col-span-5 p-4 flex flex-col gap-3 overflow-y-auto max-h-[60vh] lg:max-h-none">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Produtos do Pedido ({produtos.filter((p) => p.selecionado).length}/{produtos.length})
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => selecionarTodos(true)}
                  className="text-[11px] font-semibold text-emerald-400 hover:underline"
                >
                  Marcar todos
                </button>
                <span className="text-slate-700">|</span>
                <button
                  type="button"
                  onClick={() => selecionarTodos(false)}
                  className="text-[11px] font-semibold text-slate-400 hover:text-slate-200 hover:underline"
                >
                  Desmarcar
                </button>
              </div>
            </div>

            <div className="space-y-2.5">
              {produtos.map((prod) => {
                const isPreview = prod.key === previewKey;
                return (
                  <div
                    key={prod.key}
                    onClick={() => setPreviewKey(prod.key)}
                    className={`rounded-xl border p-3 transition-all cursor-pointer ${
                      isPreview
                        ? "border-emerald-500/70 bg-emerald-950/20"
                        : "border-slate-800 bg-slate-900/60 hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleProduto(prod.key);
                        }}
                        className="mt-0.5 text-emerald-400 hover:text-emerald-300 shrink-0"
                        title={prod.selecionado ? "Desmarcar produto" : "Marcar produto"}
                      >
                        {prod.selecionado ? (
                          <CheckSquare className="w-4 h-4" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-500" />
                        )}
                      </button>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                            Item {prod.itemNumero} de {prod.totalItens} · {prod.maquinaTexto}
                          </span>
                          {prod.ofNome && (
                            <span className="text-[10px] font-mono text-slate-400">{prod.ofNome}</span>
                          )}
                        </div>
                        <p className="text-xs font-bold text-white leading-snug mt-0.5">
                          {prod.produtoNome}
                        </p>
                        {prod.medidasCortes && (
                          <p className="text-[11px] text-slate-400 truncate mt-0.5">
                            {prod.medidasCortes}
                          </p>
                        )}
                        <div className="flex flex-wrap items-center gap-2 mt-1.5 text-[10px] text-slate-300">
                          <span className="px-1.5 py-0.5 rounded bg-slate-800 font-semibold">
                            {prod.quantidadeTexto}
                          </span>
                          {prod.pesoTexto !== "—" && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-800 font-semibold">
                              {prod.pesoTexto}
                            </span>
                          )}
                          <span className="px-1.5 py-0.5 rounded bg-slate-800 font-semibold">
                            {prod.chapaCorTexto}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Stepper de volumes + Imprimir só este */}
                    <div
                      className="mt-2.5 pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] text-slate-400 font-semibold">Volumes:</span>
                        <div className="inline-flex items-center rounded-md border border-slate-700 bg-slate-950">
                          <button
                            type="button"
                            onClick={() => alterarVolumes(prod.key, -1)}
                            className="px-1.5 py-1 text-slate-300 hover:bg-slate-800 rounded-l-md"
                            aria-label="Diminuir volume"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="px-2.5 text-xs font-black text-white">
                            {prod.volumes}
                          </span>
                          <button
                            type="button"
                            onClick={() => alterarVolumes(prod.key, 1)}
                            className="px-1.5 py-1 text-slate-300 hover:bg-slate-800 rounded-r-md"
                            aria-label="Aumentar volume"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>
                        {prod.volumes > 1 && (
                          <span className="text-[10px] text-emerald-400 font-semibold">
                            (Vol 1/{prod.volumes}..{prod.volumes}/{prod.volumes})
                          </span>
                        )}
                      </div>

                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={processando}
                        onClick={() =>
                          imprimirLista(expandirEtiquetasPorVolume([{ ...prod, selecionado: true }]))
                        }
                        className="h-7 px-2 text-[11px] border-slate-700 bg-slate-900 hover:bg-slate-800 text-slate-200 gap-1"
                      >
                        <Printer className="w-3 h-3" />
                        Só este
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Coluna Direita: Preview Térmico Real */}
          <div className="lg:col-span-7 p-4 bg-slate-900/40 flex flex-col items-center justify-start gap-3">
            <div className="w-full flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Prévia Térmica Real ({TAMANHOS_ETIQUETA[tamanho].label})
              </span>
              {qrPreviewUrl && (
                <a
                  href={qrPreviewUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-400 hover:underline"
                >
                  <Lock className="w-3 h-3" />
                  Testar tela do QR (com senha)
                  <ExternalLink className="w-3 h-3" />
                </a>
              )}
            </div>

            <div className="w-full py-2 flex items-center justify-center">
              <PreviewEtiquetaTermica
                etiqueta={etiquetaEmPreview}
                tamanho={tamanho}
                qrDataUrl={etiquetaEmPreview ? qrMap[etiquetaEmPreview.codigoEtiqueta] : ""}
              />
            </div>

            <div className="w-full rounded-lg bg-slate-900 border border-slate-800 px-3 py-2 text-[11px] text-slate-400 flex items-center gap-2">
              <Lock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>
                Ao ler o QR Code no celular, o sistema exige a <strong>senha gerencial</strong> configurada em{" "}
                <strong>Configurações</strong> antes de exibir os custos reais de produção deste pedido.
              </span>
            </div>
          </div>
        </div>

        {/* Rodapé de Ações */}
        <div className="px-5 py-3.5 border-t border-slate-800 bg-slate-900/90 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={processando || etiquetasSelecionadas.length === 0}
              onClick={copiarZpl}
              className="border-slate-700 bg-slate-950 hover:bg-slate-800 text-slate-200 gap-1.5"
            >
              <Code2 className="w-4 h-4 text-amber-400" />
              Copiar ZPL
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={processando || etiquetasSelecionadas.length === 0}
              onClick={baixarPdfLista}
              className="border-slate-700 bg-slate-950 hover:bg-slate-800 text-slate-200 gap-1.5"
            >
              <FileDown className="w-4 h-4 text-sky-400" />
              Baixar PDF
            </Button>
          </div>

          <Button
            type="button"
            disabled={processando || etiquetasSelecionadas.length === 0}
            onClick={() => imprimirLista(etiquetasSelecionadas)}
            className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold gap-2 px-5"
          >
            {processando ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Printer className="w-4 h-4" />
            )}
            Imprimir Selecionadas ({etiquetasSelecionadas.length}{" "}
            {etiquetasSelecionadas.length === 1 ? "etiqueta" : "etiquetas"})
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
