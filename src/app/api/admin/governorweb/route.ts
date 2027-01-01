// src/app/api/admin/governorweb/route.ts
//
// Integração com o GovernorWeb (ADMIN). A URL vem do ambiente; aqui só o token, que é gravado
// cifrado e nunca devolvido (só o prefixo).
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { primeiraMensagem } from "@/lib/validacao";
import { obterIp } from "@/lib/ip";
import { FORMATO_TOKEN, guardarToken, urlGovernorWeb } from "@/lib/governorweb";

export const dynamic = "force-dynamic";

function urlSegura(): { url: string | null; erroUrl: string | null } {
  try {
    return { url: urlGovernorWeb()?.toString() ?? null, erroUrl: null };
  } catch (e) {
    return { url: null, erroUrl: e instanceof Error ? e.message : "GOVERNORWEB_URL inválida." };
  }
}

export async function GET(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;
  try {
    const i = await prisma.integracaoGovernorWeb.findUnique({
      where: { id: "governorweb" },
      select: { tokenPrefixo: true, versaoCatalogo: true, catalogo: true, ultimaSincronizacaoEm: true, ultimoErro: true },
    });
    const mapeamentos = await prisma.metricaControle.count();
    return NextResponse.json({ success: true, data: { ...urlSegura(), tokenPrefixo: i?.tokenPrefixo ?? null, versaoCatalogo: i?.versaoCatalogo ?? null, metricasNoCatalogo: Array.isArray(i?.catalogo) ? i.catalogo.length : 0, ultimaSincronizacaoEm: i?.ultimaSincronizacaoEm ?? null, ultimoErro: i?.ultimoErro ?? null, mapeamentos } });
  } catch (erro) {
    return erroInterno("GET /api/admin/governorweb", erro);
  }
}

const tokenSchema = z.strictObject({ token: z.string().trim().regex(FORMATO_TOKEN, "Token em formato inválido (esperado gwm_...).") });

export async function PUT(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;
  const v = tokenSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  try {
    const prefixo = await guardarToken(v.data.token, sessao.usuario.id);
    await prisma.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "GOVERNORWEB_TOKEN", detalhes: `Cadastrou o token do GovernorWeb ${prefixo}.`, ip: obterIp(req) } });
    return NextResponse.json({ success: true, data: { tokenPrefixo: prefixo } });
  } catch (erro) {
    return erroInterno("PUT /api/admin/governorweb", erro);
  }
}

export async function DELETE(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;
  try {
    await prisma.integracaoGovernorWeb.updateMany({ where: { id: "governorweb" }, data: { tokenCifrado: null, tokenPrefixo: null } });
    await prisma.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "GOVERNORWEB_TOKEN_REMOVIDO", detalhes: "Removeu o token do GovernorWeb.", ip: obterIp(req) } });
    return NextResponse.json({ success: true });
  } catch (erro) {
    return erroInterno("DELETE /api/admin/governorweb", erro);
  }
}
