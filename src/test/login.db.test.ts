/**
 * Login por senha contra PostgreSQL real: limite por conta e por IP, registro do bloqueio e
 * liberação da conta depois do sucesso. Contagem em memória (sem REDIS_URL); o comportamento com
 * Redis é o mesmo, coberto em src/lib/rate-limit.test.ts.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import bcrypt from "bcrypt";
import { randomUUID } from "node:crypto";

process.env.NEXTAUTH_SECRET ??= "teste-somente-local-nao-usar-em-producao-000";
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 9).toString("base64");

const { prisma } = await import("@/lib/prisma");
const { authOptions, ERRO_BLOQUEADO, ERRO_CREDENCIAIS } = await import("@/lib/auth");

type Authorize = (c: Record<string, string>, req: { headers: Record<string, string> }) => Promise<unknown>;
const authorize = (authOptions.providers[0] as unknown as { options: { authorize: Authorize } }).options.authorize;

async function contaLocal() {
  const email = `login.${randomUUID().slice(0, 8)}@exemplo.test`;
  const senha = `Senha-${randomUUID()}`;
  await prisma.usuario.create({ data: { nome: "Login Teste", email, senha: await bcrypt.hash(senha, 4), role: "USER", mfaAtivo: false } });
  return { email, senha };
}

afterEach(() => vi.unstubAllEnvs());

describe("limite de tentativas no login por senha", () => {
  it("bloqueia a conta depois de 5 erros, registra o bloqueio e não deixa entrar nem com a senha certa", async () => {
    const { email, senha } = await contaLocal();
    for (let i = 0; i < 5; i++) await expect(authorize({ email, senha: "errada" }, { headers: {} })).rejects.toThrow(ERRO_CREDENCIAIS);
    await expect(authorize({ email: email.toUpperCase() + " ", senha }, { headers: {} })).rejects.toThrow(ERRO_BLOQUEADO);
    expect(await prisma.logAtividade.count({ where: { acao: "LOGIN_BLOQUEADO", criadoEm: { gte: new Date(Date.now() - 60_000) } } })).toBeGreaterThan(0);
  });

  it("login certo zera a contagem da conta", async () => {
    const { email, senha } = await contaLocal();
    for (let i = 0; i < 4; i++) await expect(authorize({ email, senha: "errada" }, { headers: {} })).rejects.toThrow(ERRO_CREDENCIAIS);
    await expect(authorize({ email, senha }, { headers: {} })).resolves.toMatchObject({ email });
    for (let i = 0; i < 4; i++) await expect(authorize({ email, senha: "errada" }, { headers: {} })).rejects.toThrow(ERRO_CREDENCIAIS);
    await expect(authorize({ email, senha }, { headers: {} })).resolves.toMatchObject({ email });
  });

  it("sem proxy confiável, tentativas de terceiros não bloqueiam o login de quem acerta a senha", async () => {
    vi.stubEnv("TRUST_PROXY", "false");
    const vitima = await contaLocal();
    // 21 tentativas (o limite por IP é 20) com e-mails inventados: todas aparecem como IP desconhecido
    for (let i = 0; i < 21; i++) await expect(authorize({ email: `x${i}.${randomUUID()}@exemplo.test`, senha: "x" }, { headers: {} })).rejects.toThrow(ERRO_CREDENCIAIS);
    await expect(authorize(vitima, { headers: {} })).resolves.toMatchObject({ email: vitima.email });
  }, 60_000);

  it("com proxy confiável, o limite por IP vale e o IP forjado à esquerda não escapa dele", async () => {
    vi.stubEnv("TRUST_PROXY", "true");
    const ipReal = `198.51.100.${Math.floor(Math.random() * 200) + 1}`;
    for (let i = 0; i < 20; i++) {
      const headers = { "x-forwarded-for": `10.${i}.0.1, ${ipReal}` };
      await expect(authorize({ email: `y${i}.${randomUUID()}@exemplo.test`, senha: "x" }, { headers })).rejects.toThrow(ERRO_CREDENCIAIS);
    }
    const alguem = await contaLocal();
    await expect(authorize(alguem, { headers: { "x-forwarded-for": `10.99.0.1, ${ipReal}` } })).rejects.toThrow(ERRO_BLOQUEADO);
    // Outro IP real continua entrando
    await expect(authorize(alguem, { headers: { "x-forwarded-for": "203.0.113.77" } })).resolves.toMatchObject({ email: alguem.email });
  }, 60_000);
});
