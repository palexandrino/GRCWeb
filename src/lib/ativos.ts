// src/lib/ativos.ts
//
// Inventário de ativos com BIA — regras puras: tipos, classificação, criticidade derivada da BIA,
// BIA vencida e validação. Sem Prisma aqui (usado também pelas telas).
import { z } from "zod";
import { idSchema } from "./validacao";

export const TIPOS_ATIVO = ["SISTEMA", "DADOS", "INFRAESTRUTURA", "PROCESSO", "SERVICO_TERCEIRO", "PESSOAS", "LOCAL"] as const;
export type TipoAtivo = (typeof TIPOS_ATIVO)[number];
export const ROTULO_TIPO_ATIVO: Record<TipoAtivo, string> = { SISTEMA: "Sistema", DADOS: "Dados", INFRAESTRUTURA: "Infraestrutura", PROCESSO: "Processo", SERVICO_TERCEIRO: "Serviço de terceiro", PESSOAS: "Pessoas", LOCAL: "Local" };
export const CLASSIFICACOES = ["PUBLICA", "INTERNA", "CONFIDENCIAL", "RESTRITA"] as const;
export type Classificacao = (typeof CLASSIFICACOES)[number];
export const ROTULO_CLASSIFICACAO: Record<Classificacao, string> = { PUBLICA: "Pública", INTERNA: "Interna", CONFIDENCIAL: "Confidencial", RESTRITA: "Restrita" };

export type Bia = { rtoHoras: number; rpoHoras: number; impactoFinanceiro: number; impactoOperacional: number; impactoLegal: number; impactoReputacional: number };
export type CriticidadeAtivo = "BAIXA" | "MEDIA" | "ALTA" | "CRITICA";
export const ROTULO_CRITICIDADE_ATIVO: Record<CriticidadeAtivo, string> = { BAIXA: "Baixa", MEDIA: "Média", ALTA: "Alta", CRITICA: "Crítica" };

/**
 * Criticidade pela BIA: o maior impacto manda (5 crítica, 4 alta, 3 média, 1–2 baixa), e um RTO de até
 * 4 horas sobe para pelo menos alta (o negócio não aguenta a parada). Sem BIA: null.
 */
export function criticidadeDaBia(b: { [K in keyof Bia]?: number | null } | null | undefined): CriticidadeAtivo | null {
  if (!b || b.impactoFinanceiro == null || b.impactoOperacional == null || b.impactoLegal == null || b.impactoReputacional == null || b.rtoHoras == null) return null;
  const maior = Math.max(b.impactoFinanceiro, b.impactoOperacional, b.impactoLegal, b.impactoReputacional);
  const pelos = maior >= 5 ? 3 : maior === 4 ? 2 : maior === 3 ? 1 : 0;
  const nivel = b.rtoHoras <= 4 ? Math.max(pelos, 2) : pelos;
  return (["BAIXA", "MEDIA", "ALTA", "CRITICA"] as const)[nivel]!;
}

export const VALIDADE_BIA_DIAS = 365;

export function biaVencida(biaRevisadaEm: Date | string | null, agora = new Date()): boolean {
  return biaRevisadaEm !== null && new Date(biaRevisadaEm).getTime() + VALIDADE_BIA_DIAS * 86_400_000 < agora.getTime();
}

const semNul = (v: string) => !v.includes("\u0000");
const texto = (min: number, max: number, msg: string) => z.string().refine(semNul, "Caractere inválido (NUL).").transform((v) => v.trim()).pipe(z.string().min(min, msg).max(max, msg));
const impacto = z.number().int().min(1, "Impacto de 1 a 5.").max(5, "Impacto de 1 a 5.");
const horas = z.number().int().min(0, "Horas de 0 a 8760.").max(8760, "Horas de 0 a 8760.");

export const biaSchema = z.strictObject({ rtoHoras: horas, rpoHoras: horas, impactoFinanceiro: impacto, impactoOperacional: impacto, impactoLegal: impacto, impactoReputacional: impacto });

const campos = {
  codigo: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$/, "Código de 2 a 40 caracteres: letras, números, ponto, hífen e sublinhado (ex.: SIS-001)."),
  nome: texto(2, 200, "Nome de 2 a 200 caracteres."),
  tipo: z.enum(TIPOS_ATIVO),
  descricao: z.string().refine(semNul, "Caractere inválido (NUL).").transform((v) => v.trim()).pipe(z.string().max(2000)).nullable().transform((v) => (v ? v : null)),
  donoEmail: z.string().trim().toLowerCase().email("E-mail do dono inválido.").max(254),
  classificacao: z.enum(CLASSIFICACOES),
  dadosPessoais: z.boolean(),
  fornecedorId: idSchema.nullable(),
  riscosIds: z.array(idSchema).max(200),
  controlesIds: z.array(idSchema).max(200),
};

export const ativoCriarSchema = z.strictObject({
  ...campos,
  descricao: campos.descricao.optional().transform((v) => v ?? null),
  dadosPessoais: z.boolean().default(false),
  fornecedorId: idSchema.nullable().optional().transform((v) => v ?? null),
  riscosIds: z.array(idSchema).max(200).default([]),
  controlesIds: z.array(idSchema).max(200).default([]),
  bia: biaSchema.optional(),
});

export const ativoAtualizarSchema = z
  .strictObject(campos)
  .omit({ codigo: true })
  .partial()
  .extend({ ativo: z.boolean().optional(), bia: biaSchema.optional() })
  .refine((d) => Object.values(d).some((v) => v !== undefined), "Nenhum campo para atualizar foi enviado.");
