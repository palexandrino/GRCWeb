// src/app/api/auditor/controles/[id]/route.ts
//
// GET: um controle do escopo, para o auditor externo: requisitos das normas da auditoria com a decisão
// da Declaração de Aplicabilidade, evidências aprovadas no período auditado, testes do período e as
// políticas vigentes ligadas. Controle fora do escopo responde 404 (não revela que existe).
// A visualização fica na trilha de auditoria.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { erroInterno } from "@/lib/sessao";
import { idSchema } from "@/lib/validacao";
import { tamanhoSugerido } from "@/lib/auditoria-externa";
import { controleNoEscopo, exigirAuditorExterno } from "@/lib/auditoria-externa-servidor";
import { obterIp } from "@/lib/ip";

export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };
const naoEncontrado = () => NextResponse.json({ success: false, message: "Controle não encontrado no escopo desta auditoria." }, { status: 404 });

export async function GET(req: NextRequest, { params }: Contexto) {
  const ctx = await exigirAuditorExterno(req);
  if (!ctx.ok) return ctx.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();
  const { auditoria } = ctx;
  const normaIds = auditoria.normas.map((n) => n.id);
  const noPeriodo = { gte: auditoria.periodoInicio, lte: auditoria.periodoFim };
  try {
    const c = await prisma.controle.findFirst({
      where: { id: id.data, ...controleNoEscopo(normaIds) },
      select: {
        id: true, nome: true, descricao: true, periodicidadeDias: true,
        controlesRequisitos: {
          where: { requisito: { normaId: { in: normaIds } } },
          select: { requisito: { select: { id: true, codigo: true, descricao: true, norma: { select: { nome: true } }, aplicabilidade: { select: { aplicavel: true, justificativa: true } } } } },
        },
        evidencias: {
          where: { status: { in: ["ATIVA", "EXPIRADA"] }, dataUpload: noPeriodo },
          orderBy: { dataUpload: "desc" },
          select: { id: true, nomeArquivo: true, descricao: true, periodoReferencia: true, dataUpload: true, revisadoEm: true, parecer: true, revisadoPor: { select: { nome: true } } },
        },
        testes: {
          where: { periodoFim: { gte: auditoria.periodoInicio }, periodoInicio: { lte: auditoria.periodoFim } },
          orderBy: { periodoFim: "desc" },
          select: { id: true, resultado: true, metodo: true, periodoInicio: true, periodoFim: true, procedimento: true, amostra: true, conclusao: true, criadoEm: true, executadoPor: { select: { nome: true } } },
        },
        politicas: {
          select: { politica: { select: { codigo: true, versoes: { where: { status: "VIGENTE" }, select: { id: true, numero: true, titulo: true, hash: true, aprovadoEm: true } } } } },
        },
      },
    });
    if (!c) return naoEncontrado();
    await prisma.logAtividade.create({ data: { usuarioId: ctx.usuario.id, acao: "AUDITOR_CONTROLE_VISUALIZADO", detalhes: `Auditor externo (${auditoria.codigo}) visualizou o controle "${c.nome}".`, ip: obterIp(req) } });
    return NextResponse.json({
      success: true,
      data: {
        id: c.id,
        nome: c.nome,
        descricao: c.descricao,
        periodicidadeDias: c.periodicidadeDias,
        tamanhoSugerido: tamanhoSugerido(c.periodicidadeDias, c.evidencias.length),
        requisitos: c.controlesRequisitos.map((r) => ({ ...r.requisito, norma: r.requisito.norma.nome })),
        evidencias: c.evidencias,
        testes: c.testes,
        politicas: c.politicas.flatMap((p) => p.politica.versoes.map((v) => ({ ...v, codigo: p.politica.codigo }))),
      },
    });
  } catch (erro) {
    return erroInterno("GET /api/auditor/controles/:id", erro, "Erro ao carregar o controle.");
  }
}
