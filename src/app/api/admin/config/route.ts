// src/app/api/admin/config/route.ts
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { primeiraMensagem } from "@/lib/validacao";
import { obterIp } from "@/lib/ip";

// Sempre lido do banco: sem isso o Next pré-renderiza esta rota no build e congela o nome da empresa
export const dynamic = "force-dynamic";

const NOME_PADRAO = "Governança · Risco · Compliance";

// GET público: a tela de login usa o nome da empresa. Devolve só esse campo.
export async function GET() {
  try {
    const config = await prisma.configuracaoSistema.findUnique({ where: { id: "global_config" }, select: { nomeEmpresa: true } });
    return NextResponse.json({ success: true, data: { nomeEmpresa: config?.nomeEmpresa ?? NOME_PADRAO } });
  } catch (erro) {
    console.error("[GET /api/admin/config]", erro instanceof Error ? erro.message : erro);
    return NextResponse.json({ success: true, data: { nomeEmpresa: NOME_PADRAO } });
  }
}

const brandingSchema = z.object({ nomeEmpresa: z.string().trim().min(1, "Informe o nome da empresa.").max(100) });

export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const validacao = brandingSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));
  const { nomeEmpresa } = validacao.data;

  try {
    const config = await prisma.$transaction(async (tx) => {
      const cfg = await tx.configuracaoSistema.upsert({
        where: { id: "global_config" },
        update: { nomeEmpresa },
        create: { id: "global_config", nomeEmpresa },
      });
      await tx.logAtividade.create({
        data: { usuarioId: sessao.usuario.id, acao: "UPDATE_BRANDING", detalhes: `Alterou o nome corporativo para "${nomeEmpresa}".`, ip: obterIp(req) },
      });
      return cfg;
    });
    return NextResponse.json({ success: true, data: config });
  } catch (erro) {
    return erroInterno("POST /api/admin/config", erro);
  }
}
