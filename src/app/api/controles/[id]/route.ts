// src/app/api/controles/[id]/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { controleAtualizarSchema, idSchema, primeiraMensagem } from "@/lib/validacao";
import { obterIp } from "@/lib/ip";
import { excluirArquivo } from "@/lib/storage";

type Contexto = { params: Promise<{ id: string }> };

const naoEncontrado = () => NextResponse.json({ success: false, message: "Controle não encontrado." }, { status: 404 });

export async function PUT(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();

  // Mantém compatibilidade com os nomes de campo que o front-end já envia
  const corpo = (await lerJson<Record<string, unknown>>(req)) ?? {};
  const listaBruta = corpo.requisitosIds ?? corpo.requisitos;
  const requisitosIds = Array.isArray(listaBruta)
    ? listaBruta.map((item) => (item && typeof item === "object" ? (item as { id?: string; requisitoId?: string }).id ?? (item as { requisitoId?: string }).requisitoId : item)).filter(Boolean)
    : undefined;

  const validacao = controleAtualizarSchema.safeParse({ ...corpo, requisitosIds });
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));
  const { requisitosIds: ids, ...dados } = validacao.data;

  try {
    const controle = await prisma.$transaction(async (tx) => {
      const atualizado = await tx.controle.update({
        where: { id: id.data },
        data: { ...dados, ...(dados.descricao !== undefined && { descricao: dados.descricao ?? null }) },
      });

      if (ids) {
        await tx.controleRequisito.deleteMany({ where: { controleId: atualizado.id } });
        if (ids.length) {
          await tx.controleRequisito.createMany({
            data: [...new Set(ids)].map((requisitoId) => ({ controleId: atualizado.id, requisitoId })),
          });
        }
      }

      await tx.logAtividade.create({
        data: { usuarioId: sessao.usuario.id, acao: "UPDATE_CONTROLE", detalhes: `Atualizou o controle "${atualizado.nome}".`, ip: obterIp(req) },
      });

      return tx.controle.findUnique({ where: { id: atualizado.id }, include: { evidencias: true, controlesRequisitos: true } });
    });

    return NextResponse.json({ success: true, message: "Controle atualizado com sucesso!", data: controle });
  } catch (erro: unknown) {
    const codigo = (erro as { code?: string })?.code;
    if (codigo === "P2025") return naoEncontrado();
    if (codigo === "P2003") return erroValidacao("Um dos requisitos informados não existe.");
    return erroInterno("PUT /api/controles/:id", erro, "Erro ao atualizar controle.");
  }
}

export async function DELETE(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();

  try {
    const evidencias = await prisma.evidencia.findMany({ where: { controleId: id.data }, select: { urlArquivo: true } });
    const controle = await prisma.controle.delete({ where: { id: id.data } }); // vínculos e evidências caem em cascata

    await prisma.logAtividade.create({
      data: {
        usuarioId: sessao.usuario.id,
        acao: "DELETE_CONTROLE",
        detalhes: `Excluiu o controle "${controle.nome}" com ${evidencias.length} evidência(s).`,
        ip: obterIp(req),
      },
    });

    // Remove também os arquivos físicos, que antes ficavam órfãos no disco
    await Promise.allSettled(evidencias.map((e) => excluirArquivo(e.urlArquivo)));

    return NextResponse.json({ success: true, message: "Controle e mapeamentos associados removidos com sucesso!" });
  } catch (erro: unknown) {
    if ((erro as { code?: string })?.code === "P2025") return naoEncontrado();
    if ((erro as { code?: string })?.code === "P2003") return NextResponse.json({ success: false, message: "Controle ligado a incidente não se exclui: o registro de incidentes é guardado por cinco anos." }, { status: 409 });
    return erroInterno("DELETE /api/controles/:id", erro, "Falha interna ao processar a exclusão do controle.");
  }
}
