import { describe, it, expect } from "vitest";
import {
  HORAS_POR_DIA_UTIL,
  ehDiaUtil,
  dataDeISO,
  contarDiasUteis,
  adicionarDiasUteis,
  agregarDias,
  calcularRitmoDeDias,
  medirVelocidadesPorUnidade,
  selecionarVelocidadesParaFilial,
  aplicarVelocidadesMaquinas,
  projetarConclusao,
  projetarCargaPorMaquina,
  simularFilaColagem,
} from "./projecaoTelhas";
import { resumirTelhasAProduzir } from "./telhaProducaoResumoHelper";
import { resumirColagem } from "./colagemResumoHelper";

describe("Calendário e jornada real (Seg–Sex, 8h/dia)", () => {
  it("usa jornada de 8h/dia e exclui sábados e domingos dos dias úteis", () => {
    expect(HORAS_POR_DIA_UTIL).toBe(8);
    // 2026-12-04 é sexta, 2026-12-05 é sábado, 2026-12-06 é domingo, 2026-12-07 é segunda
    expect(ehDiaUtil(dataDeISO("2026-12-04"))).toBe(true);
    expect(ehDiaUtil(dataDeISO("2026-12-05"))).toBe(false);
    expect(ehDiaUtil(dataDeISO("2026-12-06"))).toBe(false);
    expect(ehDiaUtil(dataDeISO("2026-12-07"))).toBe(true);

    // Avançar 1 dia útil a partir de sexta 04/12 deve cair na segunda 07/12 (pula sábado e domingo)
    expect(adicionarDiasUteis("2026-12-04", 1)).toBe("2026-12-07");
    // Entre 01/12 (terça) e 07/12 (segunda) há 5 dias úteis: ter, qua, qui, sex, seg
    expect(contarDiasUteis("2026-12-01", "2026-12-07")).toBe(5);
  });

  it("simularFilaColagem nunca gera linhas para sábado ou domingo", () => {
    const dias = simularFilaColagem({
      prontos: 500,
      aPerfilar: 500,
      ritmoPerfilagem: 400,
      ritmoColagem: 250,
      fracaoColagem: 0.5,
      hoje: "2026-12-04", // sexta
    });
    const simulados = dias.filter((d) => !d.hoje);
    expect(simulados.length).toBeGreaterThan(0);
    simulados.forEach((d) => {
      const dow = dataDeISO(d.data).getDay();
      expect(dow).not.toBe(0);
      expect(dow).not.toBe(6);
    });
  });
});

