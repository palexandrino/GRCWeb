// src/app/api/auditor/pedidos/[numero]/route.ts
//
// GET: pedido da auditoria do auditor, com a linha do tempo (respostas, anexos, evidências citadas).
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { erroInterno } from "@/lib/sessao";
import { pedidoAtrasado } from "@/lib/auditoria-externa";
import { carregarPedido, exigirAuditorExterno } from "@/lib/auditoria-externa-servidor";

export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ numero: string }> };

export async function GET(req: NextRequest, { params }: Contexto) {
  const ctx = await exigirAuditorExterno(req);
  if (!ctx.ok) return ctx.resposta;
  const numero = Number((await params).numero);
  if (!Number.isInteger(numero) || numero < 1 || numero > 1_000_000) return NextResponse.json({ success: false, message: "Pedido não encontrado." }, { status: 404 });
  try {
    const pedido = await carregarPedido(prisma, ctx.auditoria.id, numero);
    if (!pedido) return NextResponse.json({ success: false, message: "Pedido não encontrado." }, { status: 404 });
    return NextResponse.json({ success: true, data: { ...pedido, atrasado: pedidoAtrasado(pedido, ctx.agora) } });
  } catch (erro) {
    return erroInterno("GET /api/auditor/pedidos/:numero", erro, "Erro ao carregar o pedido.");
  }
}
