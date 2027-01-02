// src/app/api/normas/[id]/soa/versoes/[numero]/route.ts
//
// GET: conteúdo congelado de uma versão aprovada, com o hash conferido na leitura.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, LEITURA, erroInterno } from "@/lib/sessao";
import { idSchema } from "@/lib/validacao";
import type { ConteudoSoa } from "@/lib/soa";
import { hashSoa } from "@/lib/soa-hash";

type Contexto = { params: Promise<{ id: string; numero: string }> };

const naoEncontrada = () => NextResponse.json({ success: false, message: "Versão não encontrada." }, { status: 404 });

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;
  const p = await params;
  const id = idSchema.safeParse(p.id);
  if (!id.success || !/^\d{1,6}$/.test(p.numero)) return naoEncontrada();
  try {
    const v = await prisma.versaoSoa.findUnique({ where: { normaId_numero: { normaId: id.data, numero: Number(p.numero) } }, select: { conteudo: true, hash: true } });
    if (!v) return naoEncontrada();
    const conteudo = v.conteudo as unknown as ConteudoSoa;
    return NextResponse.json({ success: true, data: { conteudo, hash: v.hash, integra: hashSoa(conteudo) === v.hash } });
  } catch (erro) {
    return erroInterno("GET /api/normas/:id/soa/versoes/:numero", erro, "Erro ao ler a versão.");
  }
}
