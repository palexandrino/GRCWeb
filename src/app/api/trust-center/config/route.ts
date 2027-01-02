// src/app/api/trust-center/config/route.ts
//
// PUT (só ADMIN): publica ou retira a página, textos, contato, subprocessadores, validade e limite dos
// links, e as normas do resumo público de conformidade.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { primeiraMensagem } from "@/lib/validacao";
import { configTrustSchema } from "@/lib/trust";
import { obterIp } from "@/lib/ip";

export async function PUT(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;
  const v = configTrustSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  const { normaIds, ...dados } = v.data;
  const normas = [...new Set(normaIds)];
  try {
    if ((await prisma.norma.count({ where: { id: { in: normas } } })) !== normas.length) return erroValidacao("Norma não encontrada.");
    const antes = await prisma.configTrustCenter.findUnique({ where: { id: "trust" }, select: { publicado: true } });
    await prisma.$transaction(async (tx) => {
      await tx.configTrustCenter.upsert({ where: { id: "trust" }, create: { id: "trust", ...dados, atualizadoPorId: sessao.usuario.id }, update: { ...dados, atualizadoPorId: sessao.usuario.id, atualizadoEm: new Date() } });
      await tx.normaTrust.deleteMany({ where: { normaId: { notIn: normas } } });
      if (normas.length) await tx.normaTrust.createMany({ data: normas.map((normaId) => ({ normaId })), skipDuplicates: true });
      const mudou = antes?.publicado !== dados.publicado ? (dados.publicado ? " e publicou a página" : " e retirou a página do ar") : "";
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "TRUST_CONFIG_ATUALIZADA", detalhes: `Atualizou o Trust Center${mudou} (${normas.length} norma(s) no resumo).`, ip: obterIp(req) } });
    });
    return NextResponse.json({ success: true });
  } catch (erro) {
    return erroInterno("PUT /api/trust-center/config", erro, "Erro ao salvar a configuração.");
  }
}
