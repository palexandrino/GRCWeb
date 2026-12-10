// src/app/api/requisitos/[id]/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, LEITURA, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, requisitoAtualizarSchema, primeiraMensagem } from "@/lib/validacao";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };

const naoEncontrado = () => NextResponse.json({ success: false, message: "Requisito não encontrado." }, { status: 404 });

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();

  try {
    const requisito = await prisma.requisito.findUnique({
      where: { id: id.data },
      include: { norma: { select: { id: true, nome: true } } },
    });
    return requisito ? NextResponse.json({ success: true, data: requisito }) : naoEncontrado();
  } catch (erro) {
    return erroInterno("GET /api/requisitos/:id", erro, "Erro ao buscar requisito.");
  }
}

export async function PUT(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();

  const validacao = requisitoAtualizarSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));

  try {
    const requisito = await prisma.requisito.update({
      where: { id: id.data },
      data: validacao.data,
      include: { norma: { select: { id: true, nome: true } } },
    });
    await prisma.logAtividade.create({
      data: { usuarioId: sessao.usuario.id, acao: "UPDATE_REQUISITO", detalhes: `Atualizou o requisito "${requisito.codigo}".`, ip: obterIp(req) },
    });
    return NextResponse.json({ success: true, data: requisito });
  } catch (erro: unknown) {
    const codigo = (erro as { code?: string })?.code;
    if (codigo === "P2025") return naoEncontrado();
    if (codigo === "P2002") return NextResponse.json({ success: false, message: "Já existe um Requisito com esse código nesta Norma." }, { status: 409 });
    if (codigo === "P2003") return NextResponse.json({ success: false, message: "A Norma informada não foi encontrada." }, { status: 404 });
    return erroInterno("PUT /api/requisitos/:id", erro, "Erro ao atualizar requisito.");
  }
}

export async function DELETE(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();

  try {
    const requisito = await prisma.requisito.delete({ where: { id: id.data } });
    await prisma.logAtividade.create({
      data: { usuarioId: sessao.usuario.id, acao: "DELETE_REQUISITO", detalhes: `Excluiu o requisito "${requisito.codigo}".`, ip: obterIp(req) },
    });
    return new NextResponse(null, { status: 204 });
  } catch (erro: unknown) {
    if ((erro as { code?: string })?.code === "P2025") return naoEncontrado();
    return erroInterno("DELETE /api/requisitos/:id", erro, "Erro ao excluir requisito.");
  }
}
