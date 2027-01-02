// src/lib/auditoria-externa.ts
//
// Área do auditor externo (v0.14.0): regras puras (sem banco) compartilhadas por rotas, telas e testes.
// O sorteio da amostra é feito pelo banco; aqui fica o mesmo algoritmo para conferir (qualquer pessoa
// refaz com a semente e a lista da população) e a sugestão de tamanho pela frequência do controle.
import { createHash } from "node:crypto";
import { z } from "zod";
import { idSchema } from "./validacao";

export const TIPOS_AUDITORIA = ["CERTIFICACAO", "MANUTENCAO", "RECERTIFICACAO", "PCI_DSS", "OUTRA"] as const;
export type TipoAuditoria = (typeof TIPOS_AUDITORIA)[number];
export const ROTULO_TIPO_AUDITORIA: Record<TipoAuditoria, string> = {
  CERTIFICACAO: "Certificação",
  MANUTENCAO: "Manutenção (vigilância)",
  RECERTIFICACAO: "Recertificação",
  PCI_DSS: "Avaliação PCI DSS (QSA)",
  OUTRA: "Outra",
};

export const STATUS_PEDIDO = ["ABERTO", "RESPONDIDO", "DEVOLVIDO", "ACEITO", "CANCELADO"] as const;
export type StatusPedido = (typeof STATUS_PEDIDO)[number];
export const ROTULO_STATUS_PEDIDO: Record<StatusPedido, string> = {
  ABERTO: "Aberto",
  RESPONDIDO: "Respondido",
  DEVOLVIDO: "Devolvido",
  ACEITO: "Aceito",
  CANCELADO: "Cancelado",
};
export const COR_STATUS_PEDIDO: Record<StatusPedido, string> = {
  ABERTO: "text-amber-300",
  RESPONDIDO: "text-sky-300",
  DEVOLVIDO: "text-orange-300",
  ACEITO: "text-emerald-300",
  CANCELADO: "text-slate-500",
};
export const ROTULO_MOVIMENTO: Record<string, string> = {
  RESPOSTA: "Resposta",
  DEVOLUCAO: "Devolução",
  ACEITE: "Aceite",
  CANCELAMENTO: "Cancelamento",
};

/** Pedido que ainda espera alguém (equipe ou auditor). */
export const pedidoEmAberto = (status: string) => status === "ABERTO" || status === "DEVOLVIDO" || status === "RESPONDIDO";
/** Com a equipe interna: aberto ou devolvido (o respondido está com o auditor). */
export const pedidoComEquipe = (status: string) => status === "ABERTO" || status === "DEVOLVIDO";
/** Atrasado: com a equipe e o prazo passou. */
export const pedidoAtrasado = (p: { status: string; prazo: Date | string }, agora = new Date()) => pedidoComEquipe(p.status) && new Date(p.prazo).getTime() < agora.getTime();

/** Janela de acesso: situação agora. */
export function situacaoJanela(a: { status: string; acessoInicio: Date | string; acessoFim: Date | string }, agora = new Date()): "ENCERRADA" | "FUTURA" | "VIGENTE" | "EXPIRADA" {
  if (a.status === "ENCERRADA") return "ENCERRADA";
  const t = agora.getTime();
  if (t < new Date(a.acessoInicio).getTime()) return "FUTURA";
  if (t > new Date(a.acessoFim).getTime()) return "EXPIRADA";
  return "VIGENTE";
}

// ------------------------------------------------------------
// Amostragem
// ------------------------------------------------------------

/**
 * Tamanho de amostra sugerido para teste de controle pela frequência de execução (faixas usuais de
 * auditoria de controles: anual 1, trimestral 2, mensal 2, semanal 5, diária 25, várias por dia 40).
 * Nunca maior que a população.
 */
export function tamanhoSugerido(periodicidadeDias: number, populacao?: number): number {
  let n: number;
  if (periodicidadeDias >= 365) n = 1;
  else if (periodicidadeDias >= 90) n = 2;
  else if (periodicidadeDias >= 28) n = 2;
  else if (periodicidadeDias >= 7) n = 5;
  else if (periodicidadeDias >= 1) n = 25;
  else n = 40;
  return populacao === undefined ? n : Math.max(0, Math.min(n, populacao));
}

const sha256Hex = (texto: string) => createHash("sha256").update(texto, "utf8").digest("hex");

/** Ordenação byte a byte (igual ao ORDER BY do banco para ids ASCII e hex). */
const comparar = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Hash da população: SHA-256 dos ids ordenados, um por linha (igual ao do banco). */
export function hashPopulacao(ids: string[]): string {
  return sha256Hex([...ids].sort(comparar).join("\n"));
}

/** Itens sorteados: os n ids com menor SHA-256(semente + ":" + id). Mesmo algoritmo do banco. */
export function sortearItens(populacao: string[], semente: string, n: number): string[] {
  return [...populacao]
    .map((id) => ({ id, chave: sha256Hex(`${semente}:${id}`) }))
    .sort((a, b) => comparar(a.chave, b.chave) || comparar(a.id, b.id))
    .slice(0, Math.max(0, n))
    .map((x) => x.id);
}

export type AmostraParaConferir = { semente: string; populacaoIds: string[]; itensIds: string[]; hashPopulacao: string; tamanhoAmostra: number };

