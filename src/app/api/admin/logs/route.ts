// src/app/api/admin/logs/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, erroInterno } from "@/lib/sessao";

export const dynamic = "force-dynamic";

const LIMITE_PADRAO = 500;

export async function GET(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const limite = Math.min(Math.max(Number(req.nextUrl.searchParams.get("limite")) || LIMITE_PADRAO, 1), 2000);

  try {
    const logs = await prisma.logAtividade.findMany({
      include: { usuario: { select: { nome: true, email: true } } },
      orderBy: { criadoEm: "desc" },
      take: limite,
    });

    const dados = logs.map((log) => ({
      id: log.id,
      acao: log.acao,
      detalhes: log.detalhes,
      ip: log.ip,
      criadoEm: log.criadoEm,
      colaborador: log.usuario?.nome || log.usuario?.email || "Sistema",
    }));

    return NextResponse.json({ success: true, data: dados });
  } catch (erro) {
    return erroInterno("GET /api/admin/logs", erro, "Erro ao carregar a trilha de auditoria.");
  }
}
