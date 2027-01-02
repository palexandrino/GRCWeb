// src/lib/trust.ts
//
// Trust Center (v0.15.0): regras puras (sem banco) compartilhadas por rotas, telas e testes.
import { z } from "zod";
import { idSchema } from "./validacao";

export const CATEGORIAS_DOCUMENTO = ["CERTIFICADO", "RELATORIO", "POLITICA", "QUESTIONARIO", "OUTRO"] as const;
export type CategoriaDocumento = (typeof CATEGORIAS_DOCUMENTO)[number];
export const ROTULO_CATEGORIA: Record<CategoriaDocumento, string> = {
  CERTIFICADO: "Certificado",
  RELATORIO: "Relatório",
  POLITICA: "Política",
  QUESTIONARIO: "Questionário de segurança",
  OUTRO: "Outro",
};
export const ACESSOS_DOCUMENTO = ["PUBLICO", "SOB_NDA"] as const;
export type AcessoDocumento = (typeof ACESSOS_DOCUMENTO)[number];
export const ROTULO_ACESSO: Record<AcessoDocumento, string> = { PUBLICO: "Público", SOB_NDA: "Sob NDA" };

export const ROTULO_SOLICITACAO: Record<string, string> = {
  PENDENTE: "Pendente",
  APROVADA: "Aprovada",
  RECUSADA: "Recusada",
  REVOGADA: "Revogada",
  EXPIRADA: "Link vencido",
  ESGOTADA: "Downloads esgotados",
};

type SolicitacaoBase = { status: string; expiraEm: Date | string | null; downloads: number; maxDownloads: number | null };

/** Situação vista pelas pessoas: a aprovada vira "vencida" ou "esgotada" sem mudar no banco. */
export function situacaoSolicitacao(s: SolicitacaoBase, agora = new Date()): string {
  if (s.status !== "APROVADA") return s.status;
  if (s.expiraEm && new Date(s.expiraEm).getTime() <= agora.getTime()) return "EXPIRADA";
  if (s.maxDownloads !== null && s.downloads >= s.maxDownloads) return "ESGOTADA";
  return "APROVADA";
}

/** Link ainda utilizável para baixar. */
export const linkUtilizavel = (s: SolicitacaoBase, agora = new Date()) => situacaoSolicitacao(s, agora) === "APROVADA";

/** Documento visível na página pública: publicado e dentro da validade. */
export const documentoVisivel = (d: { publicado: boolean; validoAte: Date | string | null }, agora = new Date()) =>
  d.publicado && (!d.validoAte || new Date(d.validoAte).getTime() > agora.getTime());

/** Certificação exibida como válida. */
export const certificacaoValida = (c: { validaAte: Date | string }, agora = new Date()) => new Date(c.validaAte).getTime() > agora.getTime();

/** Percentual de requisitos aplicáveis implementados (parcial conta meio), para o resumo público. */
export function percentualImplementado(r: { IMPLEMENTADO: number; PARCIAL: number; NAO_IMPLEMENTADO: number; SEM_DECISAO: number }): number | null {
  const base = r.IMPLEMENTADO + r.PARCIAL + r.NAO_IMPLEMENTADO + r.SEM_DECISAO;
  if (base === 0) return null;
  return Math.round(((r.IMPLEMENTADO + r.PARCIAL / 2) / base) * 100);
}

// ------------------------------------------------------------
// Validação
// ------------------------------------------------------------
const semNulo = (v: string) => !v.includes("\u0000");
const texto = (min: number, max: number, campo: string) =>
  z.string().trim().min(min, `${campo}: mínimo de ${min} caracteres.`).max(max, `${campo}: máximo de ${max} caracteres.`).refine(semNulo, `${campo}: caractere inválido.`);
const textoOpcional = (max: number, campo: string) =>
  z.string().trim().max(max, `${campo}: máximo de ${max} caracteres.`).refine(semNulo, `${campo}: caractere inválido.`).transform((v) => (v ? v : null)).nullable().optional();
const dataOpcional = z
  .union([z.literal(""), z.null(), z.coerce.date()])
  .optional()
  .transform((v) => (v instanceof Date && !Number.isNaN(v.getTime()) ? v : null));

export const configTrustSchema = z.object({
  publicado: z.boolean(),
  titulo: texto(3, 120, "Título"),
  apresentacao: z.string().trim().max(3000, "Apresentação de até 3000 caracteres.").refine(semNulo, "Caractere inválido."),
  contatoSeguranca: z.union([z.literal(""), z.string().trim().toLowerCase().email("E-mail de contato inválido.").max(254)]).transform((v) => v || null),
  mostrarSubprocessadores: z.boolean(),
  validadeLinkDias: z.coerce.number().int().min(1, "Validade do link de 1 a 30 dias.").max(30, "Validade do link de 1 a 30 dias."),
  maxDownloads: z.coerce.number().int().min(1, "Limite de downloads de 1 a 50.").max(50, "Limite de downloads de 1 a 50."),
  normaIds: z.array(idSchema).max(20),
});

export const termoSchema = z.object({ texto: texto(50, 20000, "Texto do termo") });

export const documentoMetaSchema = z.object({
  titulo: texto(3, 200, "Título"),
  descricao: textoOpcional(1000, "Descrição"),
  categoria: z.enum(CATEGORIAS_DOCUMENTO),
  acesso: z.enum(ACESSOS_DOCUMENTO),
  publicado: z.coerce.boolean(),
  validoAte: dataOpcional,
  ordem: z.coerce.number().int().min(0).max(999).default(0),
});

export const certificacaoSchema = z
  .object({
    nome: texto(2, 120, "Nome"),
    emissor: texto(2, 120, "Emissor"),
    escopo: textoOpcional(500, "Escopo"),
    emitidaEm: z.coerce.date({ message: "Data de emissão inválida." }),
    validaAte: z.coerce.date({ message: "Validade inválida." }),
    documentoId: idSchema.nullable().optional(),
    publicado: z.boolean().default(true),
    ordem: z.coerce.number().int().min(0).max(999).default(0),
  })
  .refine((v) => v.validaAte.getTime() > v.emitidaEm.getTime(), { message: "A validade vem depois da emissão.", path: ["validaAte"] });

export const subprocessadorSchema = z.object({
  finalidade: texto(3, 300, "Finalidade"),
  localizacao: texto(2, 100, "Localização"),
  publicado: z.boolean().default(true),
});

/** Formulário público. `site` é o campo armadilha: humano não vê nem preenche. */
export const solicitacaoPublicaSchema = z.object({
  nome: texto(2, 120, "Nome"),
  email: z.string().trim().toLowerCase().email("E-mail inválido.").max(254),
  empresa: texto(2, 200, "Empresa"),
  motivo: textoOpcional(1000, "Motivo"),
  documentoIds: z.array(idSchema).min(1, "Escolha pelo menos um documento.").max(20),
  termoId: idSchema,
  aceite: z.literal(true, { message: "É preciso aceitar o termo de confidencialidade." }),
  site: z.string().max(200).optional(),
});

export const ACOES_SOLICITACAO = ["aprovar", "recusar", "revogar"] as const;
export type AcaoSolicitacao = (typeof ACOES_SOLICITACAO)[number];
export const decisaoSolicitacaoSchema = z.object({
  motivo: textoOpcional(1000, "Motivo"),
  validadeDias: z.coerce.number().int().min(1).max(30).optional(),
  maxDownloads: z.coerce.number().int().min(1).max(50).optional(),
});

export const retencaoSchema = z.object({ dias: z.coerce.number().int().min(30, "Retenção mínima de 30 dias.").max(3650) });
