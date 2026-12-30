// src/app/api/achados/[id]/acoes/route.ts
// Plano de ação: ADMIN, AUDITOR ou o responsável pelo achado incluem ações. A primeira ação
// coloca o achado em tratamento.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, LEITURA, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { acaoCriarSchema, incluirAchado } from "@/lib/achados";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;

  const naoEncontrado = NextResponse.json({ success: false, message: "Achado não encontrado." }, { status: 404 });
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado;

  const validacao = acaoCriarSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));

  try {
    const achado = await prisma.achado.findUnique({ where: { id: id.data } });
    if (!achado) return naoEncontrado;

    const gestao = sessao.usuario.role === "ADMIN" || sessao.usuario.role === "AUDITOR";
    const responsavel = achado.responsavelEmail.toLowerCase() === sessao.usuario.email.toLowerCase();
    if (!gestao && !responsavel) {
      return NextResponse.json({ success: false, message: "Só o responsável pelo achado, um auditor ou um administrador inclui ações." }, { status: 403 });
    }
    if (achado.status === "ENCERRADO") {
      return NextResponse.json({ success: false, message: "Achado encerrado não recebe novas ações." }, { status: 409 });
    }

    const atualizado = await prisma.$transaction(async (tx) => {
      await tx.acaoAchado.create({ data: { ...validacao.data, achadoId: achado.id } });
      // Encerrado entre a leitura e a inclusão? Desfaz a transação.
      if ((await tx.achado.count({ where: { id: achado.id, status: { not: "ENCERRADO" } } })) === 0) {
        throw Object.assign(new Error("encerrado"), { code: "ENCERRADO" });
      }
      await tx.achado.updateMany({ where: { id: achado.id, status: "ABERTO" }, data: { status: "EM_TRATAMENTO" } });
      await tx.logAtividade.create({
        data: {
          usuarioId: sessao.usuario.id,
          acao: "CREATE_ACAO_ACHADO",
          detalhes: `Incluiu ação ${validacao.data.tipo.toLowerCase()} no achado "${achado.titulo}".`,
          ip: obterIp(req),
        },
      });
      return tx.achado.findUnique({ where: { id: achado.id }, include: incluirAchado });
    });
    return NextResponse.json({ success: true, data: atualizado }, { status: 201 });
  } catch (erro: unknown) {
    if ((erro as { code?: string })?.code === "ENCERRADO") {
      return NextResponse.json({ success: false, message: "Achado encerrado não recebe novas ações." }, { status: 409 });
    }
    return erroInterno("POST /api/achados/:id/acoes", erro, "Erro ao incluir a ação.");
  }
}
