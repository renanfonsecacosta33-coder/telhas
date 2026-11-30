import { describe, it, expect } from "vitest";
import {
  LIMITES_PADRAO_ESPESSURA,
  avaliarManutencoesEFerramentas,
  rastrearBobinasAbertas,
  calcularProdutividadeVsHorasExtras,
  calcularAutonomiaInsumos,
} from "./saudeFabricaCalc.js";

describe("saudeFabricaCalc — R6 Saúde da Fábrica", () => {
  describe("LIMITES_PADRAO_ESPESSURA", () => {
    it("define limites padrão imutáveis espelhando alertaSuprimentosHelper", () => {
      expect(Object.isFrozen(LIMITES_PADRAO_ESPESSURA)).toBe(true);
      expect(LIMITES_PADRAO_ESPESSURA["0,43"].minimo_kg).toBe(3000);
      expect(LIMITES_PADRAO_ESPESSURA["1,95"].minimo_kg).toBe(2500);
    });
  });

  describe("avaliarManutencoesEFerramentas", () => {
    it("edge case spec §5 #13: navalha 56/50 toneladas -> status='vencida' e usoConsumidoPct=112", () => {
      const { itens, resumo } = avaliarManutencoesEFerramentas(
        [
          {
            id: "nav-1",
            maquina: "CORTE 3M",
            ferramenta: "Navalha Superior Guilhotina 3M",
            tipo: "afiacao_navalha",
            criterio_controle: "uso",
            intervalo_uso: 50,
            uso_ultima_execucao: 100,
            uso_atual: 156,
          },
          {
            id: "nav-2",
            maquina: "CORTE 6M",
            ferramenta: "Navalha Guilhotina 6M",
            tipo: "afiacao_navalha",
            criterio_controle: "uso",
            intervalo_toneladas: 50,
            toneladas_desde_ultima: 42,
          },
          {
            id: "maq-1",
            maquina: "TP - 40",
            ferramenta: "Roletes Perfiladeira",
            tipo: "manutencao_preventiva",
            criterio_controle: "dias",
            intervalo_dias: 30,
            data_ultima_execucao: "2026-11-20",
            data_proxima_prevista: "2026-12-20",
          },
        ],
        "2026-11-30"
      );

      expect(itens[0].id).toBe("nav-1");
      expect(itens[0].status).toBe("vencida");
      expect(itens[0].usoConsumidoPct).toBe(112);
      expect(itens[0].usoRestante).toBe(0);

      expect(itens[1].id).toBe("nav-2");
      expect(itens[1].status).toBe("atencao");
      expect(itens[1].usoConsumidoPct).toBe(84);
      expect(itens[1].usoRestante).toBe(8);

      expect(itens[2].id).toBe("maq-1");
      expect(itens[2].status).toBe("em_dia");
      expect(itens[2].diasRestantes).toBe(20);

      expect(resumo).toEqual({
        total: 3,
        emDia: 1,
        atencao: 1,
        vencidas: 1,
        emManutencao: 0,
        afiacoesVencidas: 1,
      });
    });

    it("usa matemática UTC para YYYY-MM-DD evitando off-by-one de fuso horário", () => {
      const { itens } = avaliarManutencoesEFerramentas(
        [
          {
            id: "d-ontem",
            ferramenta: "Faca Slitter",
            criterio_controle: "dias",
            intervalo_dias: 30,
            data_ultima_execucao: "2026-10-30",
            data_proxima_prevista: "2026-11-29",
          },
          {
            id: "d-hoje",
            ferramenta: "Dobradeira",
            criterio_controle: "dias",
            intervalo_dias: 30,
            data_ultima_execucao: "2026-10-31",
            data_proxima_prevista: "2026-11-30",
          },
        ],
        "2026-11-30"
      );

      const ontem = itens.find((i) => i.id === "d-ontem");
      const hoje = itens.find((i) => i.id === "d-hoje");
      expect(ontem.diasRestantes).toBe(-1);
      expect(ontem.status).toBe("vencida");
      expect(hoje.diasRestantes).toBe(0);
      expect(hoje.status).toBe("atencao");
    });
  });

  describe("rastrearBobinasAbertas", () => {
    it("filtra arquivadas/fechadas, normaliza peso_atual_kg vs peso_kg e calcula saldo real após pré-baixa", () => {
      const abertas = rastrearBobinasAbertas({
        bobinas: [
          {
            id: "b1",
            codigo: "T001",
            chapa: "0,43",
            largura_mm: 1200,
            peso_inicial: 5000,
            peso_kg: 3200,
            status: "Aberta",
            data_recebimento: "2026-11-20",
            unidade: "Matriz AJL",
            setor: "telhas",
          },
          {
            id: "b2",
            codigo: "T002",
            chapa: "0,50",
            largura_mm: 1200,
            peso_inicial: 4000,
            peso_atual_kg: 2500,
            status: "Disponível",
            reservada: true,
            reserva_tipo: "parcial",
            reserva_kg: 500,
            data_abertura: "2026-11-25",
          },
          {
            id: "b-arq",
            codigo: "T999",
            status: "Aberta",
            peso_kg: 1000,
            arquivada: true,
          },
          {
            id: "b-fech",
            codigo: "T888",
            status: "Fechada",
            peso_inicial: 5000,
            peso_kg: 4990,
          },
        ],
        preBaixaMap: { b1: 700, T002: 200 },
        ordens: [
          { id: "op-1", bobina_id: "b1", numero_pedido: "1001", data: "2026-11-28" },
          { id: "op-2", bobina_id: "b1", numero_pedido: "1002", data_finalizacao: "2026-11-29" },
        ],
        dataReferencia: "2026-11-30",
      });

      expect(abertas).toHaveLength(2);
      // Ordenada por menor disponivelRealKg primeiro (b2 = 1800, b1 = 2500)
      expect(abertas[0].codigo).toBe("T002");
      expect(abertas[0].disponivelRealKg).toBe(1800);
      expect(abertas[0].diasAberta).toBe(5);
      expect(abertas[0].metrosRestantes).toBeGreaterThan(350);

      expect(abertas[1].codigo).toBe("T001");
      expect(abertas[1].disponivelRealKg).toBe(2500);
      expect(abertas[1].preBaixaKg).toBe(700);
      expect(abertas[1].diasAberta).toBe(10);
      expect(abertas[1].ultimaOp?.numero_pedido).toBe("1002");
    });
  });

  describe("calcularProdutividadeVsHorasExtras", () => {
    it("cruza produção finalizada de Telhas e C&D com horas extras por dia", () => {
      const res = calcularProdutividadeVsHorasExtras({
        pedidosTelhas: [
          { status: "finalizado", metros: 1200, data_finalizacao: "2026-11-28" },
          { status: "finalizado", metros: 1800, data_finalizacao: "2026-11-29" },
          { status: "em_producao", metros: 999, data: "2026-11-29" },
        ],
        ordensCD: [
          { status: "finalizado", peso_kg: 4500, data_finalizacao: "2026-11-28" },
        ],
        ordensDesbobinadeira: [
          { status: "finalizado", kg_estimado: 3500, data_finalizacao: "2026-11-29" },
        ],
        horasExtras: [
          { data: "2026-11-28", tem_hora_extra: true, duracao_extra_seg: 7200 },
          { data: "2026-11-29", tem_hora_extra: false, duracao_extra_seg: 0 },
          { data: "2026-11-29", tem_hora_extra: true, inicio_hora_extra: "18:00", fim_hora_extra: "19:30" },
        ],
        cargaHorariaNormalDiaH: 8.8,
      });

      expect(res.producaoTelhasM).toBe(3000);
      expect(res.producaoCDTon).toBe(8);
      expect(res.horasExtrasTotaisH).toBe(3.5);
      expect(res.serieDiaria).toHaveLength(2);
      expect(res.serieDiaria[0]).toMatchObject({
        data: "2026-11-28",
        telhasM: 1200,
        cdTon: 4.5,
        horasExtrasH: 2,
      });
      expect(res.produtividadePorHora.totalHorasBaseH).toBe(21.1);
      expect(res.produtividadePorHora.telhasMPorHora).toBeGreaterThan(100);
    });
  });

  describe("calcularAutonomiaInsumos", () => {
    it("edge case spec §5 #12: consumo diário zero -> diasAutonomia=null e status='sem_consumo' (nunca Infinity)", () => {
      const itens = calcularAutonomiaInsumos({
        bobinas: [
          { id: "b1", codigo: "B1", chapa: "0,43", peso_kg: 5000, consumo_diario_kg: 0 },
        ],
        isopores: [{ id: "i1", tipo: "EPS 30mm", quantidade: 100, metragem_total: 200 }],
        colas: [{ id: "c1", kg_total: 400 }],
      });

      expect(itens).toHaveLength(3);
      for (const item of itens) {
        expect(item.diasAutonomia).toBeNull();
        expect(item.status).toBe("sem_consumo");
        expect(Number.isFinite(item.diasAutonomia ?? 0)).toBe(true);
      }
    });

    it("classifica crítico (<=3d ou abaixo do mínimo), atenção (3-7d) e saudável (>7d)", () => {
      const itens = calcularAutonomiaInsumos({
        bobinas: [
          { id: "b1", chapa: "0,43", peso_kg: 3600, consumo_diario_kg: 1200 }, // 3.0 dias -> critico
          { id: "b2", chapa: "0,50", peso_kg: 6000, consumo_diario_kg: 1000 }, // 6.0 dias -> atencao
          { id: "b3", chapa: "0,65", peso_kg: 1200, consumo_diario_kg: 100 }, // 12 dias mas < minimo 1500 -> critico
        ],
        isopores: [{ id: "i1", quantidade: 500 }], // 1000m
        colas: [{ id: "c1", tambores_qtd: 2, sacos_qtd: 10 }], // 400 + 37.5 = 437.5kg
        consumosHistoricos: {
          eps: 80, // 12.5 dias -> saudavel
          cola: 50, // 8.75 -> floor 8.7 dias -> saudavel
        },
      });

      const b043 = itens.find((i) => i.insumo.includes("0,43"));
      const b050 = itens.find((i) => i.insumo.includes("0,50"));
      const b065 = itens.find((i) => i.insumo.includes("0,65"));
      const eps = itens.find((i) => i.categoria === "eps");
      const cola = itens.find((i) => i.categoria === "cola");

      expect(b043.diasAutonomia).toBe(3);
      expect(b043.status).toBe("critico");

      expect(b050.diasAutonomia).toBe(6);
      expect(b050.status).toBe("atencao");

      expect(b065.diasAutonomia).toBe(12);
      expect(b065.abaixoMinimo).toBe(true);
      expect(b065.status).toBe("critico");

      expect(eps.estoqueReal).toBe(1000);
      expect(eps.diasAutonomia).toBe(12.5);
      expect(eps.status).toBe("saudavel");

      expect(cola.estoqueReal).toBe(437.5);
      expect(cola.diasAutonomia).toBe(8.7);
      expect(cola.status).toBe("saudavel");
    });
  });
});
