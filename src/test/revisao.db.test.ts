/**
 * Fluxo de aprovação de evidências contra PostgreSQL real:
 * papel exigido, segregação de funções, troca condicional de status e trilha de auditoria.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

// A sessão do NextAuth é simulada: o teste escolhe qual usuário "está logado"
const sessaoAtual: { id?: string; iat?: number } = {};
vi.mock("next-auth/jwt", () => ({
  getToken: async () => (sessaoAtual.id ? { id: sessaoAtual.id, iat: sessaoAtual.iat ?? Math.floor(Date.now() / 1000) } : null),
}));

process.env.NEXTAUTH_SECRET ??= "teste-somente-local-nao-usar-em-producao-000";

const { prisma } = await import("@/lib/prisma");
const { POST: revisar } = await import("@/app/api/evidencias/[id]/revisao/route");
const { GET: listarLogs } = await import("@/app/api/admin/logs/route");
const { criarControle, criarEvidencia, criarUsuario, requisicao } = await import("./apoio-db");

function entrarComo(id: string | undefined, iat?: number) {
  sessaoAtual.id = id;
  sessaoAtual.iat = iat;
}

async function chamarRevisao(evidenciaId: string, corpo: unknown) {
  const resposta = await revisar(requisicao(`/api/evidencias/${evidenciaId}/revisao`, corpo), {
    params: Promise.resolve({ id: evidenciaId }),
  });
  return { status: resposta.status, json: await resposta.json() };
}

beforeEach(() => {
  entrarComo(undefined);
  delete process.env.EVIDENCIA_AUTOAPROVACAO;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("revisão de evidência", () => {
  it("sem sessão devolve 401 e USER devolve 403", async () => {
    const remetente = await criarUsuario("USER");
    const controle = await criarControle();
    const ev = await criarEvidencia(controle.id, remetente.id);

    expect((await chamarRevisao(ev.id, { decisao: "APROVAR" })).status).toBe(401);

    entrarComo((await criarUsuario("USER")).id);
    expect((await chamarRevisao(ev.id, { decisao: "APROVAR" })).status).toBe(403);
    expect((await prisma.evidencia.findUniqueOrThrow({ where: { id: ev.id } })).status).toBe("EM_ANALISE");
  });

  it("quem enviou não aprova o próprio envio, nem sendo ADMIN", async () => {
    const admin = await criarUsuario("ADMIN");
    const controle = await criarControle();
    const ev = await criarEvidencia(controle.id, admin.id);

    entrarComo(admin.id);
    const r = await chamarRevisao(ev.id, { decisao: "APROVAR" });
    expect(r.status).toBe(403);
    expect(r.json.message).toMatch(/Segregação de funções/);
    expect((await prisma.evidencia.findUniqueOrThrow({ where: { id: ev.id } })).status).toBe("EM_ANALISE");
  });

  it("outro auditor aprova: evidência vira ATIVA, a anterior é substituída, o prazo renova e tudo vai para o log", async () => {
    const remetente = await criarUsuario("USER");
    const auditor = await criarUsuario("AUDITOR");
    const controle = await criarControle(90);
    const anterior = await criarEvidencia(controle.id, remetente.id, "ATIVA");
    const nova = await criarEvidencia(controle.id, remetente.id);

    entrarComo(auditor.id);
    const antes = Date.now();
    const r = await chamarRevisao(nova.id, { decisao: "APROVAR" });
    expect(r.status).toBe(200);

    const [evNova, evAnterior, ctrl] = await Promise.all([
      prisma.evidencia.findUniqueOrThrow({ where: { id: nova.id } }),
      prisma.evidencia.findUniqueOrThrow({ where: { id: anterior.id } }),
      prisma.controle.findUniqueOrThrow({ where: { id: controle.id } }),
    ]);
    expect(evNova.status).toBe("ATIVA");
    expect(evNova.revisadoPorId).toBe(auditor.id);
    expect(evAnterior.status).toBe("SUBSTITUIDA");
    const dias = (ctrl.proximaRevisao.getTime() - antes) / 86_400_000;
    expect(dias).toBeGreaterThan(89);
    expect(dias).toBeLessThan(91);

    const log = await prisma.logAtividade.findFirst({ where: { usuarioId: auditor.id, acao: "APROVACAO_EVIDENCIA" } });
    expect(log).not.toBeNull();
    const historico = await prisma.comentarioEvidencia.findFirst({ where: { evidenciaId: nova.id, tipo: "APROVACAO" } });
    expect(historico?.autorId).toBe(auditor.id);
  });

  it("segunda revisão da mesma evidência devolve 409 e não altera a decisão", async () => {
    const remetente = await criarUsuario("USER");
    const controle = await criarControle();
    const ev = await criarEvidencia(controle.id, remetente.id);

    entrarComo((await criarUsuario("AUDITOR")).id);
    expect((await chamarRevisao(ev.id, { decisao: "REJEITAR", parecer: "Documento sem assinatura." })).status).toBe(200);

    entrarComo((await criarUsuario("ADMIN")).id);
    expect((await chamarRevisao(ev.id, { decisao: "APROVAR" })).status).toBe(409);
    expect((await prisma.evidencia.findUniqueOrThrow({ where: { id: ev.id } })).status).toBe("REJEITADA");
  });

  it("revisões simultâneas: só uma passa", async () => {
    const remetente = await criarUsuario("USER");
    const controle = await criarControle();
    const ev = await criarEvidencia(controle.id, remetente.id);
    const auditor = await criarUsuario("AUDITOR");

    entrarComo(auditor.id);
    const resultados = await Promise.all([
      chamarRevisao(ev.id, { decisao: "APROVAR" }),
      chamarRevisao(ev.id, { decisao: "REJEITAR", parecer: "Evidência de outro período." }),
    ]);
    expect(resultados.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it("rejeição sem parecer devolve 400", async () => {
    const remetente = await criarUsuario("USER");
    const controle = await criarControle();
    const ev = await criarEvidencia(controle.id, remetente.id);

    entrarComo((await criarUsuario("AUDITOR")).id);
    expect((await chamarRevisao(ev.id, { decisao: "REJEITAR" })).status).toBe(400);
  });

  it("autoaprovação só com EVIDENCIA_AUTOAPROVACAO=true, só para ADMIN, e registrada no log", async () => {
    process.env.EVIDENCIA_AUTOAPROVACAO = "true";
    const controle = await criarControle();

    const auditor = await criarUsuario("AUDITOR");
    const evAuditor = await criarEvidencia(controle.id, auditor.id);
    entrarComo(auditor.id);
    expect((await chamarRevisao(evAuditor.id, { decisao: "APROVAR" })).status).toBe(403);

    const admin = await criarUsuario("ADMIN");
    const evAdmin = await criarEvidencia(controle.id, admin.id);
    entrarComo(admin.id);
    expect((await chamarRevisao(evAdmin.id, { decisao: "APROVAR" })).status).toBe(200);
    expect(await prisma.logAtividade.findFirst({ where: { usuarioId: admin.id, acao: "AUTOAPROVACAO_EVIDENCIA" } })).not.toBeNull();
  });
});

describe("controle de sessão (exigirSessao)", () => {
  it("token emitido antes da troca de credenciais é recusado", async () => {
    const admin = await criarUsuario("ADMIN");
    const emitidoEm = Math.floor(Date.now() / 1000) - 60;
    await prisma.usuario.update({ where: { id: admin.id }, data: { credenciaisAlteradasEm: new Date() } });

    entrarComo(admin.id, emitidoEm);
    expect((await listarLogs(requisicao("/api/admin/logs"))).status).toBe(401);
  });

  it("usuário excluído perde o acesso na hora", async () => {
    const admin = await criarUsuario("ADMIN");
    entrarComo(admin.id);
    expect((await listarLogs(requisicao("/api/admin/logs"))).status).toBe(200);

    await prisma.usuario.delete({ where: { id: admin.id } });
    expect((await listarLogs(requisicao("/api/admin/logs"))).status).toBe(401);
  });

  it("rota de administração recusa AUDITOR e USER", async () => {
    for (const papel of ["AUDITOR", "USER"] as const) {
      entrarComo((await criarUsuario(papel)).id);
      expect((await listarLogs(requisicao("/api/admin/logs"))).status).toBe(403);
    }
  });
});
