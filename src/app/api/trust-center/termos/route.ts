// src/app/api/trust-center/termos/route.ts
//
// POST { texto } (só ADMIN): publica uma nova versão do termo de confidencialidade. O banco numera,
// calcula o hash e não deixa alterar nem apagar. Pedidos novos passam a aceitar esta versão.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { primeiraMensagem } from "@/lib/validacao";
import { termoSchema } from "@/lib/trust";
import { violouRegraTrust } from "@/lib/trust-servidor";
import { obterIp } from "@/lib/ip";

export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;
  const v = termoSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  try {
    const t = await prisma.$transaction(async (tx) => {
      const criado = await tx.termoNda.create({ data: { texto: v.data.texto, criadoPorId: sessao.usuario.id }, select: { id: true, numero: true, hash: true } });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "TRUST_TERMO_PUBLICADO", detalhes: `Publicou a versão ${criado.numero} do termo de NDA (SHA-256 ${criado.hash}).`, ip: obterIp(req) } });
      return criado;
    });
    return NextResponse.json({ success: true, data: t }, { status: 201 });
  } catch (erro) {
    const regra = violouRegraTrust(erro);
    if (regra) return NextResponse.json({ success: false, message: regra }, { status: 409 });
    return erroInterno("POST /api/trust-center/termos", erro, "Erro ao publicar o termo.");
  }
}
