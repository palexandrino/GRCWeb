// src/lib/auditoria-externa-servidor.ts
//
// Área do auditor externo (v0.14.0), lado do servidor: quem é o auditor e a que auditoria ele tem acesso
// agora, o escopo (controles das normas da auditoria), a numeração e a serialização dos pedidos.
// O banco repete as regras críticas (triggers GR003): esta camada existe para responder bem (404, 403,
// 409) e não para ser a única barreira.
import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "./prisma";
import { exigirSessao, type UsuarioSessao } from "./sessao";
import { agoraDoBanco } from "./soa-consulta";

export { agoraDoBanco };

type Cliente = Prisma.TransactionClient | typeof prisma;

export const sha256 = (dados: Buffer | Uint8Array) => createHash("sha256").update(dados).digest("hex");

export type AuditoriaDoAuditor = {
  id: string;
  codigo: string;
  titulo: string;
  empresaAuditora: string;
  tipo: string;
  periodoInicio: Date;
  periodoFim: Date;
  acessoInicio: Date;
  acessoFim: Date;
  normas: { id: string; nome: string }[];
};

type ResultadoAuditor = { ok: true; usuario: UsuarioSessao; auditoria: AuditoriaDoAuditor; agora: Date } | { ok: false; resposta: NextResponse };

const negado = (mensagem: string) => ({ ok: false as const, resposta: NextResponse.json({ success: false, message: mensagem }, { status: 403 }) });

/**
 * Portal do auditor: só conta AUDITOR_EXTERNO, com MFA, acesso ativo a uma auditoria aberta e dentro
 * da janela (relógio do banco). Vale a cada requisição: revogar, encerrar ou a janela vencer corta na hora.
 */
export async function exigirAuditorExterno(req: NextRequest): Promise<ResultadoAuditor> {
  const sessao = await exigirSessao(req, ["AUDITOR_EXTERNO"]);
  if (!sessao.ok) return sessao;
  const [acesso, agora] = await Promise.all([
    prisma.acessoAuditor.findFirst({
      where: { usuarioId: sessao.usuario.id, revogadoEm: null },
      select: {
        auditoria: {
          select: {
            id: true, codigo: true, titulo: true, empresaAuditora: true, tipo: true, status: true,
            periodoInicio: true, periodoFim: true, acessoInicio: true, acessoFim: true,
            normas: { select: { norma: { select: { id: true, nome: true } } }, orderBy: { norma: { nome: "asc" } } },
          },
        },
      },
    }),
    agoraDoBanco(prisma),
  ]);
  const a = acesso?.auditoria;
  if (!a || a.status !== "ABERTA") return negado("Seu acesso de auditor externo não está ativo.");
  if (agora < a.acessoInicio) return negado(`Seu acesso começa em ${a.acessoInicio.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}.`);
  if (agora > a.acessoFim) return negado("A janela de acesso desta auditoria terminou.");
  const { normas, status: _status, ...resto } = a;
  void _status;
  return { ok: true, usuario: sessao.usuario, agora, auditoria: { ...resto, normas: normas.map((n) => n.norma) } };
}

/** Filtro Prisma: controle que atende a requisito de norma do escopo. */
export const controleNoEscopo = (normaIds: string[]): Prisma.ControleWhereInput => ({ controlesRequisitos: { some: { requisito: { normaId: { in: normaIds } } } } });

/** Evidência aprovada (vigente ou já expirada) de controle do escopo. */
export const evidenciaAprovadaNoEscopo = (normaIds: string[]): Prisma.EvidenciaWhereInput => ({
  status: { in: ["ATIVA", "EXPIRADA"] },
  controle: controleNoEscopo(normaIds),
});

