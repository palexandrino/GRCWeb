import { describe, expect, it } from "vitest";
import { bloqueioEncerramento, montarLinhaDoTempo, prazoPadrao, prazoVencido, testeCriarSchema } from "./achados";

const agora = new Date("2026-12-31T12:00:00Z");

describe("prazos de achados", () => {
  it("prazo padrão cresce com a severidade menor", () => {
    expect(prazoPadrao("CRITICA", agora).toISOString().slice(0, 10)).toBe("2027-01-07");
    expect(prazoPadrao("BAIXA", agora).getTime()).toBeGreaterThan(prazoPadrao("ALTA", agora).getTime());
  });

  it("vencido só enquanto estiver aberto", () => {
    expect(prazoVencido({ prazo: "2026-12-30T00:00:00Z", status: "ABERTO" }, agora)).toBe(true);
    expect(prazoVencido({ prazo: "2026-12-30T00:00:00Z", status: "ENCERRADO" }, agora)).toBe(false);
    expect(prazoVencido({ prazo: "2026-12-30T00:00:00Z", concluidaEm: "2026-12-29T00:00:00Z" }, agora)).toBe(false);
    expect(prazoVencido({ prazo: "2027-01-02T00:00:00Z", status: "ABERTO" }, agora)).toBe(false);
  });
});

describe("encerramento", () => {
  it("exige plano com todas as ações concluídas", () => {
    expect(bloqueioEncerramento([])).toMatch(/ao menos uma ação/);
    expect(bloqueioEncerramento([{ concluidaEm: null }, { concluidaEm: new Date() }])).toMatch(/1 ação pendente/);
    expect(bloqueioEncerramento([{ concluidaEm: new Date() }])).toBeNull();
  });
});

describe("teste de controle", () => {
  const base = { resultado: "PASSOU", metodo: "INSPECAO", procedimento: "Inspeção de 25 contas", conclusao: "Todas com MFA ativo" };

  it("recusa período invertido ou futuro", () => {
    expect(testeCriarSchema.safeParse({ ...base, periodoInicio: "2026-10-01", periodoFim: "2026-09-01" }).success).toBe(false);
    expect(testeCriarSchema.safeParse({ ...base, periodoInicio: "2099-01-01", periodoFim: "2099-02-01" }).success).toBe(false);
    expect(testeCriarSchema.safeParse({ ...base, periodoInicio: "2026-10-01", periodoFim: "2026-12-31" }).success).toBe(true);
  });

  it("exige procedimento e conclusão descritos", () => {
    expect(testeCriarSchema.safeParse({ ...base, conclusao: "ok", periodoInicio: "2026-10-01", periodoFim: "2026-12-31" }).success).toBe(false);
  });
});

describe("linha do tempo", () => {
  it("junta evidências, testes, achados e riscos do mais recente para o mais antigo", () => {
    const d = (s: string) => new Date(s);
    const eventos = montarLinhaDoTempo({
      evidencias: [
        { id: "e1", nomeArquivo: "mfa.pdf", descricao: null, dataUpload: d("2026-10-01"), status: "ATIVA", revisadoEm: d("2026-10-02"), parecer: "ok", enviadoPor: { nome: "Ana" }, revisadoPor: { nome: "Bia" } },
      ],
      testes: [{ id: "t1", resultado: "FALHOU", metodo: "REEXECUCAO", conclusao: "2 contas sem MFA", periodoInicio: d("2026-10-01"), periodoFim: d("2026-12-31"), criadoEm: d("2026-11-10"), executadoPor: { nome: "Bia" } }],
      achados: [
        {
          id: "a1", titulo: "Teste reprovado", severidade: "ALTA", origem: "TESTE", criadoEm: d("2026-11-10T00:00:01Z"), encerradoEm: d("2026-12-01"), conclusao: "Reteste ok",
          criadoPor: { nome: "Bia" }, encerradoPor: { nome: "Bia" }, acoes: [{ descricao: "Ativar MFA", concluidaEm: d("2026-11-20"), observacao: "feito", concluidaPor: { nome: "Ana" } }],
        },
      ],
      riscos: [{ vinculadoEm: d("2026-09-01"), risco: { id: "r1", titulo: "Conta tomada" } }],
    });
    expect(eventos.map((e) => e.tipo)).toEqual([
      "ACHADO_ENCERRADO",
      "ACAO_CONCLUIDA",
      "ACHADO_ABERTO",
      "TESTE",
      "EVIDENCIA_DECIDIDA",
      "EVIDENCIA_ENVIADA",
      "RISCO_VINCULADO",
    ]);
    expect(eventos.find((e) => e.tipo === "TESTE")?.tom).toBe("erro");
  });
});
