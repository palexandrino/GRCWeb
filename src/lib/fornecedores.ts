// src/lib/fornecedores.ts
//
// Riscos de fornecedores (TPRM) — regras puras: questionário versionado, perguntas aplicáveis pelo
// perfil do fornecedor, pontuação, resultado sugerido, periodicidade de reavaliação, CNPJ (numérico e
// alfanumérico) e validação. Sem Prisma nem node:crypto aqui (usado também pelas telas).
import { z } from "zod";
import { idSchema } from "./validacao";

export const CRITICIDADES = ["BAIXA", "MEDIA", "ALTA", "CRITICA"] as const;
export type Criticidade = (typeof CRITICIDADES)[number];
export const ROTULO_CRITICIDADE: Record<Criticidade, string> = { BAIXA: "Baixa", MEDIA: "Média", ALTA: "Alta", CRITICA: "Crítica" };
export const COR_CRITICIDADE: Record<Criticidade, string> = { BAIXA: "text-slate-300", MEDIA: "text-amber-200", ALTA: "text-orange-300", CRITICA: "text-red-300" };
export const RESULTADOS = ["APTO", "APTO_COM_RESSALVAS", "NAO_APTO"] as const;
export type Resultado = (typeof RESULTADOS)[number];
export const ROTULO_RESULTADO: Record<Resultado, string> = { APTO: "Apto", APTO_COM_RESSALVAS: "Apto com ressalvas", NAO_APTO: "Não apto" };
export const COR_RESULTADO: Record<Resultado, string> = { APTO: "text-emerald-300", APTO_COM_RESSALVAS: "text-amber-300", NAO_APTO: "text-red-300" };
export const RESPOSTAS = ["SIM", "PARCIAL", "NAO", "NA"] as const;
export type Resposta = (typeof RESPOSTAS)[number];
export const ROTULO_RESPOSTA: Record<Resposta, string> = { SIM: "Sim", PARCIAL: "Parcial", NAO: "Não", NA: "Não se aplica" };

/** Perfil do fornecedor que decide quais perguntas se aplicam. */
export type PerfilFornecedor = { acessoSistemas: boolean; dadosPessoais: boolean; dadosSensiveis: boolean; dadosCartao: boolean };
type Condicao = "SEMPRE" | keyof PerfilFornecedor;

export type Pergunta = {
  id: string;
  grupo: string;
  texto: string;
  peso: 1 | 2 | 3;
  /** "Não" numa pergunta crítica torna o fornecedor não apto, qualquer que seja a pontuação. */
  critica: boolean;
  condicao: Condicao;
  referencias: string[];
};

export const QUESTIONARIO_ATUAL = "tprm-v1";

/**
 * Questionário tprm-v1. Nunca altere uma versão publicada: crie tprm-v2 (as avaliações guardam a
 * versão usada e o texto das perguntas fica no conteúdo congelado).
 */
