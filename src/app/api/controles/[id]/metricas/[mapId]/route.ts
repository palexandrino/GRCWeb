// src/app/api/controles/[id]/metricas/[mapId]/route.ts — muda o limiar ou desativa o mapeamento (AUDITOR e ADMIN).
// As leituras antigas guardam o limiar da época e nunca são apagadas por aqui; o achado aberto continua aberto até ser encerrado.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { SEVERIDADES } from "@/lib/achados";
import { OPERADORES_LIMIAR } from "@/lib/governorweb";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string; mapId: string }> };

const naoEncontrado = () => NextResponse.json({ success: false, message: "Mapeamento não encontrado." }, { status: 404 });

const atualizarSchema = z.strictObject({
  operador: z.enum(OPERADORES_LIMIAR),
  limiar: z.number().finite().min(-1e12).max(1e12),
  severidadeDesvio: z.enum(SEVERIDADES),
});

async function localizar(params: Contexto["params"]) {
  const p = await params;
  const id = idSchema.safeParse(p.id);
  const mapId = idSchema.safeParse(p.mapId);
  if (!id.success || !mapId.success) return null;
  return prisma.metricaControle.findFirst({ where: { id: mapId.data, controleId: id.data, ativo: true }, include: { controle: { select: { nome: true } } } });
}

export async function PATCH(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const v = atualizarSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  try {
    const m = await localizar(params);
    if (!m) return naoEncontrado();
    const atualizado = await prisma.$transaction(async (tx) => {
      const r = await tx.metricaControle.update({ where: { id: m.id }, data: v.data });
      await tx.logAtividade.create({
        data: { usuarioId: sessao.usuario.id, acao: "METRICA_ALTERADA", detalhes: `Limiar de ${m.codigo} no controle "${m.controle.nome}": ${m.operador} ${m.limiar} → ${v.data.operador} ${v.data.limiar}.`, ip: obterIp(req) },
      });
      return r;
    });
    return NextResponse.json({ success: true, data: atualizado });
  } catch (erro) {
    return erroInterno("PATCH /api/controles/:id/metricas/:mapId", erro);
  }
}

export async function DELETE(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  try {
    const m = await localizar(params);
    if (!m) return naoEncontrado();
    // Só desativa: o histórico de leituras é evidência e fica (sai apenas com a exclusão do controle).
    await prisma.$transaction(async (tx) => {
      await tx.metricaControle.update({ where: { id: m.id }, data: { ativo: false, desativadoEm: new Date() } });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "METRICA_REMOVIDA", detalhes: `Desativou ${m.codigo} no controle "${m.controle.nome}" (as leituras anteriores continuam guardadas).`, ip: obterIp(req) } });
    });
    return NextResponse.json({ success: true });
  } catch (erro) {
    return erroInterno("DELETE /api/controles/:id/metricas/:mapId", erro);
  }
}
