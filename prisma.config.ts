import "dotenv/config";
import { defineConfig, env } from "prisma/config";

// Configuração do CLI do Prisma (migrações e geração do cliente).
// A aplicação conecta pelo adaptador em src/lib/prisma.ts.
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: env("DATABASE_URL"),
  },
});
