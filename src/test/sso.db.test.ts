/**
 * Login corporativo contra PostgreSQL real: criação, vínculo e atualização de conta,
 * e bloqueio do login por senha em conta SSO.
 */
import { afterAll, describe, expect, it } from "vitest";
import bcrypt from "bcrypt";
import { randomUUID } from "node:crypto";

process.env.NEXTAUTH_SECRET ??= "teste-somente-local-nao-usar-em-producao-000";
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 9).toString("base64");

const { prisma } = await import("@/lib/prisma");
const { provisionarUsuarioSso } = await import("@/lib/sso-provisionar");
const { authOptions } = await import("@/lib/auth");

afterAll(async () => {
  await prisma.$disconnect();
});

function perfilEntra(email: string, papel: "ADMIN" | "AUDITOR" | "USER" = "USER") {
  return { ok: true as const, origem: "ENTRA" as const, idExterno: randomUUID(), email, nome: "Pessoa SSO", papel, mfaDoProvedor: true };
}

describe("provisionamento SSO", () => {
  it("cria a conta no primeiro login, com o perfil do grupo e senha inutilizável", async () => {
    const perfil = perfilEntra(`novo.${randomUUID().slice(0, 6)}@exemplo.test`, "AUDITOR");
    const r = await provisionarUsuarioSso(perfil, "teste");
    expect(r.ok).toBe(true);
    const u = await prisma.usuario.findUniqueOrThrow({ where: { email: perfil.email } });
    expect(u.origem).toBe("ENTRA");
    expect(u.idExterno).toBe(perfil.idExterno);
    expect(u.role).toBe("AUDITOR");
    expect(u.senha.startsWith("$2")).toBe(true);
  });

  it("mudança de grupo no diretório muda o perfil e encerra as sessões antigas", async () => {
    const perfil = perfilEntra(`grupo.${randomUUID().slice(0, 6)}@exemplo.test`, "ADMIN");
    await provisionarUsuarioSso(perfil, "teste");
    await provisionarUsuarioSso({ ...perfil, papel: "USER" }, "teste");
    const u = await prisma.usuario.findUniqueOrThrow({ where: { email: perfil.email } });
    expect(u.role).toBe("USER");
    expect(u.credenciaisAlteradasEm).not.toBeNull();
  });

  it("vincula conta local existente e passa a recusar o login por senha", async () => {
    const email = `local.${randomUUID().slice(0, 6)}@exemplo.test`;
    const senha = "Senha-de-teste-123";
    await prisma.usuario.create({ data: { nome: "Local", email, senha: await bcrypt.hash(senha, 4), mfaAtivo: true } });

    const r = await provisionarUsuarioSso(perfilEntra(email), "teste");
    expect(r.ok).toBe(true);
    expect((await prisma.usuario.findUniqueOrThrow({ where: { email } })).origem).toBe("ENTRA");

    const credenciais = authOptions.providers[0] as unknown as {
      options: { authorize: (c: Record<string, string>, req: { headers: Record<string, string> }) => Promise<unknown> };
    };
    await expect(credenciais.options.authorize({ email, senha, codigoMfa: "" }, { headers: {} })).rejects.toThrow("USE_SSO");
  });

  it("não vincula e-mail que já pertence a outra conta SSO", async () => {
    const email = `dupla.${randomUUID().slice(0, 6)}@exemplo.test`;
    await provisionarUsuarioSso(perfilEntra(email), "teste");
    const r = await provisionarUsuarioSso({ ok: true, origem: "GOOGLE", idExterno: randomUUID(), email, nome: "Outra", mfaDoProvedor: false }, "teste");
    expect(r.ok).toBe(false);
  });
});
