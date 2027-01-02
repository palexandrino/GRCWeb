// src/app/api/trust-center/documentos/[id]/arquivo/route.ts
//
// GET: a gestão confere o arquivo de um documento do Trust Center (SHA-256 conferido, acesso registrado).
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno } from "@/lib/sessao";
import { idSchema } from "@/lib/validacao";
import { lerArquivo } from "@/lib/storage";
import { cabecalhosArquivo, sha256 } from "@/lib/auditoria-externa-servidor";
import { obterIp } from "@/lib/ip";

export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  const naoEncontrado = () => NextResponse.json({ success: false, message: "Documento não encontrado." }, { status: 404 });
  if (!id.success) return naoEncontrado();
  try {
    const doc = await prisma.documentoTrust.findUnique({ where: { id: id.data }, select: { titulo: true, urlArquivo: true, nomeArquivo: true, sha256: true } });
    if (!doc) return naoEncontrado();
    const arquivo = await lerArquivo(doc.urlArquivo);
    if (!arquivo) return naoEncontrado();
    if (sha256(arquivo.dados) !== doc.sha256) return NextResponse.json({ success: false, message: "O arquivo não confere com o SHA-256 registrado." }, { status: 409 });
    await prisma.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "TRUST_DOCUMENTO_ACESSADO", detalhes: `Abriu o documento "${doc.titulo}" do Trust Center.`, ip: obterIp(req) } });
    return new NextResponse(new Uint8Array(arquivo.dados), { headers: cabecalhosArquivo(arquivo.tipo, doc.nomeArquivo, arquivo.dados.length, doc.sha256) });
  } catch (erro) {
    return erroInterno("GET /api/trust-center/documentos/:id/arquivo", erro, "Erro ao abrir o documento.");
  }
}
