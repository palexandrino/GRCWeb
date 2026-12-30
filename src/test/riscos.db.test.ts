/**
 * Registro de riscos contra PostgreSQL real: papéis, regra do residual, vínculo com controles,
 * aceite com validade e segregação de funções, revogação e trilha de auditoria.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const sessaoAtual: { id?: string } = {};
vi.mock("next-auth/jwt", () => ({
  getToken: async () => (sessaoAtual.id ? { id: sessaoAtual.id, iat: Math.floor(Date.now() / 1000) } : null),
}));

process.env.NEXTAUTH_SECRET ??= "teste-somente-local-nao-usar-em-producao-000";

const { prisma } = await import("@/lib/prisma");
const riscos = await import("@/app/api/riscos/route");
const risco = await import("@/app/api/riscos/[id]/route");
const aceite = await import("@/app/api/riscos/[id]/aceite/route");
const { criarControle, criarUsuario, requisicao } = await import("./apoio-db");

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const emDias = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();

const dadosRisco = (extra: Record<string, unknown> = {}) => ({
  titulo: "Indisponibilidade do gateway de pagamento",
  ativo: "Gateway de pagamento",
  ameaca: "Falha do provedor de nuvem",
  probabilidade: 3,
  impacto: 5,
  responsavelEmail: "dono@exemplo.test",
  proximaRevisao: emDias(90),
  ...extra,
});

async function criarRiscoComo(usuarioId: string, extra: Record<string, unknown> = {}) {
  sessaoAtual.id = usuarioId;
  const r = await riscos.POST(requisicao("/api/riscos", dadosRisco(extra)));
  return { status: r.status, json: await r.json() };
}

beforeEach(() => {
  sessaoAtual.id = undefined;
  delete process.env.EVIDENCIA_AUTOAPROVACAO;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("cadastro de riscos", () => {
  it("USER lê mas não cadastra; AUDITOR cadastra com vínculo a controles e log", async () => {
    sessaoAtual.id = (await criarUsuario("USER")).id;
    expect((await riscos.GET(requisicao("/api/riscos"))).status).toBe(200);
    expect((await riscos.POST(requisicao("/api/riscos", dadosRisco()))).status).toBe(403);

    const auditor = await criarUsuario("AUDITOR");
    const controle = await criarControle();
    const r = await criarRiscoComo(auditor.id, { controlesIds: [controle.id], probabilidadeResidual: 2, impactoResidual: 3 });
    expect(r.status).toBe(201);
    expect(r.json.data.controles[0].controle.id).toBe(controle.id);
    expect(r.json.data.criadoPor.id).toBe(auditor.id);
    expect(await prisma.logAtividade.findFirst({ where: { usuarioId: auditor.id, acao: "CREATE_RISCO" } })).not.toBeNull();
  });

  it("recusa residual maior que o inerente, inclusive na edição parcial", async () => {
    const auditor = await criarUsuario("AUDITOR");
    expect((await criarRiscoComo(auditor.id, { probabilidade: 2, impacto: 2, probabilidadeResidual: 3, impactoResidual: 3 })).status).toBe(400);

    const ok = await criarRiscoComo(auditor.id, { probabilidade: 3, impacto: 3, probabilidadeResidual: 2, impactoResidual: 2 });
    const r = await risco.PUT(requisicao(`/api/riscos/${ok.json.data.id}`, { probabilidade: 1, impacto: 1 }, "PUT"), ctx(ok.json.data.id));
    expect(r.status).toBe(400);
  });

  it("reavaliação fica registrada na trilha; só ADMIN exclui", async () => {
    const auditor = await criarUsuario("AUDITOR");
    const criado = await criarRiscoComo(auditor.id);
    const id = criado.json.data.id;

    const r = await risco.PUT(requisicao(`/api/riscos/${id}`, { probabilidadeResidual: 1, impactoResidual: 5 }, "PUT"), ctx(id));
    expect(r.status).toBe(200);
    const log = await prisma.logAtividade.findFirst({ where: { usuarioId: auditor.id, acao: "UPDATE_RISCO" }, orderBy: { seq: "desc" } });
    expect(log?.detalhes).toContain("residual -×- → 1×5");

    expect((await risco.DELETE(requisicao(`/api/riscos/${id}`, undefined, "DELETE"), ctx(id))).status).toBe(403);
    sessaoAtual.id = (await criarUsuario("ADMIN")).id;
    expect((await risco.DELETE(requisicao(`/api/riscos/${id}`, undefined, "DELETE"), ctx(id))).status).toBe(200);
  });
});

describe("aceite de risco", () => {
  it("só ADMIN aprova, e quem registrou o risco não aprova o próprio aceite", async () => {
    const admin = await criarUsuario("ADMIN");
    const doAdmin = await criarRiscoComo(admin.id);
    const id = doAdmin.json.data.id;
    const corpo = { justificativa: "Custo de mitigação maior que o impacto esperado no ano.", validoAte: emDias(180) };

    sessaoAtual.id = (await criarUsuario("AUDITOR")).id;
    expect((await aceite.POST(requisicao(`/api/riscos/${id}/aceite`, corpo), ctx(id))).status).toBe(403);

    sessaoAtual.id = admin.id;
    const proprio = await aceite.POST(requisicao(`/api/riscos/${id}/aceite`, corpo), ctx(id));
    expect(proprio.status).toBe(403);

    sessaoAtual.id = (await criarUsuario("ADMIN")).id;
    const outro = await aceite.POST(requisicao(`/api/riscos/${id}/aceite`, corpo), ctx(id));
    expect(outro.status).toBe(201);
    const json = await outro.json();
    expect(json.data.tratamento).toBe("ACEITAR");
    expect(json.data.aceites).toHaveLength(1);
  });

  it("validade de no máximo 12 meses e um aceite vigente por vez", async () => {
    const auditor = await criarUsuario("AUDITOR");
    const { json } = await criarRiscoComo(auditor.id);
    const id = json.data.id;
    sessaoAtual.id = (await criarUsuario("ADMIN")).id;
    const just = "Risco residual dentro do apetite aprovado pela diretoria.";

    expect((await aceite.POST(requisicao(`/api/riscos/${id}/aceite`, { justificativa: just, validoAte: emDias(400) }), ctx(id))).status).toBe(400);
    expect((await aceite.POST(requisicao(`/api/riscos/${id}/aceite`, { justificativa: "curta", validoAte: emDias(30) }), ctx(id))).status).toBe(400);
    expect((await aceite.POST(requisicao(`/api/riscos/${id}/aceite`, { justificativa: just, validoAte: emDias(30) }), ctx(id))).status).toBe(201);
    expect((await aceite.POST(requisicao(`/api/riscos/${id}/aceite`, { justificativa: just, validoAte: emDias(60) }), ctx(id))).status).toBe(409);
  });

  it("revogar guarda autor e motivo, sem apagar o histórico, e não revoga duas vezes", async () => {
    const auditor = await criarUsuario("AUDITOR");
    const { json } = await criarRiscoComo(auditor.id);
    const id = json.data.id;
    const admin = await criarUsuario("ADMIN");
    sessaoAtual.id = admin.id;
    await aceite.POST(requisicao(`/api/riscos/${id}/aceite`, { justificativa: "Aceito até a troca do fornecedor no 2º trimestre.", validoAte: emDias(90) }), ctx(id));

    const rev = await aceite.PATCH(requisicao(`/api/riscos/${id}/aceite`, { motivo: "Fornecedor teve incidente grave." }, "PATCH"), ctx(id));
    expect(rev.status).toBe(200);
    const aceites = await prisma.aceiteRisco.findMany({ where: { riscoId: id } });
    expect(aceites).toHaveLength(1);
    expect(aceites[0].revogadoPorId).toBe(admin.id);
    expect(aceites[0].motivoRevogacao).toContain("incidente");
    expect((await prisma.risco.findUniqueOrThrow({ where: { id } })).tratamento).toBe("MITIGAR");

    expect((await aceite.PATCH(requisicao(`/api/riscos/${id}/aceite`, { motivo: "Segunda tentativa de revogar." }, "PATCH"), ctx(id))).status).toBe(409);
  });
});

describe("integridade no banco", () => {
  it("a escala 1–5 vale também para escrita direta no banco", async () => {
    await expect(
      prisma.risco.create({
        data: { titulo: "x", ativo: "x", ameaca: "x", probabilidade: 9, impacto: 1, responsavelEmail: "a@exemplo.test", proximaRevisao: new Date() },
      })
    ).rejects.toThrow();
  });
});
