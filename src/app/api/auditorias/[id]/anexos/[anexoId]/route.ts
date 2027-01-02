// src/app/api/auditorias/[id]/anexos/[anexoId]/route.ts
//
// GET: download (equipe interna) de um anexo de resposta de pedido DESTA auditoria, com o SHA-256
// conferido e o acesso registrado.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno } from "@/lib/sessao";
import { idSchema } from "@/lib/validacao";
import { lerArquivo } from "@/lib/storage";
import { cabecalhosArquivo, sha256 } from "@/lib/auditoria-externa-servidor";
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
    const anexo = await prisma.anexoMovimento.findFirst({
      where: { id: anexoId.data, movimento: { pedido: { auditoriaId: id.data } } },
      select: { urlArquivo: true, nomeArquivo: true, sha256: true, movimento: { select: { pedido: { select: { numero: true, auditoria: { select: { codigo: true } } } } } } },
    });
    if (!anexo) return naoEncontrado();
    const arquivo = await lerArquivo(anexo.urlArquivo);
    if (!arquivo) return naoEncontrado();
    if (sha256(arquivo.dados) !== anexo.sha256) return NextResponse.json({ success: false, message: "O arquivo no armazenamento não confere com o SHA-256 registrado." }, { status: 409 });
    const { numero, auditoria } = anexo.movimento.pedido;
    await prisma.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "AUDITORIA_ANEXO_ACESSADO", detalhes: `Acessou "${anexo.nomeArquivo}" do pedido ${numero} da auditoria ${auditoria.codigo}.`, ip: obterIp(req) } });
    return new NextResponse(new Uint8Array(arquivo.dados), { headers: cabecalhosArquivo(arquivo.tipo, anexo.nomeArquivo, arquivo.dados.length, anexo.sha256) });
  } catch (erro) {
    return erroInterno("GET /api/auditorias/:id/anexos/:anexoId", erro, "Erro ao abrir o anexo.");
  }
}
