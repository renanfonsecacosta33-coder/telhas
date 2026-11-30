import { describe, it, expect } from "vitest";
import {
  calcularOeeFabrica,
  calcularStatusParqueMaquinas,
  calcularTopoExecutivo,
} from "./topoExecutivoCalc.js";

describe("topoExecutivoCalc — R2 Topo Executivo", () => {
  describe("calcularOeeFabrica", () => {
    it("edge case spec §5 #1: tempo planejado = 0 retorna 0% e semApontamentoTempo=true (nunca 85%)", () => {
      const oee = calcularOeeFabrica({
        ordens: [
          { tempo_producao_segundos: 0, tempo_pausa_segundos: 0, tempo_setup_segundos: 0 },
          { tempo_producao_seg: 0, tempo_pausa_seg: 0, tempo_setup_seg: 0 },
        ],
        taxaIdealPorHora: 360,
      });

      expect(oee).toEqual({
        disponibilidadePct: 0,
        performancePct: 0,
        qualidadePct: 0,
        oeePct: 0,
        semApontamentoTempo: true,
        tempoProducaoSeg: 0,
        tempoPausaSeg: 0,
        tempoSetupSeg: 0,
        tempoPlanejadoSeg: 0,
      });
    });

    it("suporta aliases *_seg e *_segundos e calcula D x P x Q com teto de P em 100%", () => {
      // 3600s prod, 400s pausa, 0s setup -> D = 3600/4000 = 0.90 (90%)
      // Producao = 288m em 1h com taxaIdeal = 360 m/h -> P = 288/360 = 0.80 (80%)
      // kgBons = 950, kgRefugo = 30, kgRetrabalho = 20 -> Q = 950/1000 = 0.95 (95%)
      // OEE = 0.9 * 0.8 * 0.95 = 0.684 -> 68.4%
      const oee = calcularOeeFabrica({
        ordens: [
          {
            tempo_producao_segundos: 1800,
            tempo_pausa_segundos: 200,
            tempo_setup_segundos: 0,
          },
          {
            tempo_producao_seg: 1800,
            tempo_pausa_seg: 200,
            tempo_setup_seg: 0,
          },
        ],
        producaoUnidades: 288,
        taxaIdealPorHora: 360,
        kgBons: 950,
        kgRefugo: 30,
        kgRetrabalho: 20,
      });

      expect(oee.semApontamentoTempo).toBe(false);
      expect(oee.disponibilidadePct).toBe(90);
      expect(oee.performancePct).toBe(80);
      expect(oee.qualidadePct).toBe(95);
      expect(oee.oeePct).toBe(68.4);
    });

    it("ignora ordens pendentes/canceladas na derivação de produção e peso de qualidade do OEE", () => {
      const oee = calcularOeeFabrica({
        ordens: [
          {
            status: "finalizado",
            tempo_producao_seg: 3600,
            metros: 180,
            kg_total: 720,
          },
          {
            status: "pendente",
            tempo_producao_seg: 0,
            metros: 1000,
            kg_total: 4000,
          },
          {
            status: "cancelado",
            tempo_producao_seg: 900,
            metros: 500,
          },
        ],
        taxaIdealPorHora: 360,
      });

      // 180m / 360m = 50% performance (pendente/cancelado ignorados)
      expect(oee.disponibilidadePct).toBe(100);
      expect(oee.performancePct).toBe(50);
      expect(oee.qualidadePct).toBe(100);
      expect(oee.oeePct).toBe(50);
    });
  });

  describe("calcularStatusParqueMaquinas", () => {
    it("edge case spec §5 #2: Ivaiporã exclui COLONIAL em Telhas e restringe C&D a LASER e DOBRADEIRA 4M", () => {
      const parque = calcularStatusParqueMaquinas({
        filialAtiva: "Ivaiporã",
        ordensTelhas: [
          { maquina: "TP - 40", status: "em_producao" },
          { maquina: "TP - 25", status: "pausado" },
        ],
        ordensCD: [
          { maquina: "LASER", status: "em_producao" },
          { maquina: "DOBRADEIRA 4M", status: "pendente" },
        ],
      });

      const nomesTelhas = parque.telhas.maquinas.map((m) => m.maquina);
      const nomesCD = parque.cd.maquinas.map((m) => m.maquina);

      expect(nomesTelhas).not.toContain("COLONIAL");
      expect(nomesTelhas).toHaveLength(7);
      expect(nomesCD).toEqual(["LASER", "DOBRADEIRA 4M"]);

      expect(parque.telhas.rodando).toBe(1);
      expect(parque.telhas.pausadas).toBe(1);
      expect(parque.telhas.paradas).toBe(5);
      expect(parque.cd.rodando).toBe(1);
      expect(parque.cd.paradas).toBe(1);
      expect(parque.totalRodando).toBe(2);
    });

    it("normaliza OrdemDesbobinadeira (DESBOBINADEIRA -> maquina_inicial ou DESBOBINADEIRA 01) e 'todas'", () => {
      const parque = calcularStatusParqueMaquinas({
        filialAtiva: "todas",
        ordensDesbobinadeira: [
          { maquina: "DESBOBINADEIRA", status: "em_producao" },
          {
            maquina: "DESBOBINADEIRA",
            maquina_inicial: "DESBOBINADEIRA 02",
            status: "pausado",
          },
        ],
      });

      const d1 = parque.cd.maquinas.find((m) => m.maquina === "DESBOBINADEIRA 01");
      const d2 = parque.cd.maquinas.find((m) => m.maquina === "DESBOBINADEIRA 02");
      const laser = parque.cd.maquinas.find((m) => m.maquina === "LASER");

      expect(d1?.status).toBe("rodando");
      expect(d2?.status).toBe("pausada");
      expect(laser).toBeDefined();
      expect(parque.cd.maquinas).toHaveLength(10);
    });
  });

  describe("calcularTopoExecutivo", () => {
    it("edge cases spec §5 #3 e #8: sanitiza metragem anômala (69000mm), exclui Retalho Aproveitável do índice de sucata e emite alertas críticos", () => {
      const topo = calcularTopoExecutivo({
        filialAtiva: "Matriz AJL",
        hoje: "2026-11-30",
        pedidosTelhas: [
          {
            id: "p1",
            status: "finalizado",
            data_finalizacao: "2026-11-30",
            metros: 10,
            metragem_mm: 69000, // erro zero extra -> sanitiza para 6900mm => 69m
            tempo_producao_segundos: 3600,
            tempo_pausa_segundos: 0,
            tempo_setup_segundos: 0,
            kg_total: 280,
          },
          {
            id: "p2",
            status: "finalizado",
            data_finalizacao: "2026-11-29",
            metros: 100,
            metragem_mm: 5000, // 500m
            tempo_producao_seg: 7200,
            tempo_pausa_seg: 0,
            tempo_setup_seg: 0,
            kg_total: 2000,
          },
        ],
        ordensCD: [
          {
            id: "cd1",
            status: "finalizado",
            data_finalizacao: "2026-11-30",
            maquina: "CORTE 3M",
            peso_kg: 5000,
            tempo_producao_seg: 3600,
            tempo_pausa_seg: 0,
            tempo_setup_seg: 0,
          },
        ],
        refugosPontaTelhas: [{ peso_refugo_kg: 120 }],
        movimentacoesSucata: [
          { tipo_movimentacao: "descarte_cd", fabrica: "corte_dobra", peso_estimado_kg: 100 },
          // Depósito apenas informativo não deve duplicar com retalho; RetalhoCD nunca entra aqui
        ],
        cacambas: [
          { id: "c1", codigo: "CAC-01", peso_estimado_kg: 4500, capacidade_max_kg: 5000 },
        ],
        manutencoes: {
          itens: [
            {
              id: "m1",
              ferramenta: "Navalha 3M",
              maquina: "CORTE 3M",
              status: "vencida",
              usoConsumidoPct: 112,
            },
          ],
        },
        autonomiaInsumos: [
          { insumo: "Chapa 28 (0,43mm)", status: "critico", diasAutonomia: 2.1, estoqueReal: 1500, unidadeMedida: "kg" },
        ],
        metas: { telhasM: 3000, cdTon: 10 },
      });

      // 69m hoje, 569m no período
      expect(topo.telhasMetrosHoje).toBe(69);
      expect(topo.telhasMetrosPeriodo).toBe(569);
      expect(topo.cdTonHoje).toBe(5);
      expect(topo.cdTonPeriodo).toBe(5);
      expect(topo.pctMetaCD).toBe(50);

      // Sucata real = 120 + 100 = 220; Aço processado = 2280 + 5000 + 220 = 7500 -> 2.93%
      expect(topo.kgRefugoTelhas).toBe(120);
      expect(topo.kgSucataCD).toBe(100);
      expect(topo.indiceGlobalSucataPct).toBe(2.93);

      // Alertas críticos: caçamba 90%, navalha vencida, insumo crítico
      expect(topo.alertasCriticos).toHaveLength(3);
      expect(topo.alertasCriticos.map((a) => a.categoria).sort()).toEqual([
        "cacamba",
        "insumo",
        "manutencao",
      ]);
    });

    it("usa fallback de PedidoOdoo quando não há metros finalizados no chão de fábrica e protege meta=0", () => {
      const topo = calcularTopoExecutivo({
        hoje: "2026-11-30",
        pedidosTelhas: [],
        pedidosOdoo: [
          {
            status_pcp: "concluido",
            data_finalizacao: "2026-11-30",
            itens_json: JSON.stringify([{ quantidade: 450 }, { quantidade: 150 }]),
          },
        ],
        metas: { telhasM: 0, cdTon: 0 },
      });

      expect(topo.telhasMetrosHoje).toBe(600);
      expect(topo.telhasMetrosPeriodo).toBe(600);
      expect(topo.pctMetaTelhas).toBe(0);
      expect(topo.pctMetaCD).toBe(0);
      expect(topo.oeeGlobalPct).toBe(0);
      expect(topo.oeeTelhas.semApontamentoTempo).toBe(true);
    });
  });
});