describe("Eliminação de dupla/tripla contagem (Bandeja + Cumeeira + Já perfiladas)", () => {
  it("deduplica a tríade de Telha Bandeja na perfilagem e na colagem", () => {
    const pedidos = [
      {
        id: "b1",
        pedido_odoo_id: "odoo-1",
        numero_pedido: "1001",
        produto: "TELHA BANDEJA",
        maquina: "TP - 40",
        maquina_origem: "TP - 40",
        tipo_componente_bandeja: "telha_superior",
        grupo_bandeja_id: "GRP1",
        status: "pendente",
        metros_odoo: 100,
      },
      {
        id: "b2",
        pedido_odoo_id: "odoo-1",
        numero_pedido: "1001",
        produto: "TELHA BANDEJA",
        maquina: "BANDEJA",
        maquina_origem: "BANDEJA",
        tipo_componente_bandeja: "bandeja_inferior",
        grupo_bandeja_id: "GRP1",
        status: "pendente",
        metros_odoo: 100,
      },
      {
        id: "b3",
        pedido_odoo_id: "odoo-1",
        numero_pedido: "1001",
        produto: "TELHA BANDEJA",
        maquina: "COLAGEM",
        maquina_origem: "TP - 40",
        tipo_componente_bandeja: "colagem_final",
        grupo_bandeja_id: "GRP1",
        status: "aguardando_colagem",
        bloqueado_colagem: true,
        metros_odoo: 100,
      },
    ];

    const prod = resumirTelhasAProduzir({ pedidos, pedidosOdoo: [], bobinas: [] });
    // Telha superior (100m TP-40) + Bandeja inferior (100m BANDEJA) = 200m (colagem_final NÃO entra!)
    expect(prod.total).toBe(200);
    const tp40 = prod.porMaquina.find((m) => m.nome === "TP - 40");
    const bandeja = prod.porMaquina.find((m) => m.nome === "BANDEJA");
    expect(tp40?.metros).toBe(100);
    expect(bandeja?.metros).toBe(100);

    const col = resumirColagem({ pedidos, pedidosOdoo: [] });
    // Na colagem entra EXATAMENTE 1x (100m), e pronto = 0 pois bloqueado_colagem = true
    expect(col.total).toBe(100);
    expect(col.prontos).toBe(0);
    expect(col.qtd).toBe(1);
  });

  it("separa Cumeeira integrada: perfilagem na máquina de telha vs acabamento na CUMEEIRA", () => {
    const pedidos = [
      {
        id: "c1",
        numero_pedido: "2001",
        produto: "CUMEEIRA",
        modelo: "Cumeeira TP-40",
        maquina: "TP - 40",
        perfilacao_concluida: false,
        status: "pendente",
        metros_odoo: 80,
      },
      {
        id: "c2",
        numero_pedido: "2002",
        produto: "CUMEEIRA",
        modelo: "Cumeeira TP-40",
        maquina: "CUMEEIRA",
        maquina_origem: "TP - 40",
        perfilacao_concluida: true,
        status: "pendente",
        metros_odoo: 120,
      },
      {
        id: "s1",
        numero_pedido: "2003",
        produto: "TELHA + EPS",
        modelo: "TP-40 + EPS",
        maquina: "COLAGEM",
        maquina_origem: "TP - 40",
        perfilacao_concluida: true,
        status: "aguardando_colagem",
        metros_odoo: 300,
      },
    ];

    const prod = resumirTelhasAProduzir({ pedidos, pedidosOdoo: [], bobinas: [] });
    // Apenas os 80m ainda não perfilados contam em "Telhas a Produzir" (e na TP - 40)
    expect(prod.total).toBe(80);
    expect(prod.porMaquina.find((m) => m.nome === "TP - 40")?.metros).toBe(80);

    // Os 120m já perfilados aparecem separados como acabamento na CUMEEIRA (fora do total de bobinas)
    expect(prod.acabamentoCumeeira.metros).toBe(120);
    const cumeeiraCard = prod.porMaquina.find((m) => m.nome === "CUMEEIRA");
    expect(cumeeiraCard?.tipo).toBe("acabamento");
    expect(cumeeiraCard?.metros).toBe(120);

    // Os 300m em aguardando_colagem entram só na colagem como prontos
    const col = resumirColagem({ pedidos, pedidosOdoo: [] });
    expect(col.total).toBe(300);
    expect(col.prontos).toBe(300);
  });
});

describe("Velocidade saneada (Σm ÷ Σh, anti-outlier, maquina_origem vs COLAGEM)", () => {
  it("calcula velocidade ponderada real, separa perfiladeira de colagem e descarta outliers", () => {
    const historico = [
      // OP normal de TP-40 + EPS finalizada na COLAGEM: 100m perfilados em 1h (100 m/h) e colados em 2h (50 m/h)
      {
        id: "h1",
        unidade: "Matriz AJL",
        produto: "TELHA + EPS",
        maquina: "COLAGEM",
        maquina_origem: "TP - 40",
        status: "finalizado",
        data_perfilacao: "2026-11-30",
        data_finalizacao: "2026-12-01",
        metros_odoo: 100,
        tempo_producao_seg: 3600,
        tempo_colagem_seg: 7200,
      },
      // OP normal de TP-40: 300m em 3h (100 m/h) -> ponderado com h1: 400m / 4h = 100 m/h
      {
        id: "h2",
        unidade: "Matriz AJL",
        produto: "TELHA",
        maquina: "TP - 40",
        status: "finalizado",
        data_finalizacao: "2026-12-01",
        metros_odoo: 300,
        tempo_producao_seg: 10800,
      },
      // Outlier absurdo de Cumeeira: 500m em 1h (500 m/h > limite 350 m/h) -> deve ser descartado!
      {
        id: "h3",
        unidade: "Matriz AJL",
        produto: "CUMEEIRA",
        maquina: "CUMEEIRA",
        status: "finalizado",
        data_finalizacao: "2026-12-01",
        metros_odoo: 500,
        tempo_producao_seg: 3600,
      },
      // Outlier de cronômetro esquecido ligado: 10m em 20h -> deve ser descartado!
      {
        id: "h4",
        unidade: "Matriz AJL",
        produto: "TELHA",
        maquina: "TP - 40",
        status: "finalizado",
        data_finalizacao: "2026-12-01",
        metros_odoo: 10,
        tempo_producao_seg: 72000,
      },
    ];

    const { global, porUnidade } = medirVelocidadesPorUnidade(historico);
    const tp40 = global.find((m) => m.nome === "TP - 40");
    const colagem = global.find((m) => m.nome === "COLAGEM");
    const cumeeira = global.find((m) => m.nome === "CUMEEIRA");

    expect(tp40?.metros_por_hora).toBe(100);
    expect(tp40?.amostras).toBe(2);
    expect(colagem?.metros_por_hora).toBe(50);
    expect(colagem?.amostras).toBe(1);
    expect(cumeeira).toBeUndefined(); // outlier de 500 m/h rejeitado

    // Verifica que agregarDias contou os 100m de h1 no dia 30/11 (perfilagem) e no dia 01/12 (colagem)
    const dias = agregarDias(historico, { hoje: "2026-12-01", inicioISO: "2026-11-01" });
    const dia30 = dias.find((d) => d.data === "2026-11-30");
    const dia01 = dias.find((d) => d.data === "2026-12-01");
    expect(dia30?.metros).toBe(100);
    expect(dia30?.metros_colagem).toBe(0);
    expect(dia01?.metros_colagem).toBe(100);

    // Fallback global quando filial tem < 5 amostras
    const selecionadas = selecionarVelocidadesParaFilial(global, porUnidade, "Pinhais");
    expect(selecionadas.find((m) => m.nome === "TP - 40")?.origemVelocidade).toBe("fabrica");
  });
});

