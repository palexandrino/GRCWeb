// src/app/api/normas/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, LEITURA, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { normaCriarSchema, primeiraMensagem } from "@/lib/validacao";
import { obterIp } from "@/lib/ip";

export async function GET(req: NextRequest) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;

  try {
    const normas = await prisma.norma.findMany({
      orderBy: { criadoEm: "desc" },
      include: { _count: { select: { requisitos: { where: { revogadoEm: null } } } } },
    });
    return NextResponse.json({ success: true, data: normas, total: normas.length });
  } catch (erro) {
    return erroInterno("GET /api/normas", erro, "Erro ao buscar normas.");
  }
}

export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const validacao = normaCriarSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));

  try {
    const norma = await prisma.norma.create({
      data: { nome: validacao.data.nome, descricao: validacao.data.descricao ?? null },
    });
    await prisma.logAtividade.create({
      data: { usuarioId: sessao.usuario.id, acao: "CREATE_NORMA", detalhes: `Criou a norma "${norma.nome}".`, ip: obterIp(req) },
    });
    return NextResponse.json({ success: true, data: norma }, { status: 201 });
  } catch (erro: unknown) {
    if ((erro as { code?: string })?.code === "P2002") {
      return NextResponse.json({ success: false, message: "Já existe uma Norma com esse nome." }, { status: 409 });
    }
    return erroInterno("POST /api/normas", erro, "Erro ao criar norma.");
  }
}
