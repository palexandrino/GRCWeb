// src/app/api/incidentes/[id]/notas/route.ts
//
// POST: nota na linha do tempo do incidente (ADMIN e AUDITOR): o que foi feito, quem foi acionado.
// Só acréscimo: a nota não se altera nem se apaga.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { notaSchema } from "@/lib/incidentes";
import { codigoRegraGrc } from "@/lib/fornecedores-servidor";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ success: false, message: "Incidente não encontrado." }, { status: 404 });
  const v = notaSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  try {
    const i = await prisma.incidente.findUnique({ where: { id: id.data }, select: { codigo: true } });
    if (!i) return NextResponse.json({ success: false, message: "Incidente não encontrado." }, { status: 404 });
    const nota = await prisma.$transaction(async (tx) => {
      const n = await tx.registroIncidente.create({ data: { incidenteId: id.data, tipo: "NOTA", texto: v.data.texto, usuarioId: sessao.usuario.id, usuarioNome: sessao.usuario.nome }, select: { id: true, criadoEm: true } });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "INCIDENTE_NOTA", detalhes: `Registrou nota no incidente ${i.codigo}.`, ip: obterIp(req) } });
      return n;
    });
    return NextResponse.json({ success: true, data: nota }, { status: 201 });
  } catch (erro) {
    if (codigoRegraGrc(erro)) return NextResponse.json({ success: false, message: "Incidente encerrado não recebe notas." }, { status: 409 });
    return erroInterno("POST /api/incidentes/:id/notas", erro, "Erro ao registrar a nota.");
  }
}
