import { describe, it, expect, beforeEach, vi } from "vitest";

const { mockEntities, mockToast } = vi.hoisted(() => ({
  mockEntities: {
    PedidoPdf: {
      upsert: vi.fn(),
      filter: vi.fn(),
      update: vi.fn(),
      create: vi.fn(),
      get: vi.fn(),
      subscribe: vi.fn(),
    },
    PedidoOdoo: {
      filter: vi.fn(),
      update: vi.fn(),
    },
    RotaEntrega: {
      filter: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
      get: vi.fn(),
      subscribe: vi.fn(),
    },
  },
  mockToast: {
    success: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
    loading: vi.fn(),
    dismiss: vi.fn(),
  },
}));

vi.mock("@/api/base44Client", () => ({
  base44: {
    entities: mockEntities,
    functions: { invoke: vi.fn() },
    integrations: { Core: { UploadFile: vi.fn(), InvokeLLM: vi.fn() } },
  },
}));

vi.mock("sonner", () => ({
  toast: mockToast,
}));

import * as backendCore from "../../base44/shared/logisticaPdfCore.ts";
import {
  ehAssinaturaPdf,
  ehNomeArquivoConsistenteComPedido,
  chavePedidoPdf,
  normalizarPedidoPdf,
  numeroOdooRota,
  itemCorrespondeAoPedido,
  resolverPdfItem,
  deduplicarItensRomaneio,
  validarArquivoPdfLocal,
  aplicarAlteracaoNumeroItem,
  mesclarItensRotaPreservandoPdfs,
  upsertPedidoPdf,
  buscarMapaPedidosPdf,
  atualizarPedidosOdooComPdf,
} from "@/lib/pedidoPdfHelper";
import {
  limparNumeroPedido,
  processarMapaBarracoes,
  buscarInfoPedidoNoMapa,
} from "@/lib/investigacaoBarracoesHelper";
import { normalizarItensRotaExtraidos } from "@/lib/rotaParser";
import {
  montarMapaPedidoOdooEstrito,
  notificarResultadoRomaneio,
} from "@/lib/romaneioCargaPdfHelper";

describe("Normalização canônica de pedidos (paridade backend + frontend)", () => {
  const casos = [
    ["S05129", "5129", "S05129"],
    ["s05129", "5129", "S05129"],
    ["SO05129", "5129", "S05129"],
    ["SO-05129", "5129", "S05129"],
    ["S5129", "5129", "S05129"],
    ["S05129-01", "5129", "S05129"],
    ["#S05129/2", "5129", "S05129"],
    ["05129", "5129", "S05129"],
    ["PED. 05129", "5129", "S05129"],
    ["302304", "302304", "S302304"],
    ["SO-2026-283427", "283427", "S283427"],
    ["5.129", "", ""],
    ["302.304", "", ""],
    ["NT", "", ""],
    ["nt", "", ""],
    ["N/T", "", ""],
    ["WH/MO/080", "", ""],
    ["OF 456", "", ""],
    ["MO/123", "", ""],
    ["00000", "", ""],
    ["", "", ""],
    [null, "", ""],
  ];

  it("normaliza todos os formatos igualmente no backend e no frontend", () => {
    for (const [entrada, chaveEsperada, canonicoEsperado] of casos) {
      expect(chavePedidoPdf(entrada)).toBe(chaveEsperada);
      expect(normalizarPedidoPdf(entrada)).toBe(canonicoEsperado);
      expect(backendCore.chavePedidoPdf(entrada)).toBe(chaveEsperada);
      expect(backendCore.normalizarPedidoPdf(entrada)).toBe(canonicoEsperado);
    }
  });

  it("corrigiu numeroOdooRota quando numero_odoo === 'NT' (usa numero_pedido se válido)", () => {
    expect(numeroOdooRota({ numero_odoo: "NT", numero_pedido: "S05129" })).toBe("S05129");
    expect(backendCore.numeroOdooRota({ numero_odoo: "NT", numero_pedido: "5129" })).toBe("S05129");
    expect(numeroOdooRota({ numero_odoo: "1195", numero_pedido: "302304" })).toBe("S01195");
    expect(numeroOdooRota({ numero_odoo: "NT", numero_pedido: "NT" })).toBe("");
    expect(numeroOdooRota({ numero_odoo: "", numero_pedido: "SO05129-01" })).toBe("S05129");
  });

  it("rejeita endsWith e substring em itemCorrespondeAoPedido", () => {
    const item = { numero_pedido: "S05129", numero_odoo: "S05129" };
    expect(itemCorrespondeAoPedido(item, "S05129")).toBe(true);
    expect(itemCorrespondeAoPedido(item, "SO5129")).toBe(true);
    expect(itemCorrespondeAoPedido(item, "S05129-01")).toBe(true);

    // Casos que o antigo endsWith casava errado:
    expect(itemCorrespondeAoPedido(item, "S15129")).toBe(false);
    expect(itemCorrespondeAoPedido(item, "S00129")).toBe(false);
    expect(itemCorrespondeAoPedido(item, "129")).toBe(false);
    expect(itemCorrespondeAoPedido(item, "512")).toBe(false);
    expect(itemCorrespondeAoPedido(item, "NT")).toBe(false);
    expect(itemCorrespondeAoPedido(item, "WH/MO/080")).toBe(false);
  });
});

