import { describe, it, expect } from "vitest";
import {
  SCRAP_PILLARS,
  SCRAP_THRESHOLDS,
  REWORK_CATEGORIES,
  normalizarMotivoRetrabalho,
} from "./scrapMethod";

describe("scrapMethod — Núcleo SCRAP & Lean Manufacturing", () => {
  it("define os 5 pilares SCRAP em ordem S-C-R-A-P com metadados imutáveis", () => {
    expect(SCRAP_PILLARS).toHaveLength(5);
    expect(SCRAP_PILLARS.map((p) => p.key)).toEqual(["S", "C", "R", "A", "P"]);
    expect(Object.isFrozen(SCRAP_PILLARS)).toBe(true);

    for (const pillar of SCRAP_PILLARS) {
      expect(Object.isFrozen(pillar)).toBe(true);
      expect(pillar.letra).toBe(pillar.key);
      expect(typeof pillar.tituloPt).toBe("string");
      expect(pillar.tituloPt.length).toBeGreaterThan(3);
      expect(typeof pillar.tituloEn).toBe("string");
      expect(typeof pillar.principioLean).toBe("string");
      expect(typeof pillar.resumo).toBe("string");
      expect(Array.isArray(pillar.indicadoresChave)).toBe(true);
      expect(pillar.indicadoresChave.length).toBeGreaterThan(0);
    }
  });

  it("expõe thresholds numéricos congelados alinhados às regras operacionais", () => {
    expect(Object.isFrozen(SCRAP_THRESHOLDS)).toBe(true);
    expect(SCRAP_THRESHOLDS).toEqual({
      CACAMBA_ATENCAO_PCT: 70,
      CACAMBA_CRITICA_PCT: 85,
      BALANCA_TOLERANCIA_PCT: 5,
      AUTONOMIA_CRITICA_DIAS: 3,
      AUTONOMIA_ATENCAO_DIAS: 7,
      DESVIO_CONSUMO_ALERTA_PCT: 10,
      OEE_CLASSE_MUNDIAL_PCT: 85,
      NAVALHA_ATENCAO_PCT: 80,
    });
  });

  it("define as 7 categorias padronizadas de retrabalho com pilares 6M", () => {
    expect(REWORK_CATEGORIES).toHaveLength(7);
    expect(REWORK_CATEGORIES.map((c) => c.codigo)).toEqual([
      "ERR_MEDIDA_DOBRA",
      "CORTE_NAVALHA_GASTA",
      "MATERIAL_ESPESSURA",
      "ERRO_PROGRAMACAO",
      "DEFEITO_MATERIA_PRIMA",
      "DANO_MANUSEIO",
      "OUTROS",
    ]);
    for (const cat of REWORK_CATEGORIES) {
      expect(Object.isFrozen(cat)).toBe(true);
      expect(cat.label.length).toBeGreaterThan(0);
      expect(cat.pilar6M.length).toBeGreaterThan(0);
    }
  });

  it("normaliza entradas vazias, nulas ou apenas espaços para 'Não especificado'", () => {
    expect(normalizarMotivoRetrabalho("")).toEqual({
      codigo: "OUTROS",
      label: "Não especificado",
      chave: "NAO_ESPECIFICADO",
      pilar6M: "Outro",
      original: "",
    });
    expect(normalizarMotivoRetrabalho(null).chave).toBe("NAO_ESPECIFICADO");
    expect(normalizarMotivoRetrabalho(undefined).chave).toBe("NAO_ESPECIFICADO");
    expect(normalizarMotivoRetrabalho("   \t\n  ").label).toBe("Não especificado");
  });

  it("normaliza variações de acento, caixa e código para categorias SCRAP", () => {
    const a = normalizarMotivoRetrabalho("erro medida");
    const b = normalizarMotivoRetrabalho("Erro Medida ");
    const c = normalizarMotivoRetrabalho("ERR_MEDIDA_DOBRA");
    const d = normalizarMotivoRetrabalho("Ângulo fora da dobra");

    expect(a.codigo).toBe("ERR_MEDIDA_DOBRA");
    expect(b.codigo).toBe("ERR_MEDIDA_DOBRA");
    expect(c.codigo).toBe("ERR_MEDIDA_DOBRA");
    expect(d.codigo).toBe("ERR_MEDIDA_DOBRA");
    expect(a.chave).toBe(b.chave);
    expect(a.pilar6M).toBe("Método");

    const nav = normalizarMotivoRetrabalho("Navalha gasta na guilhotina");
    expect(nav.codigo).toBe("CORTE_NAVALHA_GASTA");
    expect(nav.pilar6M).toBe("Máquina");

    const mat = normalizarMotivoRetrabalho("Espessura divergente da OP");
    expect(mat.codigo).toBe("MATERIAL_ESPESSURA");
    expect(mat.pilar6M).toBe("Material");

    const prog = normalizarMotivoRetrabalho("Programação CNC incorreta");
    expect(prog.codigo).toBe("ERRO_PROGRAMACAO");

    const mp = normalizarMotivoRetrabalho("Oxidação na bobina");
    expect(mp.codigo).toBe("DEFEITO_MATERIA_PRIMA");

    const man = normalizarMotivoRetrabalho("Arranhão durante transporte");
    expect(man.codigo).toBe("DANO_MANUSEIO");
    expect(man.pilar6M).toBe("Mão de Obra");
  });

  it("agrupa motivos customizados de forma consistente ignorando acentos e espaços extras", () => {
    const m1 = normalizarMotivoRetrabalho("falta de energia elétrica  ");
    const m2 = normalizarMotivoRetrabalho("  Falta de   Energia Eletrica");

    expect(m1.codigo).toBe("OUTROS");
    expect(m1.label).toBe("Falta de energia elétrica");
    expect(m1.chave).toBe(m2.chave);
    expect(m1.chave).toBe("CUSTOM:falta de energia eletrica");
  });
});
