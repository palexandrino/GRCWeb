// src/app/api/trust/route.ts
//
// Trust Center (v0.15.0), rota PÚBLICA (sem login): dados da página de confiança, já filtrados.
// 404 enquanto o ADMIN não publicar. Limite por IP.
import { NextRequest, NextResponse } from "next/server";
import { erroInterno } from "@/lib/sessao";
import { consumir } from "@/lib/rate-limit";
import { obterIp } from "@/lib/ip";
import { montarPaginaPublica } from "@/lib/trust-servidor";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const limite = await consumir(`trust:pagina:${obterIp(req)}`, 120, 60_000);
  if (!limite.permitido) return NextResponse.json({ success: false, message: "Muitas requisições. Tente em instantes." }, { status: 429 });
  try {
    const data = await montarPaginaPublica();
    if (!data) return NextResponse.json({ success: false, message: "Trust Center não publicado." }, { status: 404 });
    return NextResponse.json({ success: true, data }, { headers: { "cache-control": "no-store" } });
  } catch (erro) {
    return erroInterno("GET /api/trust", erro, "Erro ao carregar o Trust Center.");
  }
}
