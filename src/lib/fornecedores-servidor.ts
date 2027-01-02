// src/lib/fornecedores-servidor.ts
//
// TPRM — parte de servidor: conteúdo congelado da avaliação e o hash dele, travas, erros das regras do
// banco e o resumo dos fornecedores para a lista e o painel.
import { createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "./prisma";
import { jsonCanonico } from "./governorweb";
import { agoraDoBanco } from "./soa-consulta";
import { calcular, perguntasAplicaveis, type Criticidade, type PerfilFornecedor, type Respostas } from "./fornecedores";

type Cliente = Prisma.TransactionClient | typeof prisma;

export { agoraDoBanco };

export function sha256(dados: Buffer | string): string {
  return createHash("sha256").update(dados).digest("hex");
}

/** Trava o fornecedor até o fim da transação (criar, enviar, devolver e concluir avaliação). */
export async function travarFornecedor(tx: Prisma.TransactionClient, fornecedorId: string): Promise<boolean> {
  const linhas = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Fornecedor" WHERE "id" = ${fornecedorId} FOR UPDATE`;
  return linhas.length > 0;
}

/** Avaliação aberta (rascunho ou em análise) do fornecedor, travada e relida depois da trava. */
export async function travarAvaliacaoAberta(tx: Prisma.TransactionClient, fornecedorId: string) {
  const linhas = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "AvaliacaoFornecedor" WHERE "fornecedorId" = ${fornecedorId} AND "status" IN ('RASCUNHO', 'EM_ANALISE') FOR UPDATE`;
  if (!linhas[0]) return null;
  const a = await tx.avaliacaoFornecedor.findUnique({ where: { id: linhas[0].id } });
  return a && (a.status === "RASCUNHO" || a.status === "EM_ANALISE") ? a : null;
}

/** Regra do banco violada (SQLSTATE GR001 avaliação e anexos, GR002 incidentes). */
export function codigoRegraGrc(erro: unknown): "GR001" | "GR002" | null {
  let texto = String((erro as { message?: string })?.message ?? "");
  try {
    texto += ` ${JSON.stringify(erro)}`;
  } catch {
    /* objeto circular: fica só a mensagem */
  }
  if (texto.includes("GR001")) return "GR001";
  if (texto.includes("GR002")) return "GR002";
  return null;
}

export type FornecedorPerfil = PerfilFornecedor & { id: string; nome: string; documento: string | null; criticidade: Criticidade; servico: string };
export type AnexoResumo = { nomeArquivo: string; sha256: string; tamanhoBytes: number; descricao: string | null };

/**
 * Conteúdo congelado no envio: o fornecedor como estava, o texto das perguntas aplicáveis, as
 * respostas, os anexos (com SHA-256), a pontuação e o resultado sugerido. O hash é o SHA-256 do JSON
 * canônico. É isso que o avaliador revisa e conclui.
 */
export function montarConteudo(questionario: string, fornecedor: FornecedorPerfil, numero: number, respostas: Respostas, anexos: AnexoResumo[]) {
  const calculo = calcular(questionario, fornecedor, respostas);
  const aplicaveis = new Set(perguntasAplicaveis(questionario, fornecedor).map((p) => p.id));
  const perguntas = perguntasAplicaveis(questionario, fornecedor).map((p) => ({
    id: p.id,
    grupo: p.grupo,
    texto: p.texto,
    peso: p.peso,
    critica: p.critica,
    referencias: p.referencias,
    resposta: respostas[p.id]?.resposta ?? null,
    observacao: respostas[p.id]?.observacao ?? null,
  }));
  const conteudo = {
    versao: 1,
    questionario,
    // Amarra o conteúdo à avaliação: o hash não serve para outra avaliação ou outro fornecedor.
    fornecedorId: fornecedor.id,
    numero,
    fornecedor: {
      nome: fornecedor.nome,
      documento: fornecedor.documento,
      servico: fornecedor.servico,
      criticidade: fornecedor.criticidade,
      acessoSistemas: fornecedor.acessoSistemas,
      dadosPessoais: fornecedor.dadosPessoais,
      dadosSensiveis: fornecedor.dadosSensiveis,
      dadosCartao: fornecedor.dadosCartao,
    },
    perguntas,
    // Respostas gravadas para perguntas fora do perfil atual (ex.: o perfil mudou depois de respondidas):
    // ficam no registro, à vista de quem conclui.
    foraDoPerfil: Object.entries(respostas)
      .filter(([id]) => !aplicaveis.has(id))
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([id, r]) => ({ id, resposta: r.resposta, observacao: r.observacao ?? null })),
    anexos: [...anexos].sort((a, b) => a.sha256.localeCompare(b.sha256) || a.nomeArquivo.localeCompare(b.nomeArquivo)).map((a) => ({ nomeArquivo: a.nomeArquivo, sha256: a.sha256, tamanhoBytes: a.tamanhoBytes, descricao: a.descricao })),
    pontuacao: calculo.pontuacao,
    sugestao: calculo.sugestao,
  };
  return { conteudo, hash: sha256(jsonCanonico(conteudo)), calculo };
}

/** Confere o hash guardado com o conteúdo guardado (integridade na leitura). */
export function hashConfere(conteudo: unknown, hash: string | null): boolean {
  return !!hash && sha256(jsonCanonico(conteudo)) === hash;
}

/** null quando não há conteúdo congelado (rascunho); senão, se o hash confere. */
export function hashConfereOuNulo(conteudo: unknown, hash: string | null): boolean | null {
  return hash === null ? null : hashConfere(conteudo, hash);
}

/** Resumo de cada fornecedor: última avaliação concluída, reavaliação vencida e a avaliação aberta. */
export async function resumoFornecedores(db: Cliente = prisma) {
  const [fornecedores, agora] = await Promise.all([
    db.fornecedor.findMany({
      orderBy: [{ ativo: "desc" }, { nome: "asc" }],
      select: {
        id: true, nome: true, documento: true, servico: true, categoria: true, criticidade: true, ativo: true,
        acessoSistemas: true, dadosPessoais: true, dadosSensiveis: true, dadosCartao: true, responsavelEmail: true,
        avaliacoes: {
          where: { OR: [{ status: { in: ["RASCUNHO", "EM_ANALISE"] } }, { status: "CONCLUIDA" }] },
          orderBy: { numero: "desc" },
          select: { numero: true, status: true, resultado: true, pontuacao: true, concluidoEm: true, proximaAvaliacao: true },
        },
      },
    }),
    agoraDoBanco(db),
  ]);
  return fornecedores.map(({ avaliacoes, ...f }) => {
    const ultima = avaliacoes.find((a) => a.status === "CONCLUIDA") ?? null;
    const aberta = avaliacoes.find((a) => a.status !== "CONCLUIDA") ?? null;
    return {
      ...f,
      ultima: ultima && { numero: ultima.numero, resultado: ultima.resultado, pontuacao: ultima.pontuacao, concluidoEm: ultima.concluidoEm, proximaAvaliacao: ultima.proximaAvaliacao },
      aberta: aberta && { numero: aberta.numero, status: aberta.status },
      // Fornecedor ativo sem avaliação concluída, ou com a reavaliação vencida, está em atraso.
      reavaliacaoVencida: f.ativo && (!ultima || (ultima.proximaAvaliacao !== null && ultima.proximaAvaliacao.getTime() < agora.getTime())),
    };
  });
}
