import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // "any" é erro: tipos vêm do Prisma, do Zod ou de tipos locais da tela
    rules: { "@typescript-eslint/no-explicit-any": "error" },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Cliente gerado pelo Prisma
    "src/generated/**",
  ]),
]);

export default eslintConfig;
