// src/lib/riscos.ts
//
// Regras do registro de riscos: escala 5×5, níveis e aceite com validade.
import { z } from "zod";
import { idSchema } from "./validacao";

export const TRATAMENTOS = ["MITIGAR", "ACEITAR", "TRANSFERIR", "EVITAR"] as const;
export const STATUS_RISCO = ["ABERTO", "EM_TRATAMENTO", "ENCERRADO"] as const;
export type NivelRisco = "BAIXO" | "MEDIO" | "ALTO" | "CRITICO";

// Faixas usuais da matriz 5×5 (probabilidade × impacto, 1 a 25)
export function nivelRisco(probabilidade: number, impacto: number): { pontuacao: number; nivel: NivelRisco } {
  const pontuacao = probabilidade * impacto;
  const nivel: NivelRisco = pontuacao >= 17 ? "CRITICO" : pontuacao >= 10 ? "ALTO" : pontuacao >= 5 ? "MEDIO" : "BAIXO";
  return { pontuacao, nivel };
}

export const VALIDADE_MAXIMA_ACEITE_DIAS = 365;

type AceiteResumo = { validoAte: Date | string; revogadoEm: Date | string | null };

// Aceite vigente = não revogado e dentro da validade
export function aceiteVigente<T extends AceiteResumo>(aceites: T[], agora = new Date()): T | undefined {
  return aceites.find((a) => !a.revogadoEm && new Date(a.validoAte).getTime() > agora.getTime());
}

// Aceite vencido sem renovação: o risco aceito voltou a ficar descoberto
export function aceiteVencido(aceites: AceiteResumo[], agora = new Date()): boolean {
  if (aceiteVigente(aceites, agora)) return false;
  return aceites.some((a) => !a.revogadoEm && new Date(a.validoAte).getTime() <= agora.getTime());
}

const escala = z.coerce.number().int().min(1, "Use a escala de 1 a 5.").max(5, "Use a escala de 1 a 5.");
const escalaOpcional = escala.nullable().optional();
const textoCurto = (max: number) => z.string().trim().min(1).max(max);
const textoOpcional = (max: number) => z.string().trim().max(max).optional().nullable();

const camposRisco = {
  titulo: textoCurto(200),
  descricao: textoOpcional(4000),
  ativo: textoCurto(200),
  ameaca: textoCurto(500),
  vulnerabilidade: textoOpcional(500),
  categoria: textoOpcional(100),
  probabilidade: escala,
  impacto: escala,
  probabilidadeResidual: escalaOpcional,
  impactoResidual: escalaOpcional,
  tratamento: z.enum(TRATAMENTOS),
  status: z.enum(STATUS_RISCO),
  responsavelEmail: z.string().trim().toLowerCase().email().max(254),
  proximaRevisao: z.coerce.date(),
  controlesIds: z.array(idSchema).max(500).optional(),
};

type DadosResidual = {
  probabilidade?: number;
  impacto?: number;
  probabilidadeResidual?: number | null;
  impactoResidual?: number | null;
};

// Residual: os dois valores juntos, e nunca acima do inerente
function conferirResidual(d: DadosResidual, ctx: z.RefinementCtx) {
  const pr = d.probabilidadeResidual ?? null;
  const ir = d.impactoResidual ?? null;
  if ((pr === null) !== (ir === null)) {
    ctx.addIssue({ code: "custom", message: "Informe probabilidade e impacto residuais juntos." });
    return;
  }
  if (pr !== null && ir !== null && d.probabilidade !== undefined && d.impacto !== undefined && pr * ir > d.probabilidade * d.impacto) {
    ctx.addIssue({ code: "custom", message: "O risco residual não pode ser maior que o inerente." });
  }
}

export const riscoCriarSchema = z
  .object({ ...camposRisco, tratamento: camposRisco.tratamento.default("MITIGAR"), status: camposRisco.status.default("ABERTO") })
  .superRefine(conferirResidual);

// Atualização parcial: a regra do residual é conferida de novo na rota, já com os valores do banco
export const riscoAtualizarSchema = z.object(camposRisco).partial();

export function validarResidual(d: DadosResidual): string | null {
  const r = z.object({}).passthrough().superRefine((_, ctx) => conferirResidual(d, ctx)).safeParse({});
  return r.success ? null : r.error.issues[0]?.message ?? "Risco residual inválido.";
}

export const aceiteRiscoSchema = z.object({
  justificativa: z
    .string({ error: "Explique por que o risco será aceito." })
    .trim()
    .min(20, "A justificativa precisa ter pelo menos 20 caracteres.")
    .max(2000),
  validoAte: z.coerce.date(),
});

export const revogarAceiteSchema = z.object({
  motivo: z.string().trim().min(10, "Explique o motivo da revogação (mínimo de 10 caracteres).").max(1000),
});

// Validade entre amanhã e 12 meses
export function validarValidadeAceite(validoAte: Date, agora = new Date()): string | null {
  const dias = (validoAte.getTime() - agora.getTime()) / 86_400_000;
  if (Number.isNaN(dias) || dias < 1) return "A validade do aceite precisa ser uma data futura.";
  if (dias > VALIDADE_MAXIMA_ACEITE_DIAS + 1) return "O aceite vale no máximo 12 meses. Renove ao vencer.";
  return null;
}

// Relações devolvidas pela API de riscos
export const incluirRisco = {
  controles: { include: { controle: { select: { id: true, nome: true, proximaRevisao: true } } } },
  aceites: {
    orderBy: { criadoEm: "desc" },
    include: { aprovadoPor: { select: { nome: true } }, revogadoPor: { select: { nome: true } } },
  },
  criadoPor: { select: { id: true, nome: true } },
} as const;
