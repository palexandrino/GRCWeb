// src/lib/achados-rotina.ts
//
// Rotina do agendador: controle vencido sem evidência aprovada abre um achado de vencimento.
// O índice único parcial no banco garante no máximo um achado de vencimento aberto por controle,
// então rodar a rotina várias vezes (ou em paralelo) não duplica achados.
import { prisma } from "./prisma";
import { prazoPadrao } from "./achados";

export async function abrirAchadosDeVencidos(agora = new Date()): Promise<number> {
  const vencidos = await prisma.controle.findMany({
    where: {
      proximaRevisao: { lt: agora },
      achados: { none: { origem: "VENCIMENTO", status: { not: "ENCERRADO" } } },
    },
    select: { id: true, nome: true, responsavelEmail: true, proximaRevisao: true },
  });

  let abertos = 0;
  for (const c of vencidos) {
    try {
      await prisma.$transaction([
        prisma.achado.create({
          data: {
            titulo: `Controle vencido: ${c.nome}`.slice(0, 200),
            descricao: `A revisão venceu em ${c.proximaRevisao.toISOString().slice(0, 10)} sem nova evidência aprovada.`,
            severidade: "MEDIA",
            origem: "VENCIMENTO",
            responsavelEmail: c.responsavelEmail,
            prazo: prazoPadrao("MEDIA", agora),
            controleId: c.id,
          },
        }),
        prisma.logAtividade.create({ data: { acao: "ACHADO_VENCIMENTO", detalhes: `Achado aberto automaticamente: controle "${c.nome}" vencido.` } }),
      ]);
      abertos++;
    } catch (erro: unknown) {
      // P2002: outra execução abriu o mesmo achado ao mesmo tempo; nada a fazer
      if ((erro as { code?: string })?.code !== "P2002") throw erro;
    }
  }
  return abertos;
}
