// src/app/api/auditorias/[id]/pedidos/[numero]/route.ts
//
// GET: pedido com a linha do tempo completa, para a equipe interna.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno } from "@/lib/sessao";
import { idSchema } from "@/lib/validacao";
import { pedidoAtrasado } from "@/lib/auditoria-externa";
import { agoraDoBanco, carregarPedido } from "@/lib/auditoria-externa-servidor";

export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string; numero: string }> };
const naoEncontrado = () => NextResponse.json({ success: false, message: "Pedido não encontrado." }, { status: 404 });

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const p = await params;
  const id = idSchema.safeParse(p.id);
  const numero = Number(p.numero);
  if (!id.success || !Number.isInteger(numero) || numero < 1 || numero > 1_000_000) return naoEncontrado();
  try {
    const [pedido, auditoria, agora] = await Promise.all([
      carregarPedido(prisma, id.data, numero),
      prisma.auditoriaExterna.findUnique({ where: { id: id.data }, select: { codigo: true, titulo: true, status: true } }),
      agoraDoBanco(prisma),
    ]);
    if (!pedido || !auditoria) return naoEncontrado();
    return NextResponse.json({ success: true, data: { ...pedido, atrasado: pedidoAtrasado(pedido, agora), auditoria } });
  } catch (erro) {
    return erroInterno("GET /api/auditorias/:id/pedidos/:numero", erro, "Erro ao carregar o pedido.");
  }
}
