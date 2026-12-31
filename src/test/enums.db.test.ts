// Perfis, estados e categorias como enums no banco (issue #44): o PostgreSQL recusa valor fora da
// lista em qualquer caminho de escrita, não só pela validação das rotas.
import { describe, expect, it } from "vitest";
import { prisma } from "@/lib/prisma";
import { criarControle, criarUsuario } from "./apoio-db";

describe("enums no banco", () => {
  it("perfil fora da lista é recusado mesmo por SQL direto", async () => {
    const u = await criarUsuario("USER");
    await expect(prisma.$executeRaw`UPDATE "Usuario" SET "role" = 'SUPERADMIN' WHERE "id" = ${u.id}`).rejects.toThrow(/invalid input value for enum/);
    await expect(prisma.$executeRaw`UPDATE "Usuario" SET "origem" = 'OKTA' WHERE "id" = ${u.id}`).rejects.toThrow(/invalid input value for enum/);
    expect((await prisma.usuario.findUniqueOrThrow({ where: { id: u.id } })).role).toBe("USER");
  });

  it("estado, severidade e resultado fora da lista são recusados", async () => {
    const controle = await criarControle();
    const auditor = await criarUsuario("AUDITOR");
    const achado = await prisma.achado.create({
      data: { titulo: "Achado de teste", descricao: "x", severidade: "ALTA", origem: "MANUAL", controleId: controle.id, criadoPorId: auditor.id, responsavelEmail: "r@exemplo.test", prazo: new Date("2027-02-01T00:00:00Z") },
    });
    await expect(prisma.$executeRaw`UPDATE "Achado" SET "status" = 'RESOLVIDO' WHERE "id" = ${achado.id}`).rejects.toThrow(/invalid input value for enum/);
    await expect(prisma.$executeRaw`UPDATE "Achado" SET "severidade" = 'GRAVISSIMA' WHERE "id" = ${achado.id}`).rejects.toThrow(/invalid input value for enum/);
    // A regra de encerramento continua valendo sobre o novo tipo
    await expect(prisma.$executeRaw`UPDATE "Achado" SET "status" = 'ENCERRADO' WHERE "id" = ${achado.id}`).rejects.toThrow(/Achado_encerramento/);
  });

  it("valores padrão continuam os mesmos", async () => {
    const u = await criarUsuario("ADMIN");
    const linha = await prisma.$queryRaw<{ origem: string }[]>`SELECT "origem"::text AS origem FROM "Usuario" WHERE "id" = ${u.id}`;
    expect(linha[0]?.origem).toBe("LOCAL");
  });
});
