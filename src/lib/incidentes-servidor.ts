// src/lib/incidentes-servidor.ts
//
// Incidentes — parte de servidor: código sequencial por ano, trava, tradução das regras do banco e o
// que cada perfil vê.
import type { Prisma } from "@/generated/prisma/client";
import { agoraDoBanco } from "./soa-consulta";
import { prazosLgpd } from "./incidentes";

export { agoraDoBanco };

/** Próximo código INC-AAAA-NNNN (ano pelo horário de Brasília), com trava de transação contra corrida. */
export async function proximoCodigo(tx: Prisma.TransactionClient, agora: Date): Promise<string> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('grcweb:incidente:codigo'))`;
  const ano = new Date(agora.getTime() - 3 * 3_600_000).getUTCFullYear();
  const prefixo = `INC-${ano}-`;
  const [linha] = await tx.$queryRaw<{ maior: number | null }[]>`SELECT MAX(CAST(split_part("codigo", '-', 3) AS INTEGER)) AS maior FROM "Incidente" WHERE "codigo" LIKE ${prefixo + "%"}`;
  return `${prefixo}${String((linha?.maior ?? 0) + 1).padStart(4, "0")}`;
}

export async function travarIncidente(tx: Prisma.TransactionClient, id: string): Promise<boolean> {
  const linhas = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Incidente" WHERE "id" = ${id} FOR UPDATE`;
  return linhas.length > 0;
}

/** Violação de CHECK (23514) do incidente, com uma mensagem que diz o que falta. */
export function mensagemRestricao(erro: unknown): string | null {
  let texto = String((erro as { message?: string })?.message ?? "");
  try {
    texto += ` ${JSON.stringify(erro)}`;
  } catch {
    /* circular */
  }
  if (texto.includes("Incidente_datas_em_ordem")) return "Datas fora de ordem: ocorrência ≤ detecção ≤ contenção ≤ resolução.";
  if (texto.includes("Incidente_status_coerente")) return "Contido exige a data de contenção, e resolvido exige a data de resolução.";
  if (texto.includes("Incidente_lgpd_coerente")) return "LGPD: com dados pessoais, informe desde quando se sabe; a avaliação de risco relevante exige justificativa; só há comunicação à ANPD e aos titulares com risco relevante; o descarte do dado pessoal relatado não combina com dado pessoal confirmado.";
  if (texto.includes("Incidente_encerramento_completo")) return "Para encerrar: causa raiz e lições aprendidas (10+ caracteres), o dado pessoal relatado confirmado ou descartado, o risco relevante avaliado e, se houver, as comunicações à ANPD e aos titulares registradas.";
  return null;
}

type IncidenteCompleto = Prisma.IncidenteGetPayload<{ include: { criadoPor: { select: { nome: true } }; encerradoPor: { select: { nome: true } } } }>;

/** O que quem registrou (sem ser ADMIN ou AUDITOR) vê do próprio incidente: o andamento, sem LGPD nem tratamento. */
export function visaoDoRelator(i: IncidenteCompleto) {
  return {
    // Sem o código sequencial (revelaria quantos incidentes a organização teve no ano) e sem a análise interna.
    id: i.id, codigo: null, titulo: i.titulo, descricao: i.descricao, categoria: i.categoria, severidade: i.severidade, status: i.status,
    detectadoEm: i.detectadoEm, ocorridoEm: i.ocorridoEm, criadoEm: i.criadoEm, encerradoEm: i.encerradoEm, relator: true as const,
  };
}

export function visaoDaGestao(i: IncidenteCompleto, agora: Date) {
  const { criadoPor, encerradoPor, ...resto } = i;
  return { ...resto, criadoPor: criadoPor?.nome ?? null, encerradoPor: encerradoPor?.nome ?? null, prazos: prazosLgpd(i, agora), relator: false as const };
}
