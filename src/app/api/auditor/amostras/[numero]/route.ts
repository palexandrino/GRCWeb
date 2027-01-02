// src/app/api/auditor/amostras/[numero]/route.ts
//
// GET: amostra com semente, lista da população, hash e itens, e a conferência refeita aqui (o mesmo
// algoritmo do banco): qualquer pessoa pode repetir com a semente e a lista e chegar aos mesmos itens.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { erroInterno } from "@/lib/sessao";
import { conferirAmostra } from "@/lib/auditoria-externa";
import { exigirAuditorExterno } from "@/lib/auditoria-externa-servidor";

export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ numero: string }> };

export async function GET(req: NextRequest, { params }: Contexto) {
  const ctx = await exigirAuditorExterno(req);
  if (!ctx.ok) return ctx.resposta;
  const numero = Number((await params).numero);
  const naoEncontrada = () => NextResponse.json({ success: false, message: "Amostra não encontrada." }, { status: 404 });
  if (!Number.isInteger(numero) || numero < 1 || numero > 1_000_000) return naoEncontrada();
  try {
    const a = await prisma.amostraAuditoria.findUnique({
      where: { auditoriaId_numero: { auditoriaId: ctx.auditoria.id, numero } },
      select: {
        numero: true, controleId: true, controleNome: true, periodoInicio: true, periodoFim: true, metodo: true, semente: true, tamanhoSolicitado: true,
        tamanhoPopulacao: true, tamanhoAmostra: true, hashPopulacao: true, populacaoIds: true, itensIds: true, criadoPorNome: true, criadoEm: true,
        pedidos: { select: { numero: true, status: true } },
      },
    });
    if (!a) return naoEncontrada();
    const itens = await prisma.evidencia.findMany({ where: { id: { in: a.itensIds } }, select: { id: true, nomeArquivo: true, dataUpload: true, periodoReferencia: true } });
    const porId = new Map(itens.map((e) => [e.id, e]));
    return NextResponse.json({
      success: true,
      data: { ...a, conferencia: conferirAmostra(a), itens: a.itensIds.map((id) => ({ id, evidencia: porId.get(id) ?? null })) },
    });
  } catch (erro) {
    return erroInterno("GET /api/auditor/amostras/:numero", erro, "Erro ao carregar a amostra.");
  }
}
