// src/app/api/auditor/pedidos/route.ts
//
// POST { titulo, descricao, controleId?, prazo }: o auditor externo abre um pedido de evidência. O banco
// numera, confere o acesso vigente e o escopo do controle, e carimba nome e data.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { primeiraMensagem } from "@/lib/validacao";
import { consumir } from "@/lib/rate-limit";
import { pedidoCriarSchema } from "@/lib/auditoria-externa";
import { exigirAuditorExterno, violouRegraAuditoria } from "@/lib/auditoria-externa-servidor";
import { obterIp } from "@/lib/ip";

export async function POST(req: NextRequest) {
  const ctx = await exigirAuditorExterno(req);
  if (!ctx.ok) return ctx.resposta;
  const limite = await consumir(`auditor:pedido:${ctx.usuario.id}`, 60, 60 * 60_000);
  if (!limite.permitido) return NextResponse.json({ success: false, message: "Muitos pedidos em sequência. Tente novamente mais tarde." }, { status: 429 });
  const v = pedidoCriarSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  try {
    const criado = await prisma.$transaction(async (tx) => {
      const p = await tx.pedidoEvidencia.create({
        data: { auditoriaId: ctx.auditoria.id, titulo: v.data.titulo, descricao: v.data.descricao, controleId: v.data.controleId ?? null, prazo: v.data.prazo, criadoPorId: ctx.usuario.id },
        select: { numero: true },
      });
      await tx.logAtividade.create({ data: { usuarioId: ctx.usuario.id, acao: "AUDITOR_PEDIDO_ABERTO", detalhes: `Auditor externo abriu o pedido ${p.numero} na auditoria ${ctx.auditoria.codigo}.`, ip: obterIp(req) } });
      return p;
    });
    return NextResponse.json({ success: true, data: criado }, { status: 201 });
  } catch (erro) {
    const regra = violouRegraAuditoria(erro);
    if (regra) return NextResponse.json({ success: false, message: regra }, { status: 409 });
    return erroInterno("POST /api/auditor/pedidos", erro, "Erro ao abrir o pedido.");
  }
}
