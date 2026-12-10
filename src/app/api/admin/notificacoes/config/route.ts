// src/app/api/admin/notificacoes/config/route.ts
//
// A senha do SMTP é gravada cifrada e nunca volta para o navegador.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { primeiraMensagem } from "@/lib/validacao";
import { cifrar } from "@/lib/cripto";
import { obterIp } from "@/lib/ip";

const configSchema = z.object({
  smtpServidor: z.string().trim().min(1).max(253).regex(/^[A-Za-z0-9.-]+$/, "Servidor SMTP inválido."),
  smtpPorta: z.coerce.number().int().min(1).max(65535),
  smtpUsuario: z.string().trim().min(1).max(254),
  smtpSenha: z.string().max(512).optional(), // vazio = manter a senha atual
  frequencia: z.enum(["DIARIO", "SEMANAL", "MENSAL"]).default("DIARIO"),
  horarioEnquadrado: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Horário inválido.").default("08:00"),
  notificacaoAtiva: z.boolean().default(true),
});

export async function GET(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  try {
    const config = await prisma.configNotificacao.findUnique({ where: { id: "global_notification" } });
    if (!config) return NextResponse.json({ success: true, data: null });
    const { smtpSenha, ...semSenha } = config;
    return NextResponse.json({ success: true, data: { ...semSenha, smtpSenha: "", senhaDefinida: Boolean(smtpSenha) } });
  } catch (erro) {
    return erroInterno("GET /api/admin/notificacoes/config", erro);
  }
}

export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const validacao = configSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));
  const { smtpSenha, ...dados } = validacao.data;

  try {
    const atual = await prisma.configNotificacao.findUnique({ where: { id: "global_notification" }, select: { smtpSenha: true } });
    const senhaNova = smtpSenha && smtpSenha.length > 0 ? cifrar(smtpSenha) : undefined;
    if (!atual && !senhaNova) return erroValidacao("Informe a senha do SMTP na primeira configuração.");

    await prisma.configNotificacao.upsert({
      where: { id: "global_notification" },
      update: { ...dados, ...(senhaNova && { smtpSenha: senhaNova }) },
      create: { id: "global_notification", ...dados, smtpSenha: senhaNova! },
    });

    await prisma.logAtividade.create({
      data: {
        usuarioId: sessao.usuario.id,
        acao: "UPDATE_SMTP",
        detalhes: `Atualizou a configuração de notificações (servidor ${dados.smtpServidor}:${dados.smtpPorta}${senhaNova ? ", senha alterada" : ""}).`,
        ip: obterIp(req),
      },
    });

    return NextResponse.json({ success: true, message: "Configuração salva." });
  } catch (erro) {
    return erroInterno("POST /api/admin/notificacoes/config", erro);
  }
}
