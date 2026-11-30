import { describe, it, expect } from "vitest";
import {
  DEFAULT_TELHAS_COST_PARAMS,
  MODELOS_TELHA_PADRAO,
  calcularCustosModelosTelha,
  calcularRefugoPontaBobina,
  calcularRealVsTeoricoTelhas,
} from "./telhasCustosCalc";

describe("telhasCustosCalc — R3 Barracão de Telhas", () => {
  describe("DEFAULT_TELHAS_COST_PARAMS", () => {
    it("expõe parâmetros padrão de mercado congelados e alinhados ao domínio", () => {
      expect(Object.isFrozen(DEFAULT_TELHAS_COST_PARAMS)).toBe(true);
      expect(Object.isFrozen(MODELOS_TELHA_PADRAO)).toBe(true);
      expect(DEFAULT_TELHAS_COST_PARAMS).toEqual({
        aco_gl_kg: 7.20,
        aco_gv_kg: 7.10,
        aco_pp_kg: 8.65,
        ipi_aco_pct: 3.25,
        espessura_padrao_mm: 0.43,
        largura_padrao_mm: 1200,
        cola_preco_kg: 28.00,
        cola_consumo_kg_m: 0.15,
        cola_fator_sanduiche: 2.0,
        eps_30mm_m: 13.50,
        eps_50mm_m: 19.50,
        eps_bandeja_m: 14.50,
        filme_preco_m: 1.80,
        operacional_hora: 60.00,
        operacional_metro: 0.85,
        venda_tp40_m: 46.00,
        venda_tp25_m: 44.00,
        venda_sanduiche_m: 98.00,
        venda_forro_m: 78.00,
      });
    });
  });

  describe("calcularCustosModelosTelha", () => {
    it("calcula custos, lucro e margem para TP40, TP25, Sanduíche e Forro com parâmetros padrão", () => {
      const res = calcularCustosModelosTelha();
      expect(res.valido).toBe(true);
      expect(res.erros).toEqual([]);
      expect(res.modelos).toHaveLength(4);

      const byModelo = Object.fromEntries(res.modelos.map((m) => [m.modelo, m]));

      // TP40: 1 folha GL 0.43 x 1200mm -> 4.0506 kg/m * 7.434 = 30.11
      expect(byModelo["TP40"]).toMatchObject({
        modelo: "TP40",
        kgPorMetroAco: 4.0506,
        custoKgAcoComIpi: 7.434,
        custoAcoM: 30.11,
        custoEpsM: 0,
        custoColaM: 0,
        custoFilmeM: 0,
        custoOperacionalM: 0.85,
        custoTotalM: 30.96,
        precoVendaM: 46.00,
        lucroM: 15.04,
        margemPct: 32.7,
      });

      // TP25
      expect(byModelo["TP25"]).toMatchObject({
        modelo: "TP25",
        custoAcoM: 30.11,
        custoEpsM: 0,
        custoColaM: 0,
        custoFilmeM: 0,
        custoOperacionalM: 0.85,
        custoTotalM: 30.96,
        precoVendaM: 44.00,
        lucroM: 13.04,
        margemPct: 29.6,
      });

      // Sanduíche: 2 folhas (60.22) + EPS 30mm (13.50) + Cola 2x (8.40) + Op (0.85) = 82.97
      expect(byModelo["Sanduíche"]).toMatchObject({
        modelo: "Sanduíche",
        kgPorMetroAco: 8.1012,
        custoAcoM: 60.22,
        custoEpsM: 13.50,
        custoColaM: 8.40,
        custoFilmeM: 0,
        custoOperacionalM: 0.85,
        custoTotalM: 82.97,
        precoVendaM: 98.00,
        lucroM: 15.03,
        margemPct: 15.3,
      });

      // Forro: 1 folha (30.11) + EPS bandeja (14.50) + Cola 1x (4.20) + Filme (1.80) + Op (0.85) = 51.46
      expect(byModelo["Forro"]).toMatchObject({
        modelo: "Forro",
        custoAcoM: 30.11,
        custoEpsM: 14.50,
        custoColaM: 4.20,
        custoFilmeM: 1.80,
        custoOperacionalM: 0.85,
        custoTotalM: 51.46,
        precoVendaM: 78.00,
        lucroM: 26.54,
        margemPct: 34.0,
      });
    });

    it("recalcula automaticamente ao editar parâmetros de cola, EPS, filme, operacional e aço", () => {
      const res = calcularCustosModelosTelha(
        {
          cola_preco_kg: 32.00,
          cola_consumo_kg_m: 0.20,
          eps_50mm_m: 21.00,
          filme_preco_m: 2.50,
          operacional_metro: 1.10,
          operacional_hora: 90.00,
          venda_tp40_m: 50.00,
        },
        {
          TP40: { tipoAco: "PP", usaFilme: true },
          Sanduíche: { epsTipo: "50mm", espessuraInfMm: 0.50 },
          Forro: {
            folhasAco: 2,
            operacionalModo: "hora",
            minutosPorMetro: 1.5,
          },
        }
      );

      expect(res.valido).toBe(true);
      const byModelo = Object.fromEntries(res.modelos.map((m) => [m.modelo, m]));

      // TP40 com aço PP (8.65 * 1.0325 = 8.9311) + filme 2.50 + op 1.10
      expect(byModelo["TP40"].custoKgAcoComIpi).toBe(8.9311);
      expect(byModelo["TP40"].custoFilmeM).toBe(2.50);
      expect(byModelo["TP40"].custoOperacionalM).toBe(1.10);
      expect(byModelo["TP40"].precoVendaM).toBe(50.00);

      // Sanduíche com EPS 50mm (21.00), cola = 0.20 * 32 * 2 = 12.80, esp inf 0.50mm
      expect(byModelo["Sanduíche"].custoEpsM).toBe(21.00);
      expect(byModelo["Sanduíche"].custoColaM).toBe(12.80);
      expect(byModelo["Sanduíche"].kgPorMetroAco).toBeCloseTo(
        0.43 * 7.85 * 1.2 + 0.5 * 7.85 * 1.2,
        4
      );

      // Forro com 2 folhas, modo hora (90/60 * 1.5 = 2.25) e cola = 0.20 * 32 * 1 = 6.40
      expect(byModelo["Forro"].custoColaM).toBe(6.40);
      expect(byModelo["Forro"].custoOperacionalM).toBe(2.25);
      expect(byModelo["Forro"].custoAcoM).toBe(60.22);
    });

    it("retorna margemPct = null quando preço de venda é zero sem gerar NaN/Infinity (Edge Case #4)", () => {
      const res = calcularCustosModelosTelha({ venda_tp40_m: 0 });
      expect(res.valido).toBe(true);
      const tp40 = res.modelos.find((m) => m.modelo === "TP40");
      expect(tp40.precoVendaM).toBe(0);
      expect(tp40.margemPct).toBeNull();
      expect(tp40.lucroM).toBe(-30.96);
      expect(Number.isFinite(tp40.custoTotalM)).toBe(true);
    });

    it("bloqueia na validação parâmetros inválidos (<= 0 ou negativos) mantendo saída segura sem NaN", () => {
      const res = calcularCustosModelosTelha({
        cola_consumo_kg_m: 0,
        espessura_padrao_mm: 0,
        cola_preco_kg: -5,
        largura_padrao_mm: NaN,
      });

      expect(res.valido).toBe(false);
      expect(res.erros.length).toBeGreaterThanOrEqual(4);
      for (const m of res.modelos) {
        expect(Number.isNaN(m.custoTotalM)).toBe(false);
        expect(Number.isFinite(m.custoTotalM)).toBe(true);
        expect(Number.isNaN(m.lucroM)).toBe(false);
      }
    });
  });

  describe("calcularRefugoPontaBobina", () => {
    it("calcula metros equivalentes (densidade 7.85), % da bobina e prejuízo bruto com e sem IPI explícito", () => {
      // 4.0506 kg/m * 10m = 40.506 kg
      const comCustoLiquido = calcularRefugoPontaBobina({
        pesoRefugoKg: 40.506,
        espessuraMm: 0.43,
        larguraMm: 1200,
        pesoBobinaReferenciaKg: 4050.6,
        custoKgAco: 7.434,
      });

      expect(comCustoLiquido).toEqual({
        pesoRefugoKg: 40.51,
        metrosEquivalentes: 10,
        percentualBobina: 1,
        prejuizoBrutoR: 301.12,
      });

      // Com custoKgAco base + ipiPct explícito 3.25% -> 7.20 * 1.0325 = 7.434
      const comIpiExplicito = calcularRefugoPontaBobina({
        pesoRefugoKg: 40.506,
        espessuraMm: 0.43,
        larguraMm: 1200,
        pesoBobinaReferenciaKg: 4050.6,
        custoKgAco: 7.20,
        ipiPct: 3.25,
      });
      expect(comIpiExplicito.prejuizoBrutoR).toBe(301.12);

      // Sem custoKgAco -> default aco_gl_kg (7.20) + ipi_aco_pct (3.25%)
      const comDefaults = calcularRefugoPontaBobina({
        pesoRefugoKg: 40.506,
      });
      expect(comDefaults.metrosEquivalentes).toBe(10);
      expect(comDefaults.percentualBobina).toBe(0);
      expect(comDefaults.prejuizoBrutoR).toBe(301.12);
    });

    it("retorna zeros limpos para pesos negativos, zero ou ausentes sem NaN/Infinity", () => {
      const zeroRes = calcularRefugoPontaBobina({
        pesoRefugoKg: 0,
        pesoBobinaReferenciaKg: 0,
      });
      expect(zeroRes).toEqual({
        pesoRefugoKg: 0,
        metrosEquivalentes: 0,
        percentualBobina: 0,
        prejuizoBrutoR: 0,
      });

      const negRes = calcularRefugoPontaBobina({
        pesoRefugoKg: -25,
        espessuraMm: -1,
        larguraMm: 0,
        pesoBobinaReferenciaKg: -100,
      });
      expect(negRes).toEqual({
        pesoRefugoKg: 0,
        metrosEquivalentes: 0,
        percentualBobina: 0,
        prejuizoBrutoR: 0,
      });
    });
  });

  describe("calcularRealVsTeoricoTelhas", () => {
    it("sinaliza -100% e alerta=true quando há 500m termoacústicos sem UsosCola registrado (Edge Case #6)", () => {
      const res = calcularRealVsTeoricoTelhas({
        pedidos: [
          {
            id: "p1",
            produto: "TELHA + EPS",
            maquina: "COLAGEM",
            status: "finalizado",
            espessura: 0.43,
            metros_totais: 500,
            kg_total: 2025.3,
          },
        ],
        usosCola: [],
        usosIsopor: [],
      });

      expect(res.cola.teoricoKg).toBe(75);
      expect(res.cola.realKg).toBe(0);
      expect(res.cola.desvioKg).toBe(-75);
      expect(res.cola.desvioPct).toBe(-100);
      expect(res.cola.alerta).toBe(true);

      expect(res.eps.teoricoM).toBe(500);
      expect(res.eps.teoricoPlacas).toBe(250);
      expect(res.eps.realM).toBe(0);
      expect(res.eps.realPlacas).toBe(0);
      expect(res.eps.desvioPct).toBe(-100);
      expect(res.eps.alerta).toBe(true);
    });

    it("converte sacos de cola (3.75kg), placas de EPS (2m) e soma refugos de ponta no aço real", () => {
      const res = calcularRealVsTeoricoTelhas({
        pedidos: [
          {
            id: "p1",
            produto: "TELHA + EPS + TELHA",
            status: "finalizado",
            espessura: 0.43,
            metros_totais: 100,
            kg_total: 810.12, // 2 * 405.06
          },
        ],
        // 100m sanduíche -> cola teorico = 100 * 0.15 * 2 = 30kg
        usosCola: [{ sacos_usados: 8 }], // 8 * 3.75 = 30kg
        // 100m -> 50 placas = 100m
        usosIsopor: [{ quantidade: 50 }],
        // +100 kg de ponta de bobina -> aco real = 910.12 vs teorico 810.12 (~+12.34% > 10%)
        refugosPonta: [{ peso_refugo_kg: 100 }],
      });

      expect(res.aco.teoricoKg).toBe(810.12);
      expect(res.aco.realKg).toBe(910.12);
      expect(res.aco.desvioKg).toBe(100);
      expect(res.aco.desvioPct).toBe(12.34);
      expect(res.aco.alerta).toBe(true);

      expect(res.cola.teoricoKg).toBe(30);
      expect(res.cola.realKg).toBe(30);
      expect(res.cola.desvioKg).toBe(0);
      expect(res.cola.desvioPct).toBe(0);
      expect(res.cola.alerta).toBe(false);

      expect(res.eps.teoricoM).toBe(100);
      expect(res.eps.realM).toBe(100);
      expect(res.eps.teoricoPlacas).toBe(50);
      expect(res.eps.realPlacas).toBe(50);
      expect(res.eps.alerta).toBe(false);
    });

    it("evita tripla contagem de aço e dupla contagem de cola/EPS em tríade Telha Bandeja", () => {
      const res = calcularRealVsTeoricoTelhas({
        pedidos: [
          {
            id: "b1",
            produto: "TELHA BANDEJA",
            maquina: "TP - 40",
            status: "finalizado",
            grupo_bandeja_id: "grp-1",
            tipo_componente_bandeja: "telha_superior",
            espessura: 0.43,
            metros_totais: 100,
            kg_total: 405.06,
          },
          {
            id: "b2",
            produto: "TELHA BANDEJA",
            maquina: "BANDEJA",
            status: "finalizado",
            grupo_bandeja_id: "grp-1",
            tipo_componente_bandeja: "bandeja_inferior",
            espessura: 0.43,
            metros_totais: 100,
            kg_total: 405.06,
          },
          {
            id: "b3",
            produto: "TELHA BANDEJA",
            maquina: "COLAGEM",
            status: "finalizado",
            grupo_bandeja_id: "grp-1",
            tipo_componente_bandeja: "colagem_final",
            espessura: 0.43,
            metros_totais: 100,
            kg_total: 810.12, // colagem_final não deve somar aço novamente
          },
        ],
        usosCola: [{ kg_usados: 15 }],
        usosIsopor: [{ quantidade: 50 }],
      });

      // Aço: apenas as 2 perfilagens (405.06 + 405.06 = 810.12), não 1620.24
      expect(res.aco.teoricoKg).toBe(810.12);
      expect(res.aco.realKg).toBe(810.12);

      // Cola e EPS: apenas 1x pela colagem_final (100m * 0.15 = 15kg; 100m EPS)
      expect(res.cola.teoricoKg).toBe(15);
      expect(res.cola.realKg).toBe(15);
      expect(res.eps.teoricoM).toBe(100);
      expect(res.eps.realM).toBe(100);
    });

    it("ignora pedidos cancelados e retorna zeros limpos para entradas vazias", () => {
      const vazio = calcularRealVsTeoricoTelhas();
      expect(vazio).toEqual({
        aco: { teoricoKg: 0, realKg: 0, desvioKg: 0, desvioPct: 0, alerta: false },
        cola: { teoricoKg: 0, realKg: 0, desvioKg: 0, desvioPct: 0, alerta: false },
        eps: {
          teoricoM: 0,
          realM: 0,
          teoricoPlacas: 0,
          realPlacas: 0,
          desvioM: 0,
          desvioPct: 0,
          alerta: false,
        },
      });

      const cancelado = calcularRealVsTeoricoTelhas({
        pedidos: [
          {
            id: "c1",
            produto: "TELHA + EPS",
            status: "cancelado",
            metros: 200,
            kg_total: 800,
          },
        ],
      });
      expect(cancelado.aco.teoricoKg).toBe(0);
      expect(cancelado.cola.teoricoKg).toBe(0);
      expect(cancelado.eps.teoricoM).toBe(0);
    });

    it("não mascara ausência de pesagem usando peso teórico como real", () => {
      const res = calcularRealVsTeoricoTelhas({
        pedidos: [
          {
            id: "sem-peso",
            produto: "TP40",
            status: "finalizado",
            espessura: 0.43,
            metros: 100,
          },
        ],
      });
      expect(res.aco.teoricoKg).toBe(405.06);
      expect(res.aco.realKg).toBe(0);
      expect(res.aco.desvioPct).toBe(-100);
      expect(res.aco.alerta).toBe(true);
    });
  });
});
