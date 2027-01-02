// src/app/api/auditor/route.ts
//
// Portal do auditor externo (v0.14.0). GET: a auditoria dele (sem dado interno de quem criou), os
// controles do escopo com o tamanho de amostra sugerido, os pedidos e as amostras. Nada de riscos,
// incidentes, fornecedores, usuários ou logs.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { erroInterno } from "@/lib/sessao";
import { pedidoAtrasado, tamanhoSugerido } from "@/lib/auditoria-externa";
import { controleNoEscopo, exigirAuditorExterno, SELECAO_PEDIDO_LISTA } from "@/lib/auditoria-externa-servidor";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const ctx = await exigirAuditorExterno(req);
  if (!ctx.ok) return ctx.resposta;
  const { auditoria, agora, usuario } = ctx;
  const normaIds = auditoria.normas.map((n) => n.id);
  try {
    const [controles, pedidos, amostras] = await Promise.all([
      prisma.controle.findMany({
        where: controleNoEscopo(normaIds),
        orderBy: { nome: "asc" },
        select: {
          id: true, nome: true, periodicidadeDias: true,
          controlesRequisitos: { where: { requisito: { normaId: { in: normaIds } } }, select: { requisito: { select: { codigo: true, norma: { select: { nome: true } } } } } },
          _count: { select: { evidencias: { where: { status: { in: ["ATIVA", "EXPIRADA"] }, dataUpload: { gte: auditoria.periodoInicio, lte: auditoria.periodoFim } } } } },
        },
      }),
      prisma.pedidoEvidencia.findMany({ where: { auditoriaId: auditoria.id }, orderBy: { numero: "asc" }, select: SELECAO_PEDIDO_LISTA }),
      prisma.amostraAuditoria.findMany({
        where: { auditoriaId: auditoria.id },
        orderBy: { numero: "asc" },
        select: { numero: true, controleNome: true, periodoInicio: true, periodoFim: true, tamanhoPopulacao: true, tamanhoAmostra: true, criadoPorNome: true, criadoEm: true },
      }),
    ]);
    return NextResponse.json({
      success: true,
      agora,
      data: {
        usuario: { nome: usuario.nome, email: usuario.email },
        auditoria,
        controles: controles.map((c) => ({
          id: c.id,
          nome: c.nome,
          periodicidadeDias: c.periodicidadeDias,
          requisitos: c.controlesRequisitos.map((r) => `${r.requisito.norma.nome} ${r.requisito.codigo}`),
          evidenciasNoPeriodo: c._count.evidencias,
          tamanhoSugerido: tamanhoSugerido(c.periodicidadeDias, c._count.evidencias),
        })),
        pedidos: pedidos.map((p) => ({ ...p, atrasado: pedidoAtrasado(p, agora) })),
        amostras,
      },
    });
  } catch (erro) {
    return erroInterno("GET /api/auditor", erro, "Erro ao carregar a auditoria.");
  }
}
