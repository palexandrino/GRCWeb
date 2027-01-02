// src/app/api/fornecedores/[id]/avaliacoes/[numero]/route.ts
//
// GET: conteúdo congelado de uma avaliação enviada ou concluída (perguntas, respostas, anexos,
// pontuação), com o hash conferido na leitura, o resultado e o parecer. Só ADMIN e AUDITOR.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno } from "@/lib/sessao";
import { idSchema } from "@/lib/validacao";
import { hashConfere } from "@/lib/fornecedores-servidor";

type Contexto = { params: Promise<{ id: string; numero: string }> };
const naoEncontrada = () => NextResponse.json({ success: false, message: "Avaliação não encontrada." }, { status: 404 });

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const p = await params;
  const id = idSchema.safeParse(p.id);
  const numero = Number(p.numero);
  if (!id.success || !Number.isInteger(numero) || numero < 1 || numero > 100_000) return naoEncontrada();
  try {
    const a = await prisma.avaliacaoFornecedor.findUnique({
      where: { fornecedorId_numero: { fornecedorId: id.data, numero } },
      select: {
        numero: true, status: true, questionario: true, conteudo: true, hash: true, pontuacao: true, sugestao: true, resultado: true, parecer: true,
        enviadoEm: true, concluidoEm: true, proximaAvaliacao: true, autoaprovacao: true,
        enviadoPor: { select: { nome: true } }, concluidoPor: { select: { nome: true } },
        anexos: { orderBy: { criadoEm: "asc" }, select: { id: true, nomeArquivo: true, sha256: true, tamanhoBytes: true, descricao: true } },
      },
    });
    if (!a || a.status === "RASCUNHO") return naoEncontrada();
    const { enviadoPor, concluidoPor, ...resto } = a;
    return NextResponse.json({ success: true, data: { ...resto, enviadoPor: enviadoPor?.nome ?? null, concluidoPor: concluidoPor?.nome ?? null, hashConfere: hashConfere(a.conteudo, a.hash) } });
  } catch (erro) {
    return erroInterno("GET /api/fornecedores/:id/avaliacoes/:numero", erro, "Erro ao buscar a avaliação.");
  }
}
