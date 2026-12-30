// src/lib/prisma.ts
//
// Cliente Prisma (v7) com o adaptador do driver pg.
//
// Singleton: o hot-reload do Next.js re-executa os módulos em desenvolvimento;
// guardar a instância no objeto global evita abrir um pool novo a cada mudança.
// O pool do pg só conecta na primeira query, então importar este módulo no
// `next build` não exige banco.

import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    // Sessão sempre em UTC: as colunas são TIMESTAMP sem fuso e o padrão CURRENT_TIMESTAMP
    // usa o fuso da sessão. Num servidor com outro fuso padrão, o banco gravaria a hora local
    // e o Prisma leria como UTC (criadoEm e a trilha de auditoria deslocados).
    adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, options: "-c TimeZone=UTC" }),
    // Queries só em desenvolvimento; em produção, apenas erros
    log: process.env.NODE_ENV === "development" ? ["query", "error", "warn"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
