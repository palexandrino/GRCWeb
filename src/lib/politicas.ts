// src/lib/politicas.ts
//
// Gestão de políticas — regras puras e validação, usadas pela API e pelas telas (sem Prisma e sem
// node:crypto aqui: o hash do texto é calculado pelo banco e conferido em politicas-servidor.ts).
import { z } from "zod";
import { idSchema } from "./validacao";

export const STATUS_VERSAO = ["RASCUNHO", "VIGENTE", "SUBSTITUIDA"] as const;
export type StatusVersao = (typeof STATUS_VERSAO)[number];
export const ROTULO_STATUS_VERSAO: Record<StatusVersao, string> = { RASCUNHO: "Rascunho", VIGENTE: "Vigente", SUBSTITUIDA: "Substituída" };

const DIA = 86_400_000;

/** Data da próxima revisão da versão vigente: aprovação + periodicidade. */
export function proximaRevisao(aprovadoEm: Date, periodicidadeDias: number): Date {
  return new Date(aprovadoEm.getTime() + periodicidadeDias * DIA);
}

export function revisaoVencida(aprovadoEm: Date | null, periodicidadeDias: number, agora = new Date()): boolean {
  return aprovadoEm !== null && proximaRevisao(aprovadoEm, periodicidadeDias).getTime() < agora.getTime();
}

/** Adesão: ciências da versão vigente sobre o total de usuários, em % inteiro (null sem usuários). */
export function percentualAdesao(ciencias: number, usuarios: number): number | null {
  return usuarios > 0 ? Math.min(100, Math.round((ciencias / usuarios) * 100)) : null;
}

// O PostgreSQL não guarda o caractere NUL em TEXT: recusado na validação (400, não 500).
const semNul = (v: string) => !v.includes("\u0000");
const MSG_NUL = "O texto tem um caractere inválido (NUL).";
const texto = () => z.string().refine(semNul, MSG_NUL);

const conteudo = z
  .string({ message: "O texto da política é obrigatório." })
  .refine(semNul, MSG_NUL)
  .trim()
  .min(20, "O texto da política precisa de pelo menos 20 caracteres.")
  .max(100_000, "O texto da política pode ter até 100.000 caracteres.");
const resumoMudancas = texto().trim().max(1000, "O resumo das mudanças pode ter até 1000 caracteres.").optional().transform((v) => (v ? v : undefined));
const hash = z.string({ message: "Recarregue a página e leia o texto antes de confirmar." }).regex(/^[0-9a-f]{64}$/, "Hash do texto inválido.");

export const politicaCriarSchema = z.strictObject({
  codigo: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/, "Código de 2 a 40 caracteres: letras, números, ponto, hífen e sublinhado (ex.: POL-SI-001)."),
  titulo: texto().trim().min(3, "Título muito curto.").max(200, "Título muito longo."),
  descricao: texto().trim().max(2000).optional().transform((v) => (v ? v : undefined)),
  periodicidadeRevisaoDias: z.number().int().min(30).max(1095).default(365),
  conteudo,
  controles: z.array(idSchema).max(200).default([]),
});

export const politicaAtualizarSchema = z
  .strictObject({
    titulo: texto().trim().min(3, "Título muito curto.").max(200, "Título muito longo.").optional(),
    descricao: texto().trim().max(2000).nullable().optional(),
    periodicidadeRevisaoDias: z.number().int().min(30).max(1095).optional(),
    controles: z.array(idSchema).max(200).optional(),
  })
  .refine((d) => Object.values(d).some((v) => v !== undefined), "Nenhum campo para atualizar foi enviado.");

export const rascunhoCriarSchema = z.strictObject({ conteudo: conteudo.optional(), resumoMudancas });
export const rascunhoEditarSchema = z.strictObject({ conteudo, resumoMudancas });
/**
 * Ciência leva o hash do texto vigente que a pessoa leu. A aprovação leva o hash da revisão: texto,
 * resumo das mudanças, título e periodicidade que o aprovador tem na tela (ver hashRevisao).
 */
export const comHashSchema = z.strictObject({ hash });
