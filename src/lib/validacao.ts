// src/lib/validacao.ts
// Esquemas Zod compartilhados pelas rotas de API.
import { z } from "zod";

export const idSchema = z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/, "Identificador inválido.");

const textoCurto = (max: number) => z.string().trim().min(1).max(max);
const textoOpcional = (max: number) => z.string().trim().max(max).optional().nullable();

export const normaCriarSchema = z.object({
  nome: textoCurto(150),
  descricao: textoOpcional(2000),
});

export const normaAtualizarSchema = z
  .object({ nome: textoCurto(150).optional(), descricao: textoOpcional(2000) })
  .refine((d) => d.nome !== undefined || d.descricao !== undefined, "Nenhum campo para atualizar foi enviado.");

export const requisitoCriarSchema = z.object({
  normaId: idSchema,
  codigo: textoCurto(50),
  descricao: textoCurto(4000),
});

export const requisitoAtualizarSchema = z
  .object({ normaId: idSchema.optional(), codigo: textoCurto(50).optional(), descricao: textoCurto(4000).optional() })
  .refine((d) => d.normaId || d.codigo || d.descricao, "Nenhum campo para atualizar foi enviado.");

const listaIdsRequisitos = z.array(idSchema).max(500).optional();

export const controleCriarSchema = z.object({
  nome: textoCurto(200),
  descricao: textoOpcional(4000),
  responsavelEmail: z.string().trim().toLowerCase().email().max(254),
  periodicidadeDias: z.coerce.number().int().min(1).max(3650),
  proximaRevisao: z.coerce.date(),
  requisitosIds: listaIdsRequisitos,
});

export const controleAtualizarSchema = z.object({
  nome: textoCurto(200).optional(),
  descricao: textoOpcional(4000),
  responsavelEmail: z.string().trim().toLowerCase().email().max(254).optional(),
  periodicidadeDias: z.coerce.number().int().min(1).max(3650).optional(),
  proximaRevisao: z.coerce.date().optional(),
  requisitosIds: listaIdsRequisitos,
});

// Envio de evidência: o remetente explica o que o arquivo comprova e o período coberto
export const envioEvidenciaSchema = z.object({
  controleId: idSchema,
  descricao: z
    .string({ error: "Descreva o que esta evidência comprova." })
    .trim()
    .min(10, "Descreva o que esta evidência comprova (mínimo de 10 caracteres).")
    .max(1000, "A descrição pode ter no máximo 1000 caracteres."),
  periodoReferencia: z
    .string()
    .trim()
    .max(100, "O período pode ter no máximo 100 caracteres.")
    .optional()
    .transform((v) => (v ? v : undefined)),
});

// Revisão: aprovar ou rejeitar. Rejeitar exige parecer para o remetente saber o que corrigir.
export const revisaoEvidenciaSchema = z
  .object({
    decisao: z.enum(["APROVAR", "REJEITAR"], { error: "Decisão inválida." }),
    parecer: z.string().trim().max(2000, "O parecer pode ter no máximo 2000 caracteres.").optional().default(""),
  })
  .refine((d) => d.decisao === "APROVAR" || d.parecer.length >= 10, {
    message: "Explique o motivo da rejeição (mínimo de 10 caracteres).",
    path: ["parecer"],
  });

export const comentarioEvidenciaSchema = z.object({
  texto: z
    .string({ error: "Escreva o comentário." })
    .trim()
    .min(1, "Escreva o comentário.")
    .max(2000, "O comentário pode ter no máximo 2000 caracteres."),
});

// Política de senha: 12+ caracteres, sem exigir símbolos (NIST SP 800-63B)
export const senhaSchema = z.string().min(12, "A senha deve ter pelo menos 12 caracteres.").max(128);

export const papelSchema = z.enum(["USER", "AUDITOR", "ADMIN"]);

export const usuarioCriarSchema = z.object({
  nome: textoCurto(100),
  email: z.string().trim().toLowerCase().email("E-mail inválido.").max(254),
  senha: senhaSchema,
  role: papelSchema.default("USER"),
});

export const usuarioAtualizarSchema = z.object({
  id: idSchema,
  role: papelSchema.optional(),
  senha: senhaSchema.optional().or(z.literal("").transform(() => undefined)),
  resetarMFA: z.boolean().optional(),
});

export const emailSchema = z.object({ email: z.string().trim().toLowerCase().email("E-mail inválido.").max(254) });

export function primeiraMensagem(erro: z.ZodError): string {
  return erro.issues[0]?.message ?? "Dados inválidos.";
}
