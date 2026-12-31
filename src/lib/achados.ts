// src/lib/achados.ts
//
// Regras de testes de controle, achados e planos de ação (CAPA), e a linha do tempo do controle.
// Fonte única para as rotas, as telas, os alertas e a rotina de vencimento.
import { z } from "zod";
import { idSchema } from "./validacao";

export const RESULTADOS_TESTE = ["PASSOU", "FALHOU", "NAO_TESTADO"] as const;
export const METODOS_TESTE = ["INSPECAO", "OBSERVACAO", "REEXECUCAO", "INDAGACAO"] as const;
export const SEVERIDADES = ["BAIXA", "MEDIA", "ALTA", "CRITICA"] as const;
export const ORIGENS_ACHADO = ["TESTE", "VENCIMENTO", "MANUAL", "METRICA"] as const;
export const STATUS_ACHADO = ["ABERTO", "EM_TRATAMENTO", "ENCERRADO"] as const;
export const TIPOS_ACAO = ["CORRETIVA", "PREVENTIVA"] as const;
export type Severidade = (typeof SEVERIDADES)[number];

// Prazo padrão de tratamento por severidade, em dias (usado quando o achado nasce sozinho)
export const PRAZO_PADRAO_DIAS: Record<Severidade, number> = { CRITICA: 7, ALTA: 15, MEDIA: 30, BAIXA: 60 };

export function prazoPadrao(severidade: Severidade, base = new Date()): Date {
  return new Date(base.getTime() + PRAZO_PADRAO_DIAS[severidade] * 86_400_000);
}

type PrazoResumo = { prazo: Date | string; status?: string; concluidaEm?: Date | string | null };

// Achado (ou ação) fora do prazo e ainda aberto
export function prazoVencido(item: PrazoResumo, agora = new Date()): boolean {
  if (item.status === "ENCERRADO" || item.concluidaEm) return false;
  return new Date(item.prazo).getTime() < agora.getTime();
}

type AcaoResumo = { concluidaEm: Date | string | null };

// Motivo que impede encerrar o achado, ou null se pode encerrar
export function bloqueioEncerramento(acoes: AcaoResumo[]): string | null {
  if (acoes.length === 0) return "Registre ao menos uma ação no plano antes de encerrar.";
  const pendentes = acoes.filter((a) => !a.concluidaEm).length;
  if (pendentes > 0) return `Ainda há ${pendentes} ${pendentes === 1 ? "ação pendente" : "ações pendentes"} no plano.`;
  return null;
}

const email = z.string().trim().toLowerCase().email("E-mail inválido.").max(254);
const textoOpcional = (max: number) => z.string().trim().max(max).optional().nullable();

export const testeCriarSchema = z
  .object({
    resultado: z.enum(RESULTADOS_TESTE),
    metodo: z.enum(METODOS_TESTE),
    periodoInicio: z.coerce.date(),
    periodoFim: z.coerce.date(),
    procedimento: z.string().trim().min(10, "Descreva o procedimento (mínimo de 10 caracteres).").max(4000),
    amostra: textoOpcional(1000),
    conclusao: z.string().trim().min(10, "Descreva a conclusão (mínimo de 10 caracteres).").max(4000),
    evidenciaId: idSchema.optional().nullable(),
    // Só para resultado FALHOU: dados do achado aberto junto com o teste
    severidadeAchado: z.enum(SEVERIDADES).optional(),
  })
  .superRefine((d, ctx) => {
    if (d.periodoFim.getTime() < d.periodoInicio.getTime()) {
      ctx.addIssue({ code: "custom", message: "O fim do período não pode ser antes do início." });
    }
    // Um dia de folga para fuso horário
    if (d.periodoInicio.getTime() > Date.now() + 86_400_000) {
      ctx.addIssue({ code: "custom", message: "O período testado não pode começar no futuro." });
    }
  });

export const achadoCriarSchema = z.object({
  titulo: z.string().trim().min(3).max(200),
  descricao: textoOpcional(4000),
  severidade: z.enum(SEVERIDADES),
  responsavelEmail: email,
  prazo: z.coerce.date(),
  controleId: idSchema.optional().nullable(),
  riscoId: idSchema.optional().nullable(),
});

// Encerramento tem rota própria; aqui o status só alterna entre aberto e em tratamento
export const achadoAtualizarSchema = z
  .object({
    titulo: z.string().trim().min(3).max(200),
    descricao: textoOpcional(4000),
    severidade: z.enum(SEVERIDADES),
    status: z.enum(["ABERTO", "EM_TRATAMENTO"]),
    causaRaiz: textoOpcional(4000),
    responsavelEmail: email,
    prazo: z.coerce.date(),
    riscoId: idSchema.optional().nullable(),
  })
  .partial();

export const encerrarAchadoSchema = z.object({
  conclusao: z.string().trim().min(20, "Explique como a eficácia da correção foi verificada (mínimo de 20 caracteres).").max(4000),
});

export const acaoCriarSchema = z.object({
  tipo: z.enum(TIPOS_ACAO),
  descricao: z.string().trim().min(5).max(2000),
  responsavelEmail: email,
  prazo: z.coerce.date(),
});

export const concluirAcaoSchema = z.object({
  observacao: z.string().trim().min(5, "Descreva o que foi feito (mínimo de 5 caracteres).").max(2000),
});

const nomeAutor = { select: { id: true, nome: true } } as const;

export const incluirAchado = {
  controle: { select: { id: true, nome: true } },
  risco: { select: { id: true, titulo: true } },
  teste: { select: { id: true, resultado: true, criadoEm: true } },
  criadoPor: nomeAutor,
  encerradoPor: nomeAutor,
  acoes: { orderBy: { criadoEm: "asc" as const }, include: { concluidaPor: nomeAutor } },
} as const;

