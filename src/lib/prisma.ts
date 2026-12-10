// src/lib/prisma.ts

import { PrismaClient } from "@prisma/client";

// ------------------------------------------------------------
// PADRÃO SINGLETON DO PRISMA CLIENT
//
// Problema: O hot-reload do Next.js (em dev) re-executa os módulos
// a cada mudança de arquivo. Sem esse padrão, cada re-execução
// criaria uma nova instância do PrismaClient, esgotando o pool
// de conexões do PostgreSQL rapidamente.
//
// Solução: Armazenamos a instância no objeto global do Node.js,
// que sobrevive ao hot-reload. Em produção, o comportamento é
// idêntico ao de uma instância convencional (sem overhead).
// ------------------------------------------------------------

// Declara o tipo no escopo global para o TypeScript não reclamar
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log:
      // Loga queries SQL apenas em desenvolvimento — útil para debug
      process.env.NODE_ENV === "development"
        ? ["query", "error", "warn"]
        : ["error"],
  });

// Persiste a instância no objeto global somente fora de produção
if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}