export const QUESTIONARIOS: Record<string, readonly Pergunta[]> = {
  "tprm-v1": [
    { id: "G1", grupo: "Governança", texto: "O fornecedor mantém política de segurança da informação aprovada e revisada nos últimos 12 meses?", peso: 2, critica: false, condicao: "SEMPRE", referencias: ["ISO 27001:2022 A.5.1"] },
    { id: "G2", grupo: "Governança", texto: "Há responsável formal por segurança da informação e um contato definido para incidentes?", peso: 1, critica: false, condicao: "SEMPRE", referencias: ["ISO 27001:2022 A.5.2", "A.5.24"] },
    { id: "G3", grupo: "Governança", texto: "O fornecedor tem certificação ou relatório independente vigente (ISO 27001, SOC 2, AOC PCI DSS) que cobre o serviço?", peso: 2, critica: false, condicao: "SEMPRE", referencias: ["ISO 27001:2022 A.5.22"] },
    { id: "C1", grupo: "Contrato", texto: "O contrato tem cláusulas de segurança da informação, confidencialidade e direito de auditoria?", peso: 3, critica: true, condicao: "SEMPRE", referencias: ["ISO 27001:2022 A.5.20", "PCI DSS 4.0.1 12.8.2"] },
    { id: "C2", grupo: "Contrato", texto: "O contrato obriga o fornecedor a comunicar incidentes de segurança em prazo definido?", peso: 2, critica: true, condicao: "SEMPRE", referencias: ["ISO 27001:2022 A.5.20", "LGPD art. 48"] },
    { id: "A1", grupo: "Acesso", texto: "Os acessos do fornecedor aos nossos sistemas são nominais, com MFA e revisados periodicamente?", peso: 3, critica: true, condicao: "acessoSistemas", referencias: ["ISO 27001:2022 A.5.18", "A.8.5", "PCI DSS 4.0.1 8.2.2"] },
    { id: "A2", grupo: "Acesso", texto: "Os acessos são revogados no fim do contrato e na saída de pessoas do fornecedor?", peso: 2, critica: false, condicao: "acessoSistemas", referencias: ["ISO 27001:2022 A.5.18"] },
    { id: "P1", grupo: "Proteção", texto: "Os dados são criptografados em trânsito e em repouso?", peso: 2, critica: false, condicao: "SEMPRE", referencias: ["ISO 27001:2022 A.8.24"] },
    { id: "P2", grupo: "Proteção", texto: "Há gestão de vulnerabilidades com prazo de correção e teste de intrusão periódico?", peso: 2, critica: false, condicao: "SEMPRE", referencias: ["ISO 27001:2022 A.8.8"] },
    { id: "P3", grupo: "Proteção", texto: "Há backup testado e plano de continuidade para o serviço prestado?", peso: 2, critica: false, condicao: "SEMPRE", referencias: ["ISO 27001:2022 A.5.30", "A.8.13"] },
    { id: "P4", grupo: "Proteção", texto: "O fornecedor avalia e controla os próprios subcontratados que tocam o serviço?", peso: 1, critica: false, condicao: "SEMPRE", referencias: ["ISO 27001:2022 A.5.21"] },
    { id: "L1", grupo: "Dados pessoais", texto: "O fornecedor trata os dados pessoais só conforme as nossas instruções e para a finalidade contratada?", peso: 3, critica: true, condicao: "dadosPessoais", referencias: ["LGPD art. 39"] },
    { id: "L2", grupo: "Dados pessoais", texto: "Há medidas de segurança e registro das operações de tratamento de dados pessoais?", peso: 2, critica: false, condicao: "dadosPessoais", referencias: ["LGPD art. 37", "art. 46"] },
    { id: "L3", grupo: "Dados pessoais", texto: "Dados pessoais sensíveis têm controles adicionais (acesso restrito, criptografia, minimização)?", peso: 2, critica: false, condicao: "dadosSensiveis", referencias: ["LGPD art. 11", "art. 46"] },
    { id: "K1", grupo: "Dados de cartão", texto: "O fornecedor mantém conformidade PCI DSS vigente para o serviço e a matriz de responsabilidades foi acordada por escrito?", peso: 3, critica: true, condicao: "dadosCartao", referencias: ["PCI DSS 4.0.1 12.8.4", "12.8.5", "12.9"] },
  ],
};

export function perguntasAplicaveis(versao: string, perfil: PerfilFornecedor): Pergunta[] {
  const perguntas = QUESTIONARIOS[versao];
  if (!perguntas) throw new Error(`Questionário desconhecido: ${versao}`);
  return perguntas.filter((p) => p.condicao === "SEMPRE" || perfil[p.condicao]);
}

export type RespostaItem = { resposta: Resposta; observacao?: string };
export type Respostas = Record<string, RespostaItem>;

const VALOR: Record<Exclude<Resposta, "NA">, number> = { SIM: 1, PARCIAL: 0.5, NAO: 0 };
const ORDEM_RESULTADO: Record<Resultado, number> = { NAO_APTO: 0, APTO_COM_RESSALVAS: 1, APTO: 2 };

/** O resultado escolhido pelo avaliador não pode ser melhor que o sugerido (o banco também confere). */
export function resultadoPermitido(escolhido: Resultado, sugerido: Resultado): boolean {
  return ORDEM_RESULTADO[escolhido] <= ORDEM_RESULTADO[sugerido];
}

export type Calculo = {
  pontuacao: number;
  sugestao: Resultado;
  pendentes: string[]; // perguntas aplicáveis sem resposta válida
  apontamentos: { id: string; texto: string; resposta: Resposta; critica: boolean; observacao?: string }[];
};