describe("Coerência matemática da projeção híbrida", () => {
  it("usa ritmo real entregue, fração correta de colagem e horas/turnos sem conflito por máquina", () => {
    const dias = [
      { data: "2026-11-25", unidade: "Matriz AJL", metros: 500, metros_colagem: 250, maquinas: { "TP - 40": 300, "TP - 25": 200, COLAGEM: 250 } },
      { data: "2026-11-26", unidade: "Matriz AJL", metros: 500, metros_colagem: 250, maquinas: { "TP - 40": 300, "TP - 25": 200, COLAGEM: 250 } },
      { data: "2026-11-27", unidade: "Matriz AJL", metros: 500, metros_colagem: 250, maquinas: { "TP - 40": 300, "TP - 25": 200, COLAGEM: 250 } },
      { data: "2026-11-30", unidade: "Matriz AJL", metros: 500, metros_colagem: 250, maquinas: { "TP - 40": 300, "TP - 25": 200, COLAGEM: 250 } },
      { data: "2026-12-01", unidade: "Matriz AJL", metros: 500, metros_colagem: 250, maquinas: { "TP - 40": 300, "TP - 25": 200, COLAGEM: 250 } },
    ];
    const ritmoBase = calcularRitmoDeDias(dias, { hoje: "2026-12-01", inicioISO: "2026-11-01" });
    const ritmo = aplicarVelocidadesMaquinas(ritmoBase, [
      { nome: "TP - 40", metros_por_hora: 80, amostras: 10 },
      { nome: "TP - 25", metros_por_hora: 100, amostras: 12 },
    ]);

    // 2.000m falta perfilar, 1.500m falta colar (sendo 500m já perfilados e 1.000m ainda a perfilar)
    const proj = projetarConclusao({
      metrosPerfilagem: 2000,
      metrosColagem: 1500,
      metrosJaProntos: 500,
      ritmo,
    });

    // Ritmo real de perfilagem = 500 m/dia -> 2000 / 500 = 4 dias úteis
    expect(proj.ritmoPerfilagem).toBe(500);
    expect(proj.diasPerfilagem).toBe(4);
    // Fração de colagem = 1000 / 2000 = 0.5 (NÃO 1500 / 2000 = 0.75!)
    expect(proj.fracaoColagem).toBeCloseTo(0.5, 5);
    // Colagem: 500 prontos + entra 250/dia (por 4 dias = 1000), sai 250/dia -> zera em 6 dias úteis!
    expect(proj.diasColagem).toBe(6);
    expect(proj.diasTotais).toBe(6);
    expect(proj.gargalo).toBe("colagem");
    expect(proj.poucasAmostrasColagem).toBe(false);

    // Carga por máquina sem datas conflitantes
    const carga = projetarCargaPorMaquina(
      [
        { nome: "TP - 40", metros: 1200, qtd: 4, itens: [], tipo: "perfilagem" },
        { nome: "TP - 25", metros: 800, qtd: 3, itens: [], tipo: "perfilagem" },
      ],
      ritmo,
      2000
    );
    expect(carga[0].nome).toBe("TP - 40");
    expect(carga[0].maiorCarga).toBe(true);
    expect(carga[0].horasEstimadas).toBe(15); // 1200 / 80
    expect(carga[0].turnosEstimados).toBe(1.9); // 15 / 8 = 1.875 -> 1.9
    expect(carga[0].pctFila).toBe(60);
  });
});
