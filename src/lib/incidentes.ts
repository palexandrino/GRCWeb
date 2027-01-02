// src/lib/incidentes.ts
//
// Registro de incidentes — regras puras: categorias, status, prazos da LGPD em dias úteis
// (Resolução CD/ANPD 15/2024, art. 6º: comunicar à ANPD e aos titulares em até 3 dias úteis desde que
// se soube que dados pessoais foram afetados; complementar em até 20 dias úteis; em dobro para agente
// de tratamento de pequeno porte) e validação. Sem Prisma aqui (usado também pelas telas).
import { z } from "zod";
import { idSchema } from "./validacao";

export const CATEGORIAS_INCIDENTE = ["MALWARE", "PHISHING", "ACESSO_INDEVIDO", "VAZAMENTO", "INDISPONIBILIDADE", "FRAUDE", "PERDA_EQUIPAMENTO", "OUTRO"] as const;
export type CategoriaIncidente = (typeof CATEGORIAS_INCIDENTE)[number];
export const ROTULO_CATEGORIA: Record<CategoriaIncidente, string> = {
  MALWARE: "Malware", PHISHING: "Phishing", ACESSO_INDEVIDO: "Acesso indevido", VAZAMENTO: "Vazamento de dados", INDISPONIBILIDADE: "Indisponibilidade", FRAUDE: "Fraude", PERDA_EQUIPAMENTO: "Perda ou furto de equipamento", OUTRO: "Outro",
};
export const STATUS_INCIDENTE = ["ABERTO", "CONTIDO", "RESOLVIDO", "ENCERRADO"] as const;
export type StatusIncidente = (typeof STATUS_INCIDENTE)[number];
export const ROTULO_STATUS_INCIDENTE: Record<StatusIncidente, string> = { ABERTO: "Aberto", CONTIDO: "Contido", RESOLVIDO: "Resolvido", ENCERRADO: "Encerrado" };
export const SEVERIDADES = ["BAIXA", "MEDIA", "ALTA", "CRITICA"] as const;

// Horário de Brasília, sem horário de verão desde 2019: UTC−3 fixo.
const OFFSET_MS = -3 * 3_600_000;
const DIA = 86_400_000;

/**
 * Fim (23:59:59.999, horário de Brasília) do N-ésimo dia útil depois do dia de início. Dias úteis =
 * segunda a sexta. Feriados não são descontados: o prazo calculado pode sair mais curto que o legal,
 * nunca mais longo (escolha conservadora).
 */
export function somarDiasUteis(inicio: Date, dias: number): Date {
  let local = Math.floor((inicio.getTime() + OFFSET_MS) / DIA) * DIA; // meia-noite local, em "UTC deslocado"
  let restantes = dias;
  while (restantes > 0) {
    local += DIA;
    const diaSemana = new Date(local).getUTCDay();
    if (diaSemana !== 0 && diaSemana !== 6) restantes--;
  }
  return new Date(local + DIA - 1 - OFFSET_MS);
}

export type SituacaoPrazo = "NAO_SE_APLICA" | "EM_AVALIACAO" | "NO_PRAZO" | "ATRASADO" | "CUMPRIDO" | "CUMPRIDO_COM_ATRASO";
export type PrazosLgpd = {
  aplicavel: boolean;
  anpd: { prazo: string; situacao: SituacaoPrazo } | null;
  titulares: { prazo: string; situacao: SituacaoPrazo } | null;
  complemento: { prazo: string } | null;
};

type DadosLgpd = { dadosPessoais: boolean; dadosPessoaisDesde: Date | null; riscoRelevante: boolean | null; prazoEmDobro: boolean; comunicadoAnpdEm: Date | null; comunicadoTitularesEm: Date | null };

function situacao(prazo: Date, feito: Date | null, riscoRelevante: boolean | null, agora: Date): SituacaoPrazo {
  if (riscoRelevante === false) return "NAO_SE_APLICA";
  if (feito) return feito.getTime() <= prazo.getTime() ? "CUMPRIDO" : "CUMPRIDO_COM_ATRASO";
  if (agora.getTime() > prazo.getTime()) return "ATRASADO";
  return riscoRelevante === null ? "EM_AVALIACAO" : "NO_PRAZO";
}

/** Prazos de comunicação (enquanto o risco relevante está em avaliação, o prazo já corre). */
export function prazosLgpd(i: DadosLgpd, agora = new Date()): PrazosLgpd {
  if (!i.dadosPessoais || !i.dadosPessoaisDesde) return { aplicavel: false, anpd: null, titulares: null, complemento: null };
  const dias = i.prazoEmDobro ? 6 : 3;
  const prazo = somarDiasUteis(i.dadosPessoaisDesde, dias);
  return {
    aplicavel: true,
    anpd: { prazo: prazo.toISOString(), situacao: situacao(prazo, i.comunicadoAnpdEm, i.riscoRelevante, agora) },
    titulares: { prazo: prazo.toISOString(), situacao: situacao(prazo, i.comunicadoTitularesEm, i.riscoRelevante, agora) },
    complemento: i.comunicadoAnpdEm ? { prazo: somarDiasUteis(i.comunicadoAnpdEm, i.prazoEmDobro ? 40 : 20).toISOString() } : null,
  };
}

