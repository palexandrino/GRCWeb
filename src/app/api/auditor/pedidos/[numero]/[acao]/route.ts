// src/app/api/auditor/pedidos/[numero]/[acao]/route.ts
//
// POST { texto }: aceitar, devolver (com motivo) ou cancelar (com motivo) um pedido. Vira um movimento
// imutável na linha do tempo; o banco confere acesso vigente, status e auditoria aberta.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { primeiraMensagem } from "@/lib/validacao";
import { ACOES_AUDITOR, movimentoAuditorSchema, TIPO_DA_ACAO, type AcaoAuditor } from "@/lib/auditoria-externa";
import { exigirAuditorExterno, violouRegraAuditoria } from "@/lib/auditoria-externa-servidor";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ numero: string; acao: string }> };

export async function POST(req: NextRequest, { params }: Contexto) {
  const ctx = await exigirAuditorExterno(req);
  if (!ctx.ok) return ctx.resposta;
  const p = await params;
  const numero = Number(p.numero);
  if (!Number.isInteger(numero) || numero < 1 || numero > 1_000_000 || !(ACOES_AUDITOR as readonly string[]).includes(p.acao)) {
    return NextResponse.json({ success: false, message: "Pedido não encontrado." }, { status: 404 });
  }
  const acao = p.acao as AcaoAuditor;
  const v = movimentoAuditorSchema.safeParse((await lerJson(req)) ?? {});
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  if (acao !== "aceitar" && v.data.texto.length < 3) return erroValidacao("Informe o motivo.");
  try {
    const pedido = await prisma.pedidoEvidencia.findUnique({ where: { auditoriaId_numero: { auditoriaId: ctx.auditoria.id, numero } }, select: { id: true } });
    if (!pedido) return NextResponse.json({ success: false, message: "Pedido não encontrado." }, { status: 404 });
    await prisma.$transaction(async (tx) => {
      await tx.movimentoPedido.create({ data: { pedidoId: pedido.id, tipo: TIPO_DA_ACAO[acao], texto: v.data.texto, autorId: ctx.usuario.id } });
      await tx.logAtividade.create({ data: { usuarioId: ctx.usuario.id, acao: `AUDITOR_PEDIDO_${TIPO_DA_ACAO[acao]}`, detalhes: `Auditor externo registrou ${TIPO_DA_ACAO[acao].toLowerCase()} no pedido ${numero} da auditoria ${ctx.auditoria.codigo}.`, ip: obterIp(req) } });
    });
    return NextResponse.json({ success: true });
  } catch (erro) {
    const regra = violouRegraAuditoria(erro);
    if (regra) return NextResponse.json({ success: false, message: regra }, { status: 409 });
    return erroInterno("POST /api/auditor/pedidos/:numero/:acao", erro, "Erro ao registrar no pedido.");
  }
}
