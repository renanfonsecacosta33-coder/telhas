import { describe, it, expect } from "vitest";
import {
  parseNumeroBr,
  calcularPesoFisicoAcoKg,
  inferirLarguraPadraoMm,
  inferirEspessuraMm,
  resolverKgParaBaixaTelha,
  resolverKgParaBaixaDesbobinadeira,
  resolverKgParaBaixaMaquinaCD,
} from "./baixaBobinaHelper";

describe("baixaBobinaHelper — Motor Físico e Idempotente (Duas Fábricas)", () => {
  describe("parseNumeroBr", () => {
    it("interpreta espessuras com vírgula brasileira e unidades sem virar NaN", () => {
      expect(parseNumeroBr("0,43")).toBe(0.43);
      expect(parseNumeroBr("0,50 mm")).toBe(0.5);
      expect(parseNumeroBr("1.250,5 kg")).toBe(1250.5);
      expect(parseNumeroBr("1200")).toBe(1200);
      expect(parseNumeroBr("")).toBe(0);
      expect(parseNumeroBr(null)).toBe(0);
    });
  });

  describe("calcularPesoFisicoAcoKg", () => {
    it("calcula 100m de bobina 0,43mm x 1200mm como 405,1 kg (e nunca 43 kg)", () => {
      const kg = calcularPesoFisicoAcoKg({
        metros: 100,
        espessuraMm: "0,43",
        larguraMm: 1200,
      });
      expect(kg).toBe(405.1);
    });

    it("calcula Desbobinadeira em peças (20 chapas x 3000mm x 1200mm x 1,50mm = 847,8 kg)", () => {
      const kg = calcularPesoFisicoAcoKg({
        quantidade: 20,
        comprimentoMm: 3000,
        larguraMm: 1200,
        espessuraMm: "1,50",
      });
      expect(kg).toBe(847.8);
    });

    it("calcula Perfiladeira / Slitter (30 barras x 6000mm x 150mm x 2,00mm = 423,9 kg)", () => {
      const kg = calcularPesoFisicoAcoKg({
        quantidade: 30,
        comprimentoMm: 6000,
        larguraMm: 150,
        espessuraMm: "2,00",
      });
      expect(kg).toBe(423.9);
    });
  });

  describe("inferirLarguraPadraoMm e inferirEspessuraMm", () => {
    it("respeita largura da bobina e faz fallback por tipo de produto", () => {
      expect(inferirLarguraPadraoMm({ produto: "TELHA" }, { largura_mm: 1200 })).toBe(1200);
      expect(inferirLarguraPadraoMm({ produto: "CUMEEIRA" }, null)).toBe(600);
      expect(inferirLarguraPadraoMm({ maquina: "BOBININHA" }, null)).toBe(300);
      expect(inferirLarguraPadraoMm({ produto: "TELHA TP40" }, null)).toBe(1200);
    });

    it("extrai espessura com vírgula da bobina antes do pedido", () => {
      expect(inferirEspessuraMm({ chapa: "0,50" }, { chapa: "0,43" })).toBe(0.43);
      expect(inferirEspessuraMm({ espessura_utilizada: "0,65 mm" }, null)).toBe(0.65);
    });
  });

  describe("resolverKgParaBaixaTelha (Fábrica de Telhas)", () => {
    it("resolve OP do PCP que gravou apenas kg_total (sem kg_superior)", () => {
      const pedido = {
        id: "ped-1",
        produto: "TELHA SIMPLES",
        bobina_superior_id: "bob-1",
        kg_total: 405.1,
        kg_superior: null,
        metragem_planejada: 100,
      };
      const r = resolverKgParaBaixaTelha(pedido, { id: "bob-1", chapa: "0,43", largura_mm: 1200 });
      expect(r.jaBaixado).toBe(false);
      expect(r.kgSuperior).toBe(405.1);
      expect(r.kgTotal).toBe(405.1);
    });

    it("faz fallback físico quando kg_total e kg_superior estiverem zerados/nulos", () => {
      const pedido = {
        id: "ped-2",
        produto: "TELHA TP40",
        bobina_superior_id: "bob-1",
        variacoes_telhas: JSON.stringify([{ qty: 20, mm: 5000 }]), // 100m
      };
      const r = resolverKgParaBaixaTelha(pedido, { id: "bob-1", chapa: "0,43", largura_mm: 1200 });
      expect(r.metros).toBe(100);
      expect(r.kgSuperior).toBe(405.1);
      expect(r.kgTotal).toBe(405.1);
    });

    it("baixa Telha Bandeja em duas etapas sem duplicar (TP-40 superior e BANDEJA inferior)", () => {
      const basePedido = {
        id: "ped-bandeja",
        produto: "TELHA BANDEJA",
        bobina_superior_id: "bob-sup",
        bobina_inferior_id: "bob-inf",
        metragem_planejada: 50,
      };
      const bobSup = { id: "bob-sup", chapa: "0,43", largura_mm: 1200 };
      const bobInf = { id: "bob-inf", chapa: "0,43", largura_mm: 1200 };

      // Etapa 1: TP-40 (superior)
      const rSup = resolverKgParaBaixaTelha(basePedido, bobSup, bobInf, null, { etapa: "superior" });
      expect(rSup.kgSuperior).toBe(202.5);
      expect(rSup.kgInferior).toBe(0);

      // Etapa 2: BANDEJA (inferior) após superior já marcada como baixada
      const pedidoAposEtapa1 = { ...basePedido, estoque_bobina_sup_baixado: true };
      const rInf = resolverKgParaBaixaTelha(pedidoAposEtapa1, bobSup, bobInf, null, { etapa: "inferior" });
      expect(rInf.kgSuperior).toBe(0);
      expect(rInf.kgInferior).toBe(202.5);

      // Rechamada completa após ambas baixadas: zero kg
      const pedidoJaBaixado = {
        ...basePedido,
        estoque_bobina_sup_baixado: true,
        estoque_bobina_inf_baixado: true,
        estoque_bobina_baixado: true,
      };
      const rDup = resolverKgParaBaixaTelha(pedidoJaBaixado, bobSup, bobInf, null, { etapa: "completa" });
      expect(rDup.jaBaixado).toBe(true);
      expect(rDup.kgTotal).toBe(0);
    });

    it("garante idempotência (reclicar finalizar ou Auto-Cura não duplica baixa)", () => {
      const pedidoBaixado = {
        id: "ped-dup",
        bobina_superior_id: "bob-1",
        kg_total: 405.1,
        estoque_bobina_baixado: true,
      };
      const r = resolverKgParaBaixaTelha(pedidoBaixado, { id: "bob-1", chapa: "0,43" });
      expect(r.jaBaixado).toBe(true);
      expect(r.kgTotal).toBe(0);
    });
  });

  describe("resolverKgParaBaixaDesbobinadeira (Corte & Dobra)", () => {
    it("prioriza peso real da balança sobre estimado e físico", () => {
      const r = resolverKgParaBaixaDesbobinadeira(
        { peso_real_balanca_kg: 862.4, kg_estimado: 847.8, quantidade_pecas: 20, comprimento_mm: 3000 },
        { chapa: "1,50", largura_mm: 1200 }
      );
      expect(r).toEqual({ kg: 862.4, origem: "peso_real_balanca" });
    });

    it("calcula peso físico para OP em peças (PC) quando kg_estimado está vazio", () => {
      const r = resolverKgParaBaixaDesbobinadeira(
        { kg_estimado: null, peso_kg: null, quantidade_pecas: 20, comprimento_mm: 3000 },
        { chapa: "1,50", largura_mm: 1200 }
      );
      expect(r).toEqual({ kg: 847.8, origem: "calculo_fisico" });
    });

    it("retorna 0 kg quando estoque_bobina_baixado já é true", () => {
      const r = resolverKgParaBaixaDesbobinadeira(
        { estoque_bobina_baixado: true, kg_estimado: 500 },
        { chapa: "1,50", largura_mm: 1200 }
      );
      expect(r).toEqual({ kg: 0, origem: "ja_baixado" });
    });
  });

  describe("resolverKgParaBaixaMaquinaCD (Corte & Dobra — Máquinas e Slitter)", () => {
    it("calcula peso físico de Perfiladeira usando largura e espessura do Slitter", () => {
      const r = resolverKgParaBaixaMaquinaCD(
        { maquina: "PERFILADEIRA", quantidade_pecas: 30, comprimento_mm: 6000 },
        { codigo: "SL-01", chapa: "2,00", largura_mm: 150 }
      );
      expect(r).toEqual({ kg: 423.9, origem: "calculo_fisico" });
    });

    it("usa peso_kg informado na OP quando disponível e respeita idempotência", () => {
      const r1 = resolverKgParaBaixaMaquinaCD({ peso_kg: 312.6 }, { chapa: "1,50", largura_mm: 1200 });
      expect(r1).toEqual({ kg: 312.6, origem: "peso_kg" });

      const r2 = resolverKgParaBaixaMaquinaCD(
        { estoque_bobina_baixado: true, peso_kg: 312.6 },
        { chapa: "1,50", largura_mm: 1200 }
      );
      expect(r2).toEqual({ kg: 0, origem: "ja_baixado" });
    });
  });
});
