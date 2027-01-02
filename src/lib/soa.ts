// src/lib/soa.ts
//
// Declaração de Aplicabilidade (SoA) por norma — regras puras, usadas pela API, pela tela e pela
// exportação (sem Prisma aqui).
//
// A decisão (aplicável ou excluído, com justificativa) é do usuário. A situação de implementação
// não é digitada: sai dos controles mapeados ao requisito, e cada lacuna vem com o motivo. Assim a
// SoA e a análise de gap nunca contradizem o que os controles mostram.
import { z } from "zod";

export const SITUACOES_SOA = ["IMPLEMENTADO", "PARCIAL", "NAO_IMPLEMENTADO", "EXCLUIDO", "SEM_DECISAO"] as const;
export type SituacaoSoa = (typeof SITUACOES_SOA)[number];

export const ROTULO_SITUACAO: Record<SituacaoSoa, string> = {
  IMPLEMENTADO: "Implementado",
  PARCIAL: "Parcial",
  NAO_IMPLEMENTADO: "Não implementado",
  EXCLUIDO: "Excluído",
  SEM_DECISAO: "Sem decisão",
};

/** O que a SoA precisa saber de cada controle mapeado. */
export type ControleSoa = {
  id: string;
  nome: string;
  temEvidenciaAtiva: boolean;
  proximaRevisao: Date;
  ultimoTeste: "PASSOU" | "FALHOU" | "NAO_TESTADO" | null;
  achadosGravesAbertos: number;
};

export type DecisaoSoa = { aplicavel: boolean; justificativa: string };

export type ItemSoa = {
  requisitoId: string;
  codigo: string;
  descricao: string;
  decisao: (DecisaoSoa & { atualizadoEm: Date; atualizadoPor: string | null }) | null;
  situacao: SituacaoSoa;
  motivos: string[];
  controles: { id: string; nome: string; efetivo: boolean }[];
};

/** Um controle é efetivo quando tem evidência aprovada, está no prazo, não reprovou no último teste e não tem achado grave aberto. */
export function avaliarControle(c: ControleSoa, agora: Date): { efetivo: boolean; motivos: string[] } {
  const motivos: string[] = [];
  if (!c.temEvidenciaAtiva) motivos.push(`"${c.nome}" sem evidência aprovada vigente`);
  if (c.proximaRevisao.getTime() < agora.getTime()) motivos.push(`"${c.nome}" com revisão vencida`);
  if (c.ultimoTeste === "FALHOU") motivos.push(`último teste de "${c.nome}" reprovado`);
  if (c.achadosGravesAbertos > 0) motivos.push(`"${c.nome}" com ${c.achadosGravesAbertos} achado(s) alto(s) ou crítico(s) aberto(s)`);
  return { efetivo: motivos.length === 0, motivos };
}

export function avaliarRequisito(decisao: DecisaoSoa | null, controles: readonly ControleSoa[], agora: Date): Pick<ItemSoa, "situacao" | "motivos" | "controles"> {
  const avaliados = controles.map((c) => ({ c, ...avaliarControle(c, agora) }));
  const lista = avaliados.map(({ c, efetivo }) => ({ id: c.id, nome: c.nome, efetivo }));
  if (!decisao) return { situacao: "SEM_DECISAO", motivos: ["aplicabilidade ainda não decidida"], controles: lista };
  if (!decisao.aplicavel) return { situacao: "EXCLUIDO", motivos: [], controles: lista };
  if (avaliados.length === 0) return { situacao: "NAO_IMPLEMENTADO", motivos: ["nenhum controle mapeado"], controles: lista };
  const motivos = avaliados.flatMap((a) => a.motivos);
  const efetivos = avaliados.filter((a) => a.efetivo).length;
  if (efetivos === avaliados.length) return { situacao: "IMPLEMENTADO", motivos: [], controles: lista };
  return { situacao: efetivos === 0 ? "NAO_IMPLEMENTADO" : "PARCIAL", motivos, controles: lista };
}

export type ResumoSoa = Record<SituacaoSoa, number> & {
  total: number;
  aplicaveis: number;
  /** Implementados sobre aplicáveis, em % inteiro (null sem aplicáveis). */
  percentualImplementado: number | null;
};

