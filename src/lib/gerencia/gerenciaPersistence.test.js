import { describe, it, expect, beforeEach, vi } from "vitest";

const { mockEntities } = vi.hoisted(() => ({
  mockEntities: {
    ParametroGerenciaTelha: {
      filter: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    RefugoTelha: {
      list: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    CacambaSucata: {
      list: vi.fn(),
      get: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    MovimentacaoSucata: {
      list: vi.fn(),
      create: vi.fn(),
    },
    ManutencaoFerramenta: {
      list: vi.fn(),
      get: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    RetalhoCD: {
      list: vi.fn(),
      create: vi.fn(),
    },
    Categoria: {
      filter: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  },
}));

vi.mock("@/api/base44Client", () => ({
  base44: {
    entities: mockEntities,
  },
}));

import {
  DEFAULT_GERENCIA_PARAMS,
  sanitizarPayloadGerencia,
  resetEntidadesIndisponiveisCache,
  carregarParametrosGerencia,
  salvarParametrosGerencia,
  listarRefugosTelha,
  registrarRefugoTelha,
  listarCacambas,
  salvarCacamba,
  solicitarTrocaCacamba,
  registrarDepositoCacamba,
  registrarTicketPesagem,
  salvarManutencao,
  registrarExecucaoManutencao,
  registrarSegregacaoCorteDobra,
} from "./gerenciaPersistence";

describe("gerenciaPersistence — Sanitização, Base44 & Fallback Resiliente", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetEntidadesIndisponiveisCache();
    if (typeof localStorage !== "undefined") {
      localStorage.clear();
    }
  });

  it("sanitiza campos numéricos pt-BR, remove strings vazias e normaliza prioridade_nivel", () => {
    const entrada = {
      aco_gl_kg: "7,20",
      cola_preco_kg: "28.50",
      eps_30mm_m: "",
      filme_preco_m: null,
      peso_refugo_kg: "120,5",
      data: "",
      prioridade_nivel: "RETIRA_AGORA",
      observacoes: "teste",
    };

    const limpo = sanitizarPayloadGerencia(entrada, ["aco_gl_kg", "cola_preco_kg"]);
    expect(limpo.aco_gl_kg).toBe(7.2);
    expect(limpo.cola_preco_kg).toBe(28.5);
    expect(limpo.peso_refugo_kg).toBe(120.5);
    expect("eps_30mm_m" in limpo).toBe(false);
    expect("filme_preco_m" in limpo).toBe(false);
    expect("data" in limpo).toBe(false);
    expect(limpo.prioridade_nivel).toBe(1);
    expect(limpo.observacoes).toBe("teste");

    expect(sanitizarPayloadGerencia({ prioridade_nivel: "ROTA" }).prioridade_nivel).toBe(2);
    expect(sanitizarPayloadGerencia({ prioridade_nivel: 9 }).prioridade_nivel).toBe(5);
    expect("prioridade_nivel" in sanitizarPayloadGerencia({ prioridade_nivel: "" })).toBe(false);
  });

  it("carrega e salva parâmetros via Base44 no caminho feliz com merge de defaults", async () => {
    mockEntities.ParametroGerenciaTelha.filter.mockResolvedValueOnce([
      { id: "par_1", unidade: "Matriz AJL", aco_gl_kg: 7.5 },
    ]);

    const carregado = await carregarParametrosGerencia("Matriz AJL");
    expect(carregado.source).toBe("base44");
    expect(carregado.data.aco_gl_kg).toBe(7.5);
    expect(carregado.data.oee_telhas_m_hora).toBe(DEFAULT_GERENCIA_PARAMS.oee_telhas_m_hora);
    expect(carregado.data.oee_cd_ton_hora).toBe(DEFAULT_GERENCIA_PARAMS.oee_cd_ton_hora);

    mockEntities.ParametroGerenciaTelha.filter.mockResolvedValueOnce([{ id: "par_1" }]);
    mockEntities.ParametroGerenciaTelha.update.mockResolvedValueOnce({
      id: "par_1",
      unidade: "Matriz AJL",
      aco_gl_kg: 7.95,
      oee_telhas_m_hora: 400,
    });

    const salvo = await salvarParametrosGerencia("Matriz AJL", {
      aco_gl_kg: "7,95",
      oee_telhas_m_hora: "400",
      eps_50mm_m: "",
    });
    expect(salvo.source).toBe("base44");
    expect(mockEntities.ParametroGerenciaTelha.update).toHaveBeenCalledTimes(1);
    const updateArg = mockEntities.ParametroGerenciaTelha.update.mock.calls[0][1];
    expect(updateArg.aco_gl_kg).toBe(7.95);
    expect(updateArg.oee_telhas_m_hora).toBe(400);

    await expect(salvarParametrosGerencia("Matriz AJL", { aco_gl_kg: -1 })).rejects.toThrow();
  });

  it("faz fallback para localStorage em erro 404 e usa cache de sessão para não repetir chamadas 404", async () => {
    const err404 = Object.assign(new Error("Entity RefugoTelha not found"), { status: 404 });
    mockEntities.RefugoTelha.list.mockRejectedValueOnce(err404);
    mockEntities.Categoria.filter.mockResolvedValue([]);

    const r1 = await listarRefugosTelha("Matriz AJL");
    expect(r1.source).toBe("fallback");
    expect(r1.data).toEqual([]);
    expect(mockEntities.RefugoTelha.list).toHaveBeenCalledTimes(1);

    // Segunda chamada e criação subsequente não devem bater no Base44 novamente na sessão
    const reg = await registrarRefugoTelha({
      unidade: "Matriz AJL",
      peso_refugo_kg: "45,5",
      tipo_refugo: "ponta_bobina",
    });
    expect(reg.source).toBe("fallback");
    expect(reg.data.peso_refugo_kg).toBe(45.5);
    expect(mockEntities.RefugoTelha.create).not.toHaveBeenCalled();

    const r2 = await listarRefugosTelha("Matriz AJL");
    expect(r2.source).toBe("fallback");
    expect(r2.data).toHaveLength(1);
    expect(mockEntities.RefugoTelha.list).toHaveBeenCalledTimes(1);
  });

  it("tolera erro 403 RLS ao sincronizar Categoria sem quebrar persistência local", async () => {
    const err404 = Object.assign(new Error("404 Not Found"), { status: 404 });
    const err403 = Object.assign(new Error("403 Forbidden: role gestor cannot write Categoria"), {
      status: 403,
    });

    mockEntities.CacambaSucata.create.mockRejectedValueOnce(err404);
    mockEntities.Categoria.filter.mockRejectedValue(err403);

    const res = await salvarCacamba({
      unidade: "Pinhais",
      codigo: "CAC-PIN-01",
      fabrica: "telhas",
      capacidade_max_kg: 5000,
    });

    expect(res.source).toBe("fallback");
    expect(res.data.codigo).toBe("CAC-PIN-01");

    const lista = await listarCacambas("Pinhais");
    expect(lista.data).toHaveLength(1);
    expect(lista.data[0].codigo).toBe("CAC-PIN-01");
  });

  it("impede solicitação de troca duplicada na mesma caçamba e grava campos alinhados ao schema", async () => {
    const cacambaBase = {
      id: "cac_1",
      unidade: "Matriz AJL",
      codigo: "CAC-TEL-01",
      fabrica: "telhas",
      tipo_sucata: "Galvalume/Galvanizado",
      capacidade_max_kg: 5000,
      peso_estimado_kg: 4300,
      status: "em_operacao",
    };

    mockEntities.CacambaSucata.get.mockResolvedValueOnce(cacambaBase);
    mockEntities.CacambaSucata.update.mockResolvedValueOnce({
      ...cacambaBase,
      status: "troca_solicitada",
      solicitado_troca_por: "Carlos Gerente",
    });
    mockEntities.MovimentacaoSucata.create.mockResolvedValueOnce({
      id: "mov_1",
      tipo_movimentacao: "solicitacao_troca",
      fabrica: "telhas",
    });

    const res = await solicitarTrocaCacamba("cac_1", {
      solicitante: "Carlos Gerente",
      observacoes: "Lotação > 85%",
    });

    expect(res.source).toBe("base44");
    const updateArg = mockEntities.CacambaSucata.update.mock.calls[0][1];
    expect(updateArg.status).toBe("troca_solicitada");
    expect(updateArg.solicitado_troca_por).toBe("Carlos Gerente");
    expect(typeof updateArg.solicitado_troca_em).toBe("string");

    const movArg = mockEntities.MovimentacaoSucata.create.mock.calls[0][0];
    expect(movArg.tipo_movimentacao).toBe("solicitacao_troca");
    expect(movArg.fabrica).toBe("telhas");

    // Segunda tentativa com status troca_solicitada deve falhar
    mockEntities.CacambaSucata.get.mockResolvedValueOnce({
      ...cacambaBase,
      status: "troca_solicitada",
    });
    await expect(solicitarTrocaCacamba("cac_1", { solicitante: "Outro" })).rejects.toThrow(
      /troca pendente/i
    );
  });

  it("valida peso bruto vs tara no ticket de pesagem e zera a caçamba após conciliação", async () => {
    await expect(
      registrarTicketPesagem({ peso_bruto_kg: 5000, tara_kg: 5000, preco_venda_kg: 0.8 })
    ).rejects.toThrow(/maior que tara/i);

    await expect(
      registrarTicketPesagem({ peso_bruto_kg: 4800, tara_kg: 5000, preco_venda_kg: 0.8 })
    ).rejects.toThrow(/maior que tara/i);

    mockEntities.CacambaSucata.get.mockResolvedValueOnce({
      id: "cac_1",
      unidade: "Matriz AJL",
      codigo: "CAC-CD-01",
      fabrica: "corte_dobra",
      tipo_sucata: "Aço Carbono FF/FQ",
      peso_estimado_kg: 2000,
    });
    mockEntities.MovimentacaoSucata.create.mockImplementationOnce(async (p) => ({
      id: "mov_t1",
      ...p,
    }));
    mockEntities.CacambaSucata.update.mockImplementationOnce(async (id, p) => ({ id, ...p }));

    const res = await registrarTicketPesagem({
      cacamba_id: "cac_1",
      peso_bruto_kg: 12150,
      tara_kg: 10000,
      preco_venda_kg: "0,85",
      numero_ticket: "TCK-991",
      comprador: "Sucatas Sul",
    });

    expect(res.source).toBe("base44");
    expect(res.data.ticket.tipo_movimentacao).toBe("ticket_pesagem");
    expect(res.data.ticket.fabrica).toBe("corte_dobra");
    expect(res.data.ticket.peso_real_kg).toBe(2150);
    expect(res.data.ticket.divergencia_kg).toBe(150);
    expect(res.data.ticket.divergencia_pct).toBe(7.5);
    expect(res.data.ticket.status_conciliacao).toBe("divergente");
    expect(res.data.ticket.receita_recuperada_r).toBe(1827.5);

    expect(res.data.cacambaAtualizada.peso_estimado_kg).toBe(0);
    expect(res.data.cacambaAtualizada.status).toBe("em_operacao");
    expect(typeof res.data.cacambaAtualizada.ultima_retirada_em).toBe("string");
  });

  it("roteia segregação C&D: retalho_aproveitavel -> RetalhoCD (area_cm2 = C*L/100) e sucata_real -> MovimentacaoSucata + CacambaSucata", async () => {
    mockEntities.RetalhoCD.create.mockImplementationOnce(async (p) => ({ id: "ret_1", ...p }));

    const retalhoRes = await registrarSegregacaoCorteDobra({
      destino: "retalho_aproveitavel",
      unidade: "Matriz AJL",
      ordem_id: "OP-CD-10",
      material: "Aço galvanizado",
      espessura_mm: 2,
      comprimento_mm: 1000,
      largura_mm: 500,
    });

    expect(retalhoRes.source).toBe("base44");
    expect(retalhoRes.data.tipo).toBe("retalho");
    expect(retalhoRes.data.retalho.area_cm2).toBe(5000);
    expect(retalhoRes.data.retalho.status).toBe("disponivel");
    expect(retalhoRes.data.retalho.unidade).toBe("Matriz AJL");
    expect(mockEntities.MovimentacaoSucata.create).not.toHaveBeenCalled();

    mockEntities.CacambaSucata.get.mockResolvedValueOnce({
      id: "cac_cd",
      unidade: "Matriz AJL",
      codigo: "CAC-CD-02",
      fabrica: "corte_dobra",
      tipo_sucata: "Aço Carbono FF/FQ",
      peso_estimado_kg: 1200,
    });
    mockEntities.MovimentacaoSucata.create.mockImplementationOnce(async (p) => ({
      id: "mov_cd1",
      ...p,
    }));
    mockEntities.CacambaSucata.update.mockImplementationOnce(async (id, p) => ({ id, ...p }));

    const sucataRes = await registrarSegregacaoCorteDobra({
      destino: "sucata_real",
      unidade: "Matriz AJL",
      ordem_id: "OP-CD-10",
      motivo: "ERR_MEDIDA_DOBRA",
      peso_kg: 85.5,
      cacamba_id: "cac_cd",
    });

    expect(sucataRes.source).toBe("base44");
    expect(sucataRes.data.tipo).toBe("sucata");
    expect(sucataRes.data.movimentacao.tipo_movimentacao).toBe("descarte_cd");
    expect(sucataRes.data.movimentacao.fabrica).toBe("corte_dobra");
    expect(sucataRes.data.movimentacao.ordem_id).toBe("OP-CD-10");
    expect(sucataRes.data.movimentacao.motivo).toBe("ERR_MEDIDA_DOBRA");
    expect(sucataRes.data.cacamba.peso_estimado_kg).toBe(1285.5);
  });

  it("aceita alias nome em salvarManutencao e atualiza data_ultima_execucao / data_proxima_prevista", async () => {
    mockEntities.ManutencaoFerramenta.create.mockImplementationOnce(async (p) => ({
      id: "man_1",
      ...p,
    }));

    const criada = await salvarManutencao({
      unidade: "Matriz AJL",
      maquina: "GUILHOTINA",
      nome: "Navalha Superior 6m",
      intervalo_dias: 30,
      intervalo_uso: 50,
    });

    expect(criada.data.ferramenta).toBe("Navalha Superior 6m");
    expect("nome" in criada.data).toBe(false);

    mockEntities.ManutencaoFerramenta.get.mockResolvedValueOnce({
      id: "man_1",
      unidade: "Matriz AJL",
      maquina: "GUILHOTINA",
      ferramenta: "Navalha Superior 6m",
      intervalo_dias: 30,
      uso_atual: 42,
      historico_json: "[]",
    });
    mockEntities.ManutencaoFerramenta.update.mockImplementationOnce(async (id, p) => ({
      id,
      ...p,
    }));

    const exec = await registrarExecucaoManutencao("man_1", {
      data_ultima_execucao: "2026-11-01",
      uso_atual: 45,
      custo_ultima_r: 450,
      fornecedor_afiacao: "Afiação Paraná",
    });

    expect(exec.data.data_ultima_execucao).toBe("2026-11-01");
    expect(exec.data.data_proxima_prevista).toBe("2026-12-01");
    expect(exec.data.uso_ultima_execucao).toBe(45);
    expect(exec.data.status).toBe("em_dia");
    expect(JSON.parse(exec.data.historico_json)).toHaveLength(1);
  });

  it("incrementa peso da caçamba em registrarDepositoCacamba mantendo status válido no enum", async () => {
    mockEntities.CacambaSucata.get.mockResolvedValueOnce({
      id: "cac_t1",
      unidade: "Matriz AJL",
      codigo: "CAC-TEL-01",
      fabrica: "telhas",
      capacidade_max_kg: 1000,
      peso_estimado_kg: 800,
      status: "em_operacao",
    });
    mockEntities.CacambaSucata.update.mockImplementationOnce(async (id, p) => ({ id, ...p }));
    mockEntities.MovimentacaoSucata.create.mockImplementationOnce(async (p) => ({
      id: "mov_d1",
      ...p,
    }));

    const dep = await registrarDepositoCacamba("cac_t1", 100, "Ponta de bobina");
    expect(dep.data.cacamba.peso_estimado_kg).toBe(900);
    expect(dep.data.cacamba.status).toBe("em_operacao");
    expect(dep.data.movimentacao.tipo_movimentacao).toBe("deposito_sucata");
    expect(dep.data.movimentacao.fabrica).toBe("telhas");
  });
});
