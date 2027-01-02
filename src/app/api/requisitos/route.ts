// src/app/api/requisitos/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, LEITURA, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, requisitoCriarSchema, primeiraMensagem } from "@/lib/validacao";
import { obterIp } from "@/lib/ip";
import { ehTravaBiblioteca, normaDaBiblioteca, respostaTravaBiblioteca } from "@/lib/biblioteca/guarda";

export async function GET(req: NextRequest) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;

  const normaIdBruto = req.nextUrl.searchParams.get("normaId");
  const normaId = normaIdBruto ? idSchema.safeParse(normaIdBruto) : null;
  if (normaId && !normaId.success) return erroValidacao("normaId inválido.");

  try {
    const requisitos = await prisma.requisito.findMany({
      where: normaId?.success ? { normaId: normaId.data } : undefined,
      orderBy: [{ norma: { nome: "asc" } }, { codigo: "asc" }],
      include: { norma: { select: { id: true, nome: true } }, _count: { select: { controles: true } } },
    });
    return NextResponse.json({ success: true, data: requisitos, total: requisitos.length });
  } catch (erro) {
    return erroInterno("GET /api/requisitos", erro, "Erro ao buscar requisitos.");
  }
}

export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const validacao = requisitoCriarSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));

  try {
    if (await normaDaBiblioteca(prisma, validacao.data.normaId)) return respostaTravaBiblioteca();
    const requisito = await prisma.requisito.create({
      data: validacao.data,
      include: { norma: { select: { id: true, nome: true } } },
    });
    await prisma.logAtividade.create({
      data: {
        usuarioId: sessao.usuario.id,
        acao: "CREATE_REQUISITO",
        detalhes: `Criou o requisito "${requisito.codigo}" na norma "${requisito.norma.nome}".`,
        ip: obterIp(req),
      },
    });
    return NextResponse.json({ success: true, data: requisito }, { status: 201 });
  } catch (erro: unknown) {
    const codigo = (erro as { code?: string })?.code;
    if (codigo === "P2002") return NextResponse.json({ success: false, message: "Já existe um Requisito com esse código nesta Norma." }, { status: 409 });
    if (codigo === "P2003") return NextResponse.json({ success: false, message: "A Norma informada não foi encontrada." }, { status: 404 });
    if (ehTravaBiblioteca(erro)) return respostaTravaBiblioteca();
    return erroInterno("POST /api/requisitos", erro, "Erro ao criar requisito.");
  }
}
