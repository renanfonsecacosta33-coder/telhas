import { describe, it, expect } from "vitest";
import {
  PRECOS_SUCATA_PADRAO,
  sugerirPrecoSucataPorTipo,
  calcularLotacaoCacamba,
  conciliarTicketBalanca,
  resumirCacambasESucata,
} from "./cacambasCalc.js";

describe("cacambasCalc — R5 Caçambas & Sucata", () => {
  describe("PRECOS_SUCATA_PADRAO & sugerirPrecoSucataPorTipo", () => {
    it("expõe preços padrão congelados por liga e sugere corretamente", () => {
      expect(Object.isFrozen(PRECOS_SUCATA_PADRAO)).toBe(true);
      expect(sugerirPrecoSucataPorTipo("Aço Carbono FF/FQ")).toBe(0.85);
      expect(sugerirPrecoSucataPorTipo("Galvalume/Galvanizado")).toBe(0.75);
      expect(sugerirPrecoSucataPorTipo("Pré-Pintado")).toBe(0.65);
      expect(sugerirPrecoSucataPorTipo("Mista")).toBe(0.6);
      expect(sugerirPrecoSucataPorTipo("Cavaco/Refilo")).toBe(0.6);
    });

    it("respeita parâmetros customizados e trata entradas inválidas sem erro", () => {
      expect(
        sugerirPrecoSucataPorTipo("Aço Carbono FF/FQ", {
          preco_sucata_carbono_kg: 1.05,
        })
      ).toBe(1.05);
      expect(sugerirPrecoSucataPorTipo(null)).toBe(PRECOS_SUCATA_PADRAO.galvalume);
      expect(sugerirPrecoSucataPorTipo("")).toBe(PRECOS_SUCATA_PADRAO.galvalume);
    });
  });

  describe("calcularLotacaoCacamba", () => {
    it("classifica faixas normal (<70%), atenção (70-84%) e crítica (85-99%)", () => {
      expect(calcularLotacaoCacamba({ pesoEstimadoKg: 2000, capacidadeMaxKg: 5000 })).toEqual({
        lotacaoPct: 40,
        barraVisualPct: 40,
        nivelAlerta: "normal",
        precisaTroca: false,
        pesoEstimadoKg: 2000,
        capacidadeMaxKg: 5000,
      });

      const atencao = calcularLotacaoCacamba({ pesoEstimadoKg: 3500, capacidadeMaxKg: 5000 });
      expect(atencao.lotacaoPct).toBe(70);
      expect(atencao.nivelAlerta).toBe("atencao");
      expect(atencao.precisaTroca).toBe(false);

      const critica = calcularLotacaoCacamba({ peso_estimado_kg: 4250, capacidade_max_kg: 5000 });
      expect(critica.lotacaoPct).toBe(85);
      expect(critica.barraVisualPct).toBe(85);
      expect(critica.nivelAlerta).toBe("critica");
      expect(critica.precisaTroca).toBe(true);
    });

    it("edge case spec §5 #10: 5400/5000 -> lotacaoPct=108, barraVisualPct=100, excedida, precisaTroca=true", () => {
      const res = calcularLotacaoCacamba({
        peso_estimado_kg: 5400,
        capacidade_max_kg: 5000,
      });
      expect(res.lotacaoPct).toBe(108);
      expect(res.barraVisualPct).toBe(100);
      expect(res.nivelAlerta).toBe("excedida");
      expect(res.precisaTroca).toBe(true);
    });

    it("edge case spec §5 #10: capacidade <= 0 ou inválida retorna 0% sem Infinity/NaN", () => {
      expect(calcularLotacaoCacamba({ pesoEstimadoKg: 500, capacidadeMaxKg: 0 })).toMatchObject({
        lotacaoPct: 0,
        barraVisualPct: 0,
        nivelAlerta: "normal",
        precisaTroca: false,
      });
      expect(calcularLotacaoCacamba({ pesoEstimadoKg: -100, capacidadeMaxKg: -50 })).toMatchObject({
        lotacaoPct: 0,
        barraVisualPct: 0,
        nivelAlerta: "normal",
        precisaTroca: false,
      });
      expect(calcularLotacaoCacamba({ pesoEstimadoKg: NaN, capacidadeMaxKg: 5000 }).lotacaoPct).toBe(0);
    });
  });

  describe("conciliarTicketBalanca", () => {
    it("calcula peso real (bruto - tara), divergência dentro da tolerância (±5%), receita e recuperação", () => {
      const res = conciliarTicketBalanca({
        pesoEstimadoKg: 4000,
        pesoBrutoKg: 12120,
        taraKg: 8000,
        precoVendaKg: 0.75,
        custoMateriaPrimaKg: 7.5,
      });

      expect(res.valido).toBe(true);
      expect(res.erro).toBeNull();
      expect(res.pesoRealKg).toBe(4120);
      expect(res.divergenciaKg).toBe(120);
      expect(res.divergenciaPct).toBe(3);
      expect(res.statusConciliacao).toBe("conciliado");
      expect(res.receitaRecuperadaR).toBe(3090);
      expect(res.taxaRecuperacaoPct).toBe(10);
    });

    it("marca como divergente quando |divergência %| > tolerância", () => {
      const res = conciliarTicketBalanca({
        peso_estimado_kg: 4000,
        peso_real_kg: 3600,
        preco_venda_kg: 0.85,
      });

      expect(res.valido).toBe(true);
      expect(res.divergenciaKg).toBe(-400);
      expect(res.divergenciaPct).toBe(-10);
      expect(res.statusConciliacao).toBe("divergente");
      expect(res.receitaRecuperadaR).toBe(3060);
    });

    it("edge case spec §5 #11: bloqueia tara >= peso bruto sem lançar exceção", () => {
      const maior = conciliarTicketBalanca({
        peso_estimado_kg: 1000,
        peso_bruto_kg: 3000,
        tara_kg: 3200,
        preco_venda_kg: 0.75,
      });
      expect(maior.valido).toBe(false);
      expect(typeof maior.erro).toBe("string");
      expect(maior.erro.length).toBeGreaterThan(5);
      expect(maior.pesoRealKg).toBe(0);

      const igual = conciliarTicketBalanca({
        pesoBrutoKg: 3000,
        taraKg: 3000,
        precoVendaKg: 0.75,
      });
      expect(igual.valido).toBe(false);
    });

    it("edge case spec §5 #11: pesoEstimadoKg=0 -> divergenciaPct=null, status='sem_estimativa', receita normal", () => {
      const res = conciliarTicketBalanca({
        peso_estimado_kg: 0,
        peso_real_kg: 4200,
        preco_venda_kg: 0.75,
      });

      expect(res.valido).toBe(true);
      expect(res.pesoRealKg).toBe(4200);
      expect(res.divergenciaKg).toBe(4200);
      expect(res.divergenciaPct).toBeNull();
      expect(res.statusConciliacao).toBe("sem_estimativa");
      expect(res.receitaRecuperadaR).toBe(3150);
      expect(res.taxaRecuperacaoPct).toBeNull();
    });

    it("rejeita peso real <= 0 ou preço de venda negativo", () => {
      expect(conciliarTicketBalanca({ pesoRealKg: 0 }).valido).toBe(false);
      expect(conciliarTicketBalanca({ pesoRealKg: -50 }).valido).toBe(false);
      expect(conciliarTicketBalanca({ pesoRealKg: 1000, precoVendaKg: -1 }).valido).toBe(false);
    });
  });

  describe("resumirCacambasESucata", () => {
    it("consolida pendências, críticas, receita e divergência média ignorando sem_estimativa", () => {
      const resumo = resumirCacambasESucata({
        cacambas: [
          { id: "c1", fabrica: "telhas", peso_estimado_kg: 4500, capacidade_max_kg: 5000, status: "em_operacao" },
          { id: "c2", fabrica: "corte_dobra", peso_estimado_kg: 1200, capacidade_max_kg: 2000, status: "troca_solicitada" },
          { id: "c3", fabrica: "telhas", peso_estimado_kg: 900, capacidade_max_kg: 5000, status: "retirada" },
        ],
        movimentacoes: [
          {
            tipo_movimentacao: "deposito_sucata",
            fabrica: "telhas",
            peso_estimado_kg: 500,
          },
          {
            tipo_movimentacao: "ticket_pesagem",
            fabrica: "telhas",
            peso_estimado_kg: 4000,
            peso_real_kg: 4120,
            divergencia_pct: 3,
            status_conciliacao: "conciliado",
            receita_recuperada_r: 3090,
          },
          {
            tipo_movimentacao: "ticket_pesagem",
            fabrica: "corte_dobra",
            peso_estimado_kg: 2000,
            peso_real_kg: 1800,
            divergencia_pct: -10,
            status_conciliacao: "divergente",
            receita_recuperada_r: 1530,
          },
          {
            tipo_movimentacao: "ticket_pesagem",
            fabrica: "telhas",
            peso_estimado_kg: 0,
            peso_real_kg: 1000,
            divergencia_pct: null,
            status_conciliacao: "sem_estimativa",
            receita_recuperada_r: 750,
          },
        ],
      });

      expect(resumo.totalEstimadoPendenteKg).toBe(5700);
      expect(resumo.cacambasCriticas).toBe(1);
      expect(resumo.cacambasComTrocaSolicitada).toBe(1);
      expect(resumo.pesoRealVendidoKg).toBe(6920);
      expect(resumo.receitaTotalRecuperadaR).toBe(5370);
      expect(resumo.divergenciaMediaPct).toBe(6.5);
      expect(resumo.totalTickets).toBe(3);
      expect(resumo.ticketsDivergentes).toBe(1);
      expect(resumo.porFabrica.telhas.receitaRecuperadaR).toBe(3840);
      expect(resumo.porFabrica.corte_dobra.receitaRecuperadaR).toBe(1530);
    });

    it("retorna zeros limpos quando arrays estão vazios", () => {
      const vazio = resumirCacambasESucata();
      expect(vazio.totalEstimadoPendenteKg).toBe(0);
      expect(vazio.cacambasCriticas).toBe(0);
      expect(vazio.receitaTotalRecuperadaR).toBe(0);
      expect(vazio.divergenciaMediaPct).toBe(0);
    });
  });
});
