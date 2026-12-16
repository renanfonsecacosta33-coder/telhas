import React, { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import {
  Printer,
  X,
  Check,
  FileCode,
  ChevronDown,
  ChevronUp,
  Settings,
  Sparkles,
  Maximize2,
  Download,
  AlertTriangle,
  Loader2
} from "lucide-react";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { toast } from "sonner";
import { lerTamanhoEtiquetaPdf, salvarTamanhoEtiquetaPdf } from "@/lib/etiquetasBobinasPdf";
import useEtiquetasBobinasPdf from "@/components/bobinas/useEtiquetasBobinasPdf";
import EtiquetaBobinaPdfPreview from "@/components/bobinas/EtiquetaBobinaPdfPreview";

/**
 * Etiqueta BTW / Industrial para Bobinas
 * Otimizada para Impressoras Térmicas (Elgin L42PRO, Zebra, Argox)
 * Prévia e impressão usam o mesmo PDF vetorial com páginas no tamanho do rolo.
 * A exportação ZPL permanece disponível para envio pelo utilitário da impressora.
 */
export default function EtiquetaBTW({ bobina, onClose }) {
  const [tamanho, setTamanho] = useState(lerTamanhoEtiquetaPdf);
  const bobinasPdf = useMemo(() => bobina ? [bobina] : [], [bobina]);
  const { pdfUrl, pdfErro, baixarPdf, abrirPdf } = useEtiquetasBobinasPdf(bobinasPdf, tamanho);
  const [copiedZpl, setCopiedZpl] = useState(false);
  const [showGuiaElgin, setShowGuiaElgin] = useState(false);
  const [showDiagnostico, setShowDiagnostico] = useState(false);

  const hoje = format(new Date(), "dd/MM/yyyy", { locale: ptBR });
  const horaAtual = format(new Date(), "HH:mm", { locale: ptBR });
  const dataExib = bobina?.data_recebimento
    ? format(new Date(bobina.data_recebimento), "dd/MM/yyyy", { locale: ptBR })
    : hoje;

  const dim = bobina?.largura_mm ? `${bobina.largura_mm} mm` : "—";

  const pesoAtual = bobina?.peso_kg != null
    ? `${Number(bobina.peso_kg).toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 1 })} kg`
    : "—";

  const pesoBruto = bobina?.peso_inicial != null
    ? `${Number(bobina.peso_inicial).toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: 1 })} kg`
    : pesoAtual;

  const chapaReal = bobina?.chapa || "—";
  const corBobina = bobina?.cor || "—";
  const isCorteDobra = bobina?.setor === "corte_dobra";
  const chapaUtilizada = bobina?.espessura_utilizada || bobina?.chapa || "—";
  const fornecedor = (bobina?.fornecedor || "").trim() || "NÃO INFORMADO";
  const nfOrigem = bobina?.nf || "—";
  const qualidade = bobina?.qualidade || bobina?.espessura_real || "GV";
  const codigo = bobina?.codigo || "BOBINA";
  const subCod = bobina?.sub_cod || "—";
  const setorLabel = isCorteDobra ? "CORTE E DOBRA" : "TELHAS METÁLICAS";

  const handleMudarTamanho = (novoTamanho) => {
    setTamanho(novoTamanho);
    salvarTamanhoEtiquetaPdf(novoTamanho);
  };

  // Código ZPL nativo para impressoras térmicas (Elgin L42PRO / Zebra / Argox)
  const gerarZpl = () => {
    if (tamanho === "100x150") {
      return `^XA
^PW800
^LL1200
^FO30,30^GB740,1140,4^FS
^FO50,50^A0N,32,32^FDAJL FERRO E ACO^FS
^FO50,88^A0N,18,18^FDSISTEMA INDUSTRIAL - ${setorLabel}^FS
^FO520,50^A0N,20,20^FDRECEBIDO EM:^FS
^FO520,78^A0N,24,24^FD${dataExib}^FS
^FO50,120^GB700,3,3^FS
^FO50,135^GB700,135,135^FS
^FO60,150^A0N,105,100^FR^FD${codigo}^FS
^FO50,285^A0N,22,22^FDSUB-COD: ${subCod} | QUALIDADE: ${qualidade}^FS
^FO50,315^GB700,2,2^FS
^FO50,335^A0N,24,24^FDDIMENSOES / LARGURA:^FS
^FO350,330^A0N,34,34^FD${dim}^FS
^FO50,385^A0N,24,24^FDCHAPA REAL (ESPESSURA):^FS
^FO350,380^A0N,34,34^FD${chapaReal} mm^FS
^FO50,435^A0N,24,24^FD${isCorteDobra ? "CHAPA UTILIZADA:" : "COR DA BOBINA:"}^FS
^FO350,430^A0N,34,34^FD${isCorteDobra ? chapaUtilizada : corBobina}^FS
^FO50,485^A0N,24,24^FDFORNECEDOR / USINA:^FS
^FO350,485^A0N,26,26^FD${fornecedor.slice(0, 24)}^FS
^FO50,535^A0N,24,24^FDNOTA FISCAL ORIGEM:^FS
^FO350,530^A0N,34,34^FD${nfOrigem}^FS
^FO50,585^GB700,2,2^FS
^FO50,610^GB340,110,2^FS
^FO70,625^A0N,20,20^FDPESO BRUTO INICIAL^FS
^FO70,660^A0N,38,38^FD${pesoBruto}^FS
^FO410,610^GB340,110,3^FS
^FO430,625^A0N,20,20^FDPESO LIQUIDO ATUAL^FS
^FO430,660^A0N,44,44^FD${pesoAtual}^FS
^FO50,740^GB700,2,2^FS
^FO70,760^BQN,2,7^FDQA,https://fabricas.base44.app/bobina-qr/${bobina?.id || codigo}^FS
^FO320,770^A0N,26,26^FDRASTREABILIDADE DIGITAL^FS
^FO320,810^A0N,20,20^FDEscaneie com smartphone ou PDA^FS
^FO320,840^A0N,20,20^FDpara historico de consumo e OPs^FS
^FO320,880^A0N,22,22^FDLOTE INTERNO: ${codigo}^FS
^FO50,1050^GB700,2,2^FS
^FO50,1070^A0N,18,18^FDAJL FERRO E ACO - ETIQUETA TERMICA ELGIN L42PRO^FS
^FO50,1095^A0N,16,16^FDEmissao: ${hoje} as ${horaAtual}^FS
^XZ`;
    }

    return `^XA
^PW800
^LL600
^FO30,20^GB740,560,3^FS
^FO50,35^A0N,30,30^FDAJL FERRO E ACO - ${setorLabel}^FS
^FO50,65^A0N,72,72^FD${codigo}^FS
^FO50,140^GB700,2,2^FS
^FO50,155^A0N,22,22^FDDIMENSAO: ${dim} | CHAPA: ${chapaReal} mm^FS
^FO50,185^A0N,22,22^FD${isCorteDobra ? "CHAPA UTIL:" : "COR:"} ${isCorteDobra ? chapaUtilizada : corBobina} | QUAL: ${qualidade}^FS
^FO50,215^A0N,22,22^FDFORNECEDOR: ${fornecedor.slice(0, 26)}^FS
^FO50,245^A0N,24,24^FDNF: ${nfOrigem} | PESO ATUAL: ${pesoAtual}^FS
^FO50,285^GB700,2,2^FS
^FO50,305^BQN,2,6^FDQA,https://fabricas.base44.app/bobina-qr/${bobina?.id || codigo}^FS
^FO250,320^A0N,24,24^FDBOBINA RASTREADA POR QR^FS
^FO250,355^A0N,20,20^FDLote: ${codigo} | NF: ${nfOrigem}^FS
^FO250,390^A0N,20,20^FDEmissao: ${hoje}^FS
^FO50,520^GB700,2,2^FS
^FO50,535^A0N,16,16^FDAJL FERRO E ACO - ELGIN L42PRO^FS
^XZ`;
  };

  const handleCopyZpl = () => {
    const code = gerarZpl();
    navigator.clipboard.writeText(code);
    setCopiedZpl(true);
    toast.success("Código ZPL copiado! Compatível com Elgin L42PRO e Zebra.");
    setTimeout(() => setCopiedZpl(false), 2500);
  };

  const handleDownloadZpl = () => {
    const zpl = gerarZpl();
    const blob = new Blob([zpl], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `Etiqueta_${codigo}_${tamanho}.zpl`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success("Arquivo .ZPL baixado para envio direto!");
  };

  const handleDownloadPdf = () => {
    baixarPdf();
  };

  const handlePrint = () => {
    if (!abrirPdf()) {
      toast.error("O navegador bloqueou a nova aba. Use Baixar PDF e abra o arquivo para imprimir.");
      return;
    }
    toast.info("PDF aberto. Selecione o papel da etiqueta e tamanho real (100%) ao imprimir.");
  };

  return createPortal(
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
      <div className="bg-background border border-border rounded-2xl shadow-2xl max-w-2xl w-full max-h-[96vh] flex flex-col overflow-hidden animate-in fade-in-50 zoom-in-95 duration-150">
        {/* Header Modal */}
        <div className="px-5 py-3.5 border-b border-border flex items-center justify-between bg-card shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center font-bold">
              🏷️
            </div>
            <div>
              <h3 className="font-bold text-base leading-tight flex items-center gap-2">
                Etiqueta Industrial da Bobina
                <span className="text-xs px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300 font-mono font-bold">
                  {codigo}
                </span>
              </h3>
              <p className="text-xs text-muted-foreground">
                Otimizada para Elgin L42PRO Full, Zebra e impressoras térmicas
              </p>
            </div>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} className="rounded-full">
            <X className="w-4 h-4" />
          </Button>
        </div>

        {/* Barra de Seleção de Tamanho */}
        <div className="px-5 py-2.5 bg-muted/40 border-b border-border flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
              <Maximize2 className="w-3.5 h-3.5" /> Rolo:
            </span>
            <div className="inline-flex rounded-lg border border-border bg-background p-0.5">
              <button
                type="button"
                onClick={() => handleMudarTamanho("100x150")}
                className={`px-3 py-1 rounded-md text-xs font-bold transition-all flex items-center gap-1 ${
                  tamanho === "100x150"
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                100 × 150 mm
                <span className="text-[10px] opacity-80 font-normal">(Sua Elgin)</span>
              </button>
              <button
                type="button"
                onClick={() => handleMudarTamanho("100x75")}
                className={`px-3 py-1 rounded-md text-xs font-bold transition-all ${
                  tamanho === "100x75"
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                100 × 75 mm
              </button>
              <button
                type="button"
                onClick={() => handleMudarTamanho("100x50")}
                className={`px-3 py-1 rounded-md text-xs font-bold transition-all ${
                  tamanho === "100x50"
                    ? "bg-primary text-primary-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                100 × 50 mm
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setShowDiagnostico(!showDiagnostico)}
              className="h-7 text-xs gap-1.5 text-amber-600 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/40"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              Não imprimiu? Diagnóstico
              {showDiagnostico ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setShowGuiaElgin(!showGuiaElgin)}
              className="h-7 text-xs gap-1.5 text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40"
            >
              <Settings className="w-3.5 h-3.5" />
              Configurar Elgin
              {showGuiaElgin ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </Button>
          </div>
        </div>

        {showDiagnostico && (
          <div className="shrink-0 space-y-2 border-b border-border bg-muted px-5 py-3 text-xs">
            <p className="font-bold text-foreground">A etiqueta ficou pequena ou girada no canto?</p>
            <div className="grid gap-2.5 md:grid-cols-3">
              <div className="space-y-1 rounded-lg border border-border bg-card p-2.5">
                <strong>1. Confira o papel no computador:</strong>
                <p className="text-muted-foreground">O rolo físico não define o tamanho no computador. Selecione {tamanho.replace("x", " × ")} mm tanto na impressão do PDF quanto nas preferências da Elgin, não A4 ou Carta.</p>
              </div>
              <div className="space-y-1 rounded-lg border border-border bg-card p-2.5">
                <strong>2. Desative a redução:</strong>
                <p className="text-muted-foreground">Use tamanho real (100%), {tamanho === "100x150" ? "retrato" : "paisagem"} e uma página por folha. Não selecione várias páginas por folha ou ajuste automático.</p>
              </div>
              <div className="space-y-1 rounded-lg border border-border bg-card p-2.5">
                <strong>3. Compare com o PDF:</strong>
                <p className="text-muted-foreground">A prévia mostra o próprio arquivo de impressão. Se ele ocupa a página no PDF mas sai pequeno no papel, confira a escala e o formato nas preferências da impressora. Use Baixar PDF para abrir em outro leitor.</p>
              </div>
            </div>
          </div>
        )}

        {/* Guia Rápido Elgin (Acordeão) */}
        {showGuiaElgin && (
          <div className="px-5 py-3 bg-blue-50/80 dark:bg-blue-950/30 border-b border-blue-200 dark:border-blue-900 text-xs text-blue-950 dark:text-blue-100 space-y-2 shrink-0 animate-in fade-in-50">
            <div className="flex items-center gap-1.5 font-bold text-blue-800 dark:text-blue-300">
              <Sparkles className="w-4 h-4 text-blue-600 dark:text-blue-400" />
              Configuração do papel e da escala na ELGIN L42PRO:
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              <div className="bg-background/80 p-2.5 rounded-lg border border-blue-200/60 dark:border-blue-800/40 space-y-1">
                <strong className="text-blue-700 dark:text-blue-300 block">1. Na janela de impressão do PDF:</strong>
                <ul className="list-disc pl-4 space-y-0.5 text-muted-foreground">
                  <li>Destino: <strong>ELGIN L42PRO FULL</strong></li>
                  <li>Papel: <strong>{tamanho.replace("x", " × ")} mm</strong>, igual ao rolo</li>
                  <li>Escala: <strong>Tamanho real (100%)</strong>, nunca ajustar à página</li>
                  <li>Orientação: <strong>{tamanho === "100x150" ? "Retrato" : "Paisagem"}</strong>; <strong>1 página por folha</strong></li>
                </ul>
              </div>
              <div className="bg-background/80 p-2.5 rounded-lg border border-blue-200/60 dark:border-blue-800/40 space-y-1">
                <strong className="text-blue-700 dark:text-blue-300 block">2. No Driver da Elgin (Windows):</strong>
                <ul className="list-disc pl-4 space-y-0.5 text-muted-foreground">
                  <li>Painel de Controle → Impressoras → Elgin L42PRO</li>
                  <li>Preferências de Impressão → <strong>Configurar Página</strong></li>
                  <li>Defina Largura: <strong>100 mm</strong> / Altura: <strong>{tamanho.split("x")[1]} mm</strong></li>
                  <li>Aba Estoque / Mídia: <strong>Etiqueta com Espaçamento (Gap)</strong></li>
                </ul>
              </div>
            </div>
          </div>
        )}

        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
          <EtiquetaBobinaPdfPreview url={pdfUrl} erro={pdfErro} tamanho={tamanho} />
        </div>

        {/* Rodapé com Ações */}
        <div className="p-4 border-t border-border bg-card flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCopyZpl}
              className="gap-1.5 text-xs font-semibold"
              title="Copiar código ZPL para BarTender ou utilitário da Elgin"
            >
              {copiedZpl ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span className="text-emerald-600 font-bold">ZPL Copiado!</span>
                </>
              ) : (
                <>
                  <FileCode className="w-3.5 h-3.5 text-amber-600" />
                  <span>Copiar ZPL</span>
                </>
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleDownloadZpl}
              className="gap-1.5 text-xs font-semibold text-muted-foreground hover:text-foreground"
              title="Baixar arquivo .ZPL para envio direto à impressora"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Baixar .ZPL</span>
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={handleDownloadPdf}
              disabled={!pdfUrl}
              className="gap-1.5 text-xs font-bold bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-950 dark:text-blue-300 border border-blue-200 dark:border-blue-800"
              title="Baixar o mesmo PDF da prévia, com o tamanho físico da etiqueta"
            >
              {!pdfUrl ? (
                <>
                  {!pdfErro && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{pdfErro ? "PDF indisponível" : "Gerando PDF..."}</span>
                </>
              ) : (
                <>
                  <Download className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span>Baixar PDF ({tamanho})</span>
                </>
              )}
            </Button>
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <Button variant="outline" size="sm" onClick={onClose}>
              Fechar
            </Button>
            <Button
              size="sm"
              onClick={handlePrint}
              disabled={!pdfUrl}
              className="gap-2 bg-primary text-primary-foreground font-bold hover:opacity-90 shadow-md"
            >
              <Printer className="w-4 h-4" />
              Abrir PDF para imprimir
            </Button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}