describe("investigacaoBarracoesHelper — eliminação de envenenamento e fallback de PDF", () => {
  it("limparNumeroPedido('WH/MO/080') retorna '' e nunca '80'", () => {
    expect(limparNumeroPedido("WH/MO/080")).toBe("");
    expect(limparNumeroPedido("WH/MO/406632")).toBe("");
    expect(limparNumeroPedido("OF 456")).toBe("");
    expect(limparNumeroPedido("NT")).toBe("");
    expect(limparNumeroPedido("SO05129-01")).toBe("5129");
  });

  it("não envenena o mapa com odoo_id, of_odoo_id ou of_nome", () => {
    const mapa = processarMapaBarracoes({
      pedidosOdoo: [
        {
          id: "rec-1",
          numero_pedido: "S09001",
          odoo_id: "5129",       // colide com outro pedido S05129!
          of_odoo_id: "5130",    // colide com outro pedido S05130!
          of_nome: "WH/MO/080",  // antes gerava chave "80"!
          cliente_nome: "J A DO AMARAL",
          vendedor_nome: "CARLOS",
          pdf_pedido_url: "https://files.example/S09001.pdf",
          itens_telha_count: 2,
        },
      ],
    });

    expect(mapa["9001"]).toBeDefined();
    expect(mapa["5129"]).toBeUndefined();
    expect(mapa["5130"]).toBeUndefined();
    expect(mapa["80"]).toBeUndefined();
  });

  it("rejeita substring bidirecional e NUNCA rouba PDF de outro pedido do mesmo Cliente + Vendedor", () => {
    const mapa = processarMapaBarracoes({
      pedidosOdoo: [
        {
          id: "rec-amaral-1",
          numero_pedido: "S05129",
          cliente_nome: "J A DO AMARAL",
          vendedor_nome: "CARLOS",
          pdf_pedido_url: "https://files.example/S05129.pdf",
          anexo_1_url: "https://files.example/croqui_1.pdf",
          itens_telha_count: 1,
        },
      ],
    });

    // Outro pedido do MESMO cliente J A DO AMARAL (S05130) ainda sem registro no PedidoOdoo
    const infoOutroPedido = buscarInfoPedidoNoMapa(
      mapa,
      "S05130",
      "",
      "ROTA TELEMACO BORBA",
      "S05130",
      "J A DO AMARAL",
      "CARLOS"
    );
    expect(infoOutroPedido.matchExatoNumero).toBe(false);
    expect(infoOutroPedido.pedidoOdoo).toBeNull();

    // Substring: "512" não pode casar com "5129", nem "51290" com "5129"
    const infoSub = buscarInfoPedidoNoMapa(mapa, "S00512", "", "", "S00512", "OUTRO", "");
    expect(infoSub.matchExatoNumero).toBe(false);
    expect(infoSub.pedidoOdoo).toBeNull();

    // Item realmente sem número ("NT") pode inferir barracão mas NUNCA herda pedidoOdoo/PDF
    const infoNT = buscarInfoPedidoNoMapa(mapa, "NT", "", "", "NT", "J A DO AMARAL", "CARLOS");
    expect(infoNT.matchExatoNumero).toBe(false);
    expect(infoNT.pedidoOdoo).toBeNull();
    expect(infoNT.anexos).toEqual([]);
  });
});

