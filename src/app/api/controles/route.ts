// src/app/api/controles/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, LEITURA, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { controleCriarSchema, primeiraMensagem } from "@/lib/validacao";
import { obterIp } from "@/lib/ip";

const incluirRelacoes = {
  evidencias: true,
  controlesRequisitos: { include: { requisito: { include: { norma: true } } } },
} as const;

export async function GET(req: NextRequest) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;

  try {
    const controles = await prisma.controle.findMany({ orderBy: { proximaRevisao: "asc" }, include: incluirRelacoes });
    return NextResponse.json({ success: true, data: controles });
  } catch (erro) {
    return erroInterno("GET /api/controles", erro, "Erro ao listar controles.");
  }
}

export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const validacao = controleCriarSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));
  const { requisitosIds, ...dados } = validacao.data;

  try {
    const controle = await prisma.$transaction(async (tx) => {
      const criado = await tx.controle.create({ data: { ...dados, descricao: dados.descricao ?? null } });

      if (requisitosIds?.length) {
        await tx.controleRequisito.createMany({
          data: [...new Set(requisitosIds)].map((requisitoId) => ({ controleId: criado.id, requisitoId })),
        });
      }

      await tx.logAtividade.create({
        data: { usuarioId: sessao.usuario.id, acao: "CREATE_CONTROLE", detalhes: `Criou o controle "${criado.nome}".`, ip: obterIp(req) },
      });

      return tx.controle.findUnique({ where: { id: criado.id }, include: incluirRelacoes });
    });

    return NextResponse.json({ success: true, data: controle }, { status: 201 });
  } catch (erro: unknown) {
    if ((erro as { code?: string })?.code === "P2003") return erroValidacao("Um dos requisitos informados não existe.");
    return erroInterno("POST /api/controles", erro, "Erro ao criar controle.");
  }
}
