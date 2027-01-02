// src/app/api/auditorias/[id]/auditores/route.ts
//
// POST { nome, email, senha } (só ADMIN): dá acesso de auditor externo à auditoria. Cria a conta
// AUDITOR_EXTERNO (local, MFA obrigatório no primeiro acesso) ou reaproveita a de um auditor externo
// sem acesso ativo (a senha informada substitui a anterior). E-mail de conta interna é recusado.
import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcrypt";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { auditorCriarSchema } from "@/lib/auditoria-externa";
import { travarAuditoria, violouRegraAuditoria } from "@/lib/auditoria-externa-servidor";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };
const CUSTO_BCRYPT = 12;

class Recusa extends Error {
  constructor(readonly status: number, mensagem: string) {
    super(mensagem);
  }
}

export async function POST(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ success: false, message: "Auditoria não encontrada." }, { status: 404 });
  const v = auditorCriarSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  const { nome, email, senha } = v.data;
  try {
    const hash = await bcrypt.hash(senha, CUSTO_BCRYPT);
    const r = await prisma.$transaction(async (tx) => {
      const a = await travarAuditoria(tx, id.data);
      if (!a) throw new Recusa(404, "Auditoria não encontrada.");
      if (a.status !== "ABERTA") throw new Recusa(409, "Auditoria encerrada não recebe auditores.");
      const auditoria = await tx.auditoriaExterna.findUnique({ where: { id: id.data }, select: { codigo: true } });
      let usuario = await tx.usuario.findUnique({ where: { email }, select: { id: true, role: true, acessosAuditor: { where: { revogadoEm: null }, select: { id: true } } } });
      let reaproveitada = false;
      if (usuario) {
        if (usuario.role !== "AUDITOR_EXTERNO") throw new Recusa(409, "Este e-mail é de uma conta interna. Use outro e-mail para o auditor externo.");
        if (usuario.acessosAuditor.length) throw new Recusa(409, "Este auditor já tem acesso ativo a uma auditoria. Revogue lá antes.");
        await tx.usuario.update({ where: { id: usuario.id }, data: { nome, senha: hash, credenciaisAlteradasEm: new Date() } });
        reaproveitada = true;
      } else {
        usuario = await tx.usuario.create({ data: { nome, email, senha: hash, role: "AUDITOR_EXTERNO" }, select: { id: true, role: true, acessosAuditor: { select: { id: true } } } });
      }
      const acesso = await tx.acessoAuditor.create({ data: { auditoriaId: id.data, usuarioId: usuario.id, concedidoPorId: sessao.usuario.id }, select: { id: true } });
      await tx.logAtividade.create({
        data: { usuarioId: sessao.usuario.id, acao: "AUDITOR_EXTERNO_CONCEDIDO", detalhes: `Deu acesso de auditor externo a ${email} na auditoria ${auditoria?.codigo}${reaproveitada ? " (conta existente, senha redefinida)" : " (conta criada)"}.`, ip: obterIp(req) },
      });
      return { acessoId: acesso.id, reaproveitada };
    });
    return NextResponse.json({ success: true, data: r }, { status: 201 });
  } catch (erro) {
    if (erro instanceof Recusa) return NextResponse.json({ success: false, message: erro.message }, { status: erro.status });
    if ((erro as { code?: string })?.code === "P2002") return NextResponse.json({ success: false, message: "Este e-mail já está cadastrado." }, { status: 409 });
    const regra = violouRegraAuditoria(erro);
    if (regra) return NextResponse.json({ success: false, message: regra }, { status: 409 });
    return erroInterno("POST /api/auditorias/:id/auditores", erro, "Erro ao dar acesso ao auditor.");
  }
}
