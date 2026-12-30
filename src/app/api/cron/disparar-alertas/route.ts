// src/app/api/cron/disparar-alertas/route.ts
//
// Chamado pelo agendador. Autenticação só pelo cabeçalho "Authorization: Bearer <CRON_SECRET>":
// segredo em query string vazaria em logs de proxy e no histórico do navegador.
import { NextRequest, NextResponse } from "next/server";
import { dispararAlertas } from "@/lib/alertas";
import { abrirAchadosDeVencidos } from "@/lib/achados-rotina";
import { segredoCron } from "@/lib/env";
import { iguaisTempoConstante } from "@/lib/cripto";
import { prisma } from "@/lib/prisma";
import { erroInterno } from "@/lib/sessao";

export const dynamic = "force-dynamic";

async function executar(req: NextRequest) {
  const cabecalho = req.headers.get("authorization") ?? "";
  const recebido = cabecalho.startsWith("Bearer ") ? cabecalho.slice(7) : "";

  if (!recebido || !iguaisTempoConstante(recebido, segredoCron())) {
    return NextResponse.json({ success: false, message: "Não autorizado." }, { status: 401 });
  }

  try {
    // Primeiro abre os achados de vencimento, para que o alerta já os inclua
    const achadosAbertos = await abrirAchadosDeVencidos();
    const resultado = await dispararAlertas();
    await prisma.logAtividade.create({
      data: {
        acao: "CRON_ALERTAS",
        detalhes: `${resultado.mensagem} Controles: ${resultado.controlesAvaliados}; achados abertos por vencimento: ${achadosAbertos}; e-mails: ${resultado.mensagensDespachadas}.`,
      },
    });
    return NextResponse.json({ success: true, ...resultado, achadosAbertos });
  } catch (erro) {
    return erroInterno("cron/disparar-alertas", erro, "Falha no processamento dos alertas.");
  }
}

export const GET = executar;
export const POST = executar;
