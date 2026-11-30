import { describe, expect, it, vi } from "vitest";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";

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
import { renderGerenciaApp } from "./helpers/mockBase44Runtime.js";
import {
  buildHoje,
  createEmptySeed,
  createMatrizSeed,
  createOperatorUser,
  createRestrictedFilialUser,
} from "./helpers/fixtures.js";
import {
  clickAction,
  expectCurrencyDisplayed,
  fillInput,
  fillNumericInput,
  openFront,
  ptBrNumberRegex,
} from "./helpers/uiDrivers.js";

registerE2ELifecycleHooks();

describe("Tier 2 — Boundaries, Edge Cases & Validation (/gerencia-producao)", () => {
  describe("Area A — Método SCRAP Boundaries", () => {
    it("T2-A1 [EC-1 variant]: todos os pilares SCRAP com zero movimentações exibem 0/Sem dados sem NaN", async () => {
      await renderGerenciaApp({ seed: createEmptySeed() });

      expect(await screen.findByText(/SCRAP/i)).toBeInTheDocument();
      expect(screen.queryByText(/\bNaN\b/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Infinity/)).not.toBeInTheDocument();
      expect(screen.getAllByText(/(?:^|[^\d,])0(?:[,.]0+)?\s*%|Sem apontamento|Sem dados/i).length).toBeGreaterThan(0);
    });

    it("T2-A2: operador sem gerencia=true e sem role admin não acessa edição gerencial em /gerencia-producao", async () => {
      const operator = createOperatorUser({ gerencia: false, role: "operador" });
      await renderGerenciaApp({ route: "/gerencia-producao", seed: createMatrizSeed(), user: operator });

      await waitFor(() => {
        const restricted = screen.queryByText(/Acesso restrito|Sem permiss[ãa]o|N[ãa]o autorizado/i);
        const redirected = !window.location.pathname.includes("/gerencia-producao");
        expect(Boolean(restricted) || redirected).toBe(true);
      });
    });

    it("T2-A3: usuário restrito a Ivaiporã não consegue trocar filial para Matriz AJL", async () => {
      const restrictedUser = createRestrictedFilialUser("Ivaiporã");
      await renderGerenciaApp({ seed: createMatrizSeed(), user: restrictedUser });

      expect(await screen.findByText(/Ivaipor[ãa]/i)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Matriz AJL/i })).not.toBeInTheDocument();
    });

    it("T2-A4: motivo vazio ou apenas espaços no apontamento de refugo bloqueia submissão com feedback", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });
      const telhas = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);

      fillNumericInput(telhas.container, /Peso.*Refugo|Ponta.*kg/i, 25);
      fillInput(telhas.container, /Motivo/i, "   ");
      clickAction(telhas.container, /Registrar.*Refugo|Lan[çc]ar.*Ponta|Salvar.*Refugo/i);

      expect(await screen.findByText(/motivo|obrigat[óo]rio|preencha/i)).toBeInTheDocument();
    });

    it("T2-A5: alternância rápida entre as 5 frentes mantém UI responsiva e sem pointer-events travado", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });

      await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);
      await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);
      await openFront(/Corte\s*(&|e)\s*Dobra/i);
      await openFront(/Ca[çc]ambas/i);
      await openFront(/Sa[úu]de/i);
      await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);

      expect(document.body.style.pointerEvents).not.toBe("none");
    });

    it("T2-A6: caracteres especiais, acentuação e strings longas em apontamentos renderizam com segurança", async () => {
      const hoje = buildHoje();
      const longMsg = "Ponta oxidada <script>alert(1)</script> — Lote #42/A & 100% aço galvanizado ".repeat(3);
      const seed = createMatrizSeed({
        RefugoTelha: [
          {
            id: "ref-xss",
            unidade: "Matriz AJL",
            data: hoje,
            bobina_codigo: "TE-4301",
            maquina: "TP - 40",
            tipo_refugo: "ponta_bobina",
            peso_refugo_kg: 15,
            espessura_mm: 0.43,
            largura_mm: 1200,
            prejuizo_bruto_r: 111.51,
            motivo: longMsg,
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const telhas = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);

      expect(telhas.getByText(/Ponta oxidada/i)).toBeInTheDocument();
      expect(document.querySelector("script")).toBeNull();
    });
  });

  describe("Area B — Topo Executivo Boundaries", () => {
    it("T2-B1 [EC-1]: OEE com tempos 0 exibe 0%/Sem apontamento de tempo e NUNCA 85% nem NaN", async () => {
      const hoje = buildHoje();
      const seed = createEmptySeed({
        Pedido: [
          {
            id: "ped-no-timer",
            data: hoje,
            data_finalizacao: hoje,
            unidade: "Matriz AJL",
            maquina: "TP - 40",
            status: "finalizado",
            metros_totais: 200,
            tempo_producao_seg: 0,
            tempo_producao_segundos: 0,
            tempo_pausa_seg: 0,
            tempo_pausa_segundos: 0,
            tempo_setup_seg: 0,
            tempo_setup_segundos: 0,
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const topo = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);

      expect(topo.getByText(/Sem apontamento/i)).toBeInTheDocument();
      expect(topo.queryByText(/^85([,.]0)?%$/)).not.toBeInTheDocument();
      expect(topo.queryByText(/\bNaN\b/)).not.toBeInTheDocument();
    });

    it("T2-B2 [EC-2]: filial Ivaiporã exclui COLONIAL nas telhas e exibe apenas LASER e DOBRADEIRA 4M no C&D", async () => {
      const restrictedUser = createRestrictedFilialUser("Ivaiporã");
      await renderGerenciaApp({ seed: createEmptySeed(), user: restrictedUser });

      const topo = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);

      expect(topo.queryByText(/\bCOLONIAL\b/i)).not.toBeInTheDocument();
      expect(topo.getByText(/\bLASER\b/i)).toBeInTheDocument();
      expect(topo.getByText(/DOBRADEIRA 4M/i)).toBeInTheDocument();
      expect(topo.queryByText(/CORTE 6M/i)).not.toBeInTheDocument();
    });

    it("T2-B3 [EC-3]: Pedido com metragem_mm=69000 (zero extra) é sanitizado fisicamente antes da soma", async () => {
      const hoje = buildHoje();
      const seed = createEmptySeed({
        Pedido: [
          {
            id: "ped-anormal",
            data: hoje,
            data_finalizacao: hoje,
            unidade: "Matriz AJL",
            produto: "TELHA",
            maquina: "TP - 40",
            status: "finalizado",
            metros: 10,
            metragem_mm: 69000,
            quantidade_telhas: 10,
            kg_total: 279.5,
            tempo_producao_seg: 1800,
            tempo_producao_segundos: 1800,
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const topo = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);

      // 69000mm -> sanitized to 6900mm = 6.9m * 10 = 69m (not 690m)
      expect(topo.getByText(/69([,.]0)?\s*m\b/i)).toBeInTheDocument();
      expect(topo.queryByText(/690\s*m\b/i)).not.toBeInTheDocument();
    });

    it("T2-B4: meta diária zerada ou negativa não produz Infinity nem divisão por zero", async () => {
      const seed = createMatrizSeed({
        ParametroGerenciaTelha: [
          {
            id: "param-zero",
            unidade: "Matriz AJL",
            meta_diaria_telhas_m: 0,
            meta_diaria_cd_ton: 0,
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const topo = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);

      expect(topo.queryByText(/Infinity/i)).not.toBeInTheDocument();
      expect(topo.queryByText(/\bNaN\b/)).not.toBeInTheDocument();
      expect(topo.getAllByText(/(?:^|[^\d,])0(?:[,.]0+)?\s*%|Meta n[ãa]o configurada/i).length).toBeGreaterThan(0);
    });

    it("T2-B5: produção acima da meta (4500m / 3000m) exibe 150% no badge sem overflow na barra (cap 100%)", async () => {
      const hoje = buildHoje();
      const seed = createMatrizSeed({
        Pedido: [
          {
            id: "ped-over",
            data: hoje,
            data_finalizacao: hoje,
            unidade: "Matriz AJL",
            maquina: "TP - 40",
            status: "finalizado",
            metros_totais: 4500,
            kg_total: 18227,
            tempo_producao_seg: 7200,
            tempo_producao_segundos: 7200,
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const topo = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);

      expect(topo.getByText(/150%/)).toBeInTheDocument();
      const progressBars = topo.container.querySelectorAll("[role='progressbar'], [style*='width']");
      progressBars.forEach((bar) => {
        const width = bar.style?.width;
        if (width && width.endsWith("%")) {
          expect(parseFloat(width)).toBeLessThanOrEqual(100);
        }
      });
    });

    it("T2-B6: zero aço processado no período exibe Índice Global de Sucata 0,0% sem NaN", async () => {
      await renderGerenciaApp({ seed: createEmptySeed() });
      const topo = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);

      expect(topo.getAllByText(/(?:^|[^\d,])0(?:[,.]0+)?\s*%/).length).toBeGreaterThan(0);
      expect(topo.queryByText(/\bNaN\b/)).not.toBeInTheDocument();
    });
  });

  describe("Area C — Barracão de Telhas Boundaries", () => {
    it("T2-C1 [EC-4]: preço de venda zerado exibe margem '—' sem NaN ou -Infinity", async () => {
      const seed = createMatrizSeed({
        ParametroGerenciaTelha: [
          {
            id: "param-v0",
            unidade: "Matriz AJL",
            aco_gl_kg: 7.2,
            ipi_aco_pct: 3.25,
            cola_preco_kg: 28,
            cola_consumo_kg_m: 0.15,
            eps_30mm_m: 13.5,
            operacional_metro: 0.85,
            venda_tp40_m: 0,
            venda_tp25_m: 44,
            venda_sanduiche_m: 98,
            venda_forro_m: 78,
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const telhas = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);

      expect(telhas.queryByText(/Infinity/i)).not.toBeInTheDocument();
      expect(telhas.queryByText(/\bNaN\b/)).not.toBeInTheDocument();
      expect(telhas.getAllByText(/(?:^|\s)—(?:\s|$)/).length).toBeGreaterThan(0);
    });

    it("T2-C2 [EC-4]: parâmetro negativo ou rendimento cola=0 é rejeitado pela validação", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });
      const telhas = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);

      fillNumericInput(telhas.container, /Pre[çc]o.*Cola|Cola.*R\$\/kg/i, -5);
      fillNumericInput(telhas.container, /Rendimento.*Cola|Consumo.*Cola/i, 0);
      clickAction(telhas.container, /Salvar.*Par[âa]metros|Salvar/i);

      expect(await screen.findByText(/inv[áa]lid|maior que zero|negativ/i)).toBeInTheDocument();
    });

    it("T2-C3 [EC-5]: alteração de EPS 50mm e Cola não altera custo unitário de TP40 nem TP25", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });
      const telhas = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);

      fillNumericInput(telhas.container, /EPS\s*50\s*mm/i, 50);
      fillNumericInput(telhas.container, /Pre[çc]o.*Cola|Cola.*R\$\/kg/i, 100);

      await waitFor(() => {
        expect(telhas.getAllByText(ptBrNumberRegex(30.96, 2)).length).toBeGreaterThanOrEqual(2);
      });
    });

    it("T2-C4 [EC-6]: 500m termoacústicos finalizados sem UsosCola exibe Real=0 kg, Teórico>0 e alerta -100%", async () => {
      const hoje = buildHoje();
      const seed = createMatrizSeed({
        Pedido: [
          {
            id: "ped-no-cola",
            data: hoje,
            data_finalizacao: hoje,
            unidade: "Matriz AJL",
            produto: "TELHA + EPS + TELHA",
            maquina: "TP - 40",
            status: "finalizado",
            metros_totais: 500,
            kg_total: 4050,
            tempo_producao_seg: 3600,
            tempo_producao_segundos: 3600,
          },
        ],
        UsosCola: [],
      });

      await renderGerenciaApp({ seed });
      const telhas = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);

      expect(telhas.getByText(/-100([,.]0)?%/)).toBeInTheDocument();
      expect(telhas.getByText(/Sem baixa de cola|Desvio|Alerta/i)).toBeInTheDocument();
    });

    it("T2-C5: refugo de ponta com peso <= 0 impede gravação e exibe erro de validação", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });
      const telhas = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);

      fillNumericInput(telhas.container, /Peso.*Refugo|Ponta.*kg/i, 0);
      clickAction(telhas.container, /Registrar.*Refugo|Lan[çc]ar.*Ponta|Salvar.*Refugo/i);

      expect(await screen.findByText(/maior que zero|peso.*inv[áa]lido|positivo/i)).toBeInTheDocument();
    });

    it("T2-C6: refugo de ponta maior que peso inicial da bobina (6000kg > 5000kg) gera alerta de inconsistência física", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });
      const telhas = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);

      fillNumericInput(telhas.container, /Peso.*Refugo|Ponta.*kg/i, 6000);
      clickAction(telhas.container, /Registrar.*Refugo|Lan[çc]ar.*Ponta|Salvar.*Refugo/i);

      expect(await screen.findByText(/excede|superior ao peso|inconsist[êe]ncia/i)).toBeInTheDocument();
    });
  });

  describe("Area D — Barracão de Corte & Dobra Boundaries", () => {
    it("T2-D1 [EC-7]: aproveitamento com chapa 0mm ou peça maior que a chapa retorna 0% sem NaN/Infinity", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });
      const cd = await openFront(/Corte\s*(&|e)\s*Dobra/i);

      fillNumericInput(cd.container, /Comprimento.*Chapa/i, 1000);
      fillNumericInput(cd.container, /Largura.*Chapa/i, 1200);
      fillNumericInput(cd.container, /Largura.*Pe[çc]a/i, 1500);

      await waitFor(() => {
        expect(cd.getAllByText(/(?:^|[^\d,])0(?:[,.]0+)?\s*%/).length).toBeGreaterThan(0);
        expect(cd.queryByText(/Infinity/i)).not.toBeInTheDocument();
        expect(cd.queryByText(/\bNaN\b/)).not.toBeInTheDocument();
      });
    });

    it("T2-D2 [EC-8]: sobra 800x500mm disponível não entra em Sucata Real enquanto 150x100mm descartada entra", async () => {
      const hoje = buildHoje();
      const seed = createMatrizSeed({
        RetalhoCD: [
          {
            id: "r-ok",
            unidade: "Matriz AJL",
            comprimento_mm: 800,
            largura_mm: 500,
            peso_estimado_kg: 100,
            status: "disponivel",
            data_entrada: hoje,
          },
          {
            id: "r-bad",
            unidade: "Matriz AJL",
            comprimento_mm: 150,
            largura_mm: 100,
            peso_estimado_kg: 20,
            status: "descartado",
            data_entrada: hoje,
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const cd = await openFront(/Corte\s*(&|e)\s*Dobra/i);

      expect(cd.getByText(/100([,.]0)?\s*kg/i)).toBeInTheDocument();
      expect(cd.getByText(/20([,.]0)?\s*kg/i)).toBeInTheDocument();
    });

    it("T2-D3 [EC-9]: normaliza motivos com espaços/capitalização e agrupa motivos vazios em Não especificado", async () => {
      const hoje = buildHoje();
      const seed = createMatrizSeed({
        OrdemMaquinaCD: [
          {
            id: "rm-1",
            unidade: "Matriz AJL",
            data: hoje,
            data_finalizacao: hoje,
            maquina: "CORTE 3M",
            peso_kg: 50,
            status: "finalizado",
            tempo_producao_seg: 0,
            is_retrabalho: true,
            retrabalho_motivo: "  erro de medida ",
            retrabalho_quantidade: 2,
          },
          {
            id: "rm-2",
            unidade: "Matriz AJL",
            data: hoje,
            data_finalizacao: hoje,
            maquina: "DOBRA 3M",
            peso_kg: 50,
            status: "finalizado",
            tempo_producao_seg: 0,
            is_retrabalho: true,
            retrabalho_motivo: "ERRO DE MEDIDA",
            retrabalho_quantidade: 3,
          },
          {
            id: "rm-empty",
            unidade: "Matriz AJL",
            data: hoje,
            data_finalizacao: hoje,
            maquina: "DOBRA 3M",
            peso_kg: 25,
            status: "finalizado",
            tempo_producao_seg: 0,
            is_retrabalho: true,
            retrabalho_motivo: "",
            retrabalho_quantidade: 1,
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const cd = await openFront(/Corte\s*(&|e)\s*Dobra/i);

      expect(cd.getAllByText(/Erro de Medida/i)).toHaveLength(1);
      expect(cd.getByText(/N[ãa]o especificado/i)).toBeInTheDocument();
      expect(cd.getByText(/100([,.]0)?\s*kg/i)).toBeInTheDocument();
    });

    it("T2-D4: peso ou dimensão negativa na segregação de sobra é bloqueado pela validação", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });
      const cd = await openFront(/Corte\s*(&|e)\s*Dobra/i);

      fillNumericInput(cd.container, /Peso.*Sobra/i, -15);
      clickAction(cd.container, /Segregar.*Sobra|Registrar.*Sobra|Descartar/i);

      expect(await screen.findByText(/inv[áa]lid|negativ|maior que zero/i)).toBeInTheDocument();
    });

    it("T2-D5: retrabalho sem custo na bobina usa fallback CUSTOS_ACO_PADRAO + IPI 3,25% sem zerar prejuízo", async () => {
      const hoje = buildHoje();
      const seed = createMatrizSeed({
        Bobina: [{ id: "bob-sem-custo", codigo: "SC-01", unidade: "Matriz AJL", status: "Aberta" }],
        OrdemMaquinaCD: [
          {
            id: "r-fallback",
            unidade: "Matriz AJL",
            data: hoje,
            data_finalizacao: hoje,
            maquina: "CORTE 3M",
            bobina_id: "bob-sem-custo",
            peso_kg: 100,
            status: "finalizado",
            tempo_producao_seg: 0,
            is_retrabalho: true,
            retrabalho_motivo: "Erro de programação",
            retrabalho_quantidade: 5,
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const cd = await openFront(/Corte\s*(&|e)\s*Dobra/i);

      // Material fallback: 100 * 7.20 * 1.0325 = 743.40; operacional fallback (spec §4.4 #2): 100 * 0.85 = 85.00 => 828.40
      expectCurrencyDisplayed(cd.container, 828.4);
      const motivoEl = cd.getByText(/Erro de Programa[çc][ãa]o/i);
      const rowEl = motivoEl.closest("tr");
      if (rowEl) {
        expect(within(rowEl).queryByText(/R\$\s*0[,.]00/)).not.toBeInTheDocument();
      }
    });

    it("T2-D6: sem retrabalhos no período exibe estado vazio explícito e R$ 0,00", async () => {
      const seed = createMatrizSeed({
        OrdemMaquinaCD: [],
        OrdemDesbobinadeira: [],
      });

      await renderGerenciaApp({ seed });
      const cd = await openFront(/Corte\s*(&|e)\s*Dobra/i);

      expect(cd.getByText(/Nenhum retrabalho/i)).toBeInTheDocument();
      expectCurrencyDisplayed(cd.container, 0);
    });
  });

  describe("Area E — Caçambas & Sucata Boundaries", () => {
    it("T2-E1 [EC-10]: caçamba 5400/5000kg exibe 108%, badge Lotada/Excedida e barra visual capped em 100%", async () => {
      const seed = createMatrizSeed({
        CacambaSucata: [
          {
            id: "cac-over",
            codigo: "CAC-OVER",
            nome: "Caçamba Excedida",
            fabrica: "telhas",
            unidade: "Matriz AJL",
            capacidade_max_kg: 5000,
            peso_estimado_kg: 5400,
            status: "em_operacao",
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const cacambas = await openFront(/Ca[çc]ambas/i);

      expect(cacambas.getByText(/108%/)).toBeInTheDocument();
      expect(cacambas.getByText(/Lotada|Excedida/i)).toBeInTheDocument();
    });

    it("T2-E2 [EC-10]: caçamba com capacidade_max_kg=0 exibe 0% sem Infinity e bloqueia cadastro <=0", async () => {
      const seed = createMatrizSeed({
        CacambaSucata: [
          {
            id: "cac-cap0",
            codigo: "CAC-0",
            nome: "Caçamba Cap 0",
            fabrica: "telhas",
            unidade: "Matriz AJL",
            capacidade_max_kg: 0,
            peso_estimado_kg: 500,
            status: "em_operacao",
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const cacambas = await openFront(/Ca[çc]ambas/i);

      expect(cacambas.queryByText(/Infinity/i)).not.toBeInTheDocument();
      expect(cacambas.getAllByText(/(?:^|[^\d,])0(?:[,.]0+)?\s*%/).length).toBeGreaterThan(0);

      clickAction(cacambas.container, /Nova Ca[çc]amba|Cadastrar Ca[çc]amba/i);
      fillInput(document.body, /C[óo]digo/i, "CAC-INV");
      fillNumericInput(document.body, /Capacidade/i, 0);
      clickAction(document.body, /Salvar.*Ca[çc]amba|Cadastrar|Confirmar/i);
      expect(await screen.findByText(/capacidade.*maior que zero|inv[áa]lid/i)).toBeInTheDocument();
    });

    it("T2-E3 [EC-11]: conciliação de balança com tara >= peso bruto é bloqueada com erro explícito", async () => {
      const seed = createMatrizSeed({
        CacambaSucata: [
          {
            id: "cac-tara",
            codigo: "CAC-TARA",
            nome: "Caçamba Tara",
            fabrica: "telhas",
            unidade: "Matriz AJL",
            capacidade_max_kg: 5000,
            peso_estimado_kg: 2000,
            status: "troca_solicitada",
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const cacambas = await openFront(/Ca[çc]ambas/i);

      clickAction(cacambas.container, /Conciliar|Ticket.*Balan[çc]a|Registrar Pesagem/i);
      fillNumericInput(document.body, /Peso Bruto/i, 3000);
      fillNumericInput(document.body, /Tara/i, 3200);
      clickAction(document.body, /Confirmar.*Ticket|Salvar.*Pesagem|Conciliar/i);

      expect(await screen.findByText(/Tara.*maior|bruto.*tara/i)).toBeInTheDocument();
    });

    it("T2-E4 [EC-11]: ticket com peso_estimado=0 e peso_real=4200 exibe Sem estimativa prévia e calcula receita", async () => {
      const seed = createMatrizSeed({
        CacambaSucata: [
          {
            id: "cac-sem-est",
            codigo: "CAC-SEM-EST",
            nome: "Caçamba Sem Estimativa",
            fabrica: "corte_dobra",
            unidade: "Matriz AJL",
            capacidade_max_kg: 5000,
            peso_estimado_kg: 0,
            preco_venda_kg: 0.5,
            status: "troca_solicitada",
          },
        ],
        MovimentacaoSucata: [],
      });

      await renderGerenciaApp({ seed });
      const cacambas = await openFront(/Ca[çc]ambas/i);

      clickAction(cacambas.container, /Conciliar|Ticket.*Balan[çc]a|Registrar Pesagem/i);
      fillNumericInput(document.body, /Peso Bruto/i, 9200);
      fillNumericInput(document.body, /Tara/i, 5000);
      clickAction(document.body, /Confirmar.*Ticket|Salvar.*Pesagem|Conciliar/i);

      await waitFor(() => {
        expect(cacambas.getByText(/Sem estimativa/i)).toBeInTheDocument();
        expectCurrencyDisplayed(cacambas.container, 2100);
      });
    });

    it("T2-E5: impede nova solicitação de troca quando caçamba já está em troca_solicitada", async () => {
      const seed = createMatrizSeed({
        CacambaSucata: [
          {
            id: "cac-sol",
            codigo: "CAC-SOL",
            nome: "Caçamba Já Solicitada",
            fabrica: "telhas",
            unidade: "Matriz AJL",
            capacidade_max_kg: 5000,
            peso_estimado_kg: 4500,
            status: "troca_solicitada",
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const cacambas = await openFront(/Ca[çc]ambas/i);

      expect(cacambas.getByText(/Troca Solicitada|Aguardando Pesagem/i)).toBeInTheDocument();
      const solicitarBtns = cacambas.queryAllByRole("button", { name: /Solicitar Troca/i });
      for (const btn of solicitarBtns) {
        expect(btn).toBeDisabled();
      }
    });

    it("T2-E6: preço de venda negativo no ticket é rejeitado e preço 0 gera receita R$ 0,00 sem NaN", async () => {
      const seed = createMatrizSeed({
        CacambaSucata: [
          {
            id: "cac-p0",
            codigo: "CAC-P0",
            nome: "Caçamba Preço",
            fabrica: "telhas",
            unidade: "Matriz AJL",
            capacidade_max_kg: 5000,
            peso_estimado_kg: 1000,
            preco_venda_kg: 0,
            status: "troca_solicitada",
          },
        ],
        MovimentacaoSucata: [],
      });

      await renderGerenciaApp({ seed });
      const cacambas = await openFront(/Ca[çc]ambas/i);

      clickAction(cacambas.container, /Conciliar|Ticket.*Balan[çc]a|Registrar Pesagem/i);
      fillNumericInput(document.body, /Peso Bruto/i, 6000);
      fillNumericInput(document.body, /Tara/i, 5000);
      fillNumericInput(document.body, /Pre[çc]o.*Venda/i, -1);
      clickAction(document.body, /Confirmar.*Ticket|Salvar.*Pesagem|Conciliar/i);

      expect(await screen.findByText(/pre[çc]o.*negativ|inv[áa]lid/i)).toBeInTheDocument();
    });
  });

  describe("Area F — Saúde da Fábrica Boundaries", () => {
    it("T2-F1 [EC-12]: insumo com estoque 5000kg e consumo zero exibe Sem consumo recente sem Infinity", async () => {
      const seed = createEmptySeed({
        Bobina: [
          {
            id: "bob-sem-cons",
            codigo: "TE-Z0",
            unidade: "Matriz AJL",
            setor: "telhas",
            chapa: "0,43",
            espessura_mm: 0.43,
            peso_inicial: 5000,
            peso_kg: 5000,
            consumo_diario_kg: 0,
            status: "Aberta",
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const saude = await openFront(/Sa[úu]de/i);

      expect(saude.getByText(/Sem consumo recente/i)).toBeInTheDocument();
      expect(saude.queryByText(/Infinity/i)).not.toBeInTheDocument();
      expect(saude.queryByText(/\bNaN\b/)).not.toBeInTheDocument();
    });

    it("T2-F2 [EC-13]: navalha com 56/50 ton exibe status Vencida, 112% e alerta crítico", async () => {
      const hoje = buildHoje();
      const seed = createMatrizSeed({
        ManutencaoFerramenta: [
          {
            id: "nav-112",
            unidade: "Matriz AJL",
            fabrica: "corte_dobra",
            maquina: "CORTE 3M",
            ferramenta: "Navalha 3M Crítica",
            tipo: "afiacao_navalha",
            criterio_controle: "hibrido",
            unidade_uso: "toneladas",
            intervalo_dias: 30,
            intervalo_uso: 50,
            uso_ultima_execucao: 0,
            uso_atual: 56,
            data_ultima_execucao: hoje,
            status: "vencida",
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const saude = await openFront(/Sa[úu]de/i);

      expect(saude.getByText(/Vencida/i)).toBeInTheDocument();
      expect(saude.getByText(/112%/)).toBeInTheDocument();
    });

    it("T2-F3: cadastro de preventiva/afiação com intervalos <= 0 é bloqueado pela validação", async () => {
      await renderGerenciaApp({ seed: createMatrizSeed() });
      const saude = await openFront(/Sa[úu]de/i);

      clickAction(saude.container, /Nova Preventiva|Adicionar.*Manuten[çc][ãa]o|Cadastrar/i);
      fillInput(document.body, /Nome|Equipamento|Ferramenta/i, "Navalha Inválida");
      fillNumericInput(document.body, /Intervalo.*Dias/i, 0);
      clickAction(document.body, /Salvar|Confirmar/i);

      expect(await screen.findByText(/intervalo.*maior que zero|inv[áa]lid/i)).toBeInTheDocument();
    });

    it("T2-F4: bobina aberta com pré-baixa maior que peso atual limita disponível real a 0 kg (nunca negativo)", async () => {
      const hoje = buildHoje();
      const seed = createMatrizSeed({
        Bobina: [
          {
            id: "bob-pb-over",
            codigo: "TE-PB-OVER",
            unidade: "Matriz AJL",
            setor: "telhas",
            chapa: "0,43",
            peso_inicial: 2000,
            peso_kg: 300,
            status: "Aberta",
          },
        ],
        Pedido: [
          {
            id: "ped-pb-500",
            data: hoje,
            unidade: "Matriz AJL",
            maquina: "TP - 40",
            status: "em_producao",
            bobina_superior_id: "bob-pb-over",
            kg_total: 500,
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const saude = await openFront(/Sa[úu]de/i);

      expect(saude.getByText(/TE-PB-OVER/i)).toBeInTheDocument();
      expect(saude.getAllByText(/(?:^|[^\d])0(?:[,.]0+)?\s*kg/i).length).toBeGreaterThan(0);
      expect(saude.queryByText(/-\s*200\s*kg/i)).not.toBeInTheDocument();
    });

    it("T2-F5: bobina Fechada ou arquivada=true não aparece na lista de bobinas abertas", async () => {
      const seed = createMatrizSeed({
        Bobina: [
          {
            id: "bob-closed",
            codigo: "TE-FECHADA",
            unidade: "Matriz AJL",
            setor: "telhas",
            chapa: "0,43",
            peso_inicial: 5000,
            peso_kg: 4800,
            status: "Fechada",
            arquivada: false,
          },
          {
            id: "bob-arch",
            codigo: "TE-ARQUIVADA",
            unidade: "Matriz AJL",
            setor: "telhas",
            chapa: "0,43",
            peso_inicial: 5000,
            peso_kg: 2000,
            status: "Aberta",
            arquivada: true,
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const saude = await openFront(/Sa[úu]de/i);

      expect(saude.queryByText(/TE-FECHADA/i)).not.toBeInTheDocument();
      expect(saude.queryByText(/TE-ARQUIVADA/i)).not.toBeInTheDocument();
    });

    it("T2-F6: HoraExtra com duracao_extra_seg=0 exibe 0h sem NaN no comparativo de produtividade", async () => {
      const hoje = buildHoje();
      const seed = createMatrizSeed({
        HoraExtra: [
          {
            id: "he-0",
            unidade: "Matriz AJL",
            setor: "telhas",
            data: hoje,
            tem_hora_extra: false,
            duracao_extra_seg: 0,
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const saude = await openFront(/Sa[úu]de/i);

      expect(saude.getByText(/(?:^|[^\d,])0(?:[,.]0+)?\s*h\b/i)).toBeInTheDocument();
      expect(saude.queryByText(/\bNaN\b/)).not.toBeInTheDocument();
    });
  });

  describe("Area G — Persistência, Sanitização & Rotas V1 Boundaries", () => {
    it("T2-G1 [EC-14]: runtime estrito Pydantic valida que gravações nunca enviam prioridade_nivel string inválida", async () => {
      const { runtime } = await renderGerenciaApp({
        seed: createMatrizSeed(),
        strictPydantic: true,
      });

      const telhas = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);
      fillNumericInput(telhas.container, /Peso.*Refugo|Ponta.*kg/i, 22);
      clickAction(telhas.container, /Registrar.*Refugo|Lan[çc]ar.*Ponta|Salvar.*Refugo/i);

      await waitFor(() => {
        const refugos = runtime.getCollection("RefugoTelha");
        expect(refugos.some((r) => Number(r.peso_refugo_kg) === 22)).toBe(true);
      });
    });

    it("T2-G2: campos numéricos vazios não são gravados como string vazia '' na camada de persistência", async () => {
      const { runtime } = await renderGerenciaApp({ seed: createMatrizSeed() });
      const telhas = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);

      const filmeInput = telhas.getByLabelText(/Filme/i);
      fireEvent.change(filmeInput, { target: { value: "" } });
      clickAction(telhas.container, /Salvar.*Par[âa]metros|Salvar/i);

      await waitFor(() => {
        const params = runtime.getCollection("ParametroGerenciaTelha");
        for (const p of params) {
          expect(typeof p.filme_preco_m).not.toBe("string");
        }
      });
    });

    it("T2-G3: erro transitório 429 ao salvar exibe feedback amigável sem acionar ErrorBoundary", async () => {
      const { runtime } = await renderGerenciaApp({ seed: createMatrizSeed() });
      runtime.setTransientErrorOnce("RefugoTelha", "create");

      const telhas = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);
      fillNumericInput(telhas.container, /Peso.*Refugo|Ponta.*kg/i, 18);
      clickAction(telhas.container, /Registrar.*Refugo|Lan[çc]ar.*Ponta|Salvar.*Refugo/i);

      await waitFor(() => {
        expect(screen.queryByText(/Algo deu errado|ErrorBoundary/i)).not.toBeInTheDocument();
        expect(screen.getAllByText(/erro|falha|tente novamente/i).length).toBeGreaterThan(0);
      });
    });

    it("T2-G4: rota desconhecida /rota-inexistente continua exibindo PageNotFound preservado", async () => {
      await renderGerenciaApp({ route: "/rota-inexistente", seed: createMatrizSeed() });

      expect(await screen.findByText(/Page Not Found|404/i)).toBeInTheDocument();
    });

    it("T2-G5: operador C&D restrito acessando /corte-dobra preserva redirecionamento V1 para sua máquina", async () => {
      const operator = createOperatorUser({ setor: "corte_dobra", maquina: "CORTE 3M" });
      await renderGerenciaApp({ route: "/corte-dobra", seed: createMatrizSeed(), user: operator });

      await waitFor(() => {
        expect(window.location.pathname).toContain("/corte-dobra/maquina/corte-3m");
      });
    });

    it("T2-G6: PedidoOdoo com itens_json malformado é tratado sem quebrar o Topo Executivo", async () => {
      const hoje = buildHoje();
      const seed = createEmptySeed({
        PedidoOdoo: [
          {
            id: "odoo-broken-json",
            numero_pedido: "SO-BAD-JSON",
            unidade: "Matriz AJL",
            status_pcp: "concluido",
            data_entrega: hoje,
            itens_json: "{invalid json",
          },
        ],
      });

      await renderGerenciaApp({ seed });
      const topo = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);

      expect(topo.container).toBeInTheDocument();
      expect(screen.queryByText(/SyntaxError|Unexpected token/i)).not.toBeInTheDocument();
    });
  });
});
