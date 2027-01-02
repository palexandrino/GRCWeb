// src/app/api/trust-center/subprocessadores/[fornecedorId]/route.ts
//
// PUT { finalidade, localizacao, publicado }: marca um fornecedor como subprocessador na página pública
// (só nome, finalidade e localização aparecem). DELETE: tira da lista.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { subprocessadorSchema } from "@/lib/trust";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ fornecedorId: string }> };
const naoEncontrado = () => NextResponse.json({ success: false, message: "Fornecedor não encontrado." }, { status: 404 });

export async function PUT(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).fornecedorId);
  if (!id.success) return naoEncontrado();
  const v = subprocessadorSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  try {
    const f = await prisma.fornecedor.findUnique({ where: { id: id.data }, select: { nome: true } });
    if (!f) return naoEncontrado();
    await prisma.$transaction(async (tx) => {
      await tx.subprocessadorTrust.upsert({ where: { fornecedorId: id.data }, create: { fornecedorId: id.data, ...v.data }, update: { ...v.data, atualizadoEm: new Date() } });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "TRUST_SUBPROCESSADOR_ATUALIZADO", detalhes: `Atualizou "${f.nome}" na lista de subprocessadores do Trust Center.`, ip: obterIp(req) } });
    });
    return NextResponse.json({ success: true });
  } catch (erro) {
    return erroInterno("PUT /api/trust-center/subprocessadores/:id", erro, "Erro ao salvar o subprocessador.");
  }
}

export async function DELETE(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).fornecedorId);
  if (!id.success) return naoEncontrado();
  try {
    const r = await prisma.subprocessadorTrust.deleteMany({ where: { fornecedorId: id.data } });
    if (r.count) await prisma.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "TRUST_SUBPROCESSADOR_REMOVIDO", detalhes: `Tirou um fornecedor da lista de subprocessadores do Trust Center.`, ip: obterIp(req) } });
    return NextResponse.json({ success: true });
  } catch (erro) {
    return erroInterno("DELETE /api/trust-center/subprocessadores/:id", erro, "Erro ao remover o subprocessador.");
  }
}
