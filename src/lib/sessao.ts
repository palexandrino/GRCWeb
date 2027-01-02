// src/lib/sessao.ts
//
// Controle de acesso das rotas de API.
// Toda rota protegida chama exigirSessao(); o middleware é só uma segunda barreira.
// O papel e a existência do usuário são relidos do banco a cada requisição, então
// remover um usuário, rebaixar o papel ou trocar a senha vale na hora, sem esperar o JWT expirar.

import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { prisma } from "./prisma";
import { segredoNextAuth } from "./env";

// AUDITOR_EXTERNO (v0.14.0) fica fora de LEITURA de propósito: toda rota existente o nega por padrão.
// Ele só entra nas rotas /api/auditor/* (exigirAuditorExterno) e na ativação de MFA e troca de senha.
export type Papel = "ADMIN" | "AUDITOR" | "USER" | "AUDITOR_EXTERNO";

export const LEITURA: Papel[] = ["ADMIN", "AUDITOR", "USER"];
export const CONTA_PROPRIA: Papel[] = ["ADMIN", "AUDITOR", "USER", "AUDITOR_EXTERNO"];
export const GESTAO: Papel[] = ["ADMIN", "AUDITOR"];
export const ADMIN: Papel[] = ["ADMIN"];

export type UsuarioSessao = { id: string; nome: string; email: string; role: Papel };

type Resultado = { ok: true; usuario: UsuarioSessao } | { ok: false; resposta: NextResponse };

// O MFA é obrigatório para todos os perfis. Só as rotas de ativação do MFA e de troca de senha
// aceitam uma sessão de quem ainda não ativou o segundo fator.
export type OpcoesSessao = { permitirSemMfa?: boolean };
export const CODIGO_MFA_OBRIGATORIO = "MFA_OBRIGATORIO";

export async function exigirSessao(req: NextRequest, papeis: Papel[] = LEITURA, opcoes: OpcoesSessao = {}): Promise<Resultado> {
  const token = await getToken({ req, secret: segredoNextAuth() });
  const id = (token?.id ?? token?.sub) as string | undefined;

  if (!token || !id) {
    return { ok: false, resposta: NextResponse.json({ success: false, message: "Não autenticado." }, { status: 401 }) };
  }

  const usuario = await prisma.usuario.findUnique({
    where: { id },
    select: { id: true, nome: true, email: true, role: true, credenciaisAlteradasEm: true, mfaAtivo: true },
  });

  // Sessão emitida antes da última troca de senha, reset de MFA ou mudança de papel deixa de valer
  const emitidoEm = typeof token.iat === "number" ? token.iat * 1000 : 0;
  const revogada = usuario?.credenciaisAlteradasEm && usuario.credenciaisAlteradasEm.getTime() > emitidoEm;

  if (!usuario || revogada) {
    return { ok: false, resposta: NextResponse.json({ success: false, message: "Sessão expirada. Entre novamente." }, { status: 401 }) };
  }

  // Login SSO com MFA do provedor (Entra) cumpre o requisito; o token é assinado pelo servidor
  const mfaDoProvedor = token.mfaIdp === true;
  if (!usuario.mfaAtivo && !mfaDoProvedor && !opcoes.permitirSemMfa) {
    return {
      ok: false,
      resposta: NextResponse.json(
        { success: false, codigo: CODIGO_MFA_OBRIGATORIO, message: "Ative o MFA em Configurações > Segurança para continuar." },
        { status: 403 }
      ),
    };
  }

  const role = usuario.role as Papel;
  if (!papeis.includes(role)) {
    return { ok: false, resposta: NextResponse.json({ success: false, message: "Acesso negado para o seu perfil." }, { status: 403 }) };
  }

  return { ok: true, usuario: { id: usuario.id, nome: usuario.nome, email: usuario.email, role } };
}

// Resposta padrão para erros inesperados: detalhe só no log do servidor, nunca para o cliente.
export function erroInterno(contexto: string, erro: unknown, mensagem = "Erro interno ao processar a solicitação.") {
  console.error(`[${contexto}]`, erro instanceof Error ? erro.message : erro);
  return NextResponse.json({ success: false, message: mensagem }, { status: 500 });
}

export function erroValidacao(mensagem = "Dados inválidos.", detalhes?: unknown) {
  return NextResponse.json({ success: false, message: mensagem, ...(detalhes ? { errors: detalhes } : {}) }, { status: 400 });
}

// Lê JSON com limite de tamanho, devolvendo null se o corpo for inválido.
export async function lerJson<T = unknown>(req: NextRequest, maxBytes = 1_000_000): Promise<T | null> {
  const tamanho = Number(req.headers.get("content-length") ?? 0);
  if (tamanho > maxBytes) return null;
  try {
    const texto = await req.text();
    if (texto.length > maxBytes) return null;
    return JSON.parse(texto) as T;
  } catch {
    return null;
  }
}
