// src/app/api/admin/logs/integridade/route.ts
//
// Verifica a cadeia de hash da trilha de auditoria (função log_atividade_verificar no banco).
// Lista vazia de falhas = nenhuma linha alterada, apagada ou inserida fora de ordem.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, erroInterno } from "@/lib/sessao";

export const dynamic = "force-dynamic";

type Falha = { seq: number; motivo: string };

export async function GET(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  try {
    const [falhas, total, ultimo] = await Promise.all([
      prisma.$queryRaw<Falha[]>`SELECT "seq", "motivo" FROM log_atividade_verificar() LIMIT 50`,
      prisma.logAtividade.count(),
      prisma.logAtividade.findFirst({ orderBy: { seq: "desc" }, select: { seq: true, hash: true } }),
    ]);

    return NextResponse.json({
      success: true,
      data: { integra: falhas.length === 0, total, ultimoSeq: ultimo?.seq ?? 0, ultimoHash: ultimo?.hash ?? null, falhas },
    });
  } catch (erro) {
    return erroInterno("GET /api/admin/logs/integridade", erro, "Erro ao verificar a trilha de auditoria.");
  }
}
