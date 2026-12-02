import { describe, it, expect, vi } from "vitest";

vi.mock("@/api/base44Client", () => ({
  base44: {
    auth: {
      me: vi.fn().mockResolvedValue({ full_name: "Renan Fonseca", email: "renan@ajlferroeaco.com.br" }),
    },
  },
}));

import {
  parseDataHoraUtcSegura,
  formatarDataHoraBrasilia,
  formatarLoginUsuario,
  formatarOperadorComLogin,
  anexarLogAuditoriaPcp,
  obterLoginUsuarioAtual,
} from "./auditoriaHistoricoPcpHelper";

describe("Horário de Brasília e correção do bug UTC sem Z (+3h)", () => {
  it("converte timestamp UTC sem sufixo Z (ex: updated_date do Base44) corretamente para Brasília (UTC-3)", () => {
    // 19:17 UTC deve aparecer como 16:17 em Brasília (NUNCA 19:17!)
    expect(formatarDataHoraBrasilia("2026-12-01T19:17:00")).toBe("01/12/2026 às 16:17");
    expect(formatarDataHoraBrasilia("2026-12-01 19:17:00.123")).toBe("01/12/2026 às 16:17");
    expect(formatarDataHoraBrasilia("2026-12-01T19:17:00Z")).toBe("01/12/2026 às 16:17");
  });

  it("respeita offset explícito quando presente e não inventa hora para YYYY-MM-DD", () => {
    expect(formatarDataHoraBrasilia("2026-12-01T16:17:00-03:00")).toBe("01/12/2026 às 16:17");
    expect(formatarDataHoraBrasilia("2026-12-01")).toBe("01/12/2026");
    expect(parseDataHoraUtcSegura("2026-12-01").somenteData).toBe(true);
  });

  it("retorna texto explícito quando não há timestamp real (sem inventar horário)", () => {
    expect(formatarDataHoraBrasilia(null)).toBe("Horário não registrado");
    expect(formatarDataHoraBrasilia("")).toBe("Horário não registrado");
  });
});

describe("Formatação automática de login e auditoria PCP", () => {
  it("formata Nome Completo (email) corretamente", () => {
    expect(
      formatarLoginUsuario({ full_name: "Renan Fonseca", email: "renan@ajlferroeaco.com.br" })
    ).toBe("Renan Fonseca (renan@ajlferroeaco.com.br)");
    expect(formatarLoginUsuario({ email: "pcp@ajl.com.br" })).toBe("pcp@ajl.com.br");
    expect(formatarLoginUsuario(null)).toBe("Usuário não identificado");
  });

  it("combina operador de máquina com login do terminal e ignora labels genéricos", () => {
    expect(
      formatarOperadorComLogin("João Silva", { full_name: "Tablet TP40", email: "tp40@ajl.com" })
    ).toBe("João Silva · Login: Tablet TP40 (tp40@ajl.com)");

    // Quando o operador informado é genérico ("Gestor PCP"), prioriza o login real sem poluir
    expect(
      formatarOperadorComLogin("Gestor PCP", { full_name: "Marco Viana", email: "marco@ajl.com" })
    ).toBe("Marco Viana (marco@ajl.com)");
  });

  it("anexa entrada estruturada com origem no historico_log preservando entradas anteriores", () => {
    const inicial = JSON.stringify([
      { data: "2026-11-26T14:14:00Z", usuario: "Marco Viana", acao: "distribuicao", detalhes: "1 OP" },
    ]);
    const atualizado = JSON.parse(
      anexarLogAuditoriaPcp(inicial, {
        data: "2026-12-01T19:17:00Z",
        acao: "conclusao_manual_pcp",
        usuario: "Renan Fonseca (renan@ajl.com)",
        origem: "Central PCP (100%)",
        detalhes: "Finalizado manualmente.",
      })
    );
    expect(atualizado).toHaveLength(2);
    expect(atualizado[1].usuario).toBe("Renan Fonseca (renan@ajl.com)");
    expect(atualizado[1].origem).toBe("Central PCP (100%)");
    expect(atualizado[1].acao).toBe("conclusao_manual_pcp");
  });

  it("puxa automaticamente o login autenticado via base44.auth.me quando userProp não é passado", async () => {
    const res = await obterLoginUsuarioAtual(null);
    expect(res.label).toBe("Renan Fonseca (renan@ajlferroeaco.com.br)");
  });
});
