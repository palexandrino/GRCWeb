// src/app/api/auditorias/[id]/auditores/[acessoId]/route.ts
//
// DELETE: revoga o acesso do auditor externo (ADMIN ou AUDITOR). O banco carimba a data e derruba as
// sessões abertas da conta na hora. Revogação não se desfaz: para voltar, conceda de novo.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno } from "@/lib/sessao";
import { idSchema } from "@/lib/validacao";
import { violouRegraAuditoria } from "@/lib/auditoria-externa-servidor";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string; acessoId: string }> };
const naoEncontrado = () => NextResponse.json({ success: false, message: "Acesso não encontrado." }, { status: 404 });

export async function DELETE(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const p = await params;
  const id = idSchema.safeParse(p.id);
  const acessoId = idSchema.safeParse(p.acessoId);
  if (!id.success || !acessoId.success) return naoEncontrado();
  try {
    const r = await prisma.$transaction(async (tx) => {
      const alvo = await tx.acessoAuditor.findFirst({ where: { id: acessoId.data, auditoriaId: id.data }, select: { revogadoEm: true, usuario: { select: { email: true } }, auditoria: { select: { codigo: true } } } });
      if (!alvo) return "naoEncontrado" as const;
      if (alvo.revogadoEm) return "jaRevogado" as const;
      await tx.acessoAuditor.update({ where: { id: acessoId.data }, data: { revogadoEm: new Date(), revogadoPorId: sessao.usuario.id } });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "AUDITOR_EXTERNO_REVOGADO", detalhes: `Revogou o acesso de ${alvo.usuario.email} à auditoria ${alvo.auditoria.codigo}.`, ip: obterIp(req) } });
      return "ok" as const;
    });
    if (r === "naoEncontrado") return naoEncontrado();
    if (r === "jaRevogado") return NextResponse.json({ success: false, message: "Acesso já revogado." }, { status: 409 });
    return NextResponse.json({ success: true });
  } catch (erro) {
    const regra = violouRegraAuditoria(erro);
    if (regra) return NextResponse.json({ success: false, message: regra }, { status: 409 });
    return erroInterno("DELETE /api/auditorias/:id/auditores/:acessoId", erro, "Erro ao revogar o acesso.");
  }
}
