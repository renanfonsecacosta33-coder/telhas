/**
 * fotoUpload.js
 *
 * Envio de fotos do chão de fábrica com blindagem total.
 *
 * Por que existe: a finalização de OP exige foto. Se o envio falha por qualquer
 * motivo (arquivo em formato estranho, blob/base64, limite de requisições,
 * compressão travada ou queda de rede), o operador fica preso sem conseguir
 * finalizar o pedido.
 *
 * Aqui o envio:
 *  - sempre entrega um File real (blob e data URL são recusados pelo servidor);
 *  - comprime antes, mas nunca depende da compressão ter dado certo;
 *  - passa pela fila global com repetição automática em caso de limite (429);
 *  - se ainda falhar, tenta o arquivo original e depois uma versão menor.
 */

import { base44 } from "@/api/base44Client";
import { comprimirImagemParaUpload } from "@/lib/compressImage";

const MAX_TENTATIVAS_UPLOAD = 3;

function ehLimite(erro) {
  if (!erro) return false;
  if (erro.status === 429) return true;
  return /rate limit|too many requests/i.test(String(erro.message || ""));
}

const TIPO_POR_EXTENSAO = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
};

function tipoDaFoto(arquivo) {
  if (arquivo.type) return arquivo.type;
  const ext = String(arquivo.name || "").split(".").pop().toLowerCase();
  return TIPO_POR_EXTENSAO[ext] || "image/jpeg";
}

function comoArquivo(entrada, nome) {
  if (entrada instanceof File) {
    // iPhone/Android às vezes entregam a foto sem tipo: sem ele a compressão é pulada.
    if (!entrada.type) {
      return new File([entrada], entrada.name || nome, { type: tipoDaFoto(entrada) });
    }
    return entrada;
  }
  if (typeof Blob !== "undefined" && entrada instanceof Blob) {
    return new File([entrada], nome, { type: entrada.type || "image/jpeg" });
  }
  throw new Error("Arquivo de foto inválido.");
}

// A foto é uma ação do operador e NÃO entra na fila das listagens: esperando a
// janela de requisições da tela, o envio podia ficar parado por até um minuto.
async function subir(arquivo) {
  let ultimoErro = null;
  for (let tentativa = 1; tentativa <= MAX_TENTATIVAS_UPLOAD; tentativa++) {
    try {
      const resposta = await base44.integrations.Core.UploadPublicFile({ file: arquivo });
      const url = resposta?.file_url;
      if (!url) throw new Error("O servidor não devolveu o link da foto.");
      return url;
    } catch (erro) {
      ultimoErro = erro;
      const redeInstavel = !erro?.status;
      if (!ehLimite(erro) && !redeInstavel) throw erro;
      if (tentativa === MAX_TENTATIVAS_UPLOAD) break;
      await new Promise((r) => setTimeout(r, 700 * tentativa));
    }
  }
  throw ultimoErro || new Error("Não foi possível enviar a foto.");
}

/**
 * Envia a foto e devolve o link público permanente.
 * @param {File|Blob} entrada foto escolhida/t irada pelo operador
 * @returns {Promise<string>} file_url da foto
 */
export async function enviarFotoProducao(entrada, { maxDim = 1024, qualidade = 0.68, nome = "foto.jpg" } = {}) {
  const original = comoArquivo(entrada, nome);

  let otimizada = original;
  try {
    otimizada = comoArquivo(await comprimirImagemParaUpload(original, maxDim, qualidade), nome);
  } catch {
    otimizada = original;
  }

  try {
    return await subir(otimizada);
  } catch (erro) {
    if (otimizada === original) throw erro;

    // 2ª tentativa: arquivo original (sem compressão)
    try {
      return await subir(original);
    } catch {}

    // 3ª tentativa: versão bem menor, para conexões fracas
    const menor = await comprimirImagemParaUpload(original, 900, 0.6).catch(() => original);
    return await subir(comoArquivo(menor, nome));
  }
}