describe("Resolução unificada, rejeição de croquis e deduplicação no Romaneio", () => {
  it("prioriza item.pdf_url > PedidoPdf > PedidoOdoo estrito e rejeita croquis anexo_1..10", () => {
    const itemSemUrl = { numero_pedido: "S05129", numero_odoo: "S05129" };

    // Croqui em anexo_1_url nunca é retornado
    const mapaPedidoOdooComCroqui = montarMapaPedidoOdooEstrito([itemSemUrl], {
      S05129: {
        matchExatoNumero: true,
        pedidoOdoo: {
          numero_pedido: "S05129",
          pdf_pedido_url: "",
          anexo_1_url: "https://files.example/croqui.pdf",
        },
        anexos: ["https://files.example/croqui.pdf"],
      },
    });
    expect(resolverPdfItem({ item: itemSemUrl, mapaPedidoPdf: {}, mapaPedidoOdoo: mapaPedidoOdooComCroqui }).url).toBe("");

    // PedidoPdf prevalece sobre PedidoOdoo
    const resPdf = resolverPdfItem({
      item: itemSemUrl,
      mapaPedidoPdf: {
        S05129: { pdf_url: "https://files.example/pedido_pdf_S05129.pdf", pdf_nome: "S05129.pdf" },
      },
      mapaPedidoOdoo: {
        S05129: { pdf_pedido_url: "https://files.example/odoo_antigo.pdf" },
      },
    });
    expect(resPdf.url).toBe("https://files.example/pedido_pdf_S05129.pdf");
    expect(resPdf.origem).toBe("pedido_pdf");

    // Override manual no item da rota prevalece sobre PedidoPdf
    const resRota = resolverPdfItem({
      item: { ...itemSemUrl, pdf_url: "https://files.example/manual_S05129.pdf" },
      mapaPedidoPdf: {
        S05129: { pdf_url: "https://files.example/pedido_pdf_S05129.pdf" },
      },
    });
    expect(resRota.url).toBe("https://files.example/manual_S05129.pdf");
    expect(resRota.origem).toBe("rota");
  });

  it("deduplica por número canônico e por pdf_url mantendo ordem do manifesto", () => {
    const itens = [
      { numero_pedido: "S05129", cliente: "J A DO AMARAL" },
      { numero_pedido: "SO5129-01", cliente: "J A DO AMARAL (linha repetida)" },
      { numero_pedido: "S05130", cliente: "M.T.A. MANUTENÇÃO" },
      { numero_pedido: "S05131", cliente: "M.T.A. MANUTENÇÃO (mesma URL errada)" },
      { numero_pedido: "S05132", cliente: "SEM PDF" },
      { numero_pedido: "S5132", cliente: "SEM PDF DUPLICADO" },
    ];

    const mapaPedidoPdf = {
      S05129: { pdf_url: "https://files.example/S05129.pdf", pdf_nome: "S05129.pdf" },
      S05130: { pdf_url: "https://files.example/S05130.pdf", pdf_nome: "S05130.pdf" },
      S05131: { pdf_url: "https://files.example/S05130.pdf", pdf_nome: "S05130.pdf" }, // mesma URL de S05130!
    };

    const res = deduplicarItensRomaneio(itens, (item) =>
      resolverPdfItem({ item, mapaPedidoPdf, mapaPedidoOdoo: {} })
    );

    expect(res.incluir.map((x) => x.canonico)).toEqual(["S05129", "S05130"]);
    expect(res.sem_pdf).toEqual(["S05132"]);
    expect(res.duplicados_ignorados.length).toBe(3);
    expect(res.conflitos_pdf).toEqual([
      {
        pedido: "S05131",
        canonico: "S05131",
        conflito_com: "S05130",
        pdf_url: "https://files.example/S05130.pdf",
      },
    ]);
    // Total de pedidos únicos inclui o pedido em conflito de URL para nunca mostrar "Deu boa! 100%"
    expect(res.incluir.length + res.sem_pdf.length + res.conflitos_pdf.length).toBe(4);

    // Paridade exata com o backendCore
    const resBackend = backendCore.deduplicarItensRomaneio(itens, (item) =>
      backendCore.resolverPdfItem({ item, mapaPedidoPdf, mapaPedidoOdoo: {} })
    );
    expect(resBackend.incluir.map((x) => x.canonico)).toEqual(["S05129", "S05130"]);
    expect(resBackend.sem_pdf).toEqual(["S05132"]);
    expect(resBackend.conflitos_pdf).toEqual(res.conflitos_pdf);
  });

  it("montarMapaPedidoOdooEstrito não sofre colisão quando dois itens têm numero_pedido vazio e numero_odoo distinto", () => {
    const itens = [
      { numero_pedido: "", numero_odoo: "S05129" },
      { numero_pedido: "", numero_odoo: "S05130" },
    ];
    const infoPedidosMap = {
      S05129: {
        matchExatoNumero: true,
        pedidoOdoo: { numero_pedido: "S05129", pdf_pedido_url: "https://files.example/S05129.pdf" },
      },
      S05130: {
        matchExatoNumero: true,
        pedidoOdoo: { numero_pedido: "S05130", pdf_pedido_url: "https://files.example/S05130.pdf" },
      },
    };

    const mapa = montarMapaPedidoOdooEstrito(itens, infoPedidosMap);
    expect(mapa.S05129?.pdf_pedido_url).toBe("https://files.example/S05129.pdf");
    expect(mapa.S05130?.pdf_pedido_url).toBe("https://files.example/S05130.pdf");
  });

  it("notificarResultadoRomaneio nunca exibe toast.success quando sem_pdf ou falhas não forem vazios", () => {
    vi.clearAllMocks();

    notificarResultadoRomaneio({
      acao: "gerar",
      sem_pdf: ["S05132"],
      falhas: [],
      toastId: "t1",
    });
    expect(mockToast.success).not.toHaveBeenCalled();
    expect(mockToast.warning).toHaveBeenCalledWith(
      expect.stringContaining("#S05132"),
      expect.objectContaining({ id: "t1" })
    );

    vi.clearAllMocks();
    notificarResultadoRomaneio({
      acao: "baixar",
      sem_pdf: [],
      falhas: [{ documento: "S05130", motivo: "sem assinatura %PDF-" }],
      toastId: "t2",
    });
    expect(mockToast.success).not.toHaveBeenCalled();
    expect(mockToast.warning).toHaveBeenCalledWith(
      expect.stringContaining("S05130"),
      expect.objectContaining({ id: "t2" })
    );

    vi.clearAllMocks();
    notificarResultadoRomaneio({
      acao: "gerar",
      sem_pdf: [],
      falhas: [],
      toastId: "t3",
    });
    expect(mockToast.warning).not.toHaveBeenCalled();
    expect(mockToast.success).toHaveBeenCalledTimes(1);
  });
});

