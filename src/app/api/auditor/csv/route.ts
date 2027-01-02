// src/app/api/auditor/csv/route.ts
//
// GET: pedidos da auditoria do auditor em CSV (para os papéis de trabalho), com proteção contra fórmula.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { erroInterno } from "@/lib/sessao";
import { csvPedidos, exigirAuditorExterno, SELECAO_PEDIDO_LISTA } from "@/lib/auditoria-externa-servidor";
import { obterIp } from "@/lib/ip";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const ctx = await exigirAuditorExterno(req);
  if (!ctx.ok) return ctx.resposta;
  try {
    const pedidos = await prisma.pedidoEvidencia.findMany({ where: { auditoriaId: ctx.auditoria.id }, orderBy: { numero: "asc" }, select: SELECAO_PEDIDO_LISTA });
    const csv = csvPedidos(ctx.auditoria.codigo, pedidos, ctx.agora);
    await prisma.logAtividade.create({ data: { usuarioId: ctx.usuario.id, acao: "AUDITOR_PEDIDOS_EXPORTADOS", detalhes: `Auditor externo exportou os pedidos da auditoria ${ctx.auditoria.codigo}.`, ip: obterIp(req) } });
    return new NextResponse(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="Pedidos-${ctx.auditoria.codigo}.csv"`, "cache-control": "no-store", "x-content-type-options": "nosniff" } });
  } catch (erro) {
    return erroInterno("GET /api/auditor/csv", erro, "Erro ao exportar os pedidos.");
  }
}
