// src/app/api/governorweb/catalogo/route.ts — catálogo de métricas guardado na última sincronização (só definições).
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, LEITURA, erroInterno } from "@/lib/sessao";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;
  try {
    const i = await prisma.integracaoGovernorWeb.findUnique({ where: { id: "governorweb" }, select: { catalogo: true, versaoCatalogo: true } });
    return NextResponse.json({ success: true, data: { versaoCatalogo: i?.versaoCatalogo ?? null, metricas: Array.isArray(i?.catalogo) ? i.catalogo : [] } });
  } catch (erro) {
    return erroInterno("GET /api/governorweb/catalogo", erro);
  }
}