/** Confere uma amostra gravada: hash da população e itens batem com o algoritmo. */
export function conferirAmostra(a: AmostraParaConferir): { hashConfere: boolean; itensConferem: boolean } {
  const hashConfere = hashPopulacao(a.populacaoIds) === a.hashPopulacao;
  const esperados = sortearItens(a.populacaoIds, a.semente, a.tamanhoAmostra);
  const itensConferem = esperados.length === a.itensIds.length && esperados.every((id, i) => id === a.itensIds[i]);
  return { hashConfere, itensConferem };
}

// ------------------------------------------------------------
// Validação das entradas
// ------------------------------------------------------------
const texto = (min: number, max: number, campo: string) =>
  z
    .string()
    .trim()
    .min(min, `${campo}: mínimo de ${min} caracteres.`)
    .max(max, `${campo}: máximo de ${max} caracteres.`)
    .refine((v) => !v.includes("\u0000"), `${campo}: caractere inválido.`);
const textoOpcional = (max: number, campo: string) =>
  z
    .string()
    .trim()
    .max(max, `${campo}: máximo de ${max} caracteres.`)
    .refine((v) => !v.includes("\u0000"), `${campo}: caractere inválido.`)
    .transform((v) => (v ? v : null))
    .nullable()
    .optional();
const data = (campo: string) => z.coerce.date({ message: `${campo}: data inválida.` }).refine((d) => !Number.isNaN(d.getTime()), `${campo}: data inválida.`);

const DIA = 86_400_000;

const baseAuditoria = z.object({
  titulo: texto(3, 200, "Título"),
  empresaAuditora: texto(2, 200, "Empresa auditora"),
  tipo: z.enum(TIPOS_AUDITORIA),
  normaIds: z.array(idSchema).min(1, "Escolha pelo menos uma norma do escopo.").max(20),
  periodoInicio: data("Início do período auditado"),
  periodoFim: data("Fim do período auditado"),
  acessoInicio: data("Início do acesso"),
  acessoFim: data("Fim do acesso"),
  observacoes: textoOpcional(2000, "Observações"),
});

const coerencia = <T extends { periodoInicio: Date; periodoFim: Date; acessoInicio: Date; acessoFim: Date }>(v: T, ctx: z.RefinementCtx) => {
  if (v.periodoFim.getTime() < v.periodoInicio.getTime()) ctx.addIssue({ code: "custom", message: "O fim do período auditado vem antes do início.", path: ["periodoFim"] });
  if (v.periodoFim.getTime() - v.periodoInicio.getTime() > 1100 * DIA) ctx.addIssue({ code: "custom", message: "Período auditado de até três anos.", path: ["periodoFim"] });
  if (v.acessoFim.getTime() <= v.acessoInicio.getTime()) ctx.addIssue({ code: "custom", message: "O fim do acesso vem antes do início.", path: ["acessoFim"] });
  if (v.acessoFim.getTime() - v.acessoInicio.getTime() > 180 * DIA) ctx.addIssue({ code: "custom", message: "O acesso do auditor é temporário: janela de até 180 dias.", path: ["acessoFim"] });
};

export const auditoriaCriarSchema = baseAuditoria.superRefine(coerencia);
export const auditoriaAtualizarSchema = baseAuditoria.superRefine(coerencia);

export const encerrarAuditoriaSchema = z.object({ conclusao: texto(3, 2000, "Conclusão") });

export const auditorCriarSchema = z.object({
  nome: texto(2, 100, "Nome"),
  email: z.string().trim().toLowerCase().email("E-mail inválido.").max(254),
  senha: z.string().min(12, "A senha inicial precisa de pelo menos 12 caracteres.").max(128),
});

export const pedidoCriarSchema = z.object({
  titulo: texto(3, 200, "Título"),
  descricao: texto(3, 4000, "Descrição"),
  controleId: idSchema.nullable().optional(),
  prazo: data("Prazo"),
});

export const movimentoAuditorSchema = z.object({ texto: z.string().trim().max(4000, "Texto de até 4000 caracteres.").refine((v) => !v.includes("\u0000"), "Caractere inválido.").default("") });

export const amostraCriarSchema = z
  .object({
    controleId: idSchema,
    tamanho: z.coerce.number().int().min(1, "Amostra de pelo menos 1 item.").max(200, "Amostra de até 200 itens."),
    periodoInicio: data("Início").optional(),
    periodoFim: data("Fim").optional(),
    prazo: data("Prazo do pedido"),
  })
  .superRefine((v, ctx) => {
    if (v.periodoInicio && v.periodoFim && v.periodoFim.getTime() < v.periodoInicio.getTime()) ctx.addIssue({ code: "custom", message: "O fim vem antes do início.", path: ["periodoFim"] });
  });

export const ACOES_AUDITOR = ["aceitar", "devolver", "cancelar"] as const;
export type AcaoAuditor = (typeof ACOES_AUDITOR)[number];
export const TIPO_DA_ACAO: Record<AcaoAuditor, "ACEITE" | "DEVOLUCAO" | "CANCELAMENTO"> = { aceitar: "ACEITE", devolver: "DEVOLUCAO", cancelar: "CANCELAMENTO" };