/**
 * Pontuação (0 a 100) pelas perguntas aplicáveis respondidas (Não se aplica fica fora da conta) e o
 * resultado sugerido: "Não" em pergunta crítica → não apto; senão ≥ 80 sem "Parcial" em crítica → apto;
 * ≥ 60 → apto com ressalvas; abaixo disso → não apto.
 */
export function calcular(versao: string, perfil: PerfilFornecedor, respostas: Respostas): Calculo {
  const aplicaveis = perguntasAplicaveis(versao, perfil);
  let soma = 0;
  let pesos = 0;
  let criticaNao = false;
  let criticaParcial = false;
  const pendentes: string[] = [];
  const apontamentos: Calculo["apontamentos"] = [];
  for (const p of aplicaveis) {
    const r = respostas[p.id];
    if (!r || !validaItem(p, r)) {
      pendentes.push(p.id);
      continue;
    }
    if (r.resposta === "NA") continue;
    soma += p.peso * VALOR[r.resposta];
    pesos += p.peso;
    if (r.resposta !== "SIM") apontamentos.push({ id: p.id, texto: p.texto, resposta: r.resposta, critica: p.critica, observacao: r.observacao });
    if (p.critica && r.resposta === "NAO") criticaNao = true;
    if (p.critica && r.resposta === "PARCIAL") criticaParcial = true;
  }
  const pontuacao = pesos > 0 ? Math.round((soma / pesos) * 100) : 0;
  const sugestao: Resultado = criticaNao || pesos === 0 ? "NAO_APTO" : pontuacao >= 80 && !criticaParcial ? "APTO" : pontuacao >= 60 ? "APTO_COM_RESSALVAS" : "NAO_APTO";
  return { pontuacao, sugestao, pendentes, apontamentos };
}

/** Observação obrigatória para Parcial, Não e Não se aplica; pergunta crítica não aceita Não se aplica. */
function validaItem(p: Pergunta, r: RespostaItem): boolean {
  if (!RESPOSTAS.includes(r.resposta)) return false;
  if (r.resposta === "NA" && p.critica) return false;
  if (r.resposta !== "SIM" && (r.observacao ?? "").trim().length < 5) return false;
  return true;
}

const DIA = 86_400_000;
export const PERIODICIDADE_DIAS: Record<Criticidade, number> = { CRITICA: 180, ALTA: 365, MEDIA: 730, BAIXA: 1095 };

/** Próxima avaliação: pela criticidade, encurtada por ressalvas (máx. 180 dias) ou inaptidão (máx. 90). */
export function diasAteReavaliar(criticidade: Criticidade, resultado: Resultado): number {
  const base = PERIODICIDADE_DIAS[criticidade];
  return resultado === "NAO_APTO" ? Math.min(base, 90) : resultado === "APTO_COM_RESSALVAS" ? Math.min(base, 180) : base;
}

export function proximaAvaliacao(concluidoEm: Date, criticidade: Criticidade, resultado: Resultado): Date {
  return new Date(concluidoEm.getTime() + diasAteReavaliar(criticidade, resultado) * DIA);
}

/**
 * CNPJ numérico ou alfanumérico (14 caracteres: 12 alfanuméricos e 2 dígitos). Cada caractere vale o
 * código ASCII menos 48 (0–9 → 0–9, A–Z → 17–42) e os dígitos seguem o módulo 11 de sempre. Devolve o
 * CNPJ normalizado (sem máscara, maiúsculo) ou null se for inválido.
 */
export function normalizarCnpj(entrada: string): string | null {
  const v = entrada.toUpperCase().replace(/[.\-/\s]/g, "");
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(v)) return null;
  if (/^(.)\1{13}$/.test(v)) return null;
  const dv = (base: string) => {
    const pesos = base.length === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const soma = [...base].reduce((acc, c, i) => acc + (c.charCodeAt(0) - 48) * pesos[i]!, 0);
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  const d1 = dv(v.slice(0, 12));
  const d2 = dv(v.slice(0, 12) + d1);
  return v.endsWith(`${d1}${d2}`) ? v : null;
}

