/**
 * Expiração de evidências em rotina agendada (issue #43), contra PostgreSQL real.
 * A listagem não altera dados; a rotina expira e registra na trilha de auditoria.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const sessaoAtual: { id?: string } = {};
vi.mock("next-auth/jwt", () => ({
  getToken: async () => (sessaoAtual.id ? { id: sessaoAtual.id, iat: Math.floor(Date.now() / 1000) } : null),
}));

process.env.NEXTAUTH_SECRET ??= "teste-somente-local-nao-usar-em-producao-000";
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 9).toString("base64");

const { prisma } = await import("@/lib/prisma");
const evidencias = await import("@/app/api/evidencias/route");
const { expirarEvidenciasVencidas } = await import("@/lib/evidencias-rotina");
const { criarControle, criarEvidencia, criarUsuario, requisicao } = await import("./apoio-db");

beforeEach(() => {
  sessaoAtual.id = undefined;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("expiração de evidências", () => {
  it("GET /api/evidencias só lê: evidência de controle vencido continua ATIVA até a rotina", async () => {
    const usuario = await criarUsuario("USER");
    const controle = await criarControle();
    const evidencia = await criarEvidencia(controle.id, usuario.id, "ATIVA");
    await prisma.controle.update({ where: { id: controle.id }, data: { proximaRevisao: new Date(Date.now() - 3 * 86_400_000) } });

    sessaoAtual.id = usuario.id;
    const r = await evidencias.GET(requisicao(`/api/evidencias?controleId=${controle.id}`));
    expect(r.status).toBe(200);
    expect((await prisma.evidencia.findUniqueOrThrow({ where: { id: evidencia.id } })).status).toBe("ATIVA");

    const antes = await prisma.logAtividade.count({ where: { acao: "EVIDENCIAS_EXPIRADAS" } });
    expect(await expirarEvidenciasVencidas()).toBeGreaterThanOrEqual(1);
    expect((await prisma.evidencia.findUniqueOrThrow({ where: { id: evidencia.id } })).status).toBe("EXPIRADA");
    expect(await prisma.logAtividade.count({ where: { acao: "EVIDENCIAS_EXPIRADAS" } })).toBe(antes + 1);
  });

  it("não expira evidência de controle em dia nem evidência em análise; segunda execução não registra nada", async () => {
    const usuario = await criarUsuario("USER");
    const emDia = await criarControle();
    const ativaEmDia = await criarEvidencia(emDia.id, usuario.id, "ATIVA");
    const vencido = await criarControle();
    const emAnalise = await criarEvidencia(vencido.id, usuario.id, "EM_ANALISE");
    await prisma.controle.update({ where: { id: vencido.id }, data: { proximaRevisao: new Date(Date.now() - 86_400_000 * 2) } });

    await expirarEvidenciasVencidas();
    const antes = await prisma.logAtividade.count({ where: { acao: "EVIDENCIAS_EXPIRADAS" } });
    expect(await expirarEvidenciasVencidas()).toBe(0);
    expect(await prisma.logAtividade.count({ where: { acao: "EVIDENCIAS_EXPIRADAS" } })).toBe(antes);
    expect((await prisma.evidencia.findUniqueOrThrow({ where: { id: ativaEmDia.id } })).status).toBe("ATIVA");
    expect((await prisma.evidencia.findUniqueOrThrow({ where: { id: emAnalise.id } })).status).toBe("EM_ANALISE");
  });
});
