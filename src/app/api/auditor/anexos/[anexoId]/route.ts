// src/app/api/auditor/anexos/[anexoId]/route.ts
//
// GET: anexo de resposta a pedido da auditoria do auditor, com SHA-256 conferido e acesso registrado.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { erroInterno } from "@/lib/sessao";
import { idSchema } from "@/lib/validacao";
import { lerArquivo } from "@/lib/storage";
import { cabecalhosArquivo, exigirAuditorExterno, sha256 } from "@/lib/auditoria-externa-servidor";
import { obterIp } from "@/lib/ip";

export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ anexoId: string }> };
const naoEncontrado = () => NextResponse.json({ success: false, message: "Anexo não encontrado." }, { status: 404 });

export async function GET(req: NextRequest, { params }: Contexto) {
  const ctx = await exigirAuditorExterno(req);
  if (!ctx.ok) return ctx.resposta;
  const id = idSchema.safeParse((await params).anexoId);
  if (!id.success) return naoEncontrado();
  try {
    const anexo = await prisma.anexoMovimento.findFirst({
      where: { id: id.data, movimento: { pedido: { auditoriaId: ctx.auditoria.id } } },
      select: { urlArquivo: true, nomeArquivo: true, sha256: true, movimento: { select: { pedido: { select: { numero: true } } } } },
    });
    if (!anexo) return naoEncontrado();
    const arquivo = await lerArquivo(anexo.urlArquivo);
    if (!arquivo) return naoEncontrado();
    if (sha256(arquivo.dados) !== anexo.sha256) return NextResponse.json({ success: false, message: "O arquivo no armazenamento não confere com o SHA-256 registrado." }, { status: 409 });
    await prisma.logAtividade.create({ data: { usuarioId: ctx.usuario.id, acao: "AUDITOR_ANEXO_ACESSADO", detalhes: `Auditor externo (${ctx.auditoria.codigo}) acessou "${anexo.nomeArquivo}" do pedido ${anexo.movimento.pedido.numero}.`, ip: obterIp(req) } });
    return new NextResponse(new Uint8Array(arquivo.dados), { headers: cabecalhosArquivo(arquivo.tipo, anexo.nomeArquivo, arquivo.dados.length, anexo.sha256) });
  } catch (erro) {
    return erroInterno("GET /api/auditor/anexos/:anexoId", erro, "Erro ao abrir o anexo.");
  }
}
