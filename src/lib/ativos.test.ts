import { describe, expect, it } from "vitest";
import { biaVencida, criticidadeDaBia } from "./ativos";

describe("BIA", () => {
  it("maior impacto manda; RTO curto sobe para pelo menos alta; sem BIA, sem criticidade", () => {
    expect(criticidadeDaBia({ rtoHoras: 72, rpoHoras: 24, impactoFinanceiro: 2, impactoOperacional: 1, impactoLegal: 1, impactoReputacional: 2 })).toBe("BAIXA");
    expect(criticidadeDaBia({ rtoHoras: 72, rpoHoras: 24, impactoFinanceiro: 3, impactoOperacional: 1, impactoLegal: 1, impactoReputacional: 2 })).toBe("MEDIA");
    expect(criticidadeDaBia({ rtoHoras: 2, rpoHoras: 1, impactoFinanceiro: 1, impactoOperacional: 1, impactoLegal: 1, impactoReputacional: 1 })).toBe("ALTA");
    expect(criticidadeDaBia({ rtoHoras: 48, rpoHoras: 8, impactoFinanceiro: 1, impactoOperacional: 5, impactoLegal: 1, impactoReputacional: 1 })).toBe("CRITICA");
    expect(criticidadeDaBia({ rtoHoras: null, rpoHoras: null, impactoFinanceiro: null, impactoOperacional: null, impactoLegal: null, impactoReputacional: null })).toBeNull();
  });

  it("vence depois de 365 dias", () => {
    const agora = new Date("2027-06-01T00:00:00Z");
    expect(biaVencida("2026-05-01T00:00:00Z", agora)).toBe(true);
    expect(biaVencida("2026-07-01T00:00:00Z", agora)).toBe(false);
    expect(biaVencida(null, agora)).toBe(false);
  });
});
