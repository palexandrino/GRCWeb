// src/app/api/trust-center/certificacoes/[id]/route.ts
//
// PUT: edita a certificação. DELETE: remove da lista.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { certificacaoSchema } from "@/lib/trust";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };
const naoEncontrada = () => NextResponse.json({ success: false, message: "Certificação não encontrada." }, { status: 404 });

export async function PUT(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrada();
  const v = certificacaoSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  try {
    if (!(await prisma.certificacaoTrust.findUnique({ where: { id: id.data }, select: { id: true } }))) return naoEncontrada();
    await prisma.$transaction(async (tx) => {
      await tx.certificacaoTrust.update({ where: { id: id.data }, data: { ...v.data, documentoId: v.data.documentoId ?? null, atualizadoEm: new Date() } });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "TRUST_CERTIFICACAO_ATUALIZADA", detalhes: `Atualizou a certificação "${v.data.nome}" do Trust Center.`, ip: obterIp(req) } });
    });
    return NextResponse.json({ success: true });
  } catch (erro) {
    if ((erro as { code?: string })?.code === "P2003") return erroValidacao("Documento do certificado não encontrado.");
    return erroInterno("PUT /api/trust-center/certificacoes/:id", erro, "Erro ao atualizar a certificação.");
  }
}

export async function DELETE(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrada();
  try {
    const c = await prisma.certificacaoTrust.findUnique({ where: { id: id.data }, select: { nome: true } });
    if (!c) return naoEncontrada();
    await prisma.$transaction(async (tx) => {
      await tx.certificacaoTrust.delete({ where: { id: id.data } });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "TRUST_CERTIFICACAO_EXCLUIDA", detalhes: `Removeu a certificação "${c.nome}" do Trust Center.`, ip: obterIp(req) } });
    });
    return NextResponse.json({ success: true });
  } catch (erro) {
    return erroInterno("DELETE /api/trust-center/certificacoes/:id", erro, "Erro ao remover a certificação.");
  }
}
