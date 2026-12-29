import { describe, expect, it } from "vitest";
import { controleCriarSchema, envioEvidenciaSchema, idSchema, revisaoEvidenciaSchema } from "./validacao";

describe("validação", () => {
  it("idSchema aceita cuid e recusa caracteres de caminho ou SQL", () => {
    expect(idSchema.safeParse("ckx1a2b3c4d5e6f7g8").success).toBe(true);
    for (const ruim of ["../etc/passwd", "1 OR 1=1", "", "a".repeat(65), "id;drop"]) {
      expect(idSchema.safeParse(ruim).success).toBe(false);
    }
  });

  it("rejeição exige parecer de pelo menos 10 caracteres; aprovação não", () => {
    expect(revisaoEvidenciaSchema.safeParse({ decisao: "REJEITAR", parecer: "curto" }).success).toBe(false);
    expect(revisaoEvidenciaSchema.safeParse({ decisao: "REJEITAR", parecer: "Arquivo ilegível, reenviar." }).success).toBe(true);
    expect(revisaoEvidenciaSchema.safeParse({ decisao: "APROVAR" }).success).toBe(true);
    expect(revisaoEvidenciaSchema.safeParse({ decisao: "APAGAR" }).success).toBe(false);
  });

  it("envio de evidência exige descrição com 10 a 1000 caracteres", () => {
    const base = { controleId: "ckx1a2b3c4d5e6f7g8" };
    expect(envioEvidenciaSchema.safeParse({ ...base, descricao: "pouco" }).success).toBe(false);
    expect(envioEvidenciaSchema.safeParse({ ...base, descricao: "x".repeat(1001) }).success).toBe(false);
    expect(envioEvidenciaSchema.safeParse({ ...base, descricao: "Print da política de senha" }).success).toBe(true);
  });

  it("controle normaliza o e-mail e limita a periodicidade", () => {
    const ok = controleCriarSchema.safeParse({
      nome: "Revisão de acessos",
      responsavelEmail: "  Pessoa@Exemplo.COM ",
      periodicidadeDias: "90",
      proximaRevisao: "2027-01-31",
    });
    expect(ok.success && ok.data.responsavelEmail).toBe("pessoa@exemplo.com");
    expect(
      controleCriarSchema.safeParse({ nome: "x", responsavelEmail: "a@b.co", periodicidadeDias: 0, proximaRevisao: "2027-01-31" }).success
    ).toBe(false);
  });
});
