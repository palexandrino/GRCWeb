// src/app/api/achados/[id]/acoes/[acaoId]/route.ts
// Conclusão de ação: o responsável pela ação, um auditor ou um administrador.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, LEITURA, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { concluirAcaoSchema, incluirAchado } from "@/lib/achados";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string; acaoId: string }> };

export async function PATCH(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;

  const naoEncontrado = NextResponse.json({ success: false, message: "Ação não encontrada." }, { status: 404 });
  const p = await params;
  const id = idSchema.safeParse(p.id);
  const acaoId = idSchema.safeParse(p.acaoId);
  if (!id.success || !acaoId.success) return naoEncontrado;

  const validacao = concluirAcaoSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));

  try {
    const acao = await prisma.acaoAchado.findFirst({ where: { id: acaoId.data, achadoId: id.data }, include: { achado: true } });
    if (!acao) return naoEncontrado;

    const gestao = sessao.usuario.role === "ADMIN" || sessao.usuario.role === "AUDITOR";
    if (!gestao && acao.responsavelEmail.toLowerCase() !== sessao.usuario.email.toLowerCase()) {
      return NextResponse.json({ success: false, message: "Só o responsável pela ação, um auditor ou um administrador a conclui." }, { status: 403 });
    }
    if (acao.achado.status === "ENCERRADO") {
      return NextResponse.json({ success: false, message: "O achado já foi encerrado." }, { status: 409 });
    }

    const atualizado = await prisma.$transaction(async (tx) => {
      const r = await tx.acaoAchado.updateMany({
        where: { id: acao.id, concluidaEm: null },
        data: { concluidaEm: new Date(), concluidaPorId: sessao.usuario.id, observacao: validacao.data.observacao },
      });
      if (r.count === 0) throw Object.assign(new Error("concluida"), { code: "CONCLUIDA" });
      await tx.logAtividade.create({
        data: { usuarioId: sessao.usuario.id, acao: "CONCLUSAO_ACAO_ACHADO", detalhes: `Concluiu ação do achado "${acao.achado.titulo}".`, ip: obterIp(req) },
      });
      return tx.achado.findUnique({ where: { id: acao.achadoId }, include: incluirAchado });
    });
    return NextResponse.json({ success: true, data: atualizado });
  } catch (erro: unknown) {
    if ((erro as { code?: string })?.code === "CONCLUIDA") return NextResponse.json({ success: false, message: "A ação já foi concluída." }, { status: 409 });
    return erroInterno("PATCH /api/achados/:id/acoes/:acaoId", erro, "Erro ao concluir a ação.");
  }
}