export function prazoEmRisco(p: PrazosLgpd): boolean {
  return [p.anpd?.situacao, p.titulares?.situacao].some((s) => s === "ATRASADO" || s === "EM_AVALIACAO" || s === "NO_PRAZO");
}

const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

/** Rótulo curto da situação dos prazos da LGPD, para listas. */
export function rotuloPrazo(p: PrazosLgpd | undefined): { texto: string; cor: string } | null {
  if (!p?.aplicavel || !p.anpd) return null;
  const s = [p.anpd.situacao, p.titulares?.situacao];
  if (s.includes("ATRASADO")) return { texto: `atrasado (${dataHora(p.anpd.prazo)})`, cor: "text-red-300" };
  if (s.includes("EM_AVALIACAO")) return { texto: `avaliar risco até ${dataHora(p.anpd.prazo)}`, cor: "text-amber-300" };
  if (s.includes("NO_PRAZO")) return { texto: `comunicar até ${dataHora(p.anpd.prazo)}`, cor: "text-amber-300" };
  if (s.every((x) => x === "NAO_SE_APLICA")) return { texto: "sem risco relevante", cor: "text-slate-400" };
  return { texto: s.includes("CUMPRIDO_COM_ATRASO") ? "comunicado com atraso" : "comunicado", cor: s.includes("CUMPRIDO_COM_ATRASO") ? "text-orange-300" : "text-emerald-300" };
}

const semNul = (v: string) => !v.includes("\u0000");
const texto = (min: number, max: number, msg: string) => z.string().refine(semNul, "Caractere inválido (NUL).").transform((v) => v.trim()).pipe(z.string().min(min, msg).max(max, msg));
const textoOpcional = (max: number) => z.string().refine(semNul, "Caractere inválido (NUL).").transform((v) => v.trim()).pipe(z.string().max(max)).nullable().transform((v) => (v ? v : null));
const data = z.coerce.date({ message: "Data inválida." }).refine((d) => !Number.isNaN(d.getTime()) && d.getFullYear() >= 2000, "Data inválida.");
const email = z.string().trim().toLowerCase().email("E-mail inválido.").max(254);

/** Registro de incidente por qualquer usuário: o que aconteceu e quando foi percebido. */
export const incidenteCriarSchema = z.strictObject({
  titulo: texto(3, 200, "Título de 3 a 200 caracteres."),
  descricao: texto(10, 8000, "Descreva o que aconteceu (10 a 8000 caracteres)."),
  categoria: z.enum(CATEGORIAS_INCIDENTE),
  severidade: z.enum(SEVERIDADES).default("MEDIA"),
  detectadoEm: data,
  ocorridoEm: data.nullable().optional().transform((v) => v ?? null),
  dadosPessoais: z.boolean().default(false),
  /** Só para ADMIN e AUDITOR: desde quando se sabe do dado pessoal afetado (padrão: a detecção). */
  dadosPessoaisDesde: data.nullable().optional().transform((v) => v ?? null),
  responsavelEmail: email.optional(),
});

/** Tratamento do incidente (ADMIN e AUDITOR). O encerramento tem rota própria. */
export const incidenteAtualizarSchema = z
  .strictObject({
    titulo: texto(3, 200, "Título de 3 a 200 caracteres."),
    // O relato original (descricao) não muda; a análise da equipe fica aqui.
    analise: textoOpcional(8000),
    categoria: z.enum(CATEGORIAS_INCIDENTE),
    severidade: z.enum(SEVERIDADES),
    responsavelEmail: email,
    status: z.enum(["ABERTO", "CONTIDO", "RESOLVIDO"]),
    ocorridoEm: data.nullable(),
    detectadoEm: data,
    contidoEm: data.nullable(),
    resolvidoEm: data.nullable(),
    dadosPessoais: z.boolean(),
    dadosPessoaisDesde: data.nullable(),
    descarteDadosPessoais: textoOpcional(4000),
    riscoRelevante: z.boolean().nullable(),
    justificativaRisco: textoOpcional(4000),
    prazoEmDobro: z.boolean(),
    comunicadoAnpdEm: data.nullable(),
    protocoloAnpd: textoOpcional(100),
    comunicadoTitularesEm: data.nullable(),
    causaRaiz: textoOpcional(4000),
    licoesAprendidas: textoOpcional(4000),
    ativosIds: z.array(idSchema).max(200),
    riscosIds: z.array(idSchema).max(200),
    controlesIds: z.array(idSchema).max(200),
  })
  .partial()
  .refine((d) => Object.values(d).some((v) => v !== undefined), "Nenhum campo para atualizar foi enviado.");

export const notaSchema = z.strictObject({ texto: texto(3, 8000, "Nota de 3 a 8000 caracteres.") });
export const encerrarSchema = z.strictObject({
  causaRaiz: texto(10, 4000, "Causa raiz de 10 a 4000 caracteres.").optional(),
  licoesAprendidas: texto(10, 4000, "Lições aprendidas de 10 a 4000 caracteres.").optional(),
});