export function formatarCnpj(v: string): string {
  return `${v.slice(0, 2)}.${v.slice(2, 5)}.${v.slice(5, 8)}/${v.slice(8, 12)}-${v.slice(12)}`;
}

// ---------------------------------------------------------------- validação

const semNul = (v: string) => !v.includes("\u0000");
const texto = (min: number, max: number, msg = "Texto inválido.") => z.string().refine(semNul, "Caractere inválido (NUL).").transform((v) => v.trim()).pipe(z.string().min(min, msg).max(max, msg));
const opcional = (max: number) => z.string().refine(semNul, "Caractere inválido (NUL).").transform((v) => v.trim()).pipe(z.string().max(max)).optional().nullable().transform((v) => (v ? v : null));
const email = z.string().trim().toLowerCase().email("E-mail inválido.").max(254);

// Campos sem default: no cadastro os booleanos e as listas ganham default; na atualização, campo não
// enviado fica como está (um default ali zeraria o que não veio).
const camposFornecedor = {
  nome: texto(2, 200, "Nome de 2 a 200 caracteres."),
  documento: z
    .string()
    .nullable()
    .transform((v, ctx) => {
      if (!v || !v.trim()) return null;
      const n = normalizarCnpj(v);
      if (!n) ctx.addIssue({ code: "custom", message: "CNPJ inválido (confira os dígitos verificadores)." });
      return n;
    }),
  servico: texto(3, 1000, "Descreva o serviço (3 a 1000 caracteres)."),
  categoria: opcional(100),
  criticidade: z.enum(CRITICIDADES),
  acessoSistemas: z.boolean(),
  dadosPessoais: z.boolean(),
  dadosSensiveis: z.boolean(),
  dadosCartao: z.boolean(),
  responsavelEmail: email,
  contatoNome: opcional(200),
  contatoEmail: z.union([email, z.literal("")]).nullable().transform((v) => (v ? v : null)),
  riscosIds: z.array(idSchema).max(200),
  controlesIds: z.array(idSchema).max(200),
};

export const MSG_SENSIVEL = "Dado pessoal sensível também é dado pessoal: marque os dois.";

export const fornecedorCriarSchema = z
  .strictObject({
    ...camposFornecedor,
    documento: camposFornecedor.documento.optional().transform((v) => v ?? null),
    contatoEmail: camposFornecedor.contatoEmail.optional().transform((v) => v ?? null),
    acessoSistemas: z.boolean().default(false),
    dadosPessoais: z.boolean().default(false),
    dadosSensiveis: z.boolean().default(false),
    dadosCartao: z.boolean().default(false),
    riscosIds: z.array(idSchema).max(200).default([]),
    controlesIds: z.array(idSchema).max(200).default([]),
  })
  .refine((d) => !d.dadosSensiveis || d.dadosPessoais, MSG_SENSIVEL);

export const fornecedorAtualizarSchema = z
  .strictObject(camposFornecedor)
  .partial()
  .extend({ ativo: z.boolean().optional() })
  .refine((d) => Object.values(d).some((v) => v !== undefined), "Nenhum campo para atualizar foi enviado.");

const respostaItemSchema = z.strictObject({
  resposta: z.enum(RESPOSTAS),
  observacao: z.string().refine(semNul, "Caractere inválido (NUL).").transform((v) => v.trim()).pipe(z.string().max(2000, "Observação de até 2000 caracteres.")).optional(),
});

/** Respostas do rascunho: só ids de perguntas do questionário (validadas contra ele na rota). */
export const respostasSchema = z.strictObject({
  respostas: z.record(z.string().regex(/^[A-Z][0-9]{1,2}$/, "Pergunta inválida."), respostaItemSchema).refine((r) => Object.keys(r).length <= 60, "Respostas demais."),
});

export const avaliacaoCriarSchema = z.strictObject({ copiarDaUltima: z.boolean().default(true) });
export const devolverSchema = z.strictObject({ motivo: texto(10, 2000, "Explique o motivo da devolução (10 a 2000 caracteres).") });
export const concluirSchema = z.strictObject({
  hash: z.string().regex(/^[0-9a-f]{64}$/, "Recarregue a página e revise a avaliação antes de concluir."),
  resultado: z.enum(RESULTADOS),
  parecer: texto(10, 4000, "Parecer de 10 a 4000 caracteres."),
});