describe("Validação binária %PDF-", () => {
  it("aceita %PDF- e rejeita arquivo vazio, HTML, JSON ou PNG", async () => {
    const pdfValido = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37]);
    const htmlErro = new TextEncoder().encode("<html>500 Internal Server Error</html>");
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]);

    expect(ehAssinaturaPdf(pdfValido)).toBe(true);
    expect(backendCore.ehAssinaturaPdf(pdfValido)).toBe(true);
    expect(ehAssinaturaPdf(new Uint8Array(0))).toBe(false);
    expect(ehAssinaturaPdf(htmlErro)).toBe(false);
    expect(ehAssinaturaPdf(pngBytes)).toBe(false);

    const fileFakeValido = {
      name: "S05129.pdf",
      type: "application/pdf",
      size: pdfValido.length,
      slice: () => ({ arrayBuffer: async () => pdfValido.buffer }),
    };
    const fileFakeVazio = { name: "vazio.pdf", type: "application/pdf", size: 0 };
    const fileFakeHtml = {
      name: "erro.pdf",
      type: "application/pdf",
      size: htmlErro.length,
      slice: () => ({ arrayBuffer: async () => htmlErro.buffer }),
    };

    expect((await validarArquivoPdfLocal(fileFakeValido)).valido).toBe(true);
    expect((await validarArquivoPdfLocal(fileFakeVazio)).valido).toBe(false);
    expect((await validarArquivoPdfLocal(fileFakeHtml)).valido).toBe(false);
  });

  it("ehNomeArquivoConsistenteComPedido rejeita arquivo explicitamente nomeado para outro pedido", () => {
    expect(ehNomeArquivoConsistenteComPedido("S05129.pdf", "S05129")).toBe(true);
    expect(ehNomeArquivoConsistenteComPedido("Pedido_SO05129.pdf", "S05129")).toBe(true);
    expect(ehNomeArquivoConsistenteComPedido("report.pdf", "S05129")).toBe(true);
    expect(ehNomeArquivoConsistenteComPedido("", "S05129")).toBe(true);
    expect(ehNomeArquivoConsistenteComPedido("S05130.pdf", "S05129")).toBe(false);
    expect(ehNomeArquivoConsistenteComPedido("Cotacao - SO05130.pdf", "S05129")).toBe(false);

    // Paridade backend
    expect(backendCore.ehNomeArquivoConsistenteComPedido("S05129.pdf", "S05129")).toBe(true);
    expect(backendCore.ehNomeArquivoConsistenteComPedido("S05130.pdf", "S05129")).toBe(false);
    expect(backendCore.ehNomeArquivoConsistenteComPedido("report.pdf", "S05129")).toBe(true);
  });
});

