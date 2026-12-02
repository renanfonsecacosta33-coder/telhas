import { useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { base44 } from "@/api/base44Client";

const SENTINELAS_INVALIDAS = new Set([
  "",
  "NT",
  "N/T",
  "S/N",
  "SN",
  "SEM NUMERO",
  "SEM NÚMERO",
  "NONE",
  "NULL",
  "UNDEFINED",
  "-",
  "—",
]);

const PREFIXO_ORDEM_FABRICACAO = /^(?:WH\/MO|MO\/|OF[\s/-])/;

export function ehAssinaturaPdf(bytes) {
  if (!bytes || bytes.length < 5) return false;
  return (
    bytes[0] === 0x25 && // %
    bytes[1] === 0x50 && // P
    bytes[2] === 0x44 && // D
    bytes[3] === 0x46 && // F
    bytes[4] === 0x2d    // -
  );
}

export function ehUrlPdfValida(url) {
  if (typeof url !== "string") return false;
  const limpa = url.trim();
  if (!limpa) return false;
  return (
    limpa.startsWith("https://") ||
    limpa.startsWith("http://") ||
    limpa.toLowerCase().startsWith("data:application/pdf")
  );
}

/**
 * Extrai a chave numérica canônica de um número de pedido de venda.
 * Trata "SO05129", "S5129", "S05129-01", "#05129", "302304".
 * Rejeita "NT" e códigos de OF ("WH/MO/080", "OF 456").
 */
export function chavePedidoPdf(valor) {
  const bruto = String(valor ?? "").trim().toUpperCase();
  const semHash = bruto.replace(/^#+\s*/, "").trim();
  if (!semHash || SENTINELAS_INVALIDAS.has(semHash)) return "";
  if (PREFIXO_ORDEM_FABRICACAO.test(semHash)) return "";

  const semPrefixo = semHash.replace(/^(?:PEDIDO|PED|SO|S)[\s.\-:/]*/, "").trim();
  if (!semPrefixo) return "";

  const matchAno = semPrefixo.match(/^\d{4}-(\d{4,})(?:[-/]\d{1,2})?$/);
  const digitosPrincipais = matchAno
    ? matchAno[1]
    : (semPrefixo.match(/^(\d+)(?:[-/]\d{1,2})?$/)?.[1] ?? "");

  if (!digitosPrincipais) return "";
  const semZeros = digitosPrincipais.replace(/^0+/, "");
  return semZeros || "";
}

/**
 * Verifica se o nome do arquivo PDF contradiz explicitamente o número de pedido alvo.
 */
export function ehNomeArquivoConsistenteComPedido(nomeArquivo, pedido) {
  const chaveAlvo = chavePedidoPdf(pedido);
  if (!chaveAlvo) return false;
  const nome = String(nomeArquivo ?? "").trim().toUpperCase();
  if (!nome) return true;

  const encontrados = [...nome.matchAll(/(?:^|[^A-Z0-9])(SO?-?\d{4,})(?:[^A-Z0-9]|$)/g)]
    .map((m) => chavePedidoPdf(m[1]))
    .filter(Boolean);

  if (encontrados.length === 0) return true;
  return encontrados.includes(chaveAlvo);
}

/**
 * Normaliza qualquer número de pedido válido para a forma canônica "S0xxxx".
 */
export function normalizarPedidoPdf(valor) {
  const chave = chavePedidoPdf(valor);
  if (!chave) return "";
  return `S${chave.padStart(5, "0")}`;
}

export function variantesNumeroPedido(valor) {
  const chave = chavePedidoPdf(valor);
  if (!chave) return [];
  const canonico = `S${chave.padStart(5, "0")}`;
  const pad5 = chave.padStart(5, "0");
  const variantes = new Set([
    canonico,
    chave,
    pad5,
    `S${chave}`,
    `SO${pad5}`,
    `SO${chave}`,
  ]);
  const bruto = String(valor ?? "").trim();
  if (bruto && chavePedidoPdf(bruto) === chave) {
    variantes.add(bruto);
    variantes.add(bruto.toUpperCase());
  }
  return Array.from(variantes);
}

/**
 * Retorna o número canônico Odoo de um item de rota.
 * Quando numero_odoo === "NT" (ou inválido), faz fallback para numero_pedido se válido.
 */
export function numeroOdooRota(item) {
  if (!item || typeof item !== "object") return "";
  const candidatos = [item.numero_odoo, item.numero_pedido];
  for (const candidato of candidatos) {
    const canonico = normalizarPedidoPdf(candidato);
    if (canonico) return canonico;
  }
  return "";
}

export function itemCorrespondeAoPedido(item, pedido) {
  const chaveAlvo = chavePedidoPdf(pedido);
  if (!chaveAlvo) return false;
  const chaveItem = chavePedidoPdf(numeroOdooRota(item));
  return Boolean(chaveItem && chaveItem === chaveAlvo);
}

/**
 * Mesma regra unificada de resolução de PDF usada no gerarRomaneioPdf:
 * 1. item.pdf_url (override/vínculo na rota)
 * 2. PedidoPdf (fonte única por número canônico S0xxxx)
 * 3. PedidoOdoo.pdf_pedido_url por match estrito de numero_pedido
 * Nunca consulta croquis (anexo_1..10) nem Cliente + Vendedor.
 */
export function resolverPdfItem({ item, mapaPedidoPdf = {}, mapaPedidoOdoo = {} }) {
  const canonico = numeroOdooRota(item);
  const nomePadrao = canonico
    ? `${canonico}.pdf`
    : `Pedido_${String(item?.numero_pedido || "sem_numero").trim()}.pdf`;

  if (ehUrlPdfValida(item?.pdf_url)) {
    return {
      url: item.pdf_url.trim(),
      nome: item.pdf_nome || nomePadrao,
      origem: "rota",
      canonico,
    };
  }

  if (canonico) {
    const regPdf = mapaPedidoPdf?.[canonico];
    if (ehUrlPdfValida(regPdf?.pdf_url)) {
      return {
        url: regPdf.pdf_url.trim(),
        nome: regPdf.pdf_nome || nomePadrao,
        origem: "pedido_pdf",
        canonico,
      };
    }

    const regOdoo = mapaPedidoOdoo?.[canonico];
    if (ehUrlPdfValida(regOdoo?.pdf_pedido_url)) {
      return {
        url: regOdoo.pdf_pedido_url.trim(),
        nome: regOdoo.pdf_pedido_nome || nomePadrao,
        origem: "pedido_odoo",
        canonico,
      };
    }
  }

  return { url: "", nome: "", origem: null, canonico };
}

/**
 * Deduplica os itens do Romaneio na ordem do manifesto por número canônico e pdf_url.
 * Conflitos de mesma pdf_url entre pedidos DISTINTOS são reportados em conflitos_pdf
 * (não imprime duplicado, mas nunca esconde o conflito por trás de "100% pronto").
 */
export function deduplicarItensRomaneio(itens, resolverFn) {
  const incluir = [];
  const sem_pdf = [];
  const duplicados_ignorados = [];
  const conflitos_pdf = [];

  const pedidosVistos = new Set();
  const urlsVistas = new Map();

  for (const item of Array.isArray(itens) ? itens : []) {
    const resolvido = resolverFn(item);
    const canonico = resolvido.canonico || numeroOdooRota(item);
    const identificador =
      canonico ||
      String(item?.numero_pedido || item?.numero_odoo || "").trim() ||
      "SEM_NUMERO";
    const chaveUnica = canonico || identificador.toUpperCase();

    if (chaveUnica && chaveUnica !== "SEM_NUMERO") {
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

/**
 * Valida localmente se um File selecionado pelo usuário é um PDF real (%PDF- e tamanho > 0).
 */
export async function validarArquivoPdfLocal(file) {
  if (!file) return { valido: false, motivo: "Nenhum arquivo selecionado." };
  if (typeof file.size === "number" && file.size <= 0) {
    return { valido: false, motivo: "O arquivo PDF selecionado está vazio (0 bytes)." };
  }
  if (file.size > 25 * 1024 * 1024) {
    return { valido: false, motivo: "O arquivo PDF excede o limite máximo de 25 MB." };
  }
  try {
    const slice = typeof file.slice === "function" ? file.slice(0, 8) : file;
    const buffer = await slice.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (!ehAssinaturaPdf(bytes)) {
      return {
        valido: false,
        motivo: "O arquivo selecionado não é um PDF válido (assinatura %PDF- ausente).",
      };
    }
  } catch {
    const nomeOk = String(file.name || "").toLowerCase().endsWith(".pdf");
    const mimeOk = file.type === "application/pdf";
    if (!nomeOk && !mimeOk) {
      return { valido: false, motivo: "Por favor, selecione um arquivo em formato PDF." };
    }
  }
  return { valido: true, motivo: "" };
}

/**
 * Ao editar o número de pedido/Odoo de um item na rota, limpa pdf_url e pdf_nome
 * caso o número canônico tenha mudado, impedindo PDF de pedido antigo em pedido novo.
 */
export function aplicarAlteracaoNumeroItem(itemAtual, patch) {
  const proximo = { ...itemAtual, ...patch };
  const canonicoAntes = numeroOdooRota(itemAtual);
  const canonicoDepois = numeroOdooRota(proximo);
  if (canonicoAntes !== canonicoDepois) {
    return {
      ...proximo,
      pdf_url: "",
      pdf_nome: "",
    };
  }
  return proximo;
}

/**
 * Mescla os itens editados no EditarRotaDialog com os itens mais recentes do servidor,
 * preservando PDFs recém-chegados enquanto o modal estava aberto para itens cujo
 * número canônico não foi alterado.
 */
export function mesclarItensRotaPreservandoPdfs(itensEditados = [], itensServidor = []) {
  const mapaPdfServidor = {};
  for (const srv of Array.isArray(itensServidor) ? itensServidor : []) {
    const canonico = numeroOdooRota(srv);
    if (canonico && ehUrlPdfValida(srv?.pdf_url) && !mapaPdfServidor[canonico]) {
      mapaPdfServidor[canonico] = {
        pdf_url: srv.pdf_url.trim(),
        pdf_nome: srv.pdf_nome || `${canonico}.pdf`,
      };
    }
  }

  return (Array.isArray(itensEditados) ? itensEditados : []).map((it) => {
    const { _canonicoOriginal, _temOdooDistinto, ...bruto } = it || {};
    const limpo = {
      ...bruto,
      numero_pedido: String(bruto.numero_pedido || "").trim(),
      numero_odoo: String(bruto.numero_odoo || "").trim(),
    };
    const canonicoAtual = numeroOdooRota(limpo);
    const numeroMudou =
      typeof _canonicoOriginal === "string" &&
      _canonicoOriginal !== "" &&
      _canonicoOriginal !== canonicoAtual;

    if (numeroMudou) {
      return {
        ...limpo,
        pdf_url: "",
        pdf_nome: "",
      };
    }

    if (canonicoAtual && mapaPdfServidor[canonicoAtual]) {
      return {
        ...limpo,
        pdf_url: mapaPdfServidor[canonicoAtual].pdf_url,
        pdf_nome: mapaPdfServidor[canonicoAtual].pdf_nome,
      };
    }

    return limpo;
  });
}

/**
 * Consulta PedidoPdf em lote para os números canônicos fornecidos.
 */
export async function buscarMapaPedidosPdf(itensOuPedidos = []) {
  const canonicos = [
    ...new Set(
      (Array.isArray(itensOuPedidos) ? itensOuPedidos : [])
        .map((x) => (typeof x === "object" && x !== null ? numeroOdooRota(x) : normalizarPedidoPdf(x)))
        .filter(Boolean)
    ),
  ];

  if (canonicos.length === 0) return {};

  try {
    const regs = await base44.entities.PedidoPdf.filter(
      { numero_pedido: { $in: canonicos } },
      "-updated_date",
      200
    );
    const mapa = {};
    for (const reg of Array.isArray(regs) ? regs : []) {
      const c = normalizarPedidoPdf(reg?.numero_pedido);
      if (c && ehUrlPdfValida(reg?.pdf_url) && !mapa[c]) {
        mapa[c] = reg;
      }
    }
    return mapa;
  } catch (e) {
    console.warn("[pedidoPdfHelper] Falha ao consultar PedidoPdf:", e);
    return {};
  }
}

/**
 * Grava/atualiza o registro canônico na entidade PedidoPdf (upsert por numero_pedido).
 */
export async function upsertPedidoPdf({
  numeroPedido,
  pdfUrl,
  pdfNome = "",
  tamanhoBytes = 0,
  origem = "manual",
  requestId = "",
}) {
  const canonico = normalizarPedidoPdf(numeroPedido);
  const chave = chavePedidoPdf(numeroPedido);
  if (!canonico || !chave || !ehUrlPdfValida(pdfUrl)) return null;

  const payload = {
    numero_pedido: canonico,
    chave_numerica: chave,
    pdf_url: pdfUrl.trim(),
    pdf_nome: pdfNome || `${canonico}.pdf`,
    tamanho_bytes: Number(tamanhoBytes) || 0,
    origem,
    request_id: requestId || "",
    atualizado_em: new Date().toISOString(),
  };

  try {
    return await base44.entities.PedidoPdf.upsert([payload], { key: "numero_pedido" });
  } catch (err) {
    // Fallback seguro caso o ambiente ainda não suporte upsert no cliente
    console.warn("[pedidoPdfHelper] upsert PedidoPdf falhou, tentando fallback filter+update/create:", err);
    try {
      const existentes = await base44.entities.PedidoPdf.filter({ numero_pedido: canonico }, "-updated_date", 1);
      if (Array.isArray(existentes) && existentes.length > 0) {
        return await base44.entities.PedidoPdf.update(existentes[0].id, payload);
      }
      return await base44.entities.PedidoPdf.create(payload);
    } catch (e2) {
      console.warn("[pedidoPdfHelper] Fallback PedidoPdf falhou:", e2);
      return null;
    }
  }
}

/**
 * Atualiza TODOS os registros PedidoOdoo com match estrito de numero_pedido
 * (sem limite 2 e sem gravar campo inexistente pdf_url).
 */
export async function atualizarPedidosOdooComPdf({ numeroPedido, pdfUrl, pdfNome = "" }) {
  const chave = chavePedidoPdf(numeroPedido);
  const canonico = normalizarPedidoPdf(numeroPedido);
  if (!chave || !canonico || !ehUrlPdfValida(pdfUrl)) return 0;

  try {
    const variantes = variantesNumeroPedido(canonico);
    const candidatos = await base44.entities.PedidoOdoo.filter(
      { numero_pedido: { $in: variantes } },
      "-created_date",
      50
    );
    const exatos = (Array.isArray(candidatos) ? candidatos : []).filter(
      (p) => chavePedidoPdf(p?.numero_pedido) === chave
    );
    let atualizados = 0;
    for (const p of exatos) {
      await base44.entities.PedidoOdoo.update(p.id, {
        pdf_pedido_url: pdfUrl.trim(),
        pdf_pedido_nome: pdfNome || `${canonico}.pdf`,
      })
        .then(() => {
          atualizados++;
        })
        .catch(() => {});
    }
    return atualizados;
  } catch {
    return 0;
  }
}

/**
 * Hook React Query para ler a entidade PedidoPdf para um conjunto de itens/pedidos.
 */
export function useMapaPedidosPdf(itensOuPedidos = []) {
  const canonicos = useMemo(() => {
    return [
      ...new Set(
        (Array.isArray(itensOuPedidos) ? itensOuPedidos : [])
          .map((x) => (typeof x === "object" && x !== null ? numeroOdooRota(x) : normalizarPedidoPdf(x)))
          .filter(Boolean)
      ),
    ].sort();
  }, [itensOuPedidos]);

  const chaveQuery = canonicos.join(",");

  const query = useQuery({
    queryKey: ["pedidos-pdf", chaveQuery],
    queryFn: () => buscarMapaPedidosPdf(canonicos),
    enabled: canonicos.length > 0,
    placeholderData: (prev) => prev,
    staleTime: 20000,
    refetchInterval: () => (typeof document !== "undefined" && document.hidden ? false : 45000),
    refetchOnWindowFocus: false,
  });

  return {
    mapaPedidoPdf: query.data || {},
    isLoading: query.isLoading,
    refetch: query.refetch,
  };
}

/**
 * Assina eventos em tempo real de RotaEntrega e PedidoPdf, tratando payloads
 * com _oversize (buscando o registro completo via .get(evento.id) ou invalidando).
 */
export function useRealtimeLogisticaPdfs() {
  const queryClient = useQueryClient();

  useEffect(() => {
    const unsubs = [];
    const rotasGetPendentes = new Set();
    const timersOversize = new Map();

    const agendarBuscaRotaCompleta = (rotaId) => {
      if (!rotaId) {
        queryClient.invalidateQueries({ queryKey: ["rotas-entrega"] });
        return;
      }
      if (timersOversize.has(rotaId)) {
        clearTimeout(timersOversize.get(rotaId));
      }
      // Coalesce rajadas de eventos _oversize da mesma rota (ex: 13 PDFs chegando em 2s)
      const timer = setTimeout(() => {
        timersOversize.delete(rotaId);
        if (rotasGetPendentes.has(rotaId)) return;
        rotasGetPendentes.add(rotaId);
        base44.entities.RotaEntrega.get(rotaId)
          .then((rotaCompleta) => {
            if (!rotaCompleta) {
              queryClient.invalidateQueries({ queryKey: ["rotas-entrega"] });
              return;
            }
            queryClient.setQueriesData({ queryKey: ["rotas-entrega"] }, (lista) =>
              Array.isArray(lista)
                ? lista.map((r) => (r.id === rotaCompleta.id ? { ...r, ...rotaCompleta } : r))
                : lista
            );
          })
          .catch(() => {
            queryClient.invalidateQueries({ queryKey: ["rotas-entrega"] });
          })
          .finally(() => {
            rotasGetPendentes.delete(rotaId);
          });
      }, 150);
      timersOversize.set(rotaId, timer);
    };

    if (typeof base44?.entities?.RotaEntrega?.subscribe === "function") {
      try {
        const unsubRota = base44.entities.RotaEntrega.subscribe((evento) => {
          if (!evento) return;
          if (evento.type === "delete" || evento.type === "create") {
            queryClient.invalidateQueries({ queryKey: ["rotas-entrega"] });
            return;
          }
          if (evento.type !== "update") return;

          if (evento.data?._oversize || !evento.data?.itens_json) {
            agendarBuscaRotaCompleta(evento.id);
            return;
          }

          queryClient.setQueriesData({ queryKey: ["rotas-entrega"] }, (lista) =>
            Array.isArray(lista)
              ? lista.map((r) => (r.id === evento.id ? { ...r, ...evento.data } : r))
              : lista
          );
        });
        if (typeof unsubRota === "function") unsubs.push(unsubRota);
      } catch (e) {
        console.warn("[useRealtimeLogisticaPdfs] Erro ao assinar RotaEntrega:", e);
      }
    }

    if (typeof base44?.entities?.PedidoPdf?.subscribe === "function") {
      try {
        const unsubPdf = base44.entities.PedidoPdf.subscribe((evento) => {
          if (!evento) return;
          if (evento.type === "delete") {
            queryClient.invalidateQueries({ queryKey: ["pedidos-pdf"] });
            return;
          }

          const aplicarRegistroPdf = (reg) => {
            const canonico = normalizarPedidoPdf(reg?.numero_pedido);
            if (!canonico || !ehUrlPdfValida(reg?.pdf_url)) {
              queryClient.invalidateQueries({ queryKey: ["pedidos-pdf"] });
              return;
            }
            queryClient.setQueriesData({ queryKey: ["pedidos-pdf"] }, (mapaAtual) => {
              if (!mapaAtual || typeof mapaAtual !== "object") return mapaAtual;
              return { ...mapaAtual, [canonico]: reg };
            });
          };

          if (evento.data?._oversize || !evento.data?.numero_pedido) {
            if (evento.id) {
              base44.entities.PedidoPdf.get(evento.id)
                .then(aplicarRegistroPdf)
                .catch(() => queryClient.invalidateQueries({ queryKey: ["pedidos-pdf"] }));
            } else {
              queryClient.invalidateQueries({ queryKey: ["pedidos-pdf"] });
            }
            return;
          }

          aplicarRegistroPdf(evento.data);
        });
        if (typeof unsubPdf === "function") unsubs.push(unsubPdf);
      } catch (e) {
        console.warn("[useRealtimeLogisticaPdfs] Erro ao assinar PedidoPdf:", e);
      }
    }

    return () => {
      timersOversize.forEach((timer) => clearTimeout(timer));
      timersOversize.clear();
      unsubs.forEach((fn) => {
        try {
          fn();
        } catch {}
      });
    };
  }, [queryClient]);
}
