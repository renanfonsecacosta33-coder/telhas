import { describe, it, expect, vi } from "vitest";

vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: { me: vi.fn().mockResolvedValue(null) },
  },
}));

import {
  extrairProdutosParaEtiqueta,
  expandirEtiquetasPorVolume,
  montarUrlQrCustoEtiqueta,
  gerarZplEtiquetas,
  gerarHtmlImpressaoEtiquetas,
  obterInfoImpressaoEtiquetas,
  obterBadgeDestinoPedido,
} from "./etiquetaProdutoFinalizadoHelper";

describe("etiquetaProdutoFinalizadoHelper", () => {
  const ofTelha = {
    id: "of-1",
    numero_pedido: "S08076",
    of_nome: "WH/MO/04218",
    of_odoo_id: "4218",
    cliente_nome: "J A DO AMARAL LTDA",
    vendedor_nome: "Vera",
    unidade: "Matriz AJL",
    categoria: "Telhas",
    data_entrega: "2026-12-02",
    retira_agora: true,
    itens_json: JSON.stringify([
      {
        produto: "TELHA TP-40 SANDUÍCHE EPS 30mm",
        espessura: "0,43",
        cor: "BRANCO",
        quantidade: 15,
        unidade: "pçs",
      },
      {
        produto: "CUMEEIRA TP-40",
        espessura: "0,43",
        cor: "BRANCO",
        quantidade: 8,
        unidade: "pçs",
      },
    ]),
    historico_log: [
      {
        data: "2026-12-02T12:45:00Z",
        acao: "concluido_100",
        usuario: "Marco Viana",
      },
      {
        data: "2026-12-02T13:10:00Z",
        acao: "etiquetas_impressas",
        usuario: "renan@ajl.com.br",
        detalhes: "3 etiqueta(s) (100 × 70 mm) via Impressão Térmica",
      },
    ],
  };

  const ofCd = {
    id: "of-2",
    numero_pedido: "S08076",
    of_nome: "WH/MO/04219",
    of_odoo_id: "4219",
    cliente_nome: "J A DO AMARAL LTDA",
    vendedor_nome: "Vera",
    unidade: "Matriz AJL",
    categoria: "Corte & Dobra",
    data_entrega: "2026-12-02",
    itens_json: JSON.stringify([
      {
        produto: "RUFO PINGADEIRA 3M",
        espessura: "0,50",
        cor: "GALVALUME",
        quantidade: 6,
        unidade: "pçs",
      },
    ]),
  };

  const pedidosProducao = [
    {
      id: "op-t1",
      pedido_odoo_id: "of-1",
      item_idx: 0,
      numero_pedido: "S08076",
      maquina: "TP - 40",
      operador: "Marco Viana",
      variacoes_telhas: [
        { qtd: 5, comprimento: 6 },
        { qtd: 10, comprimento: 4.5 },
      ],
      kg_estimado: 312,
      status: "finalizado",
      data_conclusao: "2026-12-02T12:45:00Z",
    },
  ];

  const ordensCD = [
    {
      id: "op-cd1",
      pedido_odoo_id: "of-2",
      item_idx: 0,
      numero_pedido: "S08076",
      maquina: "DOBRA 3M",
      operador: "Lucas Silva",
      dimensoes_livres: "Corte 250mm × 3000mm",
      peso_kg: 48.5,
      status: "finalizado",
    },
  ];

  it("extrai todos os produtos de multiplas OFs cruzando Telhas e Corte & Dobra", () => {
    const produtos = extrairProdutosParaEtiqueta({
      ofs: [ofTelha, ofCd],
      pedidosProducao,
      ordensCD,
    });

    expect(produtos).toHaveLength(3);
    expect(produtos[0].itemNumero).toBe(1);
    expect(produtos[0].totalItens).toBe(3);
    expect(produtos[0].destinoBadge).toBe("RETIRA BALCÃO");
    expect(produtos[0].medidasCortes).toContain("5× 6,00m");
    expect(produtos[0].medidasCortes).toContain("10× 4,50m");
    expect(produtos[0].pesoTexto).toBe("312 kg");
    expect(produtos[0].maquinaTexto).toBe("TP - 40");
    expect(produtos[0].dataConclusaoTexto).toBe("02/12/2026 às 09:45");

    expect(produtos[2].itemNumero).toBe(3);
    expect(produtos[2].setor).toBe("Corte & Dobra");
    expect(produtos[2].maquinaTexto).toBe("DOBRA 3M");
    expect(produtos[2].pesoTexto).toBe("48,5 kg");
  });

  it("gera item unico quando a OF nao possui itens_json", () => {
    const produtos = extrairProdutosParaEtiqueta({
      pedido: {
        id: "of-sem-itens",
        numero_pedido: "S09999",
        cliente_nome: "CLIENTE TESTE",
        descricao: "Lote Telha Ondulada",
        unidade: "Pinhais",
      },
    });
    expect(produtos).toHaveLength(1);
    expect(produtos[0].produtoNome).toBe("Lote Telha Ondulada");
    expect(produtos[0].destinoBadge).toBe("EXPEDIÇÃO");
  });

  it("nunca retorna a palavra PRIORIDADE no badge de destino", () => {
    expect(obterBadgeDestinoPedido([{ retira_agora: true }])).toBe("RETIRA BALCÃO");
    expect(obterBadgeDestinoPedido([{ prioridade_nivel: 2, is_rota: true }])).toBe("ROTA DE ENTREGA");
    expect(obterBadgeDestinoPedido([{ prioridade_nivel: 1 }])).toBe("EXPEDIÇÃO");
  });

  it("expande volumes Vol 1/N..N/N ignorando produtos desmarcados", () => {
    const produtos = extrairProdutosParaEtiqueta({
      ofs: [ofTelha],
      pedidosProducao,
    });
    produtos[0].volumes = 3;
    produtos[1].selecionado = false;

    const etiquetas = expandirEtiquetasPorVolume(produtos);
    expect(etiquetas).toHaveLength(3);
    expect(etiquetas.map((e) => `${e.volumeAtual}/${e.volumeTotal}`)).toEqual([
      "1/3",
      "2/3",
      "3/3",
    ]);
    expect(etiquetas[0].codigoEtiqueta).toBe("ETQ-S08076-I1-V1");
    expect(etiquetas[2].codigoEtiqueta).toBe("ETQ-S08076-I1-V3");
  });

  it("monta URL de QR Code apontando para a rota protegida de custos", () => {
    const url = montarUrlQrCustoEtiqueta(
      {
        numeroPedido: "#S08076",
        itemNumero: 2,
        volumeAtual: 1,
        volumeTotal: 3,
        ofNome: "WH/MO/04218",
      },
      "https://fabricas.base44.app"
    );
    expect(url).toContain("https://fabricas.base44.app/etiqueta-custo/S08076?");
    expect(url).toContain("item=2");
    expect(url).toContain("vol=1%2F3");
    expect(url).toContain("of=WH%2FMO%2F04218");
  });

  it("gera ZPL 100x70 e 100x150 com logo AJL (^GFA), QR de custos e sem PRIORIDADE", () => {
    const produtos = extrairProdutosParaEtiqueta({ ofs: [ofTelha], pedidosProducao });
    const etiquetas = expandirEtiquetasPorVolume([produtos[0]]);

    const zpl70 = gerarZplEtiquetas(etiquetas, "100x70", "https://fabricas.base44.app");
    expect(zpl70).toContain("^PW800");
    expect(zpl70).toContain("^LL560");
    expect(zpl70).toContain("^GFA,");
    expect(zpl70).toContain("^BQN,2,4^FDQA,https://fabricas.base44.app/etiqueta-custo/S08076");
    expect(zpl70).toContain("CUSTOS - SENHA");
    expect(zpl70.toUpperCase()).not.toContain("PRIORIDADE");

    const zpl150 = gerarZplEtiquetas(etiquetas, "100x150", "https://fabricas.base44.app");
    expect(zpl150).toContain("^PW800");
    expect(zpl150).toContain("^LL1200");
    expect(zpl150).toContain("^GFA,");
    expect(zpl150).toContain("FINALIZADO EM");
    expect(zpl150).toContain("02/12/2026");
    expect(zpl150).not.toContain("ENTREGA PREVISTA");
    expect(zpl150).toContain("CUSTOS - ACESSO COM SENHA");
    expect(zpl150.toUpperCase()).not.toContain("PRIORIDADE");
  });

  it("gera HTML de impressao com logo oficial AJL, data de finalizacao e sem ENTREGA PREVISTA nem PRIORIDADE", () => {
    const produtos = extrairProdutosParaEtiqueta({ ofs: [ofTelha], pedidosProducao });
    const etiquetas = expandirEtiquetasPorVolume([produtos[0]]);

    const html70 = gerarHtmlImpressaoEtiquetas(etiquetas, {
      tamanho: "100x70",
      qrMap: { "ETQ-S08076-I1-V1": "data:image/png;base64,AAA" },
    });
    expect(html70).toContain("size: 100mm 70mm");
    expect(html70).toContain("/logo-ajl-etiqueta.png");
    expect(html70).toContain("CUSTOS · SENHA");
    expect(html70).toContain("Finalizado: 02/12/2026 às 09:45");
    expect(html70.toUpperCase()).not.toContain("PRIORIDADE");

    const html150 = gerarHtmlImpressaoEtiquetas(etiquetas, {
      tamanho: "100x150",
      qrMap: { "ETQ-S08076-I1-V1": "data:image/png;base64,AAA" },
    });
    expect(html150).toContain("size: 100mm 150mm");
    expect(html150).toContain("/logo-ajl-etiqueta.png");
    expect(html150).toContain("FINALIZADO EM");
    expect(html150).toContain("02/12/2026");
    expect(html150).not.toContain("ENTREGA PREVISTA");
    expect(html150).toContain("CUSTOS · ACESSO COM SENHA");
    expect(html150.toUpperCase()).not.toContain("PRIORIDADE");
  });

  it("evita redundancia MT / m quando a unidade do Odoo ja esta em metros", () => {
    const produtos = extrairProdutosParaEtiqueta({
      pedido: {
        id: "of-mt",
        numero_pedido: "S00927",
        cliente_nome: "TADEU POKSZYVA",
        itens_json: JSON.stringify([
          { produto: "Telha TP 25", quantidade: 109, unidade: "MT" },
        ]),
      },
      pedidosProducao: [
        {
          id: "op-mt",
          pedido_odoo_id: "of-mt",
          item_idx: 0,
          numero_pedido: "S00927",
          metragem_mm: 6070,
          metros: 18,
          status: "finalizado",
        },
      ],
    });
    expect(produtos[0].quantidadeTexto).toBe("109,3 m");
  });

  it("le corretamente o status de etiquetas impressas no historico_log em horario de Brasilia", () => {
    const info = obterInfoImpressaoEtiquetas([ofTelha]);
    expect(info.jaImpressa).toBe(true);
    expect(info.totalImpressoes).toBe(1);
    expect(info.ultimoUsuario).toBe("renan@ajl.com.br");
    expect(info.ultimaDataFormatada).toBe("02/12/2026 às 10:10");

    const vazio = obterInfoImpressaoEtiquetas([ofCd]);
    expect(vazio.jaImpressa).toBe(false);
    expect(vazio.totalImpressoes).toBe(0);
  });
});
