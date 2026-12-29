import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: "unit",
          include: ["src/**/*.test.ts"],
          exclude: ["src/**/*.db.test.ts"],
          environment: "node",
        },
      },
      {
        extends: true,
        test: {
          // Testes contra PostgreSQL real (DATABASE_URL de um banco descartável)
          name: "db",
          include: ["src/**/*.db.test.ts"],
          environment: "node",
          fileParallelism: false,
        },
      },
    ],
  },
});
