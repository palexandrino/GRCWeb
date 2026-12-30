// src/app/api/achados/route.ts
// Achados: leitura para todos os perfis; registro manual por ADMIN e AUDITOR.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, LEITURA, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { primeiraMensagem } from "@/lib/validacao";
import { achadoCriarSchema, incluirAchado } from "@/lib/achados";
import { obterIp } from "@/lib/ip";

export async function GET(req: NextRequest) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;

  try {
    const achados = await prisma.achado.findMany({ orderBy: [{ status: "asc" }, { prazo: "asc" }], include: incluirAchado });
    return NextResponse.json({ success: true, data: achados });
  } catch (erro) {
    return erroInterno("GET /api/achados", erro, "Erro ao listar achados.");
  }
}

export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;

  const validacao = achadoCriarSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));
  const d = validacao.data;

  try {
    const achado = await prisma.$transaction(async (tx) => {
      const criado = await tx.achado.create({
        data: {
          ...d,
          descricao: d.descricao ?? null,
          controleId: d.controleId ?? null,
          riscoId: d.riscoId ?? null,
          origem: "MANUAL",
          criadoPorId: sessao.usuario.id,
        },
      });
      await tx.logAtividade.create({
        data: { usuarioId: sessao.usuario.id, acao: "CREATE_ACHADO", detalhes: `Registrou o achado "${criado.titulo}" (${criado.severidade}).`, ip: obterIp(req) },
      });
      return tx.achado.findUnique({ where: { id: criado.id }, include: incluirAchado });
    });
    return NextResponse.json({ success: true, data: achado }, { status: 201 });
  } catch (erro: unknown) {
    if ((erro as { code?: string })?.code === "P2003") return erroValidacao("O controle ou o risco informado não existe.");
    return erroInterno("POST /api/achados", erro, "Erro ao registrar achado.");
  }
}