describe("Edição de rota e rotaParser — limpeza de PDF e preservação de numero_odoo", () => {
  it("limpa pdf_url e pdf_nome ao editar número do pedido", () => {
    const original = {
      numero_pedido: "S05129",
      numero_odoo: "S05129",
      pdf_url: "https://files.example/S05129.pdf",
      pdf_nome: "S05129.pdf",
    };

    // Mesma chave canônica (ex: S05129 -> SO05129): mantém PDF
    const mesmaChave = aplicarAlteracaoNumeroItem(original, {
      numero_pedido: "SO05129",
      numero_odoo: "SO05129",
    });
    expect(mesmaChave.pdf_url).toBe("https://files.example/S05129.pdf");

    // Número alterado (S05129 -> S05199): limpa PDF imediatamente
    const alterado = aplicarAlteracaoNumeroItem(original, {
      numero_pedido: "S05199",
      numero_odoo: "S05199",
    });
    expect(alterado.pdf_url).toBe("");
    expect(alterado.pdf_nome).toBe("");
  });

  it("mesclarItensRotaPreservandoPdfs preserva PDFs recém-chegados no servidor sem reanexar PDF em item editado", () => {
    const itensEditados = [
      {
        numero_pedido: " S05129 ",
        numero_odoo: " S05129 ",
        cliente: "CLIENTE A (editado)",
        pdf_url: "",
        _canonicoOriginal: "S05129",
        _temOdooDistinto: false,
      },
      {
        numero_pedido: "S05199",
        numero_odoo: "S05199",
        cliente: "CLIENTE B",
        pdf_url: "",
        _canonicoOriginal: "S05130", // era S05130 e foi corrigido para S05199
        _temOdooDistinto: true,
      },
    ];

    const itensServidor = [
      {
        numero_pedido: "S05129",
        numero_odoo: "S05129",
        pdf_url: "https://files.example/recem_chegado_S05129.pdf",
        pdf_nome: "S05129.pdf",
      },
      {
        numero_pedido: "S05130",
        numero_odoo: "S05130",
        pdf_url: "https://files.example/antigo_S05130.pdf",
        pdf_nome: "S05130.pdf",
      },
    ];

    const resultado = mesclarItensRotaPreservandoPdfs(itensEditados, itensServidor);
    expect(resultado[0].numero_pedido).toBe("S05129");
    expect(resultado[0].pdf_url).toBe("https://files.example/recem_chegado_S05129.pdf");
    expect(resultado[0].cliente).toBe("CLIENTE A (editado)");
    expect("_canonicoOriginal" in resultado[0]).toBe(false);
    expect("_temOdooDistinto" in resultado[0]).toBe(false);

    expect(resultado[1].numero_pedido).toBe("S05199");
    expect(resultado[1].pdf_url).toBe("");
    expect(resultado[1].pdf_nome).toBe("");
  });

  it("rotaParser preserva numero_odoo real quando distinto de numero_pedido", () => {
    const itens = normalizarItensRotaExtraidos(
      [
        { numero_pedido: "302304", numero_odoo: "1195", cliente: "GILBERTO" },
        { numero_pedido: "302305", numero_odoo: "NT", cliente: "TATIANE" },
        { numero_pedido: "S05129", numero_odoo: "", cliente: "AMARAL" },
      ],
      {},
      "ROTA PALMEIRA"
    );

    expect(itens[0].numero_pedido).toBe("302304");
    expect(itens[0].numero_odoo).toBe("1195");
    expect(numeroOdooRota(itens[0])).toBe("S01195");

    expect(itens[1].numero_pedido).toBe("302305");
    expect(itens[1].numero_odoo).toBe("NT");
    expect(numeroOdooRota(itens[1])).toBe("S302305");

    expect(itens[2].numero_pedido).toBe("S05129");
    expect(itens[2].numero_odoo).toBe("S05129");
  });
});