export function resumirSoa(itens: readonly Pick<ItemSoa, "situacao">[]): ResumoSoa {
  const contagem = Object.fromEntries(SITUACOES_SOA.map((s) => [s, 0])) as Record<SituacaoSoa, number>;
  for (const i of itens) contagem[i.situacao] += 1;
  const aplicaveis = contagem.IMPLEMENTADO + contagem.PARCIAL + contagem.NAO_IMPLEMENTADO;
  return { ...contagem, total: itens.length, aplicaveis, percentualImplementado: aplicaveis ? Math.round((contagem.IMPLEMENTADO / aplicaveis) * 100) : null };
}

/** Ordena códigos como pessoas leem: A.5.2 antes de A.5.10, Art. 7 antes de Art. 46. */
export function compararCodigos(a: string, b: string): number {
  return a.localeCompare(b, "pt-BR", { numeric: true, sensitivity: "base" });
}

// ─── Validação ────────────────────────────────────────────────────────────

export const decisaoSoaSchema = z.strictObject({
  aplicavel: z.boolean({ message: "Informe se o requisito é aplicável." }),
  justificativa: z
    .string({ message: "A justificativa é obrigatória." })
    .trim()
    .min(10, "Justifique a decisão com pelo menos 10 caracteres.")
    .max(2000, "A justificativa pode ter até 2000 caracteres."),
});

export const aprovarSoaSchema = z.strictObject({
  // Assinatura do conteúdo que o aprovador tem na tela: se mudou depois, a aprovação é recusada.
  assinatura: z.string({ message: "Recarregue a página e revise a declaração antes de aprovar." }).regex(/^[0-9a-f]{64}$/, "Assinatura do conteúdo inválida."),
  observacao: z.string().trim().max(1000, "A observação pode ter até 1000 caracteres.").optional().transform((v) => (v ? v : undefined)),
});

// ─── Versão aprovada ──────────────────────────────────────────────────────

export const FORMATO_SOA = "grcweb.soa";
export const VERSAO_FORMATO_SOA = 1;

export type ItemVersaoSoa = { codigo: string; descricao: string; aplicavel: boolean; justificativa: string; situacao: SituacaoSoa; motivos: string[]; controles: string[] };

export type ConteudoSoa = {
  formato: typeof FORMATO_SOA;
  versao: typeof VERSAO_FORMATO_SOA;
  norma: { id: string; nome: string };
  numero: number;
  aprovadoEm: string;
  aprovadoPor: string;
  /** E-mail de quem aprovou: identifica sem ambiguidade mesmo com nomes iguais. */
  aprovadoPorEmail: string;
  observacao: string | null;
  itens: ItemVersaoSoa[];
  resumo: ResumoSoa;
};

export function itensParaVersao(itens: readonly ItemSoa[]): ItemVersaoSoa[] {
  return itens.map((i) => ({
    codigo: i.codigo,
    descricao: i.descricao,
    aplicavel: i.decisao?.aplicavel ?? false,
    justificativa: i.decisao?.justificativa ?? "",
    situacao: i.situacao,
    motivos: i.motivos,
    controles: i.controles.map((c) => c.nome),
  }));
}

// ─── CSV (Excel) ──────────────────────────────────────────────────────────

/**
 * Campo de CSV seguro para planilha: aspas sempre, aspas internas dobradas e, se começar com
 * = + - @ tab ou CR, um apóstrofo na frente (injeção de fórmula, CWE-1236).
 */
export function campoCsv(valor: string): string {
  // Confere também a forma compatível (＝ de largura total vira =) e ignora espaços no começo.
  const inicio = valor.normalize("NFKC").replace(/^[ \u00a0]+/, "");
  const neutro = /^[=+\-@\t\r]/.test(inicio) || /^[=+\-@\t\r]/.test(valor) ? `'${valor}` : valor;
  return `"${neutro.replace(/"/g, '""')}"`;
}

/** CSV com BOM e ponto e vírgula (o Excel em português abre direto, com acentos). */
export function csvDaSoa(norma: string, itens: readonly ItemVersaoSoa[], rodape: string): string {
  const linhas = [
    ["Código", "Requisito", "Aplicável", "Justificativa", "Situação", "Controles", "Lacunas"],
    ...itens.map((i) => [i.codigo, i.descricao, i.situacao === "SEM_DECISAO" ? "" : i.aplicavel ? "Sim" : "Não", i.justificativa, ROTULO_SITUACAO[i.situacao], i.controles.join(" | "), i.motivos.join(" | ")]),
    [],
    [`Declaração de Aplicabilidade — ${norma}`],
    [rodape],
  ];
  return `\uFEFF${linhas.map((l) => l.map(campoCsv).join(";")).join("\r\n")}\r\n`;
}
