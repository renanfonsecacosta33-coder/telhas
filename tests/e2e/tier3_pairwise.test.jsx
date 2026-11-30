import { describe, expect, it, vi } from "vitest";
import { waitFor } from "@testing-library/react";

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
import { buildHoje, createIvaiporaSeed, createMatrizSeed } from "./helpers/fixtures.js";
import {
  clickAction,
  expectCurrencyDisplayed,
  fillNumericInput,
  openFront,
  ptBrNumberRegex,
  selectOption,
  switchFilial,
} from "./helpers/uiDrivers.js";

registerE2ELifecycleHooks();

describe("Tier 3 — Cross-Feature Pairwise Interactions (/gerencia-producao)", () => {
  it("T3-01: Ponta de Bobina (Telhas) incrementa Índice Global de Sucata (Topo) e Lotação da Caçamba Telhas", async () => {
    const hoje = buildHoje();
    const seed = createMatrizSeed({
      RefugoTelha: [],
      RetalhoCD: [],
      CacambaSucata: [
        {
          id: "cac-tel-p",
          codigo: "CAC-TEL-P",
          nome: "Caçamba Telhas",
          fabrica: "telhas",
          unidade: "Matriz AJL",
          capacidade_max_kg: 1000,
          peso_estimado_kg: 500,
          status: "em_operacao",
        },
      ],
      Pedido: [
        {
          id: "ped-5000",
          data: hoje,
          data_finalizacao: hoje,
          unidade: "Matriz AJL",
          maquina: "TP - 40",
          status: "finalizado",
          metros_totais: 500,
          kg_total: 5000,
          tempo_producao_seg: 3600,
          tempo_producao_segundos: 3600,
        },
      ],
      OrdemMaquinaCD: [],
      OrdemDesbobinadeira: [],
    });

    await renderGerenciaApp({ seed });

    const telhas = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);
    fillNumericInput(telhas.container, /Peso.*Refugo|Ponta.*kg/i, 200);
    if (
      telhas.queryByLabelText(/Ca[çc]amba/i) ||
      telhas.queryByRole("combobox", { name: /Ca[çc]amba/i })
    ) {
      await selectOption(telhas.container, /Ca[çc]amba/i, /CAC-TEL-P|Ca[çc]amba Telhas/i);
    }
    clickAction(telhas.container, /Registrar.*Refugo|Lan[çc]ar.*Ponta|Salvar.*Refugo/i);

    const topo = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);
    await waitFor(() => {
      // 200 / 5000 = 4,0% (or 200 / 5200 = 3,8%)
      expect(topo.getByText(/[34][,.]\d%/)).toBeInTheDocument();
    });

    const cacambas = await openFront(/Ca[çc]ambas/i);
    expect(cacambas.getByText(/70%/)).toBeInTheDocument();
  });

  it("T3-02: Segregação C&D envia Retalho para estoque secundário e Sucata Real apenas para caçamba e Índice Global", async () => {
    const hoje = buildHoje();
    const seed = createMatrizSeed({
      RefugoTelha: [],
      RetalhoCD: [],
      Pedido: [],
      OrdemDesbobinadeira: [],
      OrdemMaquinaCD: [
        {
          id: "cd-1000",
          data: hoje,
          data_finalizacao: hoje,
          unidade: "Matriz AJL",
          maquina: "CORTE 3M",
          peso_kg: 1000,
          status: "finalizado",
          tempo_producao_seg: 3600,
        },
      ],
      CacambaSucata: [
        {
          id: "cac-cd-seg",
          codigo: "CAC-CD-SEG",
          nome: "Caçamba C&D",
          fabrica: "corte_dobra",
          unidade: "Matriz AJL",
          capacidade_max_kg: 1000,
          peso_estimado_kg: 200,
          status: "em_operacao",
        },
      ],
    });

    const { runtime } = await renderGerenciaApp({ seed });
    const cd = await openFront(/Corte\s*(&|e)\s*Dobra/i);

    // Reusable piece: 1000x500mm (~300kg) -> RetalhoCD
    fillNumericInput(cd.container, /Comprimento.*Sobra/i, 1000);
    fillNumericInput(cd.container, /Largura.*Sobra/i, 500);
    fillNumericInput(cd.container, /Peso.*Sobra/i, 300);
    clickAction(cd.container, /Segregar.*Sobra|Registrar.*Sobra|Salvar.*Retalho/i);

    // Real scrap: 150x100mm (150kg) -> Sucata Real + Caçamba C&D (200 + 150 = 350/1000 = 35%)
    fillNumericInput(cd.container, /Comprimento.*Sobra/i, 150);
    fillNumericInput(cd.container, /Largura.*Sobra/i, 100);
    fillNumericInput(cd.container, /Peso.*Sobra/i, 150);
    clickAction(cd.container, /Segregar.*Sobra|Registrar.*Sobra|Descartar/i);

    await waitFor(() => {
      const retalhos = runtime.getCollection("RetalhoCD");
      expect(retalhos.some((r) => r.status === "disponivel" && Number(r.peso_estimado_kg) === 300)).toBe(true);
    });

    const cacambas = await openFront(/Ca[çc]ambas/i);
    expect(cacambas.getByText(/35%/)).toBeInTheDocument();
  });

  it("T3-03: Depósito na caçamba elevando lotação >=85% dispara novo alerta crítico no Topo Executivo", async () => {
    const seed = createMatrizSeed({
      CacambaSucata: [
        {
          id: "cac-75",
          codigo: "CAC-75",
          nome: "Caçamba 75%",
          fabrica: "telhas",
          unidade: "Matriz AJL",
          capacidade_max_kg: 1000,
          peso_estimado_kg: 750,
          status: "em_operacao",
        },
      ],
      ManutencaoFerramenta: [],
    });

    await renderGerenciaApp({ seed });
    const cacambas = await openFront(/Ca[çc]ambas/i);

    clickAction(cacambas.container, /Depositar|Lan[çc]ar.*Sucata|Adicionar Peso/i);
    fillNumericInput(document.body, /Peso/i, 150);
    clickAction(document.body, /Confirmar|Salvar/i);

    const topo = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);
    await waitFor(() => {
      expect(topo.getByText(/CAC-75|Ca[çc]amba 75%/i)).toBeInTheDocument();
      expect(topo.getByText(/90%/)).toBeInTheDocument();
    });
  });

  it("T3-04: Solicitar troca -> Ticket balança -> Receita recuperada -> Limpeza de alerta no Topo", async () => {
    const seed = createMatrizSeed({
      CacambaSucata: [
        {
          id: "cac-92",
          codigo: "CAC-92",
          nome: "Caçamba 92%",
          fabrica: "corte_dobra",
          unidade: "Matriz AJL",
          capacidade_max_kg: 5000,
          peso_estimado_kg: 4600,
          preco_venda_kg: 0.8,
          status: "em_operacao",
        },
      ],
      MovimentacaoSucata: [],
      ManutencaoFerramenta: [],
    });

    await renderGerenciaApp({ seed });

    const topoBefore = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);
    expect(topoBefore.getByText(/CAC-92/i)).toBeInTheDocument();

    const cacambas = await openFront(/Ca[çc]ambas/i);
    clickAction(cacambas.container, /Solicitar Troca/i);

    await waitFor(() => {
      expect(cacambas.getByRole("button", { name: /Conciliar|Ticket.*Balan[çc]a|Registrar Pesagem/i })).toBeInTheDocument();
    });

    clickAction(cacambas.container, /Conciliar|Ticket.*Balan[çc]a|Registrar Pesagem/i);
    fillNumericInput(document.body, /Peso Bruto/i, 12600);
    fillNumericInput(document.body, /Tara/i, 8000);
    clickAction(document.body, /Confirmar.*Ticket|Salvar.*Pesagem|Conciliar/i);

    await waitFor(() => {
      expectCurrencyDisplayed(cacambas.container, 3680);
      expect(cacambas.getAllByText(/(?:^|[^\d,])0(?:[,.]0+)?\s*%/).length).toBeGreaterThan(0);
    });

    const topoAfter = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);
    expect(topoAfter.queryByText(/CAC-92.*cr[íi]tic/i)).not.toBeInTheDocument();
  });

  it("T3-05: Afiação de navalha vencida gera alerta no Topo e execução em Saúde limpa o alerta", async () => {
    const hoje = buildHoje();
    const seed = createMatrizSeed({
      CacambaSucata: [],
      ManutencaoFerramenta: [
        {
          id: "nav-due",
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
          uso_atual: 55,
          data_ultima_execucao: hoje,
          status: "vencida",
        },
      ],
    });

    await renderGerenciaApp({ seed });
    const topo1 = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);
    expect(topo1.getByText(/Navalha Guilhotina 3M/i)).toBeInTheDocument();

    const saude = await openFront(/Sa[úu]de/i);
    clickAction(saude.container, /Registrar.*Execu[çc][ãa]o|Executar.*Afia[çc][ãa]o|Concluir/i);

    await waitFor(() => {
      expect(saude.getByText(/Em dia/i)).toBeInTheDocument();
    });

    const topo2 = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);
    expect(topo2.queryByText(/Navalha Guilhotina 3M.*vencid/i)).not.toBeInTheDocument();
  });

  it("T3-06: Retrabalho por Navalha Gasta aparece no Pareto C&D com vínculo preventivo em Saúde da Fábrica", async () => {
    const hoje = buildHoje();
    const seed = createMatrizSeed({
      OrdemMaquinaCD: [
        {
          id: "cd-nav-ret",
          unidade: "Matriz AJL",
          data: hoje,
          data_finalizacao: hoje,
          maquina: "CORTE 3M",
          peso_kg: 200,
          status: "finalizado",
          tempo_producao_seg: 3600,
          is_retrabalho: true,
          retrabalho_motivo: "Corte fora de esquadro navalha gasta",
          retrabalho_quantidade: 15,
        },
      ],
    });

    await renderGerenciaApp({ seed });
    const cd = await openFront(/Corte\s*(&|e)\s*Dobra/i);

    expect(cd.getByText(/Navalha Gasta/i)).toBeInTheDocument();
    expect(cd.getByText(/Sa[úu]de|Afia[çc][ãa]o|TPM/i)).toBeInTheDocument();
  });

  it("T3-07: Edição na Mesa de Parâmetros atualiza margem, prejuízo de ponta de bobina e persiste após remontagem", async () => {
    const r1 = await renderGerenciaApp({ seed: createMatrizSeed() });
    const telhas1 = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);

    fillNumericInput(telhas1.container, /A[çc]o.*GL|GL.*R\$\/kg/i, 10.0);
    fillNumericInput(telhas1.container, /Pre[çc]o.*Cola|Cola.*R\$\/kg/i, 36.0);
    clickAction(telhas1.container, /Salvar.*Par[âa]metros|Salvar/i);

    await waitFor(() => {
      // TP40 with GL=10.0: 4.0506 * 10 * 1.0325 + 0.85 = 42.67/m
      expect(telhas1.getAllByText(ptBrNumberRegex(42.67, 2)).length).toBeGreaterThanOrEqual(1);
    });

    await remountGerenciaApp(r1, "/gerencia-producao");
    const telhas2 = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);
    expect(Number(telhas2.getByLabelText(/A[çc]o.*GL|GL.*R\$\/kg/i).value)).toBeCloseTo(10.0, 2);
  });

  it("T3-08: Pedido Telhas + UsosCola + UsoIsopor atualizam Topo Executivo, OEE Telhas e Real vs Teórico juntos", async () => {
    const hoje = buildHoje();
    const seed = createMatrizSeed({
      Pedido: [
        {
          id: "ped-500-combo",
          data: hoje,
          data_finalizacao: hoje,
          unidade: "Matriz AJL",
          produto: "TELHA + EPS + TELHA",
          maquina: "TP - 40",
          status: "finalizado",
          metros_totais: 500,
          kg_total: 4050,
          tempo_producao_seg: 5000,
          tempo_producao_segundos: 5000,
          tempo_pausa_seg: 0,
          tempo_pausa_segundos: 0,
          tempo_setup_seg: 0,
          tempo_setup_segundos: 0,
        },
      ],
      UsosCola: [
        {
          id: "uc-150",
          unidade: "Matriz AJL",
          kg_usados: 150,
          metros_colados: 500,
          data_uso: hoje,
        },
      ],
      UsoIsopor: [
        {
          id: "ui-250",
          unidade: "Matriz AJL",
          quantidade: 250,
          data_uso: hoje,
        },
      ],
    });

    await renderGerenciaApp({ seed });
    const topo = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);
    expect(topo.getByText(/500\s*m/i)).toBeInTheDocument();

    const telhas = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);
    expect(telhas.getByText(ptBrNumberRegex(150, 0))).toBeInTheDocument();
  });

  it("T3-09: Troca de Filial Matriz AJL <-> Ivaiporã via FilialSwitcher atualiza parque de máquinas e dados filtrados", async () => {
    const mz = createMatrizSeed();
    const iv = createIvaiporaSeed();
    const mergedSeed = {
      ...mz,
      Bobina: [...mz.Bobina, ...iv.Bobina],
      Pedido: [...mz.Pedido, ...iv.Pedido],
      OrdemMaquinaCD: [...mz.OrdemMaquinaCD, ...iv.OrdemMaquinaCD],
      CacambaSucata: [...mz.CacambaSucata, ...iv.CacambaSucata],
    };

    await renderGerenciaApp({ seed: mergedSeed });
    const topoMz = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);
    expect(topoMz.getByText(/COLONIAL/i)).toBeInTheDocument();

    await switchFilial(/Matriz AJL/i, /Ivaipor[ãa]/i);

    await waitFor(async () => {
      const topoIv = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);
      expect(topoIv.queryByText(/\bCOLONIAL\b/i)).not.toBeInTheDocument();
      expect(topoIv.getByText(/\bLASER\b/i)).toBeInTheDocument();
      expect(topoIv.getByText(/DOBRADEIRA 4M/i)).toBeInTheDocument();
    });
  });

  it("T3-10: Pré-baixa de OP ativa reduz disponível real da bobina aberta e reduz dias de autonomia", async () => {
    const hoje = buildHoje();
    const seed = createMatrizSeed({
      Bobina: [
        {
          id: "bob-aut-pb",
          codigo: "TE-PB-43",
          unidade: "Matriz AJL",
          setor: "telhas",
          chapa: "0,43",
          espessura_mm: 0.43,
          peso_inicial: 5000,
          peso_kg: 3000,
          consumo_diario_kg: 1000,
          status: "Aberta",
        },
      ],
      Pedido: [
        {
          id: "ped-ativa-pb",
          data: hoje,
          unidade: "Matriz AJL",
          maquina: "TP - 40",
          status: "em_producao",
          bobina_superior_id: "bob-aut-pb",
          kg_total: 1000,
        },
      ],
    });

    await renderGerenciaApp({ seed });
    const saude = await openFront(/Sa[úu]de/i);

    // 3000 - 1000 pre-baixa = 2000 kg real -> 2000 / 1000 = 2.0 dias (Crítico!)
    expect(saude.getByText(ptBrNumberRegex(2000, 0))).toBeInTheDocument();
    expect(saude.getByText(/2[,.]0\s*dias/i)).toBeInTheDocument();
    expect(saude.getAllByText(/Cr[íi]tico/i).length).toBeGreaterThan(0);
  });

  it("T3-11: Horas extras combinadas com OPs finalizadas calculam produtividade por hora em Saúde da Fábrica", async () => {
    const hoje = buildHoje();
    const seed = createMatrizSeed({
      HoraExtra: [
        {
          id: "he-pair",
          unidade: "Matriz AJL",
          setor: "telhas",
          data: hoje,
          tem_hora_extra: true,
          duracao_extra_seg: 10800, // 3h
        },
      ],
    });

    await renderGerenciaApp({ seed });
    const saude = await openFront(/Sa[úu]de/i);

    expect(saude.getByText(/3([,.]0)?\s*h/i)).toBeInTheDocument();
    expect(saude.getByText(/600\s*m|Produtividade/i)).toBeInTheDocument();
  });

  it("T3-12: Meta diária editada no Topo Executivo atualiza barra de progresso e persiste após remontagem", async () => {
    const r1 = await renderGerenciaApp({ seed: createMatrizSeed() });
    const topo1 = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);

    fillNumericInput(topo1.container, /Meta.*Telhas/i, 1200);
    clickAction(topo1.container, /Salvar.*Meta|Aplicar|Salvar/i);

    await waitFor(() => {
      // 600 / 1200 = 50%
      expect(topo1.getByText(/50%/)).toBeInTheDocument();
    });

    await remountGerenciaApp(r1, "/gerencia-producao");
    const topo2 = await openFront(/Topo Executivo|Vis[ãa]o Unificada|Executivo/i);
    expect(topo2.getByText(/50%/)).toBeInTheDocument();
  });

  it("T3-13: PedidoOdoo sincronizado sem CLP envia payload com custos atualizados via notificarStatusOdoo", async () => {
    const { runtime } = await renderGerenciaApp({ seed: createMatrizSeed() });
    const telhas = await openFront(/Barrac[ãa]o.*Telhas|Telhas/i);

    fillNumericInput(telhas.container, /Pre[çc]o.*Cola|Cola.*R\$\/kg/i, 32);
    clickAction(telhas.container, /Salvar.*Par[âa]metros|Salvar/i);

    await waitFor(() => {
      const savedParams = runtime.getCollection("ParametroGerenciaTelha");
      expect(savedParams.some((p) => Number(p.cola_preco_kg) === 32)).toBe(true);
    });

    clickAction(document.body, /Sincronizar.*Odoo|Notificar.*Odoo/i);

    await waitFor(() => {
      expect(runtime.odooNotifications.length).toBeGreaterThan(0);
      const payload = runtime.odooNotifications[0].payload;
      expect(payload).toBeTruthy();
      expect(typeof payload).toBe("object");
      expect(payload.numero_pedido || payload.pedido_odoo_id || payload.of_odoo_id).toBeTruthy();
      const serialized = JSON.stringify(payload);
      expect(
        payload.custos ||
          payload.custos_atualizados ||
          payload.custos_modelos ||
          payload.custos_telhas ||
          payload.parametros ||
          payload.resumo_custos ||
          /custo|cola|84[,.]17|52[,.]06|32/i.test(serialized)
      ).toBeTruthy();
    });
  });

  it("T3-14: Alterar RetalhoCD de disponível para descartado atualiza taxa de reaproveitamento e Sucata Real", async () => {
    const hoje = buildHoje();
    const seed = createMatrizSeed({
      RetalhoCD: [
        {
          id: "ret-1",
          unidade: "Matriz AJL",
          comprimento_mm: 800,
          largura_mm: 500,
          peso_estimado_kg: 100,
          status: "disponivel",
          data_entrada: hoje,
        },
        {
          id: "ret-2",
          unidade: "Matriz AJL",
          comprimento_mm: 800,
          largura_mm: 500,
          peso_estimado_kg: 100,
          status: "disponivel",
          data_entrada: hoje,
        },
      ],
    });

    await renderGerenciaApp({ seed });
    const cd = await openFront(/Corte\s*(&|e)\s*Dobra/i);

    expect(cd.getByText(/100([,.]0)?%/)).toBeInTheDocument();

    clickAction(cd.container, /Descartar.*Retalho|Enviar.*Sucata/i);

    await waitFor(() => {
      expect(cd.getByText(/50([,.]0)?%/)).toBeInTheDocument();
    });
  });
});
