// src/app/api/normas/[id]/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, LEITURA, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, normaAtualizarSchema, primeiraMensagem } from "@/lib/validacao";
import { obterIp } from "@/lib/ip";
import { ehTravaBiblioteca } from "@/lib/biblioteca/guarda";

type Contexto = { params: Promise<{ id: string }> };

const naoEncontrada = () => NextResponse.json({ success: false, message: "Norma não encontrada." }, { status: 404 });

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrada();

  try {
    const norma = await prisma.norma.findUnique({ where: { id: id.data }, include: { requisitos: true } });
    return norma ? NextResponse.json({ success: true, data: norma }) : naoEncontrada();
  } catch (erro) {
    return erroInterno("GET /api/normas/:id", erro, "Erro ao buscar norma.");
  }
}

export async function PUT(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrada();

  const validacao = normaAtualizarSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));
  const { nome, descricao } = validacao.data;

  try {
    // O nome de uma norma da biblioteca é o da resolução: não muda (o banco também recusa, GR005).
    if (nome !== undefined) {
      const atual = await prisma.norma.findUnique({ where: { id: id.data }, select: { nome: true, origemBiblioteca: true } });
      if (atual?.origemBiblioteca && atual.nome !== nome) {
        return NextResponse.json({ success: false, message: "O nome de uma norma da biblioteca não pode ser alterado." }, { status: 409 });
      }
    }
    const norma = await prisma.norma.update({
      where: { id: id.data },
      data: {
        ...(nome !== undefined && { nome }),
        ...(descricao !== undefined && { descricao: descricao ?? null }),
      },
    });
    await prisma.logAtividade.create({
      data: { usuarioId: sessao.usuario.id, acao: "UPDATE_NORMA", detalhes: `Atualizou a norma "${norma.nome}".`, ip: obterIp(req) },
    });
    return NextResponse.json({ success: true, data: norma });
  } catch (erro: unknown) {
    const codigo = (erro as { code?: string })?.code;
    if (codigo === "P2025") return naoEncontrada();
    if (codigo === "P2002") return NextResponse.json({ success: false, message: "Já existe uma Norma com esse nome." }, { status: 409 });
    if (ehTravaBiblioteca(erro)) return NextResponse.json({ success: false, message: "O nome de uma norma da biblioteca não pode ser alterado." }, { status: 409 });
    return erroInterno("PUT /api/normas/:id", erro, "Erro ao atualizar norma.");
  }
}

export async function DELETE(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrada();

  try {
    // Norma com Declaração de Aplicabilidade aprovada não se exclui (o banco também recusa):
    // o histórico aprovado não pode sumir nem recomeçar da versão 1.
    if ((await prisma.versaoSoa.count({ where: { normaId: id.data } })) > 0) {
      return NextResponse.json({ success: false, message: "Esta norma tem Declaração de Aplicabilidade aprovada ou está no escopo de uma auditoria externa e não pode ser excluída." }, { status: 409 });
    }
    // Requisitos e vínculos de cross-walking caem em cascata (onDelete: Cascade no schema)
    const norma = await prisma.norma.delete({ where: { id: id.data } });
    await prisma.logAtividade.create({
      data: {
        usuarioId: sessao.usuario.id,
        acao: "DELETE_NORMA",
        detalhes: `Excluiu a norma "${norma.nome}" e seus requisitos e mapeamentos.`,
        ip: obterIp(req),
      },
    });
    return NextResponse.json({ success: true, message: "Framework e mapeamentos excluídos com sucesso!" });
  } catch (erro: unknown) {
    if ((erro as { code?: string })?.code === "P2025") return naoEncontrada();
    if ((erro as { code?: string })?.code === "P2003") return NextResponse.json({ success: false, message: "Esta norma tem Declaração de Aplicabilidade aprovada ou está no escopo de uma auditoria externa e não pode ser excluída." }, { status: 409 });
    return erroInterno("DELETE /api/normas/:id", erro, "Erro ao excluir norma.");
  }
}
