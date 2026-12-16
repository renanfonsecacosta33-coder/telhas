import { useEffect, useState } from "react";
import { gerarPdfEtiquetasBobinas } from "@/lib/etiquetasBobinasPdf";

export default function useEtiquetasBobinasPdf(bobinas, tamanho, ativo = true) {
  const [resultado, setResultado] = useState(null);
  useEffect(() => {
    if (!ativo || !bobinas.length) return;
    let url;
    const timer = setTimeout(() => {
      try {
        const pdf = gerarPdfEtiquetasBobinas(bobinas, tamanho);
        url = URL.createObjectURL(pdf.output("blob"));
        setResultado({ bobinas, tamanho, url });
      } catch (erro) {
        setResultado({ bobinas, tamanho, erro: `Não foi possível preparar as etiquetas: ${erro.message}` });
      }
    }, 0);
    return () => { clearTimeout(timer); if (url) URL.revokeObjectURL(url); };
  }, [ativo, bobinas, tamanho]);

  const atual = ativo && resultado?.bobinas === bobinas && resultado?.tamanho === tamanho;
  const pdfUrl = atual ? resultado.url || "" : "";
  const pdfErro = atual ? resultado.erro || "" : "";
  const nome = bobinas.length === 1 ? `Etiqueta_${bobinas[0].codigo || "Bobina"}` : `Etiquetas_${bobinas.length}_Bobinas`;
  const baixarPdf = () => {
    if (!pdfUrl) return;
    const link = document.createElement("a");
    link.href = pdfUrl;
    link.download = `${nome}_${tamanho}mm.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };
  const abrirPdf = () => {
    if (!pdfUrl) return false;
    const janela = window.open(pdfUrl, "_blank");
    if (!janela) return false;
    janela.opener = null;
    return true;
  };
  return { pdfUrl, pdfErro, baixarPdf, abrirPdf };
}