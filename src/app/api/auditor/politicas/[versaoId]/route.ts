// src/app/api/auditor/politicas/[versaoId]/route.ts
//
// GET: texto da versão VIGENTE de uma política ligada a controle do escopo, com o hash aprovado.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { erroInterno } from "@/lib/sessao";
import { idSchema } from "@/lib/validacao";
import { controleNoEscopo, exigirAuditorExterno } from "@/lib/auditoria-externa-servidor";
import { obterIp } from "@/lib/ip";

export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ versaoId: string }> };
const naoEncontrada = () => NextResponse.json({ success: false, message: "Política não encontrada." }, { status: 404 });

export async function GET(req: NextRequest, { params }: Contexto) {
  const ctx = await exigirAuditorExterno(req);
  if (!ctx.ok) return ctx.resposta;
  const id = idSchema.safeParse((await params).versaoId);
  if (!id.success) return naoEncontrada();
  try {
    const v = await prisma.versaoPolitica.findFirst({
      where: { id: id.data, status: "VIGENTE", politica: { controles: { some: { controle: controleNoEscopo(ctx.auditoria.normas.map((n) => n.id)) } } } },
      select: { numero: true, titulo: true, conteudo: true, hash: true, aprovadoEm: true, politica: { select: { codigo: true } } },
    });
    if (!v) return naoEncontrada();
    await prisma.logAtividade.create({ data: { usuarioId: ctx.usuario.id, acao: "AUDITOR_POLITICA_LIDA", detalhes: `Auditor externo (${ctx.auditoria.codigo}) leu a versão ${v.numero} da política ${v.politica.codigo}.`, ip: obterIp(req) } });
    return NextResponse.json({ success: true, data: { codigo: v.politica.codigo, numero: v.numero, titulo: v.titulo, conteudo: v.conteudo, hash: v.hash, aprovadoEm: v.aprovadoEm } });
  } catch (erro) {
    return erroInterno("GET /api/auditor/politicas/:versaoId", erro, "Erro ao carregar a política.");
  }
}
