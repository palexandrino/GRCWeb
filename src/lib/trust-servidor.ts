// src/lib/trust-servidor.ts
//
// Trust Center (v0.15.0), lado do servidor: dados da página pública, tokens de acesso sob NDA, e-mail
// do link e leitura das regras do banco (GR004). O token só existe na resposta da aprovação e no e-mail:
// o banco guarda o SHA-256 dele.
import { createHash, randomBytes } from "node:crypto";
import type { NextRequest } from "next/server";
import { prisma } from "./prisma";
import { carregarSoa, agoraDoBanco } from "./soa-consulta";
import { escaparHtml } from "./html";
import { certificacaoValida, documentoVisivel, percentualImplementado } from "./trust";

export { agoraDoBanco };

export const hashToken = (token: string) => createHash("sha256").update(token, "utf8").digest("hex");

/** Token de 256 bits em base64url (43 caracteres) e o hash que vai para o banco. */
export function gerarToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

const FORMATO_TOKEN = /^[A-Za-z0-9_-]{43}$/;

/** Token vem no cabeçalho (o link leva no fragmento, que não chega ao servidor nem aos logs). */
export function tokenDaRequisicao(req: NextRequest): string | null {
  const t = req.headers.get("x-token-acesso")?.trim() ?? "";
  return FORMATO_TOKEN.test(t) ? t : null;
}

/** Regra do banco (GRxxx) violada: devolve a mensagem fixa do trigger. */
export function violouRegra(erro: unknown, codigo: string): string | null {
  let texto = String((erro as { message?: string })?.message ?? "");
  try {
    texto += ` ${JSON.stringify(erro)}`;
  } catch {
    /* circular */
  }
  if (!texto.includes(codigo)) return null;
  const m = texto.match(/Message: `([^`]{3,200})`/) ?? texto.match(/"originalMessage":"([^"]{3,200})"/);
  return m?.[1]?.trim() ?? "Operação recusada pelas regras do Trust Center.";
}
export const violouRegraTrust = (erro: unknown) => violouRegra(erro, "GR004");

/** Configuração (a linha única é criada pela migração; o upsert cobre base antiga). */
export async function carregarConfig() {
  return prisma.configTrustCenter.upsert({ where: { id: "trust" }, create: { id: "trust" }, update: {} });
}

/**
 * Tudo o que a página pública mostra, já filtrado: nada de nome de colaborador, arquivo interno,
 * detalhe de controle ou quem aprovou. O resumo de conformidade é agregado a partir da SoA.
 */
export async function montarPaginaPublica() {
  const [config, sistema, agora] = await Promise.all([carregarConfig(), prisma.configuracaoSistema.findUnique({ where: { id: "global_config" } }), agoraDoBanco(prisma)]);
  if (!config.publicado) return null;
  const [certificacoes, documentos, subprocessadores, normas, termo] = await Promise.all([
    prisma.certificacaoTrust.findMany({ where: { publicado: true }, orderBy: [{ ordem: "asc" }, { nome: "asc" }], select: { id: true, nome: true, emissor: true, escopo: true, emitidaEm: true, validaAte: true, documento: { select: { id: true, acesso: true, publicado: true, validoAte: true } } } }),
    prisma.documentoTrust.findMany({ where: { publicado: true }, orderBy: [{ ordem: "asc" }, { titulo: "asc" }], select: { id: true, titulo: true, descricao: true, categoria: true, acesso: true, publicado: true, validoAte: true, tamanhoBytes: true, atualizadoEm: true } }),
    config.mostrarSubprocessadores
      ? prisma.subprocessadorTrust.findMany({ where: { publicado: true }, orderBy: { fornecedor: { nome: "asc" } }, select: { finalidade: true, localizacao: true, fornecedor: { select: { nome: true } } } })
      : Promise.resolve([]),
    prisma.normaTrust.findMany({ select: { normaId: true } }),
    prisma.termoNda.findFirst({ orderBy: { numero: "desc" }, select: { id: true, numero: true, texto: true, hash: true } }),
  ]);
  const conformidade = [];
  for (const { normaId } of normas) {
    const soa = await carregarSoa(normaId, agora);
    if (!soa) continue;
    conformidade.push({
      norma: soa.norma.nome,
      requisitos: soa.itens.length,
      aplicaveis: soa.itens.length - soa.resumo.EXCLUIDO,
      implementados: soa.resumo.IMPLEMENTADO,
      parciais: soa.resumo.PARCIAL,
      percentual: percentualImplementado(soa.resumo),
      soaAprovadaEm: soa.ultimaVersao?.aprovadoEm ?? null,
      soaVersao: soa.ultimaVersao?.numero ?? null,
    });
  }
  conformidade.sort((a, b) => a.norma.localeCompare(b.norma, "pt-BR"));
  const visiveis = documentos.filter((d) => documentoVisivel(d, agora));
  return {
    empresa: sistema?.nomeEmpresa ?? "",
    logoUrl: sistema?.logoUrl ?? null,
    titulo: config.titulo,
    apresentacao: config.apresentacao,
    contatoSeguranca: config.contatoSeguranca,
    certificacoes: certificacoes
      .filter((c) => certificacaoValida(c, agora))
      .map(({ documento, ...c }) => ({ ...c, documentoPublicoId: documento && documento.acesso === "PUBLICO" && documentoVisivel(documento, agora) ? documento.id : null, documentoSobNdaId: documento && documento.acesso === "SOB_NDA" && documentoVisivel(documento, agora) ? documento.id : null })),
    conformidade,
    subprocessadores: subprocessadores.map((s) => ({ nome: s.fornecedor.nome, finalidade: s.finalidade, localizacao: s.localizacao })),
    documentosPublicos: visiveis.filter((d) => d.acesso === "PUBLICO").map((d) => ({ id: d.id, titulo: d.titulo, descricao: d.descricao, categoria: d.categoria, tamanhoBytes: d.tamanhoBytes, atualizadoEm: d.atualizadoEm, validoAte: d.validoAte })),
    documentosSobNda: termo ? visiveis.filter((d) => d.acesso === "SOB_NDA").map((d) => ({ id: d.id, titulo: d.titulo, descricao: d.descricao, categoria: d.categoria })) : [],
    termo,
    atualizadoEm: agora,
  };
}

/** E-mail do link de acesso (HTML escapado; o token só aparece no link). */
export function corpoEmailAcesso(d: { nome: string; empresaSistema: string; link: string; expiraEm: Date; maxDownloads: number; documentos: string[] }) {
  const validade = d.expiraEm.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" });
  return {
    assunto: `Acesso aos documentos do Trust Center — ${d.empresaSistema}`.slice(0, 200),
    html: `<p>Olá, ${escaparHtml(d.nome)}.</p>
<p>Sua solicitação de acesso aos documentos sob confidencialidade foi aprovada:</p>
<ul>${d.documentos.map((t) => `<li>${escaparHtml(t)}</li>`).join("")}</ul>
<p><a href="${escaparHtml(d.link)}">Abrir os documentos</a></p>
<p>O link é pessoal, vale até ${escaparHtml(validade)} e permite até ${d.maxDownloads} download(s). O uso está sujeito ao termo de confidencialidade que você aceitou.</p>`,
  };
}
