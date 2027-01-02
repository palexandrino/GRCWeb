import { describe, expect, it } from "vitest";
import { comHashSchema, percentualAdesao, politicaCriarSchema, proximaRevisao, rascunhoEditarSchema, revisaoVencida } from "./politicas";
import { hashTexto } from "./politicas-servidor";

describe("políticas", () => {
  it("próxima revisão e revisão vencida", () => {
    const aprov = new Date("2026-01-10T12:00:00Z");
    expect(proximaRevisao(aprov, 365).toISOString()).toBe("2027-01-10T12:00:00.000Z");
    expect(revisaoVencida(aprov, 365, new Date("2027-01-02T00:00:00Z"))).toBe(false);
    expect(revisaoVencida(aprov, 365, new Date("2027-01-11T00:00:00Z"))).toBe(true);
    expect(revisaoVencida(null, 365)).toBe(false);
  });
  it("adesão em % inteiro, sem passar de 100", () => {
    expect(percentualAdesao(2, 3)).toBe(67);
    expect(percentualAdesao(0, 0)).toBeNull();
    expect(percentualAdesao(5, 4)).toBe(100);
  });
  it("validação: código, texto mínimo, campos a mais e hash", () => {
    const ok = { codigo: "POL-SI-001", titulo: "Segurança da Informação", conteudo: "Texto da política com mais de vinte caracteres." };
    expect(politicaCriarSchema.safeParse(ok).data).toMatchObject({ periodicidadeRevisaoDias: 365, controles: [] });
    expect(politicaCriarSchema.safeParse({ ...ok, codigo: "POL SI" }).success).toBe(false);
    expect(politicaCriarSchema.safeParse({ ...ok, codigo: "-x" }).success).toBe(false);
    expect(politicaCriarSchema.safeParse({ ...ok, conteudo: "curto" }).success).toBe(false);
    expect(politicaCriarSchema.safeParse({ ...ok, status: "VIGENTE" }).success).toBe(false);
    expect(politicaCriarSchema.safeParse({ ...ok, periodicidadeRevisaoDias: 10 }).success).toBe(false);
    expect(rascunhoEditarSchema.safeParse({ conteudo: "x".repeat(100_001) }).success).toBe(false);
    expect(comHashSchema.safeParse({ hash: "a".repeat(64) }).success).toBe(true);
    expect(comHashSchema.safeParse({ hash: "A".repeat(64) }).success).toBe(false);
    expect(comHashSchema.safeParse({}).success).toBe(false);
  });
  it("hash do texto em UTF-8 (o mesmo que o banco calcula)", () => {
    expect(hashTexto("teste")).toBe("46070d4bf934fb0d4b06d9e2c46e346944e322444900a435d7d9a95e6d7435f5");
  });
});
