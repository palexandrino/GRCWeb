// src/app/api/cron/sincronizar-governorweb/route.ts
//
// Chamado pelo agendador (uma vez por dia basta). Autenticação só por "Authorization: Bearer <CRON_SECRET>".
import { NextRequest, NextResponse } from "next/server";
import { sincronizarGovernorWeb } from "@/lib/governorweb";
import { segredoCron } from "@/lib/env";
import { iguaisTempoConstante } from "@/lib/cripto";
import { erroInterno } from "@/lib/sessao";

export const dynamic = "force-dynamic";

async function executar(req: NextRequest) {
  const cabecalho = req.headers.get("authorization") ?? "";
  const recebido = cabecalho.startsWith("Bearer ") ? cabecalho.slice(7) : "";
  if (!recebido || !iguaisTempoConstante(recebido, segredoCron())) {
    return NextResponse.json({ success: false, message: "Não autorizado." }, { status: 401 });
  }
  try {
    const r = await sincronizarGovernorWeb();
    return NextResponse.json({ success: r.status !== "erro", ...r }, { status: r.status === "erro" ? 502 : 200 });
  } catch (erro) {
    return erroInterno("cron/sincronizar-governorweb", erro, "Falha na sincronização com o GovernorWeb.");
  }
}

export const GET = executar;
export const POST = executar;
