// src/app/api/admin/notificacoes/testar/route.ts
//
// Disparo manual dos alertas pelo painel admin. Substitui a chamada que o front-end fazia ao cron
// com o CRON_SECRET escrito no código do navegador.
import { NextRequest, NextResponse } from "next/server";
import { dispararAlertas } from "@/lib/alertas";
import { abrirAchadosDeVencidos } from "@/lib/achados-rotina";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, erroInterno } from "@/lib/sessao";
import { consumir } from "@/lib/rate-limit";
import { obterIp } from "@/lib/ip";

export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  if (!(await consumir(`alertas-teste:${sessao.usuario.id}`, 3, 10 * 60_000)).permitido) {
    return NextResponse.json({ success: false, message: "Aguarde alguns minutos antes de disparar de novo." }, { status: 429 });
  }

  try {
    // Mesma sequência do agendador: abre os achados de vencimento e depois envia os alertas
    const achadosAbertos = await abrirAchadosDeVencidos();
    const resultado = await dispararAlertas();
    await prisma.logAtividade.create({
      data: {
        usuarioId: sessao.usuario.id,
        acao: "TESTE_ALERTAS",
        detalhes: `Disparo manual: ${resultado.controlesAvaliados} controle(s), ${achadosAbertos} achado(s) aberto(s) por vencimento, ${resultado.mensagensDespachadas} e-mail(s).`,
        ip: obterIp(req),
      },
    });
    return NextResponse.json({ success: true, ...resultado, achadosAbertos });
  } catch (erro) {
    return erroInterno("POST /api/admin/notificacoes/testar", erro, "Falha ao disparar os alertas.");
  }
}
