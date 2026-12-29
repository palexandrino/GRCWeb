/**
 * MFA obrigatório e trilha de auditoria append-only com hash encadeado, contra PostgreSQL real.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const sessaoAtual: { id?: string } = {};
vi.mock("next-auth/jwt", () => ({
  getToken: async () => (sessaoAtual.id ? { id: sessaoAtual.id, iat: Math.floor(Date.now() / 1000) } : null),
}));

process.env.NEXTAUTH_SECRET ??= "teste-somente-local-nao-usar-em-producao-000";
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 9).toString("base64");

const { prisma } = await import("@/lib/prisma");
const { GET: listarLogs } = await import("@/app/api/admin/logs/route");
const { GET: verificarIntegridade } = await import("@/app/api/admin/logs/integridade/route");
const mfa = await import("@/app/api/usuario/mfa/route");
const { criarUsuario, requisicao } = await import("./apoio-db");

beforeEach(() => {
  sessaoAtual.id = undefined;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("MFA obrigatório", () => {
  it("sem MFA ativo, qualquer rota protegida devolve 403 com o código MFA_OBRIGATORIO", async () => {
    sessaoAtual.id = (await criarUsuario("ADMIN", { mfaAtivo: false })).id;
    const resposta = await listarLogs(requisicao("/api/admin/logs"));
    expect(resposta.status).toBe(403);
    expect((await resposta.json()).codigo).toBe("MFA_OBRIGATORIO");
  });

  it("sem MFA ativo, a rota de ativação continua acessível e devolve o QR code", async () => {
    sessaoAtual.id = (await criarUsuario("USER", { mfaAtivo: false })).id;
    const resposta = await mfa.GET(requisicao("/api/usuario/mfa"));
    expect(resposta.status).toBe(200);
    const json = await resposta.json();
    expect(json.mfaAtivo).toBe(false);
    expect(json.qrCode).toMatch(/^data:image\/png;base64,/);
  });

  it("o próprio usuário não consegue desativar o MFA", async () => {
    sessaoAtual.id = (await criarUsuario("AUDITOR")).id;
    // Código com formato válido; a recusa vem antes ou depois da checagem do TOTP, nunca desativa
    const resposta = await mfa.POST(requisicao("/api/usuario/mfa", { codigo: "000000", acao: "DESATIVAR" }));
    expect(resposta.status).toBe(400);
    const usuario = await prisma.usuario.findUniqueOrThrow({ where: { id: sessaoAtual.id } });
    expect(usuario.mfaAtivo).toBe(true);
  });
});

describe("trilha de auditoria", () => {
  it("encadeia cada registro no anterior e a verificação aprova a cadeia", async () => {
    const admin = await criarUsuario("ADMIN");
    const a = await prisma.logAtividade.create({ data: { usuarioId: admin.id, acao: "TESTE_A", detalhes: "primeiro | com barra" } });
    const b = await prisma.logAtividade.create({ data: { usuarioId: admin.id, acao: "TESTE_B", detalhes: "segundo" } });

    expect(b.seq).toBe(a.seq + 1);
    expect(b.hashAnterior).toBe(a.hash);
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(a.ator).toBe(admin.id);

    sessaoAtual.id = admin.id;
    const json = await (await verificarIntegridade(requisicao("/api/admin/logs/integridade"))).json();
    expect(json.data.integra).toBe(true);
  });

  it("a aplicação não consegue alterar nem apagar registros", async () => {
    const log = await prisma.logAtividade.create({ data: { acao: "TESTE_IMUTAVEL", detalhes: "original" } });
    await expect(prisma.logAtividade.update({ where: { id: log.id }, data: { detalhes: "adulterado" } })).rejects.toThrow();
    await expect(prisma.logAtividade.delete({ where: { id: log.id } })).rejects.toThrow();
    await expect(prisma.$executeRaw`TRUNCATE "LogAtividade"`).rejects.toThrow();
    expect((await prisma.logAtividade.findUniqueOrThrow({ where: { id: log.id } })).detalhes).toBe("original");
  });

  it("a data vem do relógio do banco, não da aplicação", async () => {
    const log = await prisma.logAtividade.create({
      data: { acao: "TESTE_DATA", detalhes: "data retroativa", criadoEm: new Date("2000-01-01T00:00:00Z") },
    });
    expect(Math.abs(log.criadoEm.getTime() - Date.now())).toBeLessThan(60_000);
  });

  it("excluir o usuário desvincula o registro, mantém o autor original e a cadeia segue íntegra", async () => {
    const usuario = await criarUsuario("USER");
    const log = await prisma.logAtividade.create({ data: { usuarioId: usuario.id, acao: "TESTE_EXCLUSAO", detalhes: "antes" } });
    await prisma.usuario.delete({ where: { id: usuario.id } });

    const depois = await prisma.logAtividade.findUniqueOrThrow({ where: { id: log.id } });
    expect(depois.usuarioId).toBeNull();
    expect(depois.ator).toBe(usuario.id);
    expect(await prisma.$queryRaw`SELECT * FROM log_atividade_verificar()`).toEqual([]);
  });

  it("adulteração feita por fora da aplicação (superusuário) é detectada", async () => {
    const url = process.env.DATABASE_URL_SUPERUSER;
    if (!url) return; // só roda quando o CI fornece a credencial de superusuário

    const { Client } = await import("pg");
    const su = new Client({ connectionString: url });
    await su.connect();
    const log = await prisma.logAtividade.create({ data: { acao: "TESTE_ADULTERACAO", detalhes: "valor verdadeiro" } });
    try {
      await su.query('ALTER TABLE "LogAtividade" DISABLE TRIGGER log_atividade_bloquear_alteracao');
      await su.query('UPDATE "LogAtividade" SET "detalhes" = $1 WHERE "id" = $2', ["valor falso", log.id]);
      await su.query('ALTER TABLE "LogAtividade" ENABLE TRIGGER log_atividade_bloquear_alteracao');

      const falhas = await prisma.$queryRaw<{ seq: number; motivo: string }[]>`SELECT * FROM log_atividade_verificar()`;
      expect(falhas).toContainEqual({ seq: log.seq, motivo: "conteúdo alterado" });
    } finally {
      // Desfaz a adulteração para não contaminar os outros testes
      await su.query('ALTER TABLE "LogAtividade" DISABLE TRIGGER log_atividade_bloquear_alteracao');
      await su.query('UPDATE "LogAtividade" SET "detalhes" = $1 WHERE "id" = $2', ["valor verdadeiro", log.id]);
      await su.query('ALTER TABLE "LogAtividade" ENABLE TRIGGER log_atividade_bloquear_alteracao');
      await su.end();
    }
  });
});
