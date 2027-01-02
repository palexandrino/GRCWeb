// src/lib/soa-consulta.ts
//
// Monta a Declaração de Aplicabilidade de uma norma a partir do banco: requisitos, decisões e o
// estado dos controles mapeados. As regras ficam em src/lib/soa.ts.
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "./prisma";
import { avaliarRequisito, compararCodigos, resumirSoa, type ItemSoa } from "./soa";

type Cliente = Prisma.TransactionClient | typeof prisma;

/**
 * Trava a linha da norma até o fim da transação. Decisão, aprovação e edição de requisitos passam
 * por aqui: uma aprovação não lê no meio de uma decisão, e a ordem das datas fica confiável.
 */
export async function travarNorma(tx: Prisma.TransactionClient, normaId: string): Promise<boolean> {
  const linhas = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Norma" WHERE "id" = ${normaId} FOR UPDATE`;
  return linhas.length > 0;
}

/** Relógio do banco (o mesmo do histórico), para não depender do relógio de cada réplica. */
export async function agoraDoBanco(tx: Cliente): Promise<Date> {
  const [linha] = await tx.$queryRaw<{ agora: Date }[]>`SELECT clock_timestamp()::timestamp(3) AS agora`;
  return linha!.agora;
}

export async function carregarSoa(normaId: string, agora = new Date(), db: Cliente = prisma) {
  const norma = await db.norma.findUnique({
    where: { id: normaId },
    select: {
      id: true,
      nome: true,
      requisitos: {
        // Requisito revogado pela biblioteca sai da declaração (continua visível na lista de requisitos).
        where: { revogadoEm: null },
        select: {
          id: true,
          codigo: true,
          descricao: true,
          aplicabilidade: { select: { aplicavel: true, justificativa: true, atualizadoEm: true, atualizadoPorId: true, atualizadoPor: { select: { nome: true } } } },
          controles: {
            select: {
              controle: {
                select: {
                  id: true,
                  nome: true,
                  proximaRevisao: true,
                  evidencias: { where: { status: "ATIVA" }, select: { id: true }, take: 1 },
                  // Só testes conclusivos: um "não testado" depois de uma reprovação não a apaga.
                  testes: { where: { resultado: { in: ["PASSOU", "FALHOU"] } }, orderBy: { criadoEm: "desc" }, select: { resultado: true }, take: 1 },
                  achados: { where: { status: { not: "ENCERRADO" }, severidade: { in: ["ALTA", "CRITICA"] } }, select: { id: true } },
                },
              },
            },
          },
        },
      },
      versoesSoa: { orderBy: { numero: "desc" }, take: 1, select: { id: true, numero: true, hash: true, aprovadoEm: true, aprovadoPor: { select: { nome: true } } } },
    },
  });
  if (!norma) return null;

  const itens: (ItemSoa & { decididoPorId: string | null })[] = norma.requisitos
    .map((r) => {
      const d = r.aplicabilidade;
      const controles = r.controles
        .map(({ controle: c }) => ({
          id: c.id,
          nome: c.nome,
          temEvidenciaAtiva: c.evidencias.length > 0,
          proximaRevisao: c.proximaRevisao,
          ultimoTeste: c.testes[0]?.resultado ?? null,
          achadosGravesAbertos: c.achados.length,
        }))
        .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
      const decisao = d ? { aplicavel: d.aplicavel, justificativa: d.justificativa, atualizadoEm: d.atualizadoEm, atualizadoPor: d.atualizadoPor?.nome ?? null } : null;
      return { requisitoId: r.id, codigo: r.codigo, descricao: r.descricao, decisao, decididoPorId: d?.atualizadoPorId ?? null, ...avaliarRequisito(decisao, controles, agora) };
    })
    .sort((a, b) => compararCodigos(a.codigo, b.codigo));

  const ultimaVersao = norma.versoesSoa[0] ?? null;
  const desde = ultimaVersao?.aprovadoEm.getTime() ?? 0;
  const alteradosDesdeVersao = itens.filter((i) => i.decisao && i.decisao.atualizadoEm.getTime() > desde);

  return { norma: { id: norma.id, nome: norma.nome }, itens, resumo: resumirSoa(itens), ultimaVersao, alteradosDesdeVersao };
}

/** Se o usuário mexeu na declaração desta norma (decisão ou requisito) depois da data informada. */
export async function mexeuDesde(db: Cliente, normaId: string, usuarioId: string, desde: Date | null): Promise<boolean> {
  const n = await db.historicoSoa.count({ where: { normaId, usuarioId, ...(desde ? { criadoEm: { gt: desde } } : {}) } });
  return n > 0;
}
