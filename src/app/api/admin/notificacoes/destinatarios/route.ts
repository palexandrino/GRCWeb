// src/app/api/admin/notificacoes/destinatarios/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { emailSchema, idSchema, primeiraMensagem } from "@/lib/validacao";
import { obterIp } from "@/lib/ip";

export async function GET(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  try {
    const controles = await prisma.controle.findMany({ select: { responsavelEmail: true } });
    const responsaveis = [...new Set(controles.map((c) => c.responsavelEmail?.trim().toLowerCase()).filter(Boolean))] as string[];
    const adicionais = await prisma.destinatarioAdicional.findMany({ orderBy: { criadoEm: "desc" } });

    const lista: { id?: string; email: string; tipo: "RESPONSAVEL" | "ADICIONAL" }[] = responsaveis.map((email) => ({ email, tipo: "RESPONSAVEL" }));
    for (const a of adicionais) {
      if (!lista.some((item) => item.email === a.email.toLowerCase())) lista.push({ id: a.id, email: a.email, tipo: "ADICIONAL" });
    }
    return NextResponse.json({ success: true, data: lista });
  } catch (erro) {
    return erroInterno("GET /api/admin/notificacoes/destinatarios", erro);
  }
}

export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const validacao = emailSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));

  try {
    const novo = await prisma.destinatarioAdicional.create({ data: { email: validacao.data.email } });
    await prisma.logAtividade.create({
      data: { usuarioId: sessao.usuario.id, acao: "ADD_DESTINATARIO", detalhes: `Incluiu ${novo.email} nos destinatários de alertas.`, ip: obterIp(req) },
    });
    return NextResponse.json({ success: true, data: novo });
  } catch (erro: unknown) {
    if ((erro as { code?: string })?.code === "P2002") return erroValidacao("Este e-mail já está cadastrado na lista.");
    return erroInterno("POST /api/admin/notificacoes/destinatarios", erro);
  }
}

export async function DELETE(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse(req.nextUrl.searchParams.get("id"));
  if (!id.success) return erroValidacao("ID ausente ou inválido.");

  try {
    const removido = await prisma.destinatarioAdicional.delete({ where: { id: id.data } });
    await prisma.logAtividade.create({
      data: { usuarioId: sessao.usuario.id, acao: "DEL_DESTINATARIO", detalhes: `Removeu ${removido.email} dos destinatários de alertas.`, ip: obterIp(req) },
    });
    return NextResponse.json({ success: true, message: "Destinatário removido." });
  } catch (erro: unknown) {
    if ((erro as { code?: string })?.code === "P2025") return NextResponse.json({ success: false, message: "Não encontrado." }, { status: 404 });
    return erroInterno("DELETE /api/admin/notificacoes/destinatarios", erro);
  }
}
