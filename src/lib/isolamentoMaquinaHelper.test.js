import { describe, it, expect, vi, beforeEach } from "vitest";

const updateMock = vi.fn();
const sincronizarMock = vi.fn();

vi.mock("@/api/base44Client", () => ({
  base44: {
    entities: {
      Pedido: {
        update: (...args) => updateMock(...args),
      },
    },
  },
}));

vi.mock("@/lib/sincronizarOpPcpSeguro", () => ({
  sincronizarStatusOpPcp: (...args) => sincronizarMock(...args),
}));

import {
  opPertenceAtivamenteAoPainel,
  podeAutoCurarOpNoPainel,
  temFinalizacaoTerminalNoHistoricoNaMaquina,
} from "./isolamentoMaquinaHelper";
import { autoCurarFinalizacoesPendentes } from "./travaFinalizacaoHelper";

describe("isolamentoMaquinaHelper — regressao #S06928 e #S07961", () => {
  beforeEach(() => {
    updateMock.mockReset();
    sincronizarMock.mockReset();
  });

  it("Caso #S06928 (TP-40 -> BANDEJA): TP-40 nao pode exibir cronometro nem auto-curar OP rodando na BANDEJA", () => {
    const opBandejaRodando = {
      id: "op-6928-4",
      numero_pedido: "S06928",
      produto: "TELHA BANDEJA",
      maquina: "BANDEJA",
      maquina_origem: "TP - 40",
      status: "em_producao",
      historico_alteracoes: JSON.stringify([
        {
          acao: "etapa_concluida",
          acao_label: "Finalizou Telha Superior → Enviou para Bandeja",
          maquina: "TP - 40",
        },
      ]),
    };

    const travaLocalTp40 = {
      id: "op-6928-4",
      maquina: "TP - 40",
      maquina_norm: "TP40",
      status: "pendente",
    };

    expect(opPertenceAtivamenteAoPainel(opBandejaRodando, "TP - 40")).toBe(false);
    expect(opPertenceAtivamenteAoPainel(opBandejaRodando, "BANDEJA")).toBe(true);
    expect(podeAutoCurarOpNoPainel(opBandejaRodando, "TP - 40", travaLocalTp40)).toBe(false);
    expect(podeAutoCurarOpNoPainel(opBandejaRodando, "BANDEJA", travaLocalTp40)).toBe(false);
  });

  it("Caso #S07961 (TP-40 -> COLAGEM): TP-40 NUNCA pode finalizar OP que avancou para COLAGEM", () => {
    const opNaColagemEmProducao = {
      id: "op-7961",
      numero_pedido: "S07961",
      produto: "TELHA + EPS + TELHA",
      maquina: "COLAGEM",
      maquina_origem: "TP - 40",
      status: "em_producao",
      perfilacao_concluida: true,
      historico_alteracoes: JSON.stringify([
        {
          acao: "etapa_concluida",
          acao_label: "Concluiu perfilação → Enviou para Colagem",
          maquina: "TP - 40",
        },
      ]),
    };

    const opAguardandoColagem = {
      ...opNaColagemEmProducao,
      status: "aguardando_colagem",
    };

    const travaLocalTp40 = {
      id: "op-7961",
      maquina: "TP - 40",
      maquina_norm: "TP40",
      status: "aguardando_colagem",
    };

    // Isolamento estrito na TP-40
    expect(opPertenceAtivamenteAoPainel(opNaColagemEmProducao, "TP - 40")).toBe(false);
    expect(opPertenceAtivamenteAoPainel(opAguardandoColagem, "TP - 40")).toBe(false);

    // Pertence apenas ao painel da COLAGEM
    expect(opPertenceAtivamenteAoPainel(opNaColagemEmProducao, "COLAGEM")).toBe(true);
    expect(opPertenceAtivamenteAoPainel(opAguardandoColagem, "COLAGEM")).toBe(true);

    // Auto-cura na TP-40 jamais sobrescreve OP que está na COLAGEM
    expect(podeAutoCurarOpNoPainel(opNaColagemEmProducao, "TP - 40", travaLocalTp40)).toBe(false);
    expect(podeAutoCurarOpNoPainel(opAguardandoColagem, "TP - 40", travaLocalTp40)).toBe(false);

    // Mesmo se uma trava local antiga da TP-40 tivesse status "finalizado", NÃO pode matar a COLAGEM
    const travaLocalAntigaErrada = {
      id: "op-7961",
      maquina: "TP - 40",
      maquina_norm: "TP40",
      status: "finalizado",
    };
    expect(podeAutoCurarOpNoPainel(opNaColagemEmProducao, "TP - 40", travaLocalAntigaErrada)).toBe(false);
    expect(podeAutoCurarOpNoPainel(opAguardandoColagem, "COLAGEM", travaLocalAntigaErrada)).toBe(false);
  });

  it("etapa_concluida nunca e confundida com finalizacao terminal no historico", () => {
    const opEtapa = {
      id: "op-1",
      maquina: "TP - 40",
      status: "em_producao",
      historico_alteracoes: JSON.stringify([
        {
          acao: "etapa_concluida",
          acao_label: "Concluiu perfilação → Enviou para Colagem",
          maquina: "TP - 40",
        },
      ]),
    };

    expect(temFinalizacaoTerminalNoHistoricoNaMaquina(opEtapa, "TP - 40")).toBe(false);
    expect(podeAutoCurarOpNoPainel(opEtapa, "TP - 40", null)).toBe(false);
  });

  it("permite auto-cura legitima quando a OP simples ainda esta na TP-40 e tem finalizacao terminal da TP-40", () => {
    const opSimplesTp40 = {
      id: "op-simples-1",
      numero_pedido: "S08100",
      produto: "TELHA",
      maquina: "TP - 40",
      status: "em_producao",
    };

    const travaLocalValida = {
      id: "op-simples-1",
      maquina: "TP - 40",
      maquina_norm: "TP40",
      status: "finalizado",
    };

    expect(opPertenceAtivamenteAoPainel(opSimplesTp40, "TP - 40")).toBe(true);
    expect(podeAutoCurarOpNoPainel(opSimplesTp40, "TP - 40", travaLocalValida)).toBe(true);
  });

  it("autoCurarFinalizacoesPendentes respeita isolamento por maquina e nunca sobrescreve aguardando_colagem", async () => {
    const storageMap = new Map();
    globalThis.window = {
      localStorage: {
        getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
        setItem: (k, v) => storageMap.set(k, String(v)),
      },
    };
    globalThis.localStorage = globalThis.window.localStorage;

    storageMap.set(
      "ajl_trava_ops_finalizadas_v1",
      JSON.stringify({
        "op-colagem": {
          id: "op-colagem",
          maquina: "TP - 40",
          maquina_norm: "TP40",
          status: "finalizado",
          timestamp: Date.now(),
        },
        "op-tp40-legit": {
          id: "op-tp40-legit",
          maquina: "TP - 40",
          maquina_norm: "TP40",
          status: "finalizado",
          operador: "Ramon",
          timestamp: Date.now(),
        },
      })
    );

    updateMock.mockResolvedValue({ id: "op-tp40-legit", maquina: "TP - 40", status: "finalizado" });
    sincronizarMock.mockResolvedValue(undefined);

    const curadas = await autoCurarFinalizacoesPendentes(
      [
        {
          id: "op-colagem",
          numero_pedido: "S07961",
          maquina: "COLAGEM",
          maquina_origem: "TP - 40",
          status: "aguardando_colagem",
        },
        {
          id: "op-tp40-legit",
          numero_pedido: "S08100",
          maquina: "TP - 40",
          status: "em_producao",
        },
      ],
      "TP - 40"
    );

    expect(curadas).toBe(1);
    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(updateMock.mock.calls[0][0]).toBe("op-tp40-legit");
    expect(sincronizarMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: "op-tp40-legit", status: "finalizado" }),
      "Ramon",
      { maquinaPainel: "TP - 40" }
    );

    delete globalThis.window;
    delete globalThis.localStorage;
  });
});
