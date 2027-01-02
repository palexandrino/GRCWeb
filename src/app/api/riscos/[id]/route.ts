// src/app/api/riscos/[id]/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, GESTAO, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { incluirRisco, riscoAtualizarSchema, validarResidual } from "@/lib/riscos";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };

const naoEncontrado = () => NextResponse.json({ success: false, message: "Risco não encontrado." }, { status: 404 });

export async function PUT(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();

  const validacao = riscoAtualizarSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));
  const { controlesIds, ...dados } = validacao.data;

  try {
    const atual = await prisma.risco.findUnique({ where: { id: id.data } });
    if (!atual) return naoEncontrado();

    // Regra do residual conferida com os valores finais (o que veio + o que já estava no banco)
    const final = {
      probabilidade: dados.probabilidade ?? atual.probabilidade,
      impacto: dados.impacto ?? atual.impacto,
      probabilidadeResidual: dados.probabilidadeResidual !== undefined ? dados.probabilidadeResidual : atual.probabilidadeResidual,
      impactoResidual: dados.impactoResidual !== undefined ? dados.impactoResidual : atual.impactoResidual,
    };
    const erroResidual = validarResidual(final);
    if (erroResidual) return erroValidacao(erroResidual);

    const risco = await prisma.$transaction(async (tx) => {
      const atualizado = await tx.risco.update({ where: { id: id.data }, data: dados });
      if (controlesIds) {
        await tx.riscoControle.deleteMany({ where: { riscoId: atualizado.id } });
        if (controlesIds.length) {
          await tx.riscoControle.createMany({ data: [...new Set(controlesIds)].map((controleId) => ({ riscoId: atualizado.id, controleId })) });
        }
      }
      const mudouAvaliacao =
        atual.probabilidade !== atualizado.probabilidade ||
        atual.impacto !== atualizado.impacto ||
        atual.probabilidadeResidual !== atualizado.probabilidadeResidual ||
        atual.impactoResidual !== atualizado.impactoResidual;
      await tx.logAtividade.create({
        data: {
          usuarioId: sessao.usuario.id,
          acao: "UPDATE_RISCO",
          detalhes: mudouAvaliacao
            ? `Reavaliou o risco "${atualizado.titulo}": inerente ${atual.probabilidade}×${atual.impacto} → ${atualizado.probabilidade}×${atualizado.impacto}, residual ${atual.probabilidadeResidual ?? "-"}×${atual.impactoResidual ?? "-"} → ${atualizado.probabilidadeResidual ?? "-"}×${atualizado.impactoResidual ?? "-"}.`
            : `Atualizou o risco "${atualizado.titulo}".`,
          ip: obterIp(req),
        },
      });
      return tx.risco.findUnique({ where: { id: atualizado.id }, include: incluirRisco });
    });

    return NextResponse.json({ success: true, data: risco });
  } catch (erro: unknown) {
    const codigo = (erro as { code?: string })?.code;
    if (codigo === "P2025") return naoEncontrado();
    if (codigo === "P2003") return erroValidacao("Um dos controles informados não existe.");
    return erroInterno("PUT /api/riscos/:id", erro, "Erro ao atualizar risco.");
  }
}

export async function DELETE(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();

  try {
    const risco = await prisma.risco.delete({ where: { id: id.data } }); // vínculos e aceites caem em cascata
    await prisma.logAtividade.create({
      data: { usuarioId: sessao.usuario.id, acao: "DELETE_RISCO", detalhes: `Excluiu o risco "${risco.titulo}".`, ip: obterIp(req) },
    });
    return NextResponse.json({ success: true, message: "Risco excluído." });
  } catch (erro: unknown) {
    if ((erro as { code?: string })?.code === "P2025") return naoEncontrado();
    if ((erro as { code?: string })?.code === "P2003") return NextResponse.json({ success: false, message: "Risco ligado a incidente não se exclui: o registro de incidentes é guardado por cinco anos. Encerre o risco." }, { status: 409 });
    return erroInterno("DELETE /api/riscos/:id", erro, "Erro ao excluir risco.");
  }
}
