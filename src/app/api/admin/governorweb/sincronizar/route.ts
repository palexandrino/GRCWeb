// src/app/api/admin/governorweb/sincronizar/route.ts — sincronização sob demanda (ADMIN).
import { NextRequest, NextResponse } from "next/server";
import { exigirSessao, ADMIN, erroInterno } from "@/lib/sessao";
import { consumir } from "@/lib/rate-limit";
import { sincronizarGovernorWeb } from "@/lib/governorweb";

export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;
  // O GovernorWeb aceita 30 consultas por hora por token (cada sincronização faz até três: catálogo, métricas e revisões de acesso). Limite global,
  // somado ao cron diário, para vários ADMIN não esgotarem o token.
  if (!(await consumir("governorweb-sync", 3, 60 * 60_000)).permitido) {
    return NextResponse.json({ success: false, message: "Muitas sincronizações seguidas. Aguarde alguns minutos." }, { status: 429 });
  }
  try {
    const r = await sincronizarGovernorWeb({ usuarioId: sessao.usuario.id });
    return NextResponse.json({ success: r.status === "ok", message: r.mensagem, data: r }, { status: r.status === "erro" ? 502 : r.status === "nao_configurado" ? 409 : 200 });
  } catch (erro) {
    return erroInterno("POST /api/admin/governorweb/sincronizar", erro);
  }
}
