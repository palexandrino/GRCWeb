// src/app/api/auditorias/[id]/csv/route.ts
//
// GET: pedidos da auditoria em CSV (equipe interna), com proteção contra fórmula.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno } from "@/lib/sessao";
import { idSchema } from "@/lib/validacao";
import { agoraDoBanco, csvPedidos, SELECAO_PEDIDO_LISTA } from "@/lib/auditoria-externa-servidor";
import { obterIp } from "@/lib/ip";

export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ success: false, message: "Auditoria não encontrada." }, { status: 404 });
  try {
    const a = await prisma.auditoriaExterna.findUnique({ where: { id: id.data }, select: { codigo: true, pedidos: { orderBy: { numero: "asc" }, select: SELECAO_PEDIDO_LISTA } } });
    if (!a) return NextResponse.json({ success: false, message: "Auditoria não encontrada." }, { status: 404 });
    const csv = csvPedidos(a.codigo, a.pedidos, await agoraDoBanco(prisma));
    await prisma.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "AUDITORIA_PEDIDOS_EXPORTADOS", detalhes: `Exportou os pedidos da auditoria ${a.codigo}.`, ip: obterIp(req) } });
    return new NextResponse(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="Pedidos-${a.codigo}.csv"`, "cache-control": "no-store", "x-content-type-options": "nosniff" } });
  } catch (erro) {
    return erroInterno("GET /api/auditorias/:id/csv", erro, "Erro ao exportar os pedidos.");
  }
}
