/**
 * Regressão de fuso (v0.7.2): datas preenchidas pelo banco (DEFAULT CURRENT_TIMESTAMP)
 * precisam bater com o relógio da aplicação, mesmo num servidor PostgreSQL cujo fuso
 * padrão não é UTC. A conexão fixa TimeZone=UTC (src/lib/prisma.ts).
 *
 * O Prisma preenche `@default(now())` no próprio cliente; o risco está em qualquer
 * gravação que use o DEFAULT do banco (SQL direto, triggers, ferramentas externas).
 */
import { afterAll, describe, expect, it } from "vitest";

const { prisma } = await import("@/lib/prisma");

afterAll(async () => {
  await prisma.$disconnect();
});

describe("fuso da sessão do banco", () => {
  it("a sessão da aplicação roda em UTC", async () => {
    const [linha] = await prisma.$queryRaw<{ fuso: string }[]>`SELECT current_setting('TimeZone') AS fuso`;
    expect(linha?.fuso).toBe("UTC");
  });

  it("criadoEm preenchido pelo DEFAULT do banco bate com o relógio ao ser lido pelo Prisma", async () => {
    const id = `fuso-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    // Insere sem criadoEm: quem preenche é o DEFAULT CURRENT_TIMESTAMP da coluna.
    await prisma.$executeRaw`INSERT INTO "Norma" (id, nome, "atualizadoEm") VALUES (${id}, ${id}, ${new Date()})`;
    try {
      const norma = await prisma.norma.findUniqueOrThrow({ where: { id } });
      expect(Math.abs(norma.criadoEm.getTime() - Date.now())).toBeLessThan(60_000);
    } finally {
      await prisma.norma.delete({ where: { id } });
    }
  });
});
