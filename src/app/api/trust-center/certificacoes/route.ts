// src/app/api/trust-center/certificacoes/route.ts
//
// POST: cadastra certificação (nome, emissor, escopo, emissão, validade e, se quiser, o certificado entre
// os documentos). A página pública mostra só as válidas.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { primeiraMensagem } from "@/lib/validacao";
import { certificacaoSchema } from "@/lib/trust";
import { obterIp } from "@/lib/ip";

export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const v = certificacaoSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  try {
    const c = await prisma.$transaction(async (tx) => {
      const criada = await tx.certificacaoTrust.create({ data: { ...v.data, documentoId: v.data.documentoId ?? null }, select: { id: true, nome: true } });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "TRUST_CERTIFICACAO_CADASTRADA", detalhes: `Cadastrou a certificação "${criada.nome}" no Trust Center.`, ip: obterIp(req) } });
      return criada;
    });
    return NextResponse.json({ success: true, data: c }, { status: 201 });
  } catch (erro) {
    if ((erro as { code?: string })?.code === "P2003") return erroValidacao("Documento do certificado não encontrado.");
    return erroInterno("POST /api/trust-center/certificacoes", erro, "Erro ao cadastrar a certificação.");
  }
}