describe("associarPdfRotas — cursor página 2+, match estrito e CAS retry", () => {
  it("não envia sort nem fields a partir da página 2, faz match estrito e resolve conflito CAS", async () => {
    const chamadasFilter = [];
    const rota1JsonV1 = JSON.stringify([
      { numero_pedido: "S00129", numero_odoo: "S00129" }, // NÃO deve casar com S05129
      { numero_pedido: "S05129", numero_odoo: "S05129" }, // DEVE casar
    ]);
    const rota1JsonV2Concorrente = JSON.stringify([
      { numero_pedido: "S00129", numero_odoo: "S00129", pdf_url: "https://files.example/S00129.pdf", pdf_nome: "S00129.pdf" },
      { numero_pedido: "S05129", numero_odoo: "S05129" },
    ]);
    const rota2Json = JSON.stringify([
      { numero_pedido: "S15129", numero_odoo: "S15129" }, // NÃO deve casar com S05129
    ]);

    let tentativaUpdateRota1 = 0;
    let jsonFinalSalvo = "";

    const entidadeMock = {
      filter: vi.fn(async (_query, opts) => {
        chamadasFilter.push(opts);
        if (!opts.cursor) {
          return {
            items: [{ id: "rota-1", itens_json: rota1JsonV1 }],
            has_more: true,
            next_cursor: "cursor-page-2",
          };
        }
        return {
          items: [{ id: "rota-2", itens_json: rota2Json }],
          has_more: false,
          next_cursor: null,
        };
      }),
      updateMany: vi.fn(async (query, update) => {
        if (query.id === "rota-1") {
          tentativaUpdateRota1++;
          if (tentativaUpdateRota1 === 1) {
            // Simula conflito: outro callback alterou rota-1 entre o filter e o updateMany
            return { updated: 0 };
          }
          jsonFinalSalvo = update.$set.itens_json;
          return { updated: 1 };
        }
        return { updated: 0 };
      }),
      get: vi.fn(async (id) => {
        if (id === "rota-1") return { id: "rota-1", itens_json: rota1JsonV2Concorrente };
        return null;
      }),
    };

    const res = await backendCore.associarPdfRotas(
      entidadeMock,
      "SO05129",
      "https://files.example/S05129.pdf",
      "S05129.pdf",
      { esperar: async () => {} }
    );

    expect(res.atualizadas).toBe(1);
    expect(res.falhas).toEqual([]);

    // Página 1 tem sort + fields; Página 2 tem APENAS cursor + limit
    expect(chamadasFilter[0]).toEqual({ sort: "-created_date", limit: 50, fields: ["id", "itens_json"] });
    expect(chamadasFilter[1]).toEqual({ cursor: "cursor-page-2", limit: 50 });
    expect("sort" in chamadasFilter[1]).toBe(false);
    expect("fields" in chamadasFilter[1]).toBe(false);

    // Conflito CAS foi resolvido preservando o PDF concorrente de S00129 e associando S05129
    const itensSalvos = JSON.parse(jsonFinalSalvo);
    expect(itensSalvos[0].pdf_url).toBe("https://files.example/S00129.pdf");
    expect(itensSalvos[1].pdf_url).toBe("https://files.example/S05129.pdf");
  });
});

