// src/app/api/trust-center/documentos/[id]/route.ts
//
// PUT: edita título, descrição, categoria, acesso, publicação, validade e ordem (o arquivo não muda;
// documento já pedido ou baixado não muda de nível de acesso). DELETE: só documento que nunca foi pedido
// nem baixado; os demais ficam como registro e podem ser despublicados.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { excluirArquivo } from "@/lib/storage";
import { documentoMetaSchema } from "@/lib/trust";
import { violouRegraTrust } from "@/lib/trust-servidor";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };
const naoEncontrado = () => NextResponse.json({ success: false, message: "Documento não encontrado." }, { status: 404 });

export async function PUT(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();
  const v = documentoMetaSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  try {
    const antes = await prisma.documentoTrust.findUnique({ where: { id: id.data }, select: { titulo: true, publicado: true } });
    if (!antes) return naoEncontrado();
    await prisma.$transaction(async (tx) => {
      await tx.documentoTrust.update({ where: { id: id.data }, data: v.data });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "TRUST_DOCUMENTO_ATUALIZADO", detalhes: `Atualizou o documento "${v.data.titulo}" do Trust Center${antes.publicado !== v.data.publicado ? (v.data.publicado ? " (publicado)" : " (despublicado)") : ""}.`, ip: obterIp(req) } });
    });
    return NextResponse.json({ success: true });
  } catch (erro) {
    const regra = violouRegraTrust(erro);
    if (regra) return NextResponse.json({ success: false, message: regra }, { status: 409 });
    return erroInterno("PUT /api/trust-center/documentos/:id", erro, "Erro ao atualizar o documento.");
  }
}

export async function DELETE(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();
  try {
    const doc = await prisma.documentoTrust.findUnique({ where: { id: id.data }, select: { titulo: true, urlArquivo: true } });
    if (!doc) return naoEncontrado();
    await prisma.$transaction(async (tx) => {
      await tx.documentoTrust.delete({ where: { id: id.data } });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "TRUST_DOCUMENTO_EXCLUIDO", detalhes: `Excluiu o documento "${doc.titulo}", que nunca foi pedido nem baixado.`, ip: obterIp(req) } });
    });
    await excluirArquivo(doc.urlArquivo).catch(() => undefined);
    return NextResponse.json({ success: true });
  } catch (erro) {
    if ((erro as { code?: string })?.code === "P2003") return NextResponse.json({ success: false, message: "Documento já pedido ou baixado fica registrado: despublique em vez de excluir." }, { status: 409 });
    return erroInterno("DELETE /api/trust-center/documentos/:id", erro, "Erro ao excluir o documento.");
  }
}
