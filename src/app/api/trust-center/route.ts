// src/app/api/trust-center/route.ts
//
// Trust Center (v0.15.0), gestão (ADMIN e AUDITOR): tudo o que a tela de gestão precisa.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno } from "@/lib/sessao";
import { situacaoSolicitacao } from "@/lib/trust";
import { agoraDoBanco, carregarConfig } from "@/lib/trust-servidor";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  try {
    const [config, normas, normasTrust, documentos, certificacoes, subprocessadores, fornecedores, termos, solicitacoes, agora] = await Promise.all([
      carregarConfig(),
      prisma.norma.findMany({ orderBy: { nome: "asc" }, select: { id: true, nome: true } }),
      prisma.normaTrust.findMany({ select: { normaId: true } }),
      prisma.documentoTrust.findMany({
        orderBy: [{ ordem: "asc" }, { titulo: "asc" }],
        select: { id: true, titulo: true, descricao: true, categoria: true, acesso: true, publicado: true, validoAte: true, ordem: true, nomeArquivo: true, tamanhoBytes: true, sha256: true, criadoEm: true, criadoPor: { select: { nome: true } }, _count: { select: { downloads: true, solicitacoes: true } } },
      }),
      prisma.certificacaoTrust.findMany({ orderBy: [{ ordem: "asc" }, { nome: "asc" }] }),
      prisma.subprocessadorTrust.findMany({ orderBy: { fornecedor: { nome: "asc" } }, select: { fornecedorId: true, finalidade: true, localizacao: true, publicado: true, fornecedor: { select: { nome: true } } } }),
      prisma.fornecedor.findMany({ orderBy: { nome: "asc" }, select: { id: true, nome: true } }),
      prisma.termoNda.findMany({ orderBy: { numero: "desc" }, select: { id: true, numero: true, texto: true, hash: true, criadoEm: true, criadoPor: { select: { nome: true } }, _count: { select: { solicitacoes: true } } } }),
      prisma.solicitacaoTrust.findMany({
        orderBy: { criadoEm: "desc" },
        take: 300,
        select: {
          id: true, nome: true, email: true, empresa: true, motivo: true, status: true, aceiteEm: true, ip: true, termoHash: true, expiraEm: true, downloads: true, maxDownloads: true,
          decididoEm: true, motivoDecisao: true, revogadoEm: true, criadoEm: true,
          termo: { select: { numero: true } }, decididoPor: { select: { nome: true } }, revogadoPor: { select: { nome: true } },
          documentos: { select: { documento: { select: { id: true, titulo: true } } } },
        },
      }),
      agoraDoBanco(prisma),
    ]);
    return NextResponse.json({
      success: true,
      agora,
      data: {
        config, normas, normaIds: normasTrust.map((n) => n.normaId), documentos, certificacoes, subprocessadores, fornecedores, termos,
        solicitacoes: solicitacoes.map((s) => ({ ...s, situacao: situacaoSolicitacao(s, agora), documentos: s.documentos.map((d) => d.documento) })),
      },
    });
  } catch (erro) {
    return erroInterno("GET /api/trust-center", erro, "Erro ao carregar o Trust Center.");
  }
}
