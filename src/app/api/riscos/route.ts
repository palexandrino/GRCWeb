// src/app/api/riscos/route.ts
// Registro de riscos: leitura para todos os perfis; cadastro por ADMIN e AUDITOR.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, LEITURA, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { primeiraMensagem } from "@/lib/validacao";
import { incluirRisco, riscoCriarSchema } from "@/lib/riscos";
import { obterIp } from "@/lib/ip";


export async function GET(req: NextRequest) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;

  try {
    const riscos = await prisma.risco.findMany({ orderBy: [{ probabilidade: "desc" }, { impacto: "desc" }], include: incluirRisco });
    return NextResponse.json({ success: true, data: riscos });
  } catch (erro) {
    return erroInterno("GET /api/riscos", erro, "Erro ao listar riscos.");
  }
}

export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;

  const validacao = riscoCriarSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));
  const { controlesIds, ...dados } = validacao.data;

  try {
    const risco = await prisma.$transaction(async (tx) => {
      const criado = await tx.risco.create({
        data: {
          ...dados,
          descricao: dados.descricao ?? null,
          vulnerabilidade: dados.vulnerabilidade ?? null,
          categoria: dados.categoria ?? null,
          probabilidadeResidual: dados.probabilidadeResidual ?? null,
          impactoResidual: dados.impactoResidual ?? null,
          criadoPorId: sessao.usuario.id,
        },
      });
      if (controlesIds?.length) {
        await tx.riscoControle.createMany({ data: [...new Set(controlesIds)].map((controleId) => ({ riscoId: criado.id, controleId })) });
      }
      await tx.logAtividade.create({
        data: {
          usuarioId: sessao.usuario.id,
          acao: "CREATE_RISCO",
          detalhes: `Registrou o risco "${criado.titulo}" (inerente ${criado.probabilidade}×${criado.impacto}).`,
          ip: obterIp(req),
        },
      });
      return tx.risco.findUnique({ where: { id: criado.id }, include: incluirRisco });
    });
    return NextResponse.json({ success: true, data: risco }, { status: 201 });
  } catch (erro: unknown) {
    if ((erro as { code?: string })?.code === "P2003") return erroValidacao("Um dos controles informados não existe.");
    return erroInterno("POST /api/riscos", erro, "Erro ao registrar risco.");
  }
}