describe("Fluxo da entidade PedidoPdf e sincronização estrita de PedidoOdoo", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("upsertPedidoPdf grava chave canônica S0xxxx via upsert({ key: 'numero_pedido' })", async () => {
    mockEntities.PedidoPdf.upsert.mockResolvedValue({ created: 1, updated: 0, records: [] });

    await upsertPedidoPdf({
      numeroPedido: "SO5129-01",
      pdfUrl: "https://files.example/S05129.pdf",
      pdfNome: "S05129.pdf",
      tamanhoBytes: 42000,
      origem: "manual",
    });

    expect(mockEntities.PedidoPdf.upsert).toHaveBeenCalledTimes(1);
    const [records, options] = mockEntities.PedidoPdf.upsert.mock.calls[0];
    expect(options).toEqual({ key: "numero_pedido" });
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      numero_pedido: "S05129",
      chave_numerica: "5129",
      pdf_url: "https://files.example/S05129.pdf",
      pdf_nome: "S05129.pdf",
      tamanho_bytes: 42000,
      origem: "manual",
    });
  });

  it("buscarMapaPedidosPdf indexa registros por número canônico", async () => {
    mockEntities.PedidoPdf.filter.mockResolvedValue([
      { numero_pedido: "S05129", pdf_url: "https://files.example/S05129.pdf", pdf_nome: "S05129.pdf" },
    ]);

    const mapa = await buscarMapaPedidosPdf([{ numero_pedido: "5129", numero_odoo: "NT" }]);
    expect(mapa["S05129"]?.pdf_url).toBe("https://files.example/S05129.pdf");
  });

  it("atualizarPedidosOdooComPdf atualiza todos os registros exatos (sem limite 2 e sem campo pdf_url)", async () => {
    mockEntities.PedidoOdoo.filter.mockResolvedValue([
      { id: "of-1", numero_pedido: "S05129" },
      { id: "of-2", numero_pedido: "SO05129" },
      { id: "of-3", numero_pedido: "5129" },
      { id: "of-outro", numero_pedido: "S15129" }, // deve ser ignorado pelo filtro estrito
    ]);
    mockEntities.PedidoOdoo.update.mockResolvedValue({});

    const qtd = await atualizarPedidosOdooComPdf({
      numeroPedido: "S05129",
      pdfUrl: "https://files.example/S05129.pdf",
      pdfNome: "S05129.pdf",
    });

    expect(qtd).toBe(3);
    expect(mockEntities.PedidoOdoo.update).toHaveBeenCalledTimes(3);
    for (const call of mockEntities.PedidoOdoo.update.mock.calls) {
      expect(call[0]).not.toBe("of-outro");
      expect(call[1]).toEqual({
        pdf_pedido_url: "https://files.example/S05129.pdf",
        pdf_pedido_nome: "S05129.pdf",
      });
      expect("pdf_url" in call[1]).toBe(false);
    }
  });
});
