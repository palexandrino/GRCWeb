// src/app/api/riscos/[id]/aceite/route.ts
//
// Aceite formal de risco: só ADMIN aprova, com justificativa e validade de até 12 meses.
// Segregação de funções: quem registrou o risco não aprova o aceite dele (salvo EVIDENCIA_AUTOAPROVACAO).
// Revogar não apaga: grava data, autor e motivo.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { aceiteRiscoSchema, aceiteVigente, incluirRisco, revogarAceiteSchema, validarValidadeAceite } from "@/lib/riscos";
import { permitirAutoaprovacao } from "@/lib/env";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };

const naoEncontrado = () => NextResponse.json({ success: false, message: "Risco não encontrado." }, { status: 404 });

export async function POST(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();

  const validacao = aceiteRiscoSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));
  const erroValidade = validarValidadeAceite(validacao.data.validoAte);
  if (erroValidade) return erroValidacao(erroValidade);

  try {
    const risco = await prisma.risco.findUnique({ where: { id: id.data }, include: { aceites: true } });
    if (!risco) return naoEncontrado();

    const proprio = risco.criadoPorId === sessao.usuario.id;
    if (proprio && !permitirAutoaprovacao()) {
      return NextResponse.json(
        { success: false, message: "Segregação de funções: quem registrou o risco não aprova o aceite dele." },
        { status: 403 }
      );
    }
    if (aceiteVigente(risco.aceites)) {
      return NextResponse.json({ success: false, message: "Já existe um aceite vigente. Revogue-o antes de registrar outro." }, { status: 409 });
    }

    const atualizado = await prisma.$transaction(async (tx) => {
      await tx.aceiteRisco.create({
        data: { riscoId: risco.id, justificativa: validacao.data.justificativa, validoAte: validacao.data.validoAte, aprovadoPorId: sessao.usuario.id },
      });
      await tx.risco.update({ where: { id: risco.id }, data: { tratamento: "ACEITAR" } });
      await tx.logAtividade.create({
        data: {
          usuarioId: sessao.usuario.id,
          acao: proprio ? "AUTOAPROVACAO_ACEITE_RISCO" : "ACEITE_RISCO",
          detalhes: `Aprovou o aceite do risco "${risco.titulo}" até ${validacao.data.validoAte.toISOString().slice(0, 10)}.`,
          ip: obterIp(req),
        },
      });
      return tx.risco.findUnique({ where: { id: risco.id }, include: incluirRisco });
    });

    return NextResponse.json({ success: true, data: atualizado }, { status: 201 });
  } catch (erro) {
    return erroInterno("POST /api/riscos/:id/aceite", erro, "Erro ao registrar o aceite.");
  }
}

// Revoga o aceite vigente
export async function PATCH(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();

  const validacao = revogarAceiteSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));

  try {
    const risco = await prisma.risco.findUnique({ where: { id: id.data }, include: { aceites: true } });
    if (!risco) return naoEncontrado();
    const vigente = aceiteVigente(risco.aceites);
    if (!vigente) return NextResponse.json({ success: false, message: "Não há aceite vigente para revogar." }, { status: 409 });

    const atualizado = await prisma.$transaction(async (tx) => {
      // Condicional: duas revogações simultâneas não passam juntas
      const r = await tx.aceiteRisco.updateMany({
        where: { id: vigente.id, revogadoEm: null },
        data: { revogadoEm: new Date(), revogadoPorId: sessao.usuario.id, motivoRevogacao: validacao.data.motivo },
      });
      if (r.count === 0) throw Object.assign(new Error("já revogado"), { code: "REVOGADO" });
      await tx.risco.update({ where: { id: risco.id }, data: { tratamento: "MITIGAR" } });
      await tx.logAtividade.create({
        data: { usuarioId: sessao.usuario.id, acao: "REVOGACAO_ACEITE_RISCO", detalhes: `Revogou o aceite do risco "${risco.titulo}".`, ip: obterIp(req) },
      });
      return tx.risco.findUnique({ where: { id: risco.id }, include: incluirRisco });
    });

    return NextResponse.json({ success: true, data: atualizado });
  } catch (erro: unknown) {
    if ((erro as { code?: string })?.code === "REVOGADO") {
      return NextResponse.json({ success: false, message: "O aceite já foi revogado." }, { status: 409 });
    }
    return erroInterno("PATCH /api/riscos/:id/aceite", erro, "Erro ao revogar o aceite.");
  }
}
