// src/lib/politicas-servidor.ts
//
// Gestão de políticas — parte de servidor: hash do texto (o mesmo que o banco calcula), hash da
// revisão, travas e o resumo de adesão.
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "./prisma";
import { agoraDoBanco } from "./soa-consulta";
import { percentualAdesao, proximaRevisao, revisaoVencida } from "./politicas";

export { agoraDoBanco };

type Cliente = Prisma.TransactionClient | typeof prisma;

/** SHA-256 do texto em UTF-8: confere com o hash que o banco grava. */
export function hashTexto(conteudo: string): string {
  return createHash("sha256").update(conteudo, "utf8").digest("hex");
}

/**
 * Hash do que o aprovador revisa: texto, resumo das mudanças, título e periodicidade (os dois últimos
 * o banco congela na versão ao publicar). Serializado como array JSON, sem ambiguidade entre campos.
 */
export function hashRevisao(r: { conteudo: string; resumoMudancas: string | null; titulo: string; periodicidadeRevisaoDias: number }): string {
  return createHash("sha256").update(JSON.stringify(["politica-revisao-v1", r.conteudo, r.resumoMudancas ?? null, r.titulo, r.periodicidadeRevisaoDias]), "utf8").digest("hex");
}

/** Trava a política até o fim da transação (aprovação e mudança de título ou periodicidade). */
export async function travarPolitica(tx: Prisma.TransactionClient, politicaId: string): Promise<boolean> {
  const linhas = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Politica" WHERE "id" = ${politicaId} FOR UPDATE`;
  return linhas.length > 0;
}

/**
 * Trava o rascunho da política até o fim da transação e o relê depois da trava: edição, aprovação e
 * descarte não se cruzam. Devolve null se não há rascunho (ou se ele foi aprovado ou descartado
 * enquanto esperava a trava).
 */
export async function travarRascunho(tx: Prisma.TransactionClient, politicaId: string): Promise<{ id: string } | null> {
  const linhas = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "VersaoPolitica" WHERE "politicaId" = ${politicaId} AND "status" = 'RASCUNHO' FOR UPDATE`;
  if (!linhas[0]) return null;
  // Com READ COMMITTED, a linha travada é relida na versão mais recente: se deixou de ser rascunho,
  // o filtro acima já não a devolve. A releitura confirma.
  const atual = await tx.versaoPolitica.findUnique({ where: { id: linhas[0].id }, select: { id: true, status: true } });
  return atual?.status === "RASCUNHO" ? { id: atual.id } : null;
}

/** Erro levantado por uma regra de política no banco (SQLSTATE PL001 ou PL002). */
export function codigoRegraBanco(erro: unknown): "PL001" | "PL002" | null {
  const texto = (() => {
    try {
      return `${String((erro as { message?: string })?.message ?? "")} ${JSON.stringify(erro)}`;
    } catch {
      return String((erro as { message?: string })?.message ?? "");
    }
  })();
  if (texto.includes("PL002")) return "PL002";
  if (texto.includes("PL001")) return "PL001";
  return null;
}

/**
 * Resumo das políticas para a lista e para o painel: vigente, revisão, adesão e a ciência do usuário.
 * Quem só lê (USER) não vê política nunca publicada nem a existência de rascunho. A adesão conta só
 * ciências de usuários atuais (as de excluídos seguem na lista de ciência, à parte).
 */
export async function resumoPoliticas(usuarioId: string, gestao: boolean, db: Cliente = prisma) {
  const [politicas, usuarios, agora] = await Promise.all([
    db.politica.findMany({
      orderBy: { codigo: "asc" },
      where: gestao ? {} : { versoes: { some: { status: "VIGENTE" } } },
      select: {
        id: true,
        codigo: true,
        titulo: true,
        versoes: {
          where: { status: { in: gestao ? ["VIGENTE", "RASCUNHO"] : ["VIGENTE"] } },
          select: {
            id: true, numero: true, status: true, titulo: true, periodicidadeRevisaoDias: true, aprovadoEm: true,
            _count: { select: { ciencias: { where: { usuarioId: { not: null } } } } },
            ciencias: { where: { usuarioId }, select: { criadoEm: true } },
          },
        },
      },
    }),
    db.usuario.count({ where: { role: { not: "AUDITOR_EXTERNO" } } }), // auditor externo não adere às políticas internas
    agoraDoBanco(db),
  ]);
  return politicas.map((p) => {
    const vigente = p.versoes.find((v) => v.status === "VIGENTE") ?? null;
    const rascunho = gestao ? (p.versoes.find((v) => v.status === "RASCUNHO") ?? null) : null;
    const periodicidade = vigente?.periodicidadeRevisaoDias ?? 365;
    return {
      id: p.id,
      codigo: p.codigo,
      // Título aprovado na versão vigente; a mudança de título vale a partir da próxima versão.
      titulo: vigente?.titulo ?? p.titulo,
      vigente: vigente && {
        numero: vigente.numero,
        aprovadoEm: vigente.aprovadoEm,
        proximaRevisao: vigente.aprovadoEm ? proximaRevisao(vigente.aprovadoEm, periodicidade) : null,
        revisaoVencida: revisaoVencida(vigente.aprovadoEm, periodicidade, agora),
        ciencias: vigente._count.ciencias,
        adesao: percentualAdesao(vigente._count.ciencias, usuarios),
        minhaCiencia: vigente.ciencias[0]?.criadoEm ?? null,
      },
      ...(gestao && { rascunho: rascunho && { numero: rascunho.numero } }),
    };
  });
}
