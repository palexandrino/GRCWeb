// src/app/api/auditorias/[id]/evidencias/route.ts
//
// GET ?controleId=: evidências aprovadas de controles do escopo, para a equipe citar numa resposta.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno } from "@/lib/sessao";
import { idSchema } from "@/lib/validacao";
import { evidenciaAprovadaNoEscopo } from "@/lib/auditoria-externa-servidor";

export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ success: false, message: "Auditoria não encontrada." }, { status: 404 });
  const bruto = req.nextUrl.searchParams.get("controleId");
  const controle = bruto ? idSchema.safeParse(bruto) : null;
  if (controle && !controle.success) return NextResponse.json({ success: false, message: "Controle inválido." }, { status: 400 });
  try {
    const normas = await prisma.auditoriaNorma.findMany({ where: { auditoriaId: id.data }, select: { normaId: true } });
    if (!normas.length) return NextResponse.json({ success: true, data: [] });
    const data = await prisma.evidencia.findMany({
      where: { ...evidenciaAprovadaNoEscopo(normas.map((n) => n.normaId)), ...(controle?.success ? { controleId: controle.data } : {}) },
      orderBy: { dataUpload: "desc" },
      take: 300,
      select: { id: true, nomeArquivo: true, descricao: true, periodoReferencia: true, dataUpload: true, status: true, controle: { select: { id: true, nome: true } } },
    });
    return NextResponse.json({ success: true, data });
  } catch (erro) {
    return erroInterno("GET /api/auditorias/:id/evidencias", erro, "Erro ao listar as evidências.");
  }
}
