// src/app/api/auditorias/route.ts
//
// Auditorias externas (v0.14.0), lado da equipe interna (ADMIN e AUDITOR).
// GET: lista com pedidos em aberto, atrasados e auditores ativos. POST: cria a auditoria com escopo
// (normas), período auditado e janela de acesso; o código AUD-AAAA-NNN é gerado aqui.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { primeiraMensagem } from "@/lib/validacao";
import { auditoriaCriarSchema, pedidoAtrasado, pedidoEmAberto } from "@/lib/auditoria-externa";
import { agoraDoBanco, proximoCodigoAuditoria, violouRegraAuditoria } from "@/lib/auditoria-externa-servidor";
import { obterIp } from "@/lib/ip";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  try {
    const [auditorias, agora] = await Promise.all([
      prisma.auditoriaExterna.findMany({
        orderBy: { criadoEm: "desc" },
        select: {
          id: true, codigo: true, titulo: true, empresaAuditora: true, tipo: true, status: true,
          periodoInicio: true, periodoFim: true, acessoInicio: true, acessoFim: true, encerradaEm: true,
          normas: { select: { norma: { select: { nome: true } } } },
          acessos: { where: { revogadoEm: null }, select: { id: true } },
          pedidos: { select: { status: true, prazo: true } },
          _count: { select: { amostras: true } },
        },
      }),
      agoraDoBanco(prisma),
    ]);
    const data = auditorias.map(({ normas, acessos, pedidos, _count, ...a }) => ({
      ...a,
      normas: normas.map((n) => n.norma.nome),
      auditoresAtivos: acessos.length,
      pedidos: pedidos.length,
      pedidosEmAberto: pedidos.filter((p) => pedidoEmAberto(p.status)).length,
      pedidosAtrasados: pedidos.filter((p) => pedidoAtrasado(p, agora)).length,
      amostras: _count.amostras,
    }));
    return NextResponse.json({ success: true, data, agora });
  } catch (erro) {
    return erroInterno("GET /api/auditorias", erro, "Erro ao listar as auditorias.");
  }
}

export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const v = auditoriaCriarSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  const { normaIds, ...dados } = v.data;
  try {
    const normas = await prisma.norma.count({ where: { id: { in: normaIds } } });
    if (normas !== new Set(normaIds).size) return erroValidacao("Norma do escopo não encontrada.");
    const criada = await prisma.$transaction(async (tx) => {
      const codigo = await proximoCodigoAuditoria(tx, await agoraDoBanco(tx));
      const a = await tx.auditoriaExterna.create({
        data: { ...dados, codigo, criadoPorId: sessao.usuario.id, normas: { create: [...new Set(normaIds)].map((normaId) => ({ normaId })) } },
        select: { id: true, codigo: true, titulo: true },
      });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "AUDITORIA_EXTERNA_CRIADA", detalhes: `Criou a auditoria externa ${a.codigo} (${dados.empresaAuditora}).`, ip: obterIp(req) } });
      return a;
    });
    return NextResponse.json({ success: true, data: criada }, { status: 201 });
  } catch (erro) {
    const regra = violouRegraAuditoria(erro);
    if (regra) return NextResponse.json({ success: false, message: regra }, { status: 409 });
    return erroInterno("POST /api/auditorias", erro, "Erro ao criar a auditoria.");
  }
}