// ------------------------------------------------------------
// LINHA DO TEMPO DO CONTROLE
// ------------------------------------------------------------
export type EventoLinhaDoTempo = {
  data: string;
  tipo: "EVIDENCIA_ENVIADA" | "EVIDENCIA_DECIDIDA" | "TESTE" | "ACHADO_ABERTO" | "ACAO_CONCLUIDA" | "ACHADO_ENCERRADO" | "RISCO_VINCULADO";
  titulo: string;
  detalhe?: string;
  autor?: string | null;
  tom: "neutro" | "sucesso" | "alerta" | "erro";
  link?: string;
};

type Autor = { nome: string } | null;
export type DadosLinhaDoTempo = {
  evidencias: {
    id: string;
    nomeArquivo: string;
    descricao: string | null;
    dataUpload: Date;
    status: string;
    revisadoEm: Date | null;
    parecer: string | null;
    enviadoPor: Autor;
    revisadoPor: Autor;
  }[];
  testes: { id: string; resultado: string; metodo: string; conclusao: string; periodoInicio: Date; periodoFim: Date; criadoEm: Date; executadoPor: Autor }[];
  achados: {
    id: string;
    titulo: string;
    severidade: string;
    origem: string;
    criadoEm: Date;
    encerradoEm: Date | null;
    conclusao: string | null;
    criadoPor: Autor;
    encerradoPor: Autor;
    acoes: { descricao: string; concluidaEm: Date | null; observacao: string | null; concluidaPor: Autor }[];
  }[];
  riscos: { vinculadoEm: Date; risco: { id: string; titulo: string } }[];
};

const ROTULO_METODO: Record<string, string> = { INSPECAO: "inspeção", OBSERVACAO: "observação", REEXECUCAO: "reexecução", INDAGACAO: "indagação" };
const dia = (d: Date) => d.toISOString().slice(0, 10).split("-").reverse().join("/");

// Junta tudo o que aconteceu com o controle numa lista só, do mais recente para o mais antigo
export function montarLinhaDoTempo(d: DadosLinhaDoTempo): EventoLinhaDoTempo[] {
  const eventos: EventoLinhaDoTempo[] = [];

  for (const e of d.evidencias) {
    eventos.push({
      data: e.dataUpload.toISOString(),
      tipo: "EVIDENCIA_ENVIADA",
      titulo: `Evidência enviada: ${e.nomeArquivo}`,
      detalhe: e.descricao ?? undefined,
      autor: e.enviadoPor?.nome ?? null,
      tom: "neutro",
      link: "/evidencias",
    });
    if (e.revisadoEm) {
      const rejeitada = e.status === "REJEITADA";
      eventos.push({
        data: e.revisadoEm.toISOString(),
        tipo: "EVIDENCIA_DECIDIDA",
        titulo: `${rejeitada ? "Evidência rejeitada" : "Evidência aprovada"}: ${e.nomeArquivo}`,
        detalhe: e.parecer ?? undefined,
        autor: e.revisadoPor?.nome ?? null,
        tom: rejeitada ? "erro" : "sucesso",
        link: "/evidencias",
      });
    }
  }

  for (const t of d.testes) {
    const rotulo = t.resultado === "PASSOU" ? "passou" : t.resultado === "FALHOU" ? "falhou" : "não testado";
    eventos.push({
      data: t.criadoEm.toISOString(),
      tipo: "TESTE",
      titulo: `Teste ${rotulo} (${ROTULO_METODO[t.metodo] ?? t.metodo}, ${dia(t.periodoInicio)} a ${dia(t.periodoFim)})`,
      detalhe: t.conclusao,
      autor: t.executadoPor?.nome ?? null,
      tom: t.resultado === "PASSOU" ? "sucesso" : t.resultado === "FALHOU" ? "erro" : "alerta",
    });
  }

  for (const a of d.achados) {
    const origem = a.origem === "TESTE" ? "teste reprovado" : a.origem === "VENCIMENTO" ? "controle vencido" : a.origem === "METRICA" ? "métrica do GovernorWeb" : "registro manual";
    eventos.push({
      data: a.criadoEm.toISOString(),
      tipo: "ACHADO_ABERTO",
      titulo: `Achado aberto (${a.severidade.toLowerCase()}): ${a.titulo}`,
      detalhe: `Origem: ${origem}.`,
      autor: a.criadoPor?.nome ?? null,
      tom: "alerta",
      link: `/achados?id=${a.id}`,
    });
    for (const acao of a.acoes) {
      if (!acao.concluidaEm) continue;
      eventos.push({
        data: acao.concluidaEm.toISOString(),
        tipo: "ACAO_CONCLUIDA",
        titulo: `Ação concluída: ${acao.descricao}`,
        detalhe: acao.observacao ?? undefined,
        autor: acao.concluidaPor?.nome ?? null,
        tom: "neutro",
        link: `/achados?id=${a.id}`,
      });
    }
    if (a.encerradoEm) {
      eventos.push({
        data: a.encerradoEm.toISOString(),
        tipo: "ACHADO_ENCERRADO",
        titulo: `Achado encerrado: ${a.titulo}`,
        detalhe: a.conclusao ?? undefined,
        autor: a.encerradoPor?.nome ?? null,
        tom: "sucesso",
        link: `/achados?id=${a.id}`,
      });
    }
  }

  for (const r of d.riscos) {
    eventos.push({
      data: r.vinculadoEm.toISOString(),
      tipo: "RISCO_VINCULADO",
      titulo: `Passou a mitigar o risco: ${r.risco.titulo}`,
      tom: "neutro",
      link: "/riscos",
    });
  }

  return eventos.sort((x, y) => y.data.localeCompare(x.data));
}
