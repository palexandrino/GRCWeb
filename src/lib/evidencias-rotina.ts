// src/lib/evidencias-rotina.ts
//
// Rotina do agendador (issue #43): evidência ATIVA de controle com revisão vencida passa a
// EXPIRADA. Antes isso acontecia dentro do GET /api/evidencias, ou seja, uma leitura alterava
// dados e a mudança não ficava registrada. Agora a leitura não grava nada e cada execução que
// expira evidências deixa um registro na trilha de auditoria.
import { prisma } from "./prisma";

/** Início do dia em UTC: controle com revisão até ontem está vencido. */
function inicioDoDia(agora: Date): Date {
  const d = new Date(agora);
  d.setUTCHours(0, 0, 0, 0);
  return d;
}

export async function expirarEvidenciasVencidas(agora = new Date()): Promise<number> {
  const limite = inicioDoDia(agora);
  return prisma.$transaction(async (tx) => {
    const { count } = await tx.evidencia.updateMany({
      where: { status: "ATIVA", controle: { proximaRevisao: { lt: limite } } },
      data: { status: "EXPIRADA" },
    });
    if (count > 0) {
      await tx.logAtividade.create({
        data: { acao: "EVIDENCIAS_EXPIRADAS", detalhes: `${count} evidência(s) expirada(s) automaticamente: revisão do controle vencida antes de ${limite.toISOString().slice(0, 10)}.` },
      });
    }
    return count;
  });
}
