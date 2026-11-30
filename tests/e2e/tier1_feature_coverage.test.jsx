import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";

vi.mock("@/api/base44Client", async () => {
  const { createDelegatingBase44Proxy } = await import("./helpers/mockBase44Runtime.js");
  return { base44: createDelegatingBase44Proxy() };
});

vi.mock("@/lib/AuthContext", async () => {
  const { createMockAuthContextModule } = await import("./helpers/mockBase44Runtime.js");
  return createMockAuthContextModule();
});

vi.mock("@/lib/supabaseClient", async () => {
  const { createMockSupabaseClientModule } = await import("./helpers/mockBase44Runtime.js");
  return createMockSupabaseClientModule();
});

import { registerE2ELifecycleHooks } from "./helpers/setupE2E.js";
import { remountGerenciaApp, renderGerenciaApp } from "./helpers/mockBase44Runtime.js";
import { buildHoje, createEmptySeed, createMatrizSeed } from "./helpers/fixtures.js";
import {
  clickAction,
  expectCurrencyDisplayed,
  fillInput,
  fillNumericInput,
  openFront,
  ptBrNumberRegex,
} from "./helpers/uiDrivers.js";

registerE2ELifecycleHooks();

describe("Tier 1 — E2E Feature Coverage (/gerencia-producao)", () => {
  describe("Area A — Método SCRAP Integrado (F1)", () => {
    it("T1-A1: renderiza os 5 pilares do Método SCRAP (S-C-R-A-P) com princípios Lean/COPQ", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });

      expect(await screen.findByText(/Segregar/i)).toBeInTheDocument();
      expect(screen.getByText(/Coletar/i)).toBeInTheDocument();
      expect(screen.getByText(/Registrar/i)).toBeInTheDocument();
      expect(screen.getByText(/Analisar/i)).toBeInTheDocument();
      expect(screen.getByText(/Prevenir/i)).toBeInTheDocument();
      expect(screen.getByText(/SCRAP/i)).toBeInTheDocument();
    });

    it("T1-A2: exibe badges/indicadores SCRAP conectados nas frentes Telhas, C&D, Caçambas e Saúde", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });

      const telhas = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);
      expect(telhas.getAllByText(/Segregar|Registrar|Analisar|Prevenir|SCRAP/i).length).toBeGreaterThan(0);

      const cd = await openFront(/Corte\s*(&|e)\s*Dobra/i);
      expect(cd.getAllByText(/Segregar|Analisar|Prevenir|SCRAP/i).length).toBeGreaterThan(0);

      const cacambas = await openFront(/Ca[çc]ambas/i);
      expect(cacambas.getAllByText(/Coletar|Registrar|Segregar|SCRAP/i).length).toBeGreaterThan(0);

      const saude = await openFront(/Sa[úu]de/i);
      expect(saude.getAllByText(/Prevenir|TPM|SCRAP/i).length).toBeGreaterThan(0);
    });

    it("T1-A3: exibe categorias padronizadas de retrabalho no ranking de C&D", async () => {
      const hoje = buildHoje();
      const seed = createMatrizSeed({
        OrdemMaquinaCD: [
          {
            id: "cd-r1",
            unidade: "Matriz AJL",
            data: hoje,
            data_finalizacao: hoje,
            maquina: "CORTE 3M",
            peso_kg: 180,
            status: "finalizado",
            tempo_producao_seg: 3600,
            is_retrabalho: true,
            retrabalho_motivo: "corte fora de esquadro navalha gasta",
            retrabalho_quantidade: 12,
          },
          {
            id: "cd-r2",
            unidade: "Matriz AJL",
            data: hoje,
            data_finalizacao: hoje,
            maquina: "DOBRA 3M",
            peso_kg: 120,
            status: "finalizado",
            tempo_producao_seg: 1800,
            is_retrabalho: true,
            retrabalho_motivo: "erro de medida na dobra",
            retrabalho_quantidade: 8,
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const cd = await openFront(/Corte\s*(&|e)\s*Dobra/i);

      expect(await cd.findByText(/Navalha Gasta|Esquadro/i)).toBeInTheDocument();
      expect(cd.getByText(/Erro de Medida|Dobra Incorreta/i)).toBeInTheDocument();
    });

    it("T1-A4: segrega visualmente Retalho Aproveitável (ativo) vs Sucata Real Descartada (perda)", async () => {
      const hoje = buildHoje();
      const seed = createMatrizSeed({
        RetalhoCD: [
          {
            id: "ret-ativo",
            unidade: "Matriz AJL",
            origem: "corte_chapa",
            material: "Aço Galvanizado",
            espessura_mm: 1.55,
            comprimento_mm: 900,
            largura_mm: 600,
            area_cm2: 5400,
            peso_estimado_kg: 65.7,
            status: "disponivel",
            data_entrada: hoje,
          },
          {
            id: "ret-sucata",
            unidade: "Matriz AJL",
            origem: "sobra_producao",
            material: "Aço Carbono",
            espessura_mm: 1.55,
            comprimento_mm: 150,
            largura_mm: 100,
            area_cm2: 150,
            peso_estimado_kg: 18.3,
            status: "descartado",
            data_entrada: hoje,
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const cd = await openFront(/Corte\s*(&|e)\s*Dobra/i);

      expect(await cd.findByText(/Retalho Aproveit[áa]vel/i)).toBeInTheDocument();
      expect(cd.getByText(/Sucata Real Descartada/i)).toBeInTheDocument();
      expect(cd.getByText(ptBrNumberRegex(65.7, 1))).toBeInTheDocument();
    });

    it("T1-A5: calcula Custo Perdido, Receita Recuperada e Custo Líquido (Net Scrap / COPQ) no módulo de sucata", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });
      const cacambas = await openFront(/Ca[çc]ambas/i);

      expect(await cacambas.findByText(/Receita Recuperada/i)).toBeInTheDocument();
      expectCurrencyDisplayed(cacambas.container, 3450);
      expect(cacambas.getByText(/Recupera[çc][ãa]o|Custo L[íi]quido|Net Scrap/i)).toBeInTheDocument();
    });

    it("T1-A6: exibe estado vazio explícito sem dados históricos (0% / Sem apontamento, nunca 85%)", async () => {
      await renderGerenciaApp({ seed: createEmptySeed() });

      expect(await screen.findByText(/Sem apontamento|(?:^|[^\d,])0(?:[,.]0+)?\s*%/i)).toBeInTheDocument();
      expect(screen.queryByText(/^85([,.]0)?%$/)).not.toBeInTheDocument();
    });
  });

  describe("Area B — Topo Executivo (F13)", () => {
    it("T1-B1: exibe Metros de Telhas vs Toneladas C&D e barras de atingimento das metas diárias", async () => {
      const hoje = buildHoje();
      const seed = createMatrizSeed({
        Pedido: [
          {
            id: "ped-600",
            data: hoje,
            data_finalizacao: hoje,
            unidade: "Matriz AJL",
            produto: "TELHA",
            modelo: "TP40",
            maquina: "TP - 40",
            status: "finalizado",
            metros_totais: 600,
            metros: 100,
            metragem_mm: 6000,
            kg_total: 2430,
            tempo_producao_seg: 7200,
            tempo_producao_segundos: 7200,
          },
        ],
        OrdemMaquinaCD: [
          {
            id: "cd-2500",
            data: hoje,
            data_finalizacao: hoje,
            unidade: "Matriz AJL",
            maquina: "CORTE 3M",
            peso_kg: 2500,
            status: "finalizado",
            tempo_producao_seg: 3600,
          },
        ],
        OrdemDesbobinadeira: [],
      });

      await renderGerenciaApp({ seed });
      const topo = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);

      expect(topo.getByText(/600\s*m/i)).toBeInTheDocument();
      expect(topo.getByText(/2[,.]5\s*ton/i)).toBeInTheDocument();
      expect(topo.getByText(/20%/)).toBeInTheDocument();
      expect(topo.getByText(/25%/)).toBeInTheDocument();
    });

    it("T1-B2: recalcula percentual da meta imediatamente ao editar meta diária de Telhas", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });
      const topo = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);

      fillNumericInput(topo.container, /Meta.*Telhas/i, 2000);
      clickAction(topo.container, /Salvar.*Meta|Aplicar|Salvar/i);

      await waitFor(() => {
        expect(topo.getByText(/30%/)).toBeInTheDocument();
      });
    });

    it("T1-B3: calcula OEE real (Disponibilidade x Performance x Qualidade) para Telhas, C&D e Global", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });
      const topo = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);

      expect(topo.getAllByText(/OEE/i).length).toBeGreaterThan(0);
      expect(topo.getByText(/Disponibilidade/i)).toBeInTheDocument();
      expect(topo.getByText(/Performance/i)).toBeInTheDocument();
      expect(topo.getByText(/Qualidade/i)).toBeInTheDocument();
    });

    it("T1-B4: exibe parque de máquinas da Matriz AJL (rodando, pausadas, paradas) incluindo COLONIAL e 8 C&D", async () => {
      const hoje = buildHoje();
      const seed = createMatrizSeed({
        Pedido: [
          {
            id: "ped-run",
            data: hoje,
            unidade: "Matriz AJL",
            maquina: "TP - 40",
            status: "em_producao",
            metros_totais: 120,
          },
        ],
        OrdemMaquinaCD: [
          {
            id: "cd-pause",
            data: hoje,
            unidade: "Matriz AJL",
            maquina: "CORTE 3M",
            status: "pausado",
            peso_kg: 500,
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const topo = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);

      expect(topo.getByText(/COLONIAL/i)).toBeInTheDocument();
      expect(topo.getByText(/TP - 40/i)).toBeInTheDocument();
      expect(topo.getByText(/CORTE 3M/i)).toBeInTheDocument();
      expect(topo.getByText(/DOBRA FUNDO 6M/i)).toBeInTheDocument();
      expect(topo.getAllByText(/Rodando/i).length).toBeGreaterThan(0);
      expect(topo.getAllByText(/Pausad/i).length).toBeGreaterThan(0);
    });

    it("T1-B5: calcula Índice Global de Sucata (%) excluindo Retalho Aproveitável", async () => {
      const hoje = buildHoje();
      const seed = createMatrizSeed({
        Pedido: [
          {
            id: "ped-3000",
            data: hoje,
            data_finalizacao: hoje,
            unidade: "Matriz AJL",
            maquina: "TP - 40",
            status: "finalizado",
            metros_totais: 500,
            kg_total: 3000,
            tempo_producao_seg: 3600,
            tempo_producao_segundos: 3600,
          },
        ],
        OrdemMaquinaCD: [
          {
            id: "cd-2000",
            data: hoje,
            data_finalizacao: hoje,
            unidade: "Matriz AJL",
            maquina: "CORTE 3M",
            peso_kg: 2000,
            status: "finalizado",
            tempo_producao_seg: 3600,
          },
        ],
        OrdemDesbobinadeira: [],
        RefugoTelha: [
          {
            id: "ref-45",
            unidade: "Matriz AJL",
            data: hoje,
            bobina_codigo: "TE-4301",
            maquina: "TP - 40",
            tipo_refugo: "ponta_bobina",
            peso_refugo_kg: 45,
            espessura_mm: 0.43,
            largura_mm: 1200,
            custo_kg_aco: 7.434,
            prejuizo_bruto_r: 334.53,
          },
        ],
        RetalhoCD: [
          {
            id: "ret-ok-200",
            unidade: "Matriz AJL",
            peso_estimado_kg: 200,
            status: "disponivel",
            comprimento_mm: 1000,
            largura_mm: 500,
            data_entrada: hoje,
          },
          {
            id: "ret-scrap-55",
            unidade: "Matriz AJL",
            peso_estimado_kg: 55,
            status: "descartado",
            comprimento_mm: 100,
            largura_mm: 100,
            data_entrada: hoje,
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const topo = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);

      // (45 + 55) / (3000 + 2000) = 100 / 5000 = 2,0%
      expect(topo.getByText(/2[,.]0%/)).toBeInTheDocument();
    });

    it("T1-B6: consolida alertas críticos de caçamba >=85%, autonomia <=3 dias e navalha vencida", async () => {
      const hoje = buildHoje();
      const seed = createMatrizSeed({
        CacambaSucata: [
          {
            id: "cac-crit",
            codigo: "CAC-CRIT",
            nome: "Caçamba Crítica",
            fabrica: "telhas",
            unidade: "Matriz AJL",
            capacidade_max_kg: 5000,
            peso_estimado_kg: 4500,
            status: "em_operacao",
          },
        ],
        Bobina: [
          {
            id: "bob-crit",
            codigo: "TE-CRIT",
            unidade: "Matriz AJL",
            setor: "telhas",
            chapa: "0,50",
            espessura_mm: 0.5,
            peso_inicial: 4000,
            peso_kg: 1500,
            consumo_diario_kg: 750,
            status: "Aberta",
          },
        ],
        ManutencaoFerramenta: [
          {
            id: "nav-venc",
            unidade: "Matriz AJL",
            fabrica: "corte_dobra",
            maquina: "CORTE 3M",
            ferramenta: "Navalha 3M Vencida",
            tipo: "afiacao_navalha",
            criterio_controle: "hibrido",
            unidade_uso: "toneladas",
            intervalo_dias: 30,
            intervalo_uso: 50,
            uso_ultima_execucao: 0,
            uso_atual: 55,
            data_ultima_execucao: hoje,
            status: "vencida",
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const topo = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);

      expect(topo.getByText(/CAC-CRIT|Ca[çc]amba Cr[íi]tica/i)).toBeInTheDocument();
      expect(topo.getByText(/0[,.]50|TE-CRIT/i)).toBeInTheDocument();
      expect(topo.getByText(/Navalha 3M Vencida/i)).toBeInTheDocument();
    });
  });

  describe("Area C — Barracão de Telhas (F4, F5)", () => {
    it("T1-C1: exibe mesa de parâmetros editáveis com valores padrão de mercado", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });
      const telhas = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);

      const colaInput = telhas.getByLabelText(/Pre[çc]o.*Cola|Cola.*R\$\/kg/i);
      expect(Number(colaInput.value)).toBeCloseTo(28, 2);

      const rendInput = telhas.getByLabelText(/Rendimento.*Cola|Consumo.*Cola/i);
      expect(Number(rendInput.value)).toBeCloseTo(0.15, 2);

      const eps30Input = telhas.getByLabelText(/EPS\s*30\s*mm/i);
      expect(Number(eps30Input.value)).toBeCloseTo(13.5, 2);

      const ipiInput = telhas.getByLabelText(/IPI/i);
      expect(Number(ipiInput.value)).toBeCloseTo(3.25, 2);
    });

    it("T1-C2: calcula custo por metro e margem bruta para os 4 modelos (TP40, TP25, Sanduíche, Forro)", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });
      const telhas = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);

      expect(telhas.getByText(/TP40|TP-40/i)).toBeInTheDocument();
      expect(telhas.getByText(/TP25|TP-25/i)).toBeInTheDocument();
      expect(telhas.getByText(/Sandu[íi]che/i)).toBeInTheDocument();
      expect(telhas.getByText(/Forro/i)).toBeInTheDocument();

      // TP40/TP25 defaults: 4.0506 * 7.20 * 1.0325 + 0.85 = 30.96/m
      expect(telhas.getAllByText(ptBrNumberRegex(30.96, 2)).length).toBeGreaterThanOrEqual(2);
      // Sanduíche default: 60.22 + 13.50 + 8.40 + 0.85 = 82.97/m
      expect(telhas.getByText(ptBrNumberRegex(82.97, 2))).toBeInTheDocument();
      // Forro default: 30.11 + 14.50 (eps_bandeja_m) + 4.20 (cola 1x) + 1.80 (filme) + 0.85 = 51.46/m; margem (78 - 51.46)/78 = 34.0%
      expect(telhas.getByText(ptBrNumberRegex(51.46, 2))).toBeInTheDocument();
      expect(telhas.getByText(/34([,.]0)?%/)).toBeInTheDocument();
    });

    it("T1-C3: recalcula Sanduíche e Forro ao alterar cola, EPS e filme mantendo TP40/TP25 isolados", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });
      const telhas = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);

      fillNumericInput(telhas.container, /Pre[çc]o.*Cola|Cola.*R\$\/kg/i, 40);
      fillNumericInput(telhas.container, /EPS\s*30\s*mm/i, 20);
      fillNumericInput(telhas.container, /EPS.*(?:Bandeja|Forro)|Bandeja.*EPS/i, 16);
      fillNumericInput(telhas.container, /Filme/i, 2.8);

      // Novo Sanduíche: 60.22 + 20.00 + (0.15*40*2 = 12.00) + 0.85 = 93.07/m
      // Novo Forro: 30.11 + 16.00 + (0.15*40*1 = 6.00) + 2.80 + 0.85 = 55.76/m; margem (78 - 55.76)/78 = 28.5%
      await waitFor(() => {
        expect(telhas.getByText(ptBrNumberRegex(93.07, 2))).toBeInTheDocument();
        expect(telhas.getByText(ptBrNumberRegex(55.76, 2))).toBeInTheDocument();
        expect(telhas.getByText(/28[,.]5%/)).toBeInTheDocument();
      });
      // TP40/TP25 permanecem em 30.96/m
      expect(telhas.getAllByText(ptBrNumberRegex(30.96, 2)).length).toBeGreaterThanOrEqual(2);
    });

    it("T1-C4: registra apontamento de refugo de ponta de bobina calculando metros equiv. e prejuízo com IPI", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });
      const telhas = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);

      fillNumericInput(telhas.container, /Peso.*Refugo|Ponta.*kg/i, 40.506);
      clickAction(telhas.container, /Registrar.*Refugo|Lan[çc]ar.*Ponta|Salvar.*Refugo/i);

      // 40.506 / (0.43 * 7.85 * 1.2) = 10.0 m; 40.506 * 7.20 * 1.0325 = R$ 301,12
      await waitFor(() => {
        expect(telhas.getByText(/10[,.]0\s*m/i)).toBeInTheDocument();
        expectCurrencyDisplayed(telhas.container, 301.12);
      });
    });

    it("T1-C5: exibe comparativo Consumo Real vs Teórico para Aço, Cola PU e EPS", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });
      const telhas = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);

      expect(telhas.getByText(/Real\s*vs\s*Te[óo]rico/i)).toBeInTheDocument();
      expect(telhas.getAllByText(/A[çc]o/i).length).toBeGreaterThan(0);
      expect(telhas.getAllByText(/Cola/i).length).toBeGreaterThan(0);
      expect(telhas.getAllByText(/EPS/i).length).toBeGreaterThan(0);
      expect(telhas.getAllByText(/Te[óo]rico/i).length).toBeGreaterThan(0);
      expect(telhas.getAllByText(/Real/i).length).toBeGreaterThan(0);

      // 600m Sanduíche: Aço teórico = 4860.72 kg vs real = 4861 + 45 refugo = 4906 kg;
      // Cola teórico/real = 180 kg; EPS teórico/real = 600 m (300 placas)
      expect(telhas.getByText(ptBrNumberRegex(4860.72, 2))).toBeInTheDocument();
      expect(telhas.getByText(ptBrNumberRegex(4906, 0))).toBeInTheDocument();
      expect(telhas.getAllByText(ptBrNumberRegex(180, 0)).length).toBeGreaterThanOrEqual(1);
      expect(telhas.getAllByText(/600([,.]0+)?\s*m|300\s*placas/i).length).toBeGreaterThanOrEqual(1);
    });

    it("T1-C6: exibe alerta visual quando desvio Real vs Teórico de Cola PU ultrapassa 10%", async () => {
      const hoje = buildHoje();
      const seed = createMatrizSeed({
        UsosCola: [
          {
            id: "ucola-desvio",
            unidade: "Matriz AJL",
            cola_tipo: "Cola Poliuretano",
            kg_usados: 240,
            metros_colados: 600,
            data_uso: hoje,
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const telhas = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);

      // Teórico Sanduíche 600m * 0.15 * 2 = 180 kg vs Real 240 kg (+33.3% > 10%)
      expect(telhas.getByText(/\+?33[,.]3%/)).toBeInTheDocument();
      expect(telhas.getByText(/Desvio.*10%|Alerta.*Consumo|Acima/i)).toBeInTheDocument();
    });
  });

  describe("Area D — Barracão de Corte & Dobra (F6, F7)", () => {
    it("T1-D1: calcula aproveitamento de chapa (%) e área útil/sobra no simulador", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });
      const cd = await openFront(/Corte\s*(&|e)\s*Dobra/i);

      fillNumericInput(cd.container, /Comprimento.*Chapa/i, 3000);
      fillNumericInput(cd.container, /Largura.*Chapa/i, 1200);
      fillNumericInput(cd.container, /Comprimento.*Pe[çc]a/i, 2000);
      fillNumericInput(cd.container, /Largura.*Pe[çc]a/i, 1200);
      fillNumericInput(cd.container, /Quantidade/i, 1);

      await waitFor(() => {
        expect(cd.getByText(/66[,.]7%/)).toBeInTheDocument();
        expect(cd.getByText(/2[,.]40\s*m²/i)).toBeInTheDocument();
      });
    });

    it("T1-D2: segrega sobra >= 200x200mm para Retalho Aproveitável (RetalhoCD) sem contaminar sucata", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });
      const cd = await openFront(/Corte\s*(&|e)\s*Dobra/i);

      fillNumericInput(cd.container, /Comprimento.*Sobra/i, 800);
      fillNumericInput(cd.container, /Largura.*Sobra/i, 500);
      fillNumericInput(cd.container, /Espessura.*Sobra/i, 1.55);
      clickAction(cd.container, /Segregar.*Sobra|Registrar.*Sobra|Salvar.*Retalho/i);

      await waitFor(() => {
        expect(cd.getAllByText(/Retalho Aproveit[áa]vel/i).length).toBeGreaterThan(0);
      });
    });

    it("T1-D3: direciona sobra < 200x200mm para Sucata Real Descartada", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });
      const cd = await openFront(/Corte\s*(&|e)\s*Dobra/i);

      fillNumericInput(cd.container, /Comprimento.*Sobra/i, 150);
      fillNumericInput(cd.container, /Largura.*Sobra/i, 100);
      fillNumericInput(cd.container, /Espessura.*Sobra/i, 1.55);
      fillNumericInput(cd.container, /Peso.*Sobra/i, 25);
      clickAction(cd.container, /Segregar.*Sobra|Registrar.*Sobra|Descartar/i);

      await waitFor(() => {
        expect(cd.getByText(/Sucata Real Descartada/i)).toBeInTheDocument();
        expect(cd.getByText(/25([,.]0)?\s*kg/i)).toBeInTheDocument();
      });
    });

    it("T1-D4: ordena ranking Pareto de motivos de retrabalho por prejuízo R$ decrescente com % acumulado", async () => {
      const hoje = buildHoje();
      const seed = createMatrizSeed({
        OrdemMaquinaCD: [
          {
            id: "r-small",
            unidade: "Matriz AJL",
            data: hoje,
            data_finalizacao: hoje,
            maquina: "DOBRA 3M",
            peso_kg: 30,
            status: "finalizado",
            tempo_producao_seg: 600,
            is_retrabalho: true,
            retrabalho_motivo: "Dano de manuseio",
            retrabalho_quantidade: 2,
          },
          {
            id: "r-big",
            unidade: "Matriz AJL",
            data: hoje,
            data_finalizacao: hoje,
            maquina: "CORTE 3M",
            peso_kg: 300,
            status: "finalizado",
            tempo_producao_seg: 7200,
            is_retrabalho: true,
            retrabalho_motivo: "Navalha gasta corte fora de esquadro",
            retrabalho_quantidade: 30,
          },
          {
            id: "r-mid",
            unidade: "Matriz AJL",
            data: hoje,
            data_finalizacao: hoje,
            maquina: "CORTE 6M",
            peso_kg: 100,
            status: "finalizado",
            tempo_producao_seg: 1800,
            is_retrabalho: true,
            retrabalho_motivo: "Erro de medida",
            retrabalho_quantidade: 10,
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const cd = await openFront(/Corte\s*(&|e)\s*Dobra/i);

      const rows = cd.getAllByRole("row");
      const textOrder = rows.map((r) => r.textContent || "").join("\n");
      const idxBig = textOrder.search(/Navalha Gasta/i);
      const idxMid = textOrder.search(/Erro de Medida/i);
      const idxSmall = textOrder.search(/Dano de Manuseio/i);

      expect(idxBig).toBeGreaterThan(-1);
      expect(idxMid).toBeGreaterThan(idxBig);
      expect(idxSmall).toBeGreaterThan(idxMid);
      expect(cd.getByText(/100([,.]0)?%/)).toBeInTheDocument();
    });

    it("T1-D5: exibe somatório total do prejuízo financeiro acumulado de retrabalho", async () => {
      const hoje = buildHoje();
      const seed = createMatrizSeed({
        OrdemMaquinaCD: [
          {
            id: "r-1",
            unidade: "Matriz AJL",
            data: hoje,
            data_finalizacao: hoje,
            maquina: "CORTE 3M",
            peso_kg: 100,
            status: "finalizado",
            tempo_producao_seg: 3600,
            is_retrabalho: true,
            retrabalho_motivo: "Erro de medida",
            retrabalho_quantidade: 10,
          },
          {
            id: "r-2",
            unidade: "Matriz AJL",
            data: hoje,
            data_finalizacao: hoje,
            maquina: "DOBRA 3M",
            peso_kg: 50,
            status: "finalizado",
            tempo_producao_seg: 1800,
            is_retrabalho: true,
            retrabalho_motivo: "Navalha gasta",
            retrabalho_quantidade: 5,
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const cd = await openFront(/Corte\s*(&|e)\s*Dobra/i);

      // Total material (150 * 7.20 * 1.0325 = 1115.10) + ops C&D (1.5h * 85.00 = 127.50) = 1242.60
      expectCurrencyDisplayed(cd.container, 1242.6);
    });

    it("T1-D6: inclui OrdemDesbobinadeira com retrabalho no ranking financeiro de C&D", async () => {
      const hoje = buildHoje();
      const seed = createMatrizSeed({
        OrdemMaquinaCD: [],
        OrdemDesbobinadeira: [
          {
            id: "desb-ret-1",
            unidade: "Matriz AJL",
            data: hoje,
            data_finalizacao: hoje,
            maquina: "DESBOBINADEIRA 01",
            peso_kg: 120,
            status: "finalizado",
            tempo_producao_seg: 1800,
            is_retrabalho: true,
            retrabalho_motivo: "Defeito de Matéria-Prima",
            retrabalho_quantidade: 4,
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const cd = await openFront(/Corte\s*(&|e)\s*Dobra/i);

      expect(await cd.findByText(/Defeito de Mat[ée]ria-Prima/i)).toBeInTheDocument();
      expect(cd.getByText(/120([,.]0)?\s*kg/i)).toBeInTheDocument();
    });
  });

  describe("Area E — Caçambas & Sucata (F8, F9)", () => {
    it("T1-E1: exibe caçambas de Telhas e C&D e permite cadastrar nova caçamba pela UI", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });
      const cacambas = await openFront(/Ca[çc]ambas/i);

      expect(cacambas.getByText(/CAC-TEL-01/i)).toBeInTheDocument();
      expect(cacambas.getByText(/CAC-CD-01/i)).toBeInTheDocument();

      clickAction(cacambas.container, /Nova Ca[çc]amba|Cadastrar Ca[çc]amba/i);
      fillInput(document.body, /C[óo]digo/i, "CAC-TEL-02");
      fillInput(document.body, /Nome/i, "Caçamba Telhas 02");
      fillNumericInput(document.body, /Capacidade/i, 4000);
      clickAction(document.body, /Salvar.*Ca[çc]amba|Cadastrar|Confirmar/i);

      expect(await screen.findByText(/CAC-TEL-02/i)).toBeInTheDocument();
    });

    it("T1-E2: classifica faixas de lotação Normal (<70%), Atenção (70–84%) e Crítica (>=85%)", async () => {
      const seed = createMatrizSeed({
        CacambaSucata: [
          {
            id: "c-norm",
            codigo: "CAC-NORM",
            nome: "Caçamba Normal",
            fabrica: "telhas",
            unidade: "Matriz AJL",
            capacidade_max_kg: 5000,
            peso_estimado_kg: 2500,
            status: "em_operacao",
          },
          {
            id: "c-aten",
            codigo: "CAC-ATEN",
            nome: "Caçamba Atenção",
            fabrica: "telhas",
            unidade: "Matriz AJL",
            capacidade_max_kg: 5000,
            peso_estimado_kg: 3800,
            status: "em_operacao",
          },
          {
            id: "c-crit",
            codigo: "CAC-CRIT",
            nome: "Caçamba Crítica",
            fabrica: "corte_dobra",
            unidade: "Matriz AJL",
            capacidade_max_kg: 5000,
            peso_estimado_kg: 4400,
            status: "em_operacao",
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const cacambas = await openFront(/Ca[çc]ambas/i);

      expect(cacambas.getByText(/50%/)).toBeInTheDocument();
      expect(cacambas.getByText(/76%/)).toBeInTheDocument();
      expect(cacambas.getByText(/88%/)).toBeInTheDocument();
      expect(cacambas.getAllByText(/Normal/i).length).toBeGreaterThan(0);
      expect(cacambas.getAllByText(/Aten[çc][ãa]o/i).length).toBeGreaterThan(0);
      expect(cacambas.getAllByText(/Cr[íi]tic/i).length).toBeGreaterThan(0);
    });

    it("T1-E3: executa fluxo de solicitação de troca de caçamba e persiste novo status", async () => {
      const seed = createMatrizSeed({
        CacambaSucata: [
          {
            id: "cac-88",
            codigo: "CAC-88",
            nome: "Caçamba 88%",
            fabrica: "telhas",
            unidade: "Matriz AJL",
            capacidade_max_kg: 5000,
            peso_estimado_kg: 4400,
            status: "em_operacao",
          },
        ],
      });

      const { runtime } = await renderGerenciaApp({ seed });
      const cacambas = await openFront(/Ca[çc]ambas/i);

      clickAction(cacambas.container, /Solicitar Troca/i);

      await waitFor(() => {
        expect(cacambas.getByText(/Troca Solicitada|Aguardando Pesagem/i)).toBeInTheDocument();
        const saved = runtime.getCollection("CacambaSucata").find((c) => c.id === "cac-88");
        expect(["troca_solicitada", "aguardando_pesagem"]).toContain(saved.status);
      });
    });

    it("T1-E4: concilia ticket de balança dentro de ±5%, exibe divergência e zera lotação da caçamba", async () => {
      const seed = createMatrizSeed({
        CacambaSucata: [
          {
            id: "cac-bal",
            codigo: "CAC-BAL",
            nome: "Caçamba Balança",
            fabrica: "telhas",
            unidade: "Matriz AJL",
            capacidade_max_kg: 5000,
            peso_estimado_kg: 4400,
            preco_venda_kg: 0.75,
            status: "troca_solicitada",
          },
        ],
        MovimentacaoSucata: [],
      });

      await renderGerenciaApp({ seed });
      const cacambas = await openFront(/Ca[çc]ambas/i);

      clickAction(cacambas.container, /Conciliar|Ticket.*Balan[çc]a|Registrar Pesagem/i);
      fillNumericInput(document.body, /Peso Bruto/i, 12300);
      fillNumericInput(document.body, /Tara/i, 7800);
      fillInput(document.body, /Ticket|N[úu]mero/i, "BAL-9001");
      clickAction(document.body, /Confirmar.*Ticket|Salvar.*Pesagem|Conciliar/i);

      await waitFor(() => {
        expect(cacambas.getByText(ptBrNumberRegex(4500, 0))).toBeInTheDocument();
        expect(cacambas.getByText(/Conciliado/i)).toBeInTheDocument();
        expect(cacambas.getAllByText(/(?:^|[^\d,])0(?:[,.]0+)?\s*%/).length).toBeGreaterThan(0);
      });
    });

    it("T1-E5: sinaliza divergência acima de ±5% na conciliação de ticket da balança", async () => {
      const seed = createMatrizSeed({
        CacambaSucata: [
          {
            id: "cac-div",
            codigo: "CAC-DIV",
            nome: "Caçamba Divergente",
            fabrica: "corte_dobra",
            unidade: "Matriz AJL",
            capacidade_max_kg: 5000,
            peso_estimado_kg: 4400,
            preco_venda_kg: 0.8,
            status: "troca_solicitada",
          },
        ],
        MovimentacaoSucata: [],
      });

      await renderGerenciaApp({ seed });
      const cacambas = await openFront(/Ca[çc]ambas/i);

      clickAction(cacambas.container, /Conciliar|Ticket.*Balan[çc]a|Registrar Pesagem/i);
      fillNumericInput(document.body, /Peso Bruto/i, 10500);
      fillNumericInput(document.body, /Tara/i, 7000);
      clickAction(document.body, /Confirmar.*Ticket|Salvar.*Pesagem|Conciliar/i);

      await waitFor(() => {
        expect(cacambas.getByText(/Divergente|Acima da toler[âa]ncia/i)).toBeInTheDocument();
      });
    });

    it("T1-E6: apura receita recuperada com venda de sucata (4600 kg x R$ 0,75/kg = R$ 3.450,00)", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });
      const cacambas = await openFront(/Ca[çc]ambas/i);

      expectCurrencyDisplayed(cacambas.container, 3450);
    });
  });

  describe("Area F — Saúde da Fábrica (F10, F11, F12)", () => {
    it("T1-F1: exibe cronograma de afiação de navalhas e permite cadastrar nova preventiva", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });
      const saude = await openFront(/Sa[úu]de/i);

      expect(saude.getByText(/Navalha Guilhotina 3M/i)).toBeInTheDocument();
      expect(saude.getByText(/64%/)).toBeInTheDocument();

      clickAction(saude.container, /Nova Preventiva|Adicionar.*Manuten[çc][ãa]o|Cadastrar/i);
      fillInput(document.body, /Nome|Equipamento|Ferramenta/i, "Perfiladeira TP-40");
      fillNumericInput(document.body, /Intervalo.*Dias/i, 45);
      clickAction(document.body, /Salvar|Confirmar/i);

      expect(await screen.findByText(/Perfiladeira TP-40/i)).toBeInTheDocument();
    });

    it("T1-F2: registra execução de afiação de navalha zerando desgaste e retornando status Em dia", async () => {
      const hoje = buildHoje();
      const seed = createMatrizSeed({
        ManutencaoFerramenta: [
          {
            id: "nav-aten",
            unidade: "Matriz AJL",
            fabrica: "corte_dobra",
            maquina: "CORTE 3M",
            ferramenta: "Navalha Guilhotina 3M",
            tipo: "afiacao_navalha",
            criterio_controle: "hibrido",
            unidade_uso: "toneladas",
            intervalo_dias: 30,
            intervalo_uso: 50,
            uso_ultima_execucao: 0,
            uso_atual: 45,
            data_ultima_execucao: hoje,
            status: "atencao",
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const saude = await openFront(/Sa[úu]de/i);

      expect(saude.getByText(/90%/)).toBeInTheDocument();
      clickAction(saude.container, /Registrar.*Execu[çc][ãa]o|Executar.*Afia[çc][ãa]o|Concluir/i);

      await waitFor(() => {
        expect(saude.getByText(/Em dia/i)).toBeInTheDocument();
        expect(saude.getAllByText(/(?:^|[^\d,])0(?:[,.]0+)?\s*%/).length).toBeGreaterThan(0);
      });
    });

    it("T1-F3: rastreia bobinas abertas e calcula disponível real descontando pré-baixa", async () => {
      const hoje = buildHoje();
      const seed = createMatrizSeed({
        Pedido: [
          {
            id: "ped-prebaixa",
            data: hoje,
            unidade: "Matriz AJL",
            maquina: "TP - 40",
            status: "em_producao",
            bobina_superior_id: "bob-mz-01",
            kg_total: 400,
            metros_totais: 98,
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const saude = await openFront(/Sa[úu]de/i);

      expect(saude.getByText(/TE-4301/i)).toBeInTheDocument();
      expect(saude.getByText(ptBrNumberRegex(3200, 0))).toBeInTheDocument();
      expect(saude.getByText(ptBrNumberRegex(2800, 0))).toBeInTheDocument();
    });

    it("T1-F4: cruza produtividade entregue com total de horas extras registradas", async () => {
      const hoje = buildHoje();
      const seed = createMatrizSeed({
        HoraExtra: [
          {
            id: "he-t",
            unidade: "Matriz AJL",
            setor: "telhas",
            data: hoje,
            tem_hora_extra: true,
            duracao_extra_seg: 7200,
          },
          {
            id: "he-cd",
            unidade: "Matriz AJL",
            setor: "corte_dobra",
            data: hoje,
            tem_hora_extra: true,
            duracao_extra_seg: 5400,
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const saude = await openFront(/Sa[úu]de/i);

      expect(saude.getByText(/3[,.]5\s*h/i)).toBeInTheDocument();
      expect(saude.getByText(/Produtividade.*Hora|Horas Extras/i)).toBeInTheDocument();
    });

    it("T1-F5: calcula dias de autonomia de insumos críticos (Bobina 0,43mm, Cola PU e EPS)", async () => {
      const hoje = buildHoje();
      const seed = createMatrizSeed({
        Cola: [
          {
            id: "cola-aut",
            unidade: "Matriz AJL",
            tipo: "Cola Poliuretano",
            kg_total: 437.5,
            consumo_diario_kg: 87.5,
          },
        ],
        UsosCola: [
          {
            id: "u-cola-aut",
            unidade: "Matriz AJL",
            kg_usados: 87.5,
            data_uso: hoje,
          },
        ],
        Isopor: [
          {
            id: "eps-aut",
            unidade: "Matriz AJL",
            tipo: "EPS - TP 40",
            espessura_mm: 30,
            quantidade: 250,
            metragem_total: 500,
          },
        ],
        UsoIsopor: [
          {
            id: "u-eps-aut",
            unidade: "Matriz AJL",
            quantidade: 50,
            data_uso: hoje,
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const saude = await openFront(/Sa[úu]de/i);

      expect(saude.getByText(/4[,.]0\s*dias/i)).toBeInTheDocument();
      expect(saude.getAllByText(/5[,.]0\s*dias/i).length).toBeGreaterThanOrEqual(1);
    });

    it("T1-F6: classifica insumos críticos (<=3 dias) vs saudáveis (>7 dias)", async () => {
      const seed = createMatrizSeed({
        Bobina: [
          {
            id: "bob-crit-050",
            codigo: "TE-050",
            unidade: "Matriz AJL",
            setor: "telhas",
            chapa: "0,50",
            espessura_mm: 0.5,
            peso_inicial: 4000,
            peso_kg: 1500,
            consumo_diario_kg: 750,
            status: "Aberta",
          },
          {
            id: "bob-ok-065",
            codigo: "TE-065",
            unidade: "Matriz AJL",
            setor: "telhas",
            chapa: "0,65",
            espessura_mm: 0.65,
            peso_inicial: 9000,
            peso_kg: 8000,
            consumo_diario_kg: 500,
            status: "Aberta",
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const saude = await openFront(/Sa[úu]de/i);

      expect(saude.getByText(/2[,.]0\s*dias/i)).toBeInTheDocument();
      expect(saude.getByText(/16[,.]0\s*dias/i)).toBeInTheDocument();
      expect(saude.getAllByText(/Cr[íi]tico/i).length).toBeGreaterThan(0);
      expect(saude.getAllByText(/Saud[áa]vel/i).length).toBeGreaterThan(0);
    });
  });

  describe("Area G — Persistência Base44, Rota /gerencia-producao, Preservação V1 & Odoo sem CLP (F2, F3, F14, F15)", () => {
    it("T1-G1: rota /gerencia-producao carrega para usuário gerencial com todas as 5 frentes e links internos", async () => {
      await renderGerenciaApp({ route: "/gerencia-producao", seed: createMatrizSeed() });

      expect(await screen.findByText(/Central Gerencial|Ger[êe]ncia de Produ[çc][ãa]o/i)).toBeInTheDocument();
      expect(screen.getAllByText(/Topo Executivo|Vis[ãa]o Unificada/i).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/Telhas/i).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/Corte\s*(&|e)\s*Dobra/i).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/Ca[çc]ambas/i).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/Sa[úu]de/i).length).toBeGreaterThan(0);
    });

    it("T1-G2: persiste edição de parâmetro de custo entre desmontagem e remontagem completa do App", async () => {
      const render1 = await renderGerenciaApp({ seed: createMatrizSeed() });
      const telhas1 = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);

      fillNumericInput(telhas1.container, /Pre[çc]o.*Cola|Cola.*R\$\/kg/i, 35.5);
      clickAction(telhas1.container, /Salvar.*Par[âa]metros|Salvar Configura[çc][õo]es/i);

      await waitFor(() => {
        expect(telhas1.getByText(/salvo|atualizado|sucesso/i)).toBeInTheDocument();
      });

      await remountGerenciaApp(render1, "/gerencia-producao");
      const telhas2 = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);
      const colaInputAfter = telhas2.getByLabelText(/Pre[çc]o.*Cola|Cola.*R\$\/kg/i);
      expect(Number(colaInputAfter.value)).toBeCloseTo(35.5, 2);
    });

    it("T1-G3: opera com fallback resiliente quando entidade V2 retorna 404 sem quebrar persistência", async () => {
      const render1 = await renderGerenciaApp({
        seed: createMatrizSeed(),
        unavailableEntities: ["CacambaSucata", "MovimentacaoSucata"],
      });

      const cacambas1 = await openFront(/Ca[çc]ambas/i);
      clickAction(cacambas1.container, /Nova Ca[çc]amba|Cadastrar Ca[çc]amba/i);
      fillInput(document.body, /C[óo]digo/i, "CAC-FB-01");
      fillInput(document.body, /Nome/i, "Caçamba Fallback");
      fillNumericInput(document.body, /Capacidade/i, 3000);
      clickAction(document.body, /Salvar.*Ca[çc]amba|Cadastrar|Confirmar/i);

      expect(await screen.findByText(/CAC-FB-01/i)).toBeInTheDocument();

      await remountGerenciaApp(render1, "/gerencia-producao");
      const cacambas2 = await openFront(/Ca[çc]ambas/i);
      expect(await cacambas2.findByText(/CAC-FB-01/i)).toBeInTheDocument();
    });

    it("T1-G4: consolida produção a partir de PedidoOdoo quando não há OPs locais sem depender de CLP", async () => {
      const hoje = buildHoje();
      const seed = createEmptySeed({
        PedidoOdoo: [
          {
            id: "odoo-only-1",
            numero_pedido: "SO-8801",
            unidade: "Matriz AJL",
            status_pcp: "concluido",
            data_entrega: hoje,
            data_recebimento: `${hoje}T09:00:00Z`,
            itens_json: JSON.stringify([
              {
                categoria: "Telhas",
                produto: "Telha TP40",
                quantidade: 450,
                unidade: "MT",
                status: "concluido",
              },
            ]),
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const topo = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);

      expect(topo.getByText(/450\s*m/i)).toBeInTheDocument();
      expect(screen.queryByText(/Conectando CLP|Erro de CLP/i)).not.toBeInTheDocument();
    });

    it("T1-G5: dispara notificarStatusOdoo pela UI sem nenhuma conexão CLP", async () => {
      const { runtime } = await renderGerenciaApp({ seed: createMatrizSeed() });

      clickAction(document.body, /Sincronizar.*Odoo|Notificar.*Odoo/i);

      await waitFor(() => {
        expect(runtime.odooNotifications.length).toBeGreaterThan(0);
      });
    });

    it("T1-G6: preserva integralmente as rotas V1 (/, /corte-dobra, /pcp, /setor)", async () => {
      const r1 = await renderGerenciaApp({ route: "/", seed: createMatrizSeed() });
      expect(await screen.findByText(/Dashboard\s*[—-]\s*F[áa]brica de Telhas/i)).toBeInTheDocument();

      const r2 = await remountGerenciaApp(r1, "/corte-dobra");
      expect(await screen.findByText(/Dashboard\s*[—-]\s*Corte e Dobra/i)).toBeInTheDocument();

      const r3 = await remountGerenciaApp(r2, "/pcp");
      expect(await screen.findByText(/Central PCP|PCP/i)).toBeInTheDocument();

      await remountGerenciaApp(r3, "/setor");
      expect(await screen.findByText(/Barrac[ãa]o Telhas/i)).toBeInTheDocument();
    });
  });
});
