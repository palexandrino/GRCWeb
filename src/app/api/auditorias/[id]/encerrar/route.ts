// src/app/api/auditorias/[id]/encerrar/route.ts
//
// POST { conclusao }: encerra a auditoria. O banco revoga todos os acessos de auditor (e derruba as
// sessões) e, a partir daí, nada da auditoria muda: pedidos, linha do tempo e amostras ficam como prova.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { encerrarAuditoriaSchema } from "@/lib/auditoria-externa";
import { travarAuditoria, violouRegraAuditoria } from "@/lib/auditoria-externa-servidor";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ success: false, message: "Auditoria não encontrada." }, { status: 404 });
  const v = encerrarAuditoriaSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  try {
    const r = await prisma.$transaction(async (tx) => {
      const atual = await travarAuditoria(tx, id.data);
      if (!atual) return { status: 404, message: "Auditoria não encontrada." };
      if (atual.status !== "ABERTA") return { status: 409, message: "Auditoria já encerrada." };
      const a = await tx.auditoriaExterna.update({ where: { id: id.data }, data: { status: "ENCERRADA", encerradaPorId: sessao.usuario.id, conclusao: v.data.conclusao }, select: { codigo: true } });
      const pendentes = await tx.pedidoEvidencia.count({ where: { auditoriaId: id.data, status: { in: ["ABERTO", "DEVOLVIDO", "RESPONDIDO"] } } });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "AUDITORIA_EXTERNA_ENCERRADA", detalhes: `Encerrou a auditoria ${a.codigo}; acessos de auditor revogados; ${pendentes} pedido(s) ficaram sem conclusão.`, ip: obterIp(req) } });
      return null;
    });
    if (r) return NextResponse.json({ success: false, message: r.message }, { status: r.status });
    return NextResponse.json({ success: true });
  } catch (erro) {
    const regra = violouRegraAuditoria(erro);
    if (regra) return NextResponse.json({ success: false, message: regra }, { status: 409 });
    return erroInterno("POST /api/auditorias/:id/encerrar", erro, "Erro ao encerrar a auditoria.");
  }
}
