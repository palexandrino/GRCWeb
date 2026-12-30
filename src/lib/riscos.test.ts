import { describe, expect, it } from "vitest";
import { aceiteVencido, aceiteVigente, nivelRisco, riscoCriarSchema, validarResidual, validarValidadeAceite } from "./riscos";

const base = {
  titulo: "Vazamento de dados de clientes",
  ativo: "Base de clientes",
  ameaca: "Acesso indevido por credencial vazada",
  probabilidade: 4,
  impacto: 5,
  responsavelEmail: "Dono@Exemplo.test",
  proximaRevisao: "2027-06-30",
};

describe("nível do risco (matriz 5×5)", () => {
  it("classifica as faixas", () => {
    expect(nivelRisco(1, 4)).toEqual({ pontuacao: 4, nivel: "BAIXO" });
    expect(nivelRisco(1, 5).nivel).toBe("MEDIO");
    expect(nivelRisco(3, 3).nivel).toBe("MEDIO");
    expect(nivelRisco(2, 5).nivel).toBe("ALTO");
    expect(nivelRisco(4, 4).nivel).toBe("ALTO");
    expect(nivelRisco(4, 5)).toEqual({ pontuacao: 20, nivel: "CRITICO" });
    expect(nivelRisco(5, 5)).toEqual({ pontuacao: 25, nivel: "CRITICO" });
  });
});

describe("validação do risco", () => {
  it("aplica padrões e normaliza o e-mail", () => {
    const r = riscoCriarSchema.safeParse(base);
    expect(r.success && r.data.tratamento).toBe("MITIGAR");
    expect(r.success && r.data.status).toBe("ABERTO");
    expect(r.success && r.data.responsavelEmail).toBe("dono@exemplo.test");
  });

  it("recusa escala fora de 1 a 5", () => {
    expect(riscoCriarSchema.safeParse({ ...base, impacto: 6 }).success).toBe(false);
    expect(riscoCriarSchema.safeParse({ ...base, probabilidade: 0 }).success).toBe(false);
  });

  it("residual: os dois juntos e nunca maior que o inerente", () => {
    expect(riscoCriarSchema.safeParse({ ...base, probabilidadeResidual: 2 }).success).toBe(false);
    expect(riscoCriarSchema.safeParse({ ...base, probabilidadeResidual: 2, impactoResidual: 3 }).success).toBe(true);
    expect(validarResidual({ probabilidade: 2, impacto: 2, probabilidadeResidual: 3, impactoResidual: 3 })).toMatch(/maior/);
  });
});

describe("aceite de risco", () => {
  const agora = new Date("2027-01-10T12:00:00Z");
  it("vigente = não revogado e dentro da validade", () => {
    const aceites = [
      { validoAte: "2027-01-01T00:00:00Z", revogadoEm: null },
      { validoAte: "2027-12-31T00:00:00Z", revogadoEm: "2027-01-05T00:00:00Z" },
    ];
    expect(aceiteVigente(aceites, agora)).toBeUndefined();
    expect(aceiteVencido(aceites, agora)).toBe(true);
    expect(aceiteVigente([{ validoAte: "2027-03-01T00:00:00Z", revogadoEm: null }], agora)).toBeDefined();
  });

  it("validade entre amanhã e 12 meses", () => {
    expect(validarValidadeAceite(new Date("2027-01-10T18:00:00Z"), agora)).toMatch(/futura/);
    expect(validarValidadeAceite(new Date("2027-07-10T00:00:00Z"), agora)).toBeNull();
    expect(validarValidadeAceite(new Date("2028-03-01T00:00:00Z"), agora)).toMatch(/12 meses/);
  });
});
