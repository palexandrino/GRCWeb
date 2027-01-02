// src/app/api/admin/usuarios/route.ts
import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcrypt";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, usuarioAtualizarSchema, usuarioCriarSchema, primeiraMensagem } from "@/lib/validacao";
import { obterIp } from "@/lib/ip";

const CUSTO_BCRYPT = 12;

export async function GET(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  try {
    const usuarios = await prisma.usuario.findMany({
      select: { id: true, nome: true, email: true, role: true, mfaAtivo: true, origem: true, criadoEm: true },
      orderBy: { nome: "asc" },
    });
    return NextResponse.json({ success: true, data: usuarios });
  } catch (erro) {
    return erroInterno("GET /api/admin/usuarios", erro, "Erro ao listar usuários.");
  }
}

export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const validacao = usuarioCriarSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));
  const { nome, email, senha, role } = validacao.data;

  try {
    const novo = await prisma.usuario.create({
      data: { nome, email, senha: await bcrypt.hash(senha, CUSTO_BCRYPT), role },
    });
    await prisma.logAtividade.create({
      data: { usuarioId: sessao.usuario.id, acao: "CREATE_USER", detalhes: `Criou o acesso de ${novo.email} como ${novo.role}.`, ip: obterIp(req) },
    });
    return NextResponse.json({ success: true, message: "Usuário cadastrado com sucesso!" });
  } catch (erro: unknown) {
    if ((erro as { code?: string })?.code === "P2002") return erroValidacao("Este e-mail já está cadastrado.");
    return erroInterno("POST /api/admin/usuarios", erro, "Erro ao cadastrar usuário.");
  }
}

export async function PUT(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const validacao = usuarioAtualizarSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));
  const { id, role, senha, resetarMFA } = validacao.data;

  if (id === sessao.usuario.id && role && role !== "ADMIN") {
    return erroValidacao("Você não pode remover o seu próprio perfil de administrador.");
  }

  try {
    const alvo = await prisma.usuario.findUnique({ where: { id }, select: { role: true } });
    if (!alvo) return NextResponse.json({ success: false, message: "Usuário não encontrado." }, { status: 404 });

    // Conta de auditor externo (v0.14.0) não troca de papel: é criada e encerrada pela auditoria.
    if (alvo.role === "AUDITOR_EXTERNO" && role) {
      return erroValidacao("Conta de auditor externo não muda de papel. Revogue o acesso na auditoria e crie uma conta interna, se for o caso.");
    }

    if (alvo.role === "ADMIN" && role && role !== "ADMIN") {
      const admins = await prisma.usuario.count({ where: { role: "ADMIN" } });
      if (admins <= 1) return erroValidacao("O sistema precisa manter pelo menos um administrador.");
    }

    const alteraCredenciais = Boolean(senha) || resetarMFA === true || (role !== undefined && role !== alvo.role);

    const atualizado = await prisma.$transaction(async (tx) => {
      const usuario = await tx.usuario.update({
        where: { id },
        data: {
          ...(role && { role }),
          ...(senha && { senha: await bcrypt.hash(senha, CUSTO_BCRYPT) }),
          ...(resetarMFA === true && { mfaAtivo: false, mfaSecret: null, mfaUltimoPasso: null }),
          // Encerra as sessões abertas do usuário quando senha, MFA ou papel mudam
          ...(alteraCredenciais && { credenciaisAlteradasEm: new Date() }),
        },
      });
      if (resetarMFA === true) await tx.codigoRecuperacao.deleteMany({ where: { usuarioId: id } });
      return usuario;
    });

    const mudancas = [role && `papel ${role}`, senha && "senha redefinida", resetarMFA && "MFA removido"].filter(Boolean).join(", ");
    await prisma.logAtividade.create({
      data: { usuarioId: sessao.usuario.id, acao: "ADMIN_EDIT_USER", detalhes: `Alterou a conta de ${atualizado.email}: ${mudancas || "sem mudanças"}.`, ip: obterIp(req) },
    });

    return NextResponse.json({ success: true, message: "Credenciais salvas com sucesso!" });
  } catch (erro) {
    return erroInterno("PUT /api/admin/usuarios", erro, "Erro ao atualizar usuário.");
  }
}

export async function DELETE(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse(req.nextUrl.searchParams.get("id"));
  if (!id.success) return erroValidacao("ID ausente ou inválido.");
  if (id.data === sessao.usuario.id) return erroValidacao("Você não pode excluir a sua própria conta.");

  try {
    const alvo = await prisma.usuario.findUnique({ where: { id: id.data }, select: { role: true } });
    if (!alvo) return NextResponse.json({ success: false, message: "Usuário não encontrado." }, { status: 404 });
    if (alvo.role === "ADMIN" && (await prisma.usuario.count({ where: { role: "ADMIN" } })) <= 1) {
      return erroValidacao("O sistema precisa manter pelo menos um administrador.");
    }

    const removido = await prisma.usuario.delete({ where: { id: id.data } });
    await prisma.logAtividade.create({
      data: { usuarioId: sessao.usuario.id, acao: "DELETE_USER", detalhes: `Revogou o acesso de ${removido.email}.`, ip: obterIp(req) },
    });
    return NextResponse.json({ success: true, message: "Acesso revogado com sucesso." });
  } catch (erro) {
    return erroInterno("DELETE /api/admin/usuarios", erro, "Erro ao revogar acesso.");
  }
}
