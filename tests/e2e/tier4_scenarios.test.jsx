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
import { buildHoje, createEmptySeed, createIvaiporaSeed, createMatrizSeed } from "./helpers/fixtures.js";
import {
  clickAction,
  expectCurrencyDisplayed,
  fillInput,
  fillNumericInput,
  openFront,
  ptBrNumberRegex,
  switchFilial,
  triggerPointerClick,
} from "./helpers/uiDrivers.js";

registerE2ELifecycleHooks();

describe("Tier 4 — Full AJL Production Day Scenarios (/gerencia-producao)", () => {
  it("T4-01: Dia Completo Telhas Termoacústicas + Ponta de Bobina + Real vs Teórico + Persistência", async () => {
    const seed = createMatrizSeed({ RefugoTelha: [] });
    const render1 = await renderGerenciaApp({ seed });

    // 1. Verificar Topo Executivo inicial (600m Telhas)
    const topo1 = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);
    expect(topo1.getByText(/600\s*m/i)).toBeInTheDocument();

    // 2. Ajustar preço da cola para R$ 30,00/kg e salvar no Barracão de Telhas
    const telhas1 = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);
    fillNumericInput(telhas1.container, /Pre[çc]o.*Cola|Cola.*R\$\/kg/i, 30);
    clickAction(telhas1.container, /Salvar.*Par[âa]metros|Salvar/i);

    await waitFor(() => {
      // Sanduíche: 2*30.112 + 13.50 + (0.15*30*2 = 9.00) + 0.85 = 83.57/m
      expect(telhas1.getByText(ptBrNumberRegex(83.57, 2))).toBeInTheDocument();
    });

    // 3. Registrar 60 kg de refugo de ponta de bobina
    fillNumericInput(telhas1.container, /Peso.*Refugo|Ponta.*kg/i, 60);
    clickAction(telhas1.container, /Registrar.*Refugo|Lan[çc]ar.*Ponta|Salvar.*Refugo/i);

    await waitFor(() => {
      // 60 * 7.20 * 1.0325 = R$ 446,04
      expectCurrencyDisplayed(telhas1.container, 446.04);
    });

    // 4. Remontar app e validar persistência de parâmetros e refugo
    await remountGerenciaApp(render1, "/gerencia-producao");
    const telhas2 = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);
    expect(Number(telhas2.getByLabelText(/Pre[çc]o.*Cola|Cola.*R\$\/kg/i).value)).toBeCloseTo(30, 2);
    expect(telhas2.getAllByText(/(?:^|[^\d])60(?:[,.]0+)?\s*kg/i).length).toBeGreaterThan(0);
  });

  it("T4-02: Ciclo SCRAP Completo no Corte & Dobra (Aproveitamento -> Segregação -> Caçamba -> Balança -> Receita)", async () => {
    const hoje = buildHoje();
    const seed = createMatrizSeed({
      OrdemMaquinaCD: [
        {
          id: "cd-prod-2400",
          unidade: "Matriz AJL",
          data: hoje,
          data_finalizacao: hoje,
          maquina: "CORTE 3M",
          peso_kg: 2400,
          status: "finalizado",
          tempo_producao_seg: 7200,
        },
        {
          id: "cd-ret-medida",
          unidade: "Matriz AJL",
          data: hoje,
          data_finalizacao: hoje,
          maquina: "DOBRA 3M",
          peso_kg: 120,
          status: "finalizado",
          tempo_producao_seg: 1800,
          is_retrabalho: true,
          retrabalho_motivo: "Erro de medida",
          retrabalho_quantidade: 12,
        },
        {
          id: "cd-ret-navalha",
          unidade: "Matriz AJL",
          data: hoje,
          data_finalizacao: hoje,
          maquina: "CORTE 6M",
          peso_kg: 200,
          status: "finalizado",
          tempo_producao_seg: 3600,
          is_retrabalho: true,
          retrabalho_motivo: "Navalha gasta",
          retrabalho_quantidade: 20,
        },
      ],
      CacambaSucata: [
        {
          id: "cac-cd-ciclo",
          codigo: "CAC-CD-CICLO",
          nome: "Caçamba C&D Ciclo",
          fabrica: "corte_dobra",
          unidade: "Matriz AJL",
          capacidade_max_kg: 5000,
          peso_estimado_kg: 3980,
          preco_venda_kg: 0.85,
          status: "em_operacao",
        },
      ],
      MovimentacaoSucata: [],
      ManutencaoFerramenta: [],
    });

    await renderGerenciaApp({ seed });

    // 1. Segregar retalho aproveitável + sucata real em C&D
    const cd = await openFront(/Corte\s*(&|e)\s*Dobra/i);
    expect(cd.getByText(/Navalha Gasta/i)).toBeInTheDocument();
    expect(cd.getByText(/Erro de Medida/i)).toBeInTheDocument();

    fillNumericInput(cd.container, /Comprimento.*Sobra/i, 900);
    fillNumericInput(cd.container, /Largura.*Sobra/i, 600);
    fillNumericInput(cd.container, /Peso.*Sobra/i, 80);
    clickAction(cd.container, /Segregar.*Sobra|Registrar.*Sobra|Salvar.*Retalho/i);

    fillNumericInput(cd.container, /Comprimento.*Sobra/i, 120);
    fillNumericInput(cd.container, /Largura.*Sobra/i, 80);
    fillNumericInput(cd.container, /Peso.*Sobra/i, 420);
    clickAction(cd.container, /Segregar.*Sobra|Registrar.*Sobra|Descartar/i);

    // 2. Verificar alerta no Topo (3980 + 420 = 4400/5000 = 88% crítico)
    const topo = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);
    await waitFor(() => {
      expect(topo.getByText(/CAC-CD-CICLO/i)).toBeInTheDocument();
    });

    // 3. Solicitar troca e conciliar ticket da balança (11400 - 7050 = 4350 kg * 0.85 = R$ 3.697,50)
    const cacambas = await openFront(/Ca[çc]ambas/i);
    clickAction(cacambas.container, /Solicitar Troca/i);
    await waitFor(() => {
      expect(cacambas.getByRole("button", { name: /Conciliar|Ticket.*Balan[çc]a|Registrar Pesagem/i })).toBeInTheDocument();
    });

    clickAction(cacambas.container, /Conciliar|Ticket.*Balan[çc]a|Registrar Pesagem/i);
    fillNumericInput(document.body, /Peso Bruto/i, 11400);
    fillNumericInput(document.body, /Tara/i, 7050);
    clickAction(document.body, /Confirmar.*Ticket|Salvar.*Pesagem|Conciliar/i);

    await waitFor(() => {
      expect(cacambas.getByText(/Conciliado/i)).toBeInTheDocument();
      expectCurrencyDisplayed(cacambas.container, 3697.5);
    });
  });

  it("T4-03: Operação Multi-Filial em Ivaiporã (LASER & DOBRADEIRA 4M, sem COLONIAL, dados isolados)", async () => {
    const mz = createMatrizSeed();
    const iv = createIvaiporaSeed();
    const seed = {
      ...mz,
      Bobina: [...mz.Bobina, ...iv.Bobina],
      Pedido: [...mz.Pedido, ...iv.Pedido],
      OrdemMaquinaCD: [...mz.OrdemMaquinaCD, ...iv.OrdemMaquinaCD],
      CacambaSucata: [...mz.CacambaSucata, ...iv.CacambaSucata],
    };

    await renderGerenciaApp({ seed });
    await switchFilial(/Matriz AJL/i, /Ivaipor[ãa]/i);

    const topo = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);
    await waitFor(() => {
      expect(topo.getByText(/400\s*m/i)).toBeInTheDocument();
      expect(topo.queryByText(/\bCOLONIAL\b/i)).not.toBeInTheDocument();
      expect(topo.getByText(/\bLASER\b/i)).toBeInTheDocument();
      expect(topo.getByText(/DOBRADEIRA 4M/i)).toBeInTheDocument();
    });

    const cacambas = await openFront(/Ca[çc]ambas/i);
    expect(cacambas.getByText(/CAC-IV-01/i)).toBeInTheDocument();
    expect(cacambas.queryByText(/CAC-TEL-01/i)).not.toBeInTheDocument();
  });

  it("T4-04: Crise de Saúde da Fábrica (Navalha Vencida + Bobina 0,43mm Crítica + Hora Extra)", async () => {
    const hoje = buildHoje();
    const seed = createMatrizSeed({
      CacambaSucata: [],
      ManutencaoFerramenta: [
        {
          id: "nav-crise",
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
          uso_atual: 54,
          data_ultima_execucao: hoje,
          status: "vencida",
        },
      ],
      Bobina: [
        {
          id: "bob-crise-043",
          codigo: "TE-43-CRISE",
          unidade: "Matriz AJL",
          setor: "telhas",
          chapa: "0,43",
          espessura_mm: 0.43,
          peso_inicial: 5000,
          peso_kg: 2600,
          consumo_diario_kg: 1000,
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
          bobina_superior_id: "bob-crise-043",
          kg_total: 500,
        },
      ],
      HoraExtra: [
        {
          id: "he-3h",
          unidade: "Matriz AJL",
          setor: "corte_dobra",
          data: hoje,
          tem_hora_extra: true,
          duracao_extra_seg: 10800,
        },
      ],
    });

    await renderGerenciaApp({ seed });

    const topo1 = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);
    expect(topo1.getByText(/Navalha Guilhotina 3M/i)).toBeInTheDocument();
    expect(topo1.getByText(/0[,.]43|TE-43-CRISE/i)).toBeInTheDocument();

    const saude = await openFront(/Sa[úu]de/i);
    expect(saude.getByText(/2[,.]1\s*dias/i)).toBeInTheDocument();
    expect(saude.getByText(/3([,.]0)?\s*h/i)).toBeInTheDocument();

    clickAction(saude.container, /Registrar.*Execu[çc][ãa]o|Executar.*Afia[çc][ãa]o|Concluir/i);
    await waitFor(() => {
      expect(saude.getByText(/Em dia/i)).toBeInTheDocument();
    });
  });

  it("T4-05: Auditoria de Balança Divergente (-18%) + Fallback Base44 sem Entidades Customizadas (404)", async () => {
    const seed = createEmptySeed();
    const render1 = await renderGerenciaApp({
      seed,
      unavailableEntities: [
        "ParametroGerenciaTelha",
        "RefugoTelha",
        "CacambaSucata",
        "MovimentacaoSucata",
        "ManutencaoFerramenta",
      ],
    });

    const cacambas1 = await openFront(/Ca[çc]ambas/i);
    clickAction(cacambas1.container, /Nova Ca[çc]amba|Cadastrar Ca[çc]amba/i);
    fillInput(document.body, /C[óo]digo/i, "CAC-404-01");
    fillInput(document.body, /Nome/i, "Caçamba Fallback 404");
    fillNumericInput(document.body, /Capacidade/i, 5000);
    fillNumericInput(document.body, /Peso.*Estimado/i, 4000);
    clickAction(document.body, /Salvar.*Ca[çc]amba|Cadastrar|Confirmar/i);

    await waitFor(() => {
      expect(cacambas1.getByText(/CAC-404-01/i)).toBeInTheDocument();
    });

    clickAction(cacambas1.container, /Solicitar Troca/i);
    await waitFor(() => {
      expect(cacambas1.getByRole("button", { name: /Conciliar|Ticket.*Balan[çc]a|Registrar Pesagem/i })).toBeInTheDocument();
    });

    clickAction(cacambas1.container, /Conciliar|Ticket.*Balan[çc]a|Registrar Pesagem/i);
    fillNumericInput(document.body, /Peso Bruto/i, 10280);
    fillNumericInput(document.body, /Tara/i, 7000);
    clickAction(document.body, /Confirmar.*Ticket|Salvar.*Pesagem|Conciliar/i);

    await waitFor(() => {
      expect(cacambas1.getByText(/Divergente|Acima da toler[âa]ncia/i)).toBeInTheDocument();
    });

    await remountGerenciaApp(render1, "/gerencia-producao");
    const cacambas2 = await openFront(/Ca[çc]ambas/i);
    expect(await cacambas2.findByText(/CAC-404-01/i)).toBeInTheDocument();
  });

  it("T4-06: Fluxo Integrado Odoo sem CLP + Navegação Interna + Preservação V1 Pós-Gerência", async () => {
    const r1 = await renderGerenciaApp({ route: "/", seed: createMatrizSeed() });
    expect(await screen.findByText(/Dashboard\s*[—-]\s*F[áa]brica de Telhas/i)).toBeInTheDocument();

    if (!screen.queryByRole("link", { name: /Ger[êe]ncia/i })) {
      const toggleBtn =
        screen.queryByTitle(/Expandir Menu/i) ||
        screen.queryByRole("button", { name: /Expandir Menu/i });
      if (toggleBtn) {
        triggerPointerClick(toggleBtn);
      }
    }
    const gerenciaLink = await screen.findByRole("link", { name: /Ger[êe]ncia/i });
    expect(gerenciaLink.getAttribute("href")).toBe("/gerencia-producao");

    const r2 = await remountGerenciaApp(r1, "/gerencia-producao");
    expect(await screen.findByText(/Central Gerencial|Ger[êe]ncia de Produ[çc][ãa]o/i)).toBeInTheDocument();

    clickAction(document.body, /Sincronizar.*Odoo|Notificar.*Odoo/i);
    await waitFor(() => {
      expect(r2.runtime.odooNotifications.length).toBeGreaterThan(0);
    });

    const r3 = await remountGerenciaApp(r2, "/corte-dobra");
    expect(await screen.findByText(/Dashboard\s*[—-]\s*Corte e Dobra/i)).toBeInTheDocument();

    await remountGerenciaApp(r3, "/pcp");
    expect(await screen.findByText(/Central PCP|PCP/i)).toBeInTheDocument();
  });
});
