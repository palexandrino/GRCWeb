// src/app/api/achados/[id]/encerrar/route.ts
//
// Encerramento: ADMIN ou AUDITOR, com todas as ações concluídas e a verificação de eficácia descrita.
// Segregação de funções: o responsável pelo achado não encerra o próprio achado (salvo EVIDENCIA_AUTOAPROVACAO).
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { bloqueioEncerramento, encerrarAchadoSchema, incluirAchado } from "@/lib/achados";
import { permitirAutoaprovacao } from "@/lib/env";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;

  const naoEncontrado = NextResponse.json({ success: false, message: "Achado não encontrado." }, { status: 404 });
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado;

  const validacao = encerrarAchadoSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));

  try {
    const achado = await prisma.achado.findUnique({ where: { id: id.data }, include: { acoes: true } });
    if (!achado) return naoEncontrado;
    if (achado.status === "ENCERRADO") return NextResponse.json({ success: false, message: "O achado já foi encerrado." }, { status: 409 });

    const proprio = achado.responsavelEmail.toLowerCase() === sessao.usuario.email.toLowerCase();
    if (proprio && !permitirAutoaprovacao()) {
      return NextResponse.json(
        { success: false, message: "Segregação de funções: o responsável pelo achado não encerra o próprio achado." },
        { status: 403 }
      );
    }
    const bloqueio = bloqueioEncerramento(achado.acoes);
    if (bloqueio) return NextResponse.json({ success: false, message: bloqueio }, { status: 409 });

    const atualizado = await prisma.$transaction(async (tx) => {
      const r = await tx.achado.updateMany({
        where: { id: achado.id, status: { not: "ENCERRADO" } },
        data: { status: "ENCERRADO", encerradoEm: new Date(), encerradoPorId: sessao.usuario.id, conclusao: validacao.data.conclusao },
      });
      if (r.count === 0) throw Object.assign(new Error("encerrado"), { code: "ENCERRADO" });
      // Uma ação incluída entre a leitura e o encerramento reabriria o plano: confere de novo dentro da transação
      const pendentes = await tx.acaoAchado.count({ where: { achadoId: achado.id, concluidaEm: null } });
      if (pendentes > 0) throw Object.assign(new Error("pendente"), { code: "PENDENTE" });
      await tx.logAtividade.create({
        data: {
          usuarioId: sessao.usuario.id,
          acao: proprio ? "AUTOENCERRAMENTO_ACHADO" : "ENCERRAMENTO_ACHADO",
          detalhes: `Encerrou o achado "${achado.titulo}".`,
          ip: obterIp(req),
        },
      });
      return tx.achado.findUnique({ where: { id: achado.id }, include: incluirAchado });
    });
    return NextResponse.json({ success: true, data: atualizado });
  } catch (erro: unknown) {
    const codigo = (erro as { code?: string })?.code;
    if (codigo === "ENCERRADO") return NextResponse.json({ success: false, message: "O achado já foi encerrado." }, { status: 409 });
    if (codigo === "PENDENTE") return NextResponse.json({ success: false, message: "Há ações pendentes no plano." }, { status: 409 });
    return erroInterno("POST /api/achados/:id/encerrar", erro, "Erro ao encerrar o achado.");
  }
}