export async function proximoCodigoAuditoria(tx: Prisma.TransactionClient, agora: Date): Promise<string> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('grcweb:auditoria:codigo'))`;
  const ano = new Date(agora.getTime() - 3 * 3_600_000).getUTCFullYear();
  const prefixo = `AUD-${ano}-`;
  const [linha] = await tx.$queryRaw<{ maior: number | null }[]>`SELECT MAX(CAST(split_part("codigo", '-', 3) AS INTEGER)) AS maior FROM "AuditoriaExterna" WHERE "codigo" LIKE ${prefixo + "%"}`;
  return `${prefixo}${String((linha?.maior ?? 0) + 1).padStart(3, "0")}`;
}

export async function travarAuditoria(tx: Prisma.TransactionClient, id: string): Promise<{ status: string } | null> {
  const [linha] = await tx.$queryRaw<{ status: string }[]>`SELECT "status" FROM "AuditoriaExterna" WHERE "id" = ${id} FOR UPDATE`;
  return linha ?? null;
}

/** Regra do banco da auditoria externa (GR003) violada. */
export function violouRegraAuditoria(erro: unknown): string | null {
  let texto = String((erro as { message?: string })?.message ?? "");
  try {
    texto += ` ${JSON.stringify(erro)}`;
  } catch {
    /* circular */
  }
  if (!texto.includes("GR003")) return null;
  // A mensagem do trigger é fixa (sem dado do usuário): pode ir para o cliente. Formato do Prisma:
  // "Code: `GR003`. Message: `...`"; no erro do driver, "originalMessage":"...".
  const m = texto.match(/Message: `([^`]{3,200})`/) ?? texto.match(/"originalMessage":"([^"]{3,200})"/);
  return m?.[1]?.trim() ?? "Operação recusada pelas regras da auditoria.";
}

const SELECAO_PEDIDO = {
  id: true, numero: true, titulo: true, descricao: true, controleId: true, controleNome: true, amostraId: true, prazo: true, status: true,
  criadoPorNome: true, criadoEm: true, concluidoEm: true, atualizadoEm: true,
  amostra: { select: { numero: true } },
  movimentos: {
    orderBy: { criadoEm: "asc" as const },
    select: {
      id: true, tipo: true, texto: true, autorNome: true, autorExterno: true, criadoEm: true,
      anexos: { select: { id: true, nomeArquivo: true, tamanhoBytes: true, sha256: true }, orderBy: { criadoEm: "asc" as const } },
      evidencias: { select: { id: true, evidenciaId: true, nomeArquivo: true, controleNome: true, sha256: true } },
    },
  },
} satisfies Prisma.PedidoEvidenciaSelect;

export async function carregarPedido(db: Cliente, auditoriaId: string, numero: number) {
  return db.pedidoEvidencia.findUnique({ where: { auditoriaId_numero: { auditoriaId, numero } }, select: SELECAO_PEDIDO });
}

export const SELECAO_PEDIDO_LISTA = {
  id: true, numero: true, titulo: true, controleNome: true, prazo: true, status: true, criadoPorNome: true, criadoEm: true, concluidoEm: true, atualizadoEm: true,
  amostra: { select: { numero: true } },
  _count: { select: { movimentos: true } },
} satisfies Prisma.PedidoEvidenciaSelect;

/** Campo CSV sem fórmula (=, +, -, @, tab, CR) e com aspas escapadas. */
export function campoCsv(v: string | number | null | undefined): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}

export function csvPedidos(codigo: string, pedidos: { numero: number; titulo: string; controleNome: string | null; status: string; prazo: Date; criadoPorNome: string; criadoEm: Date; concluidoEm: Date | null; amostra: { numero: number } | null; _count: { movimentos: number } }[], geradoEm: Date): string {
  const linhas: (string | number | null)[][] = [["Pedido", "Título", "Controle", "Amostra", "Situação", "Prazo", "Aberto por", "Aberto em", "Concluído em", "Movimentos"]];
  for (const p of pedidos) {
    linhas.push([`${codigo}-P${String(p.numero).padStart(3, "0")}`, p.titulo, p.controleNome, p.amostra ? `Amostra ${p.amostra.numero}` : null, p.status, p.prazo.toISOString(), p.criadoPorNome, p.criadoEm.toISOString(), p.concluidoEm?.toISOString() ?? null, p._count.movimentos]);
  }
  linhas.push([], [`${codigo} — gerado em ${geradoEm.toISOString()}`]);
  return `\uFEFF${linhas.map((l) => l.map(campoCsv).join(";")).join("\r\n")}\r\n`;
}

/** Cabeçalhos de download seguros (mesmos das evidências). */
export function cabecalhosArquivo(tipo: string, nome: string, tamanho: number, hash: string): Record<string, string> {
  const exibivel = /^(application\/pdf|image\/(png|jpeg|gif|webp))$/.test(tipo);
  return {
    "Content-Type": tipo,
    "Content-Length": String(tamanho),
    "Content-Disposition": `${exibivel ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(nome)}`,
    "X-Content-Type-Options": "nosniff",
    "X-Content-SHA256": hash,
    "Content-Security-Policy": `default-src 'none'; img-src 'self'; style-src 'unsafe-inline'${tipo === "application/pdf" ? "" : "; sandbox"}`,
    "Cache-Control": "private, no-store",
  };
}
