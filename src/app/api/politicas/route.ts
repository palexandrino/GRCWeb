// src/app/api/politicas/route.ts
//
// GET: políticas com a versão vigente, a próxima revisão, a adesão e a ciência de quem pergunta
// (quem só lê não vê política nunca publicada nem rascunho).
// POST: cria a política com o primeiro rascunho (ADMIN e AUDITOR). Quem cria fica como autor e não
// aprova esse rascunho.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, LEITURA, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { primeiraMensagem } from "@/lib/validacao";
import { politicaCriarSchema } from "@/lib/politicas";
import { resumoPoliticas } from "@/lib/politicas-servidor";
import { obterIp } from "@/lib/ip";

export async function GET(req: NextRequest) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;
  try {
    return NextResponse.json({ success: true, data: await resumoPoliticas(sessao.usuario.id, GESTAO.includes(sessao.usuario.role)) });
  } catch (erro) {
    return erroInterno("GET /api/politicas", erro, "Erro ao listar as políticas.");
  }
}

export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const v = politicaCriarSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  const { controles, conteudo, ...dados } = v.data;
  try {
    const politica = await prisma.$transaction(async (tx) => {
      const existentes = controles.length ? await tx.controle.count({ where: { id: { in: controles } } }) : 0;
      if (existentes !== new Set(controles).size) throw Object.assign(new Error("controle"), { code: "CONTROLE" });
      const p = await tx.politica.create({
        data: { ...dados, controles: { create: [...new Set(controles)].map((controleId) => ({ controleId })) }, versoes: { create: { numero: 1, conteudo, autoresIds: [sessao.usuario.id], criadoPorId: sessao.usuario.id } } },
        select: { id: true, codigo: true, titulo: true },
      });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "POLITICA_CRIADA", detalhes: `Criou a política ${p.codigo} "${p.titulo}" com o rascunho da versão 1.`, ip: obterIp(req) } });
      return p;
    });
    return NextResponse.json({ success: true, data: politica }, { status: 201 });
  } catch (erro: unknown) {
    const codigo = (erro as { code?: string })?.code;
    if (codigo === "P2002") return NextResponse.json({ success: false, message: "Já existe uma política com esse código." }, { status: 409 });
    if (codigo === "CONTROLE") return NextResponse.json({ success: false, message: "Algum controle informado não existe." }, { status: 400 });
    return erroInterno("POST /api/politicas", erro, "Erro ao criar a política.");
  }
}
