// src/app/api/fornecedores/[id]/anexos/[anexoId]/route.ts
//
// GET: download autenticado do anexo de qualquer avaliação deste fornecedor (ADMIN e AUDITOR), com o
// SHA-256 conferido e o acesso registrado. DELETE: retira o anexo da avaliação em rascunho (quem
// retira vira autor).
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno } from "@/lib/sessao";
import { idSchema } from "@/lib/validacao";
import { excluirArquivo, lerArquivo } from "@/lib/storage";
import { codigoRegraGrc, sha256, travarAvaliacaoAberta } from "@/lib/fornecedores-servidor";
import { obterIp } from "@/lib/ip";

export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string; anexoId: string }> };
const naoEncontrado = () => NextResponse.json({ success: false, message: "Anexo não encontrado." }, { status: 404 });

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const p = await params;
  const id = idSchema.safeParse(p.id);
  const anexoId = idSchema.safeParse(p.anexoId);
  if (!id.success || !anexoId.success) return naoEncontrado();
  try {
    // O anexo precisa ser de uma avaliação DESTE fornecedor (sem atalho pelo id do anexo).
    const anexo = await prisma.anexoAvaliacao.findFirst({ where: { id: anexoId.data, avaliacao: { fornecedorId: id.data } }, include: { avaliacao: { select: { numero: true, fornecedor: { select: { nome: true } } } } } });
    if (!anexo) return naoEncontrado();
    const arquivo = await lerArquivo(anexo.urlArquivo);
    if (!arquivo) return naoEncontrado();
    if (sha256(arquivo.dados) !== anexo.sha256) return NextResponse.json({ success: false, message: "O arquivo no armazenamento não confere com o SHA-256 registrado." }, { status: 409 });
    await prisma.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "FORNECEDOR_ANEXO_ACESSADO", detalhes: `Acessou "${anexo.nomeArquivo}" da avaliação ${anexo.avaliacao.numero} do fornecedor "${anexo.avaliacao.fornecedor.nome}".`, ip: obterIp(req) } });
    const exibivel = /^(application\/pdf|image\/(png|jpeg|gif|webp))$/.test(arquivo.tipo);
    return new NextResponse(new Uint8Array(arquivo.dados), {
      headers: {
        "Content-Type": arquivo.tipo,
        "Content-Length": String(arquivo.dados.length),
        "Content-Disposition": `${exibivel ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(anexo.nomeArquivo)}`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": `default-src 'none'; img-src 'self'; style-src 'unsafe-inline'${arquivo.tipo === "application/pdf" ? "" : "; sandbox"}`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (erro) {
    return erroInterno("GET /api/fornecedores/:id/anexos/:anexoId", erro, "Erro ao abrir o anexo.");
  }
}

export async function DELETE(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const p = await params;
  const id = idSchema.safeParse(p.id);
  const anexoId = idSchema.safeParse(p.anexoId);
  if (!id.success || !anexoId.success) return naoEncontrado();
  try {
    const url = await prisma.$transaction(async (tx) => {
      const a = await travarAvaliacaoAberta(tx, id.data);
      if (!a || a.status !== "RASCUNHO") return { conflito: true as const };
      const anexo = await tx.anexoAvaliacao.findFirst({ where: { id: anexoId.data, avaliacaoId: a.id }, select: { urlArquivo: true, nomeArquivo: true } });
      if (!anexo) return null;
      await tx.anexoAvaliacao.delete({ where: { id: anexoId.data } });
      if (!a.autoresIds.includes(sessao.usuario.id)) await tx.avaliacaoFornecedor.update({ where: { id: a.id }, data: { autoresIds: [...a.autoresIds, sessao.usuario.id] } });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "FORNECEDOR_ANEXO_REMOVIDO", detalhes: `Removeu "${anexo.nomeArquivo}" da avaliação ${a.numero}.`, ip: obterIp(req) } });
      return { url: anexo.urlArquivo };
    });
    if (url === null) return naoEncontrado();
    if ("conflito" in url) return NextResponse.json({ success: false, message: "Anexos só saem com a avaliação em rascunho." }, { status: 409 });
    await excluirArquivo(url.url).catch(() => undefined);
    return new NextResponse(null, { status: 204 });
  } catch (erro) {
    if (codigoRegraGrc(erro)) return NextResponse.json({ success: false, message: "Anexos só saem com a avaliação em rascunho." }, { status: 409 });
    return erroInterno("DELETE /api/fornecedores/:id/anexos/:anexoId", erro, "Erro ao remover o anexo.");
  }
}
