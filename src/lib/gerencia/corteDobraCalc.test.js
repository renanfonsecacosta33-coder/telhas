import { describe, it, expect } from "vitest";
import {
  DENSIDADE_ACO,
  DEFAULT_CD_CONSTANTS,
  calcularPesoChapaKg,
  calcularAproveitamentoChapa,
  segregarRetalhoVsSucata,
  calcularRankingRetrabalho,
} from "./corteDobraCalc";

describe("corteDobraCalc — R4 Barracão de Corte & Dobra", () => {
  describe("calcularPesoChapaKg", () => {
    it("calcula peso usando densidade 7.85 e retorna 0 para dimensões inválidas", () => {
      expect(DENSIDADE_ACO).toBe(7.85);
      // 2mm x 1200mm x 3000mm * 7.85 / 1e6 = 56.52 kg
      expect(
        calcularPesoChapaKg({
          espessuraMm: 2,
          larguraMm: 1200,
          comprimentoMm: 3000,
        })
      ).toBe(56.52);

      expect(
        calcularPesoChapaKg({
          espessuraMm: 0,
          larguraMm: 1200,
          comprimentoMm: 3000,
        })
      ).toBe(0);
    });
  });

  describe("calcularAproveitamentoChapa", () => {
    it("calcula aproveitamento de chapa 3000x1200x2mm, peso útil e sobra total", () => {
      const res = calcularAproveitamentoChapa({
        chapaComprimentoMm: 3000,
        chapaLarguraMm: 1200,
        espessuraMm: 2,
        pecas: [{ comprimentoMm: 1500, larguraMm: 1000, quantidade: 2 }],
        sobraRetalhoKg: 5.0,
      });

      expect(res.valido).toBe(true);
      expect(res.areaTotalM2).toBe(3.6);
      expect(res.areaUtilM2).toBe(3.0);
      expect(res.aproveitamentoPct).toBe(83.33);
      expect(res.pesoTotalKg).toBe(56.52);
      expect(res.pesoUtilKg).toBe(47.1);
      expect(res.pesoSobraTotalKg).toBe(9.42);
      expect(res.sobraSucataRealKg).toBe(4.42);
      expect(res.pecasCabemTotal).toBe(2);
    });

    it("considera rotação de 90 graus para encaixar peças na chapa", () => {
      // Peça 1000 x 1500 só cabe na chapa 3000 x 1200 quando rotacionada 90°
      const res = calcularAproveitamentoChapa({
        chapaComprimentoMm: 3000,
        chapaLarguraMm: 1200,
        espessuraMm: 2,
        pecas: [{ comprimentoMm: 1000, larguraMm: 1500, quantidade: 2 }],
      });

      expect(res.valido).toBe(true);
      expect(res.pecasCabemTotal).toBe(2);
      expect(res.aproveitamentoPct).toBe(83.33);
    });

    it("limita peças por chapa para nunca ultrapassar 100% quando quantidade excede capacidade da chapa", () => {
      const res = calcularAproveitamentoChapa({
        chapaComprimentoMm: 3000,
        chapaLarguraMm: 1200,
        espessuraMm: 2,
        pecas: [{ comprimentoMm: 1500, larguraMm: 1000, quantidade: 10 }],
      });

      expect(res.valido).toBe(true);
      expect(res.pecasCabemTotal).toBe(2);
      expect(res.aproveitamentoPct).toBe(83.33);
    });

    it("retorna 0% e valido=false para dimensões de chapa inválidas ou <= 0 sem NaN/Infinity (Edge Case #7)", () => {
      const res = calcularAproveitamentoChapa({
        chapaComprimentoMm: 0,
        chapaLarguraMm: 1200,
        espessuraMm: 2,
        pecas: [{ comprimentoMm: 500, larguraMm: 500, quantidade: 1 }],
      });

      expect(res.valido).toBe(false);
      expect(res.aproveitamentoPct).toBe(0);
      expect(res.areaTotalM2).toBe(0);
      expect(Number.isNaN(res.aproveitamentoPct)).toBe(false);
      expect(Number.isFinite(res.aproveitamentoPct)).toBe(true);
    });

    it("retorna 0% quando a peça é maior que a chapa em ambas as orientações (Edge Case #7)", () => {
      const res = calcularAproveitamentoChapa({
        chapaComprimentoMm: 3000,
        chapaLarguraMm: 1200,
        espessuraMm: 2,
        pecas: [{ comprimentoMm: 1500, larguraMm: 1300, quantidade: 1 }],
      });

      expect(res.valido).toBe(true);
      expect(res.pecasCabemTotal).toBe(0);
      expect(res.areaUtilM2).toBe(0);
      expect(res.aproveitamentoPct).toBe(0);
    });
  });

  describe("segregarRetalhoVsSucata", () => {
    it("segrega retalho 800x500mm disponível vs sucata 150x100mm ou descartado (Edge Case #8)", () => {
      const res = segregarRetalhoVsSucata({
        sobras: [
          {
            id: "r1",
            comprimento_mm: 800,
            largura_mm: 500,
            espessura_mm: 2.0,
            area_cm2: 40, // simula bug legado /10000 para garantir recálculo pelas dimensões
            status: "disponivel",
          },
          {
            id: "s1",
            comprimento_mm: 150,
            largura_mm: 100,
            espessura_mm: 2.0,
            status: "disponivel",
          },
          {
            id: "s2",
            comprimento_mm: 900,
            largura_mm: 600,
            espessura_mm: 2.0,
            peso_estimado_kg: 8.48,
            status: "descartado",
          },
        ],
      });

      expect(res.retalhosAproveitaveis).toHaveLength(1);
      expect(res.retalhosAproveitaveis[0].id).toBe("r1");
      expect(res.retalhosAproveitaveis[0].areaCm2).toBe(4000);
      expect(res.retalhosAproveitaveis[0].produtosCompativeisCount).toBeGreaterThan(0);

      expect(res.sucataRealDescartada).toHaveLength(2);
      expect(res.sucataRealDescartada.map((s) => s.id)).toEqual(["s1", "s2"]);

      // r1: 0.8 * 0.5 * 2 * 7.85 = 6.28 kg
      // s1: 0.15 * 0.1 * 2 * 7.85 = 0.2355 -> 0.236 kg; s2: 8.48 kg
      expect(res.totalRetalhoKg).toBe(6.28);
      expect(res.totalSucataRealKg).toBe(8.716);
      expect(res.taxaReaproveitamentoPct).toBeCloseTo(41.88, 1);
    });

    it("retorna zeros e listas vazias quando não há sobras", () => {
      expect(segregarRetalhoVsSucata()).toEqual({
        retalhosAproveitaveis: [],
        sucataRealDescartada: [],
        totalRetalhoKg: 0,
        totalSucataRealKg: 0,
        taxaReaproveitamentoPct: 0,
      });
    });
  });

  describe("calcularRankingRetrabalho", () => {
    it("normaliza motivos variados/vazios, consolida CD + Desbobinadeira + Telhas e garante soma exata (Edge Case #9)", () => {
      const res = calcularRankingRetrabalho({
        ordensCD: [
          {
            id: "cd1",
            is_retrabalho: true,
            retrabalho_motivo: "  erro medida ",
            peso_kg: 100,
            retrabalho_quantidade: 5,
            tempo_producao_seg: 1800, // 0.5h * 85 = 42.50
          },
          {
            id: "cd2",
            is_retrabalho: true,
            retrabalho_motivo: "Erro Medida",
            peso_kg: 50,
            retrabalho_quantidade: 3,
            tempo_producao_seg: 0, // fallback 50 * 0.85 = 42.50
          },
          {
            id: "cd3",
            is_retrabalho: false,
            retrabalho_motivo: "erro medida",
            peso_kg: 500,
          },
        ],
        ordensDesbobinadeira: [
          {
            id: "d1",
            is_retrabalho: true,
            retrabalho_motivo: "",
            kg_estimado: 40,
            quantidade: 2,
          },
          {
            id: "d2",
            is_retrabalho: true,
            retrabalho_motivo: "Navalha gasta na guilhotina",
            peso_kg: 80,
            retrabalho_quantidade: 4,
            tempo_producao_seg: 3600, // 1h * 85 = 85.00
          },
        ],
        pedidosTelhas: [
          {
            id: "t1",
            is_retrabalho: true,
            retrabalho_motivo: "   ",
            kg_total: 20,
            quantidade_telhas: 1,
          },
        ],
      });

      // Ignora cd3 (is_retrabalho: false) -> 5 ocorrências
      expect(res.totalOcorrencias).toBe(5);
      expect(res.ranking).toHaveLength(3);

      // 1º lugar: Erro de Medida / Dobra Incorreta (150kg)
      expect(res.ranking[0].motivo).toBe("Erro de Medida / Dobra Incorreta");
      expect(res.ranking[0].ocorrencias).toBe(2);
      expect(res.ranking[0].pecas).toBe(8);
      expect(res.ranking[0].kgTotal).toBe(150);
      expect(res.ranking[0].custoOperacionalR).toBe(85); // 42.50 + 42.50
      expect(res.ranking[0].custoMaterialR).toBe(
        Math.round(150 * DEFAULT_CD_CONSTANTS.CUSTO_KG_PADRAO * 100) / 100
      );

      // 2º lugar: Corte Fora de Esquadro / Navalha Gasta (80kg)
      expect(res.ranking[1].motivo).toBe(
        "Corte Fora de Esquadro / Navalha Gasta"
      );
      expect(res.ranking[1].custoOperacionalR).toBe(85);

      // 3º lugar: Não especificado ("" + "   " = 60kg)
      expect(res.ranking[2].motivo).toBe("Não especificado");
      expect(res.ranking[2].ocorrencias).toBe(2);
      expect(res.ranking[2].kgTotal).toBe(60);

      // Pareto decrescente e percentual acumulado até 100%
      expect(res.ranking[0].prejuizoTotalR).toBeGreaterThanOrEqual(
        res.ranking[1].prejuizoTotalR
      );
      expect(res.ranking[1].prejuizoTotalR).toBeGreaterThanOrEqual(
        res.ranking[2].prejuizoTotalR
      );
      expect(res.ranking[res.ranking.length - 1].percentualAcumulado).toBe(100);

      // Garante igualdade exata do somatório
      const somaLinhas =
        Math.round(
          res.ranking.reduce((acc, r) => acc + r.prejuizoTotalR, 0) * 100
        ) / 100;
      expect(somaLinhas).toBe(res.prejuizoTotalAcumuladoR);
    });

    it("usa custo da bobina cadastrada no bobinaMap com IPI 3,25% quando disponível", () => {
      const res = calcularRankingRetrabalho({
        ordensCD: [
          {
            id: "cd-bob",
            is_retrabalho: true,
            retrabalho_motivo: "Material errado",
            bobina_id: "bob-1",
            peso_kg: 100,
          },
        ],
        bobinaMap: {
          "bob-1": { custo: "10,00" },
        },
      });

      // 10 * 1.0325 = 10.325/kg * 100kg = 1032.50 + (100 * 0.85 = 85) = 1117.50
      expect(res.ranking[0].custoMaterialR).toBe(1032.5);
      expect(res.ranking[0].custoOperacionalR).toBe(85);
      expect(res.ranking[0].prejuizoTotalR).toBe(1117.5);
      expect(res.prejuizoTotalAcumuladoR).toBe(1117.5);
    });

    it("retorna ranking vazio quando não há retrabalhos", () => {
      expect(
        calcularRankingRetrabalho({
          ordensCD: [{ id: "ok", is_retrabalho: false, peso_kg: 100 }],
        })
      ).toEqual({
        ranking: [],
        prejuizoTotalAcumuladoR: 0,
        totalOcorrencias: 0,
      });
    });
  });
});
