// src/app/api/normas/[id]/soa/[requisitoId]/route.ts
//
// PUT: decide se o requisito é aplicável, sempre com justificativa (ISO 27001:2022 6.1.3 d).
// ADMIN e AUDITOR decidem; a aprovação da versão fica com outro ADMIN (segregação de funções).
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { decisaoSoaSchema } from "@/lib/soa";
import { agoraDoBanco, travarNorma } from "@/lib/soa-consulta";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string; requisitoId: string }> };

const naoEncontrado = () => NextResponse.json({ success: false, message: "Requisito não encontrado nesta norma." }, { status: 404 });

export async function PUT(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;

  const p = await params;
  const normaId = idSchema.safeParse(p.id);
  const requisitoId = idSchema.safeParse(p.requisitoId);
  if (!normaId.success || !requisitoId.success) return naoEncontrado();

  const validacao = decisaoSoaSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));
  const { aplicavel, justificativa } = validacao.data;

  try {
    const decisao = await prisma.$transaction(async (tx) => {
      // Trava a norma: a decisão e uma aprovação simultânea não se cruzam.
      if (!(await travarNorma(tx, normaId.data))) return null;
      const requisito = await tx.requisito.findFirst({ where: { id: requisitoId.data, normaId: normaId.data, revogadoEm: null }, select: { id: true, codigo: true, norma: { select: { nome: true } } } });
      if (!requisito) return null;
      const agora = await agoraDoBanco(tx);
      const d = await tx.aplicabilidadeRequisito.upsert({
        where: { requisitoId: requisito.id },
        create: { requisitoId: requisito.id, aplicavel, justificativa, atualizadoPorId: sessao.usuario.id, atualizadoEm: agora },
        update: { aplicavel, justificativa, atualizadoPorId: sessao.usuario.id, atualizadoEm: agora },
        select: { aplicavel: true, justificativa: true, atualizadoEm: true },
      });
      // Histórico só de acréscimo: base da segregação de funções na aprovação.
      await tx.historicoSoa.create({ data: { normaId: normaId.data, requisitoId: requisito.id, codigo: requisito.codigo, tipo: "DECISAO", aplicavel, usuarioId: sessao.usuario.id } });
      await tx.logAtividade.create({
        data: {
          usuarioId: sessao.usuario.id,
          acao: "SOA_DECISAO",
          // A justificativa fica na decisão, não no log.
          detalhes: `Marcou o requisito ${requisito.codigo} de "${requisito.norma.nome}" como ${aplicavel ? "aplicável" : "excluído"} na Declaração de Aplicabilidade.`,
          ip: obterIp(req),
        },
      });
      return d;
    });
    if (!decisao) return naoEncontrado();
    return NextResponse.json({ success: true, data: { ...decisao, atualizadoPor: sessao.usuario.nome } });
  } catch (erro) {
    return erroInterno("PUT /api/normas/:id/soa/:requisitoId", erro, "Erro ao salvar a decisão.");
  }
}
