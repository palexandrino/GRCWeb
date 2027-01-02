// src/app/api/biblioteca/[id]/route.ts
//
// GET: requisitos do framework no catálogo (para conferir antes de adicionar).
// POST { acao: "adicionar" | "atualizar" }: só ADMIN. Adicionar cria a norma e os requisitos;
// atualizar aplica a redação nova (alterados perdem a decisão da SoA, removidos ficam revogados).
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, GESTAO, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { primeiraMensagem } from "@/lib/validacao";
import { obterIp } from "@/lib/ip";
import { obterFramework } from "@/lib/biblioteca/catalogo";
import { adicionarFramework, atualizarFramework, RecusaBiblioteca } from "@/lib/biblioteca/aplicar";

type Contexto = { params: Promise<{ id: string }> };

const idFramework = z.string().regex(/^[a-z0-9-]{3,40}$/);
const acaoSchema = z.object({ acao: z.enum(["adicionar", "atualizar"]) }).strict();
const naoEncontrado = () => NextResponse.json({ success: false, message: "Framework não encontrado na biblioteca." }, { status: 404 });

async function framework(params: Contexto["params"]) {
  const id = idFramework.safeParse((await params).id);
  return id.success ? obterFramework(id.data) : null;
}

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const fw = await framework(params);
  if (!fw) return naoEncontrado();
  return NextResponse.json({ success: true, data: { id: fw.id, nome: fw.nome, versao: fw.versao, requisitos: fw.requisitos } });
}

export async function POST(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;
  const fw = await framework(params);
  if (!fw) return naoEncontrado();
  const validacao = acaoSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));

  try {
    if (validacao.data.acao === "adicionar") {
      const r = await adicionarFramework(fw, sessao.usuario.id);
      await prisma.logAtividade.create({
        data: { usuarioId: sessao.usuario.id, acao: "BIBLIOTECA_ADICIONAR", detalhes: `Adicionou "${fw.nome}" da biblioteca (versão ${fw.versao}, ${r.requisitos} requisitos).`, ip: obterIp(req) },
      });
      return NextResponse.json({ success: true, data: r }, { status: 201 });
    }
    const r = await atualizarFramework(fw, sessao.usuario.id);
    const resumo = `${r.novos.length} novo(s), ${r.alterados.length} alterado(s), ${r.revogados.length} revogado(s), ${r.restaurados.length} restaurado(s)`;
    await prisma.logAtividade.create({
      data: { usuarioId: sessao.usuario.id, acao: "BIBLIOTECA_ATUALIZAR", detalhes: `Atualizou "${fw.nome}" para a versão ${fw.versao}: ${resumo}.`, ip: obterIp(req) },
    });
    return NextResponse.json({ success: true, data: r });
  } catch (erro) {
    if (erro instanceof RecusaBiblioteca) return NextResponse.json({ success: false, message: erro.message }, { status: erro.status });
    if ((erro as { code?: string })?.code === "P2002") return NextResponse.json({ success: false, message: "Outra operação adicionou esta norma ao mesmo tempo. Recarregue a página." }, { status: 409 });
    return erroInterno("POST /api/biblioteca/:id", erro, "Erro ao aplicar o framework da biblioteca.");
  }
}
