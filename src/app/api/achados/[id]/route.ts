// src/app/api/achados/[id]/route.ts
// Edição por ADMIN e AUDITOR (sem encerrar: ver /encerrar). Exclusão só de achado manual, por ADMIN:
// achados abertos por teste ou vencimento fazem parte do histórico do controle.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, GESTAO, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { achadoAtualizarSchema, incluirAchado } from "@/lib/achados";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };
const naoEncontrado = () => NextResponse.json({ success: false, message: "Achado não encontrado." }, { status: 404 });

export async function PUT(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();

  const validacao = achadoAtualizarSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));

  try {
    const atual = await prisma.achado.findUnique({ where: { id: id.data } });
    if (!atual) return naoEncontrado();
    if (atual.status === "ENCERRADO") {
      return NextResponse.json({ success: false, message: "Achado encerrado não pode ser alterado." }, { status: 409 });
    }

    // Campos enviados que de fato mudaram (datas comparadas pelo instante)
    const comparavel = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v ?? ""));
    const mudancas = Object.entries(validacao.data)
      .filter(([k, v]) => v !== undefined && comparavel(v) !== comparavel(atual[k as keyof typeof atual]))
      .map(([k]) => k);

    const achado = await prisma.$transaction(async (tx) => {
      // Condicional: um encerramento simultâneo não é desfeito pela edição
      const r = await tx.achado.updateMany({ where: { id: atual.id, status: { not: "ENCERRADO" } }, data: validacao.data });
      if (r.count === 0) throw Object.assign(new Error("encerrado"), { code: "ENCERRADO" });
      await tx.logAtividade.create({
        data: {
          usuarioId: sessao.usuario.id,
          acao: "UPDATE_ACHADO",
          detalhes: `Alterou o achado "${atual.titulo}"${mudancas.length ? ` (${mudancas.join(", ")})` : ""}.`,
          ip: obterIp(req),
        },
      });
      return tx.achado.findUnique({ where: { id: atual.id }, include: incluirAchado });
    });
    return NextResponse.json({ success: true, data: achado });
  } catch (erro: unknown) {
    const codigo = (erro as { code?: string })?.code;
    if (codigo === "ENCERRADO") return NextResponse.json({ success: false, message: "Achado encerrado não pode ser alterado." }, { status: 409 });
    if (codigo === "P2003") return erroValidacao("O risco informado não existe.");
    return erroInterno("PUT /api/achados/:id", erro, "Erro ao atualizar achado.");
  }
}

export async function DELETE(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();

  try {
    const atual = await prisma.achado.findUnique({ where: { id: id.data } });
    if (!atual) return naoEncontrado();
    if (atual.origem !== "MANUAL") {
      return NextResponse.json(
        { success: false, message: "Só achados registrados manualmente podem ser excluídos. Achados de teste ou vencimento são encerrados." },
        { status: 409 }
      );
    }
    await prisma.$transaction([
      prisma.achado.delete({ where: { id: atual.id } }),
      prisma.logAtividade.create({
        data: { usuarioId: sessao.usuario.id, acao: "DELETE_ACHADO", detalhes: `Excluiu o achado manual "${atual.titulo}".`, ip: obterIp(req) },
      }),
    ]);
    return NextResponse.json({ success: true });
  } catch (erro) {
    return erroInterno("DELETE /api/achados/:id", erro, "Erro ao excluir achado.");
  }
}
