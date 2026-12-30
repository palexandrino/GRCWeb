// prisma/seed.ts
//
// Cria o primeiro administrador a partir de variáveis de ambiente.
// Nada de e-mail ou senha fixos no código: eles ficariam públicos no repositório.
//
//   ADMIN_EMAIL=voce@empresa.com ADMIN_NOME="Seu Nome" ADMIN_SENHA='uma-senha-longa' npx tsx prisma/seed.ts
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
import bcrypt from "bcrypt";

if (!process.env.DATABASE_URL) throw new Error("Defina DATABASE_URL.");
// Sessão em UTC, como na aplicação (ver src/lib/prisma.ts).
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, options: "-c TimeZone=UTC" }) });

async function main() {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const nome = process.env.ADMIN_NOME?.trim() || "Administrador";
  const senha = process.env.ADMIN_SENHA ?? "";

  if (!email || !email.includes("@")) throw new Error("Defina ADMIN_EMAIL.");
  if (senha.length < 12) throw new Error("Defina ADMIN_SENHA com pelo menos 12 caracteres.");

  const existente = await prisma.usuario.findUnique({ where: { email } });
  if (existente) {
    console.log("Usuário já existe; nada foi alterado.");
    return;
  }

  await prisma.usuario.create({
    data: { nome, email, senha: await bcrypt.hash(senha, 12), role: "ADMIN" },
  });
  console.log("Administrador criado. Ative o MFA no primeiro acesso em Configurações > Segurança.");
}

main()
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
