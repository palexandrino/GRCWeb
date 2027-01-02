// src/app/api/politicas/pendentes/route.ts
//
// GET: políticas vigentes que quem pergunta ainda não leu (aviso no painel).
import { NextRequest, NextResponse } from "next/server";
import { exigirSessao, GESTAO, LEITURA, erroInterno } from "@/lib/sessao";
import { resumoPoliticas } from "@/lib/politicas-servidor";

export async function GET(req: NextRequest) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;
  try {
    const pendentes = (await resumoPoliticas(sessao.usuario.id, GESTAO.includes(sessao.usuario.role))).filter((p) => p.vigente && !p.vigente.minhaCiencia).map((p) => ({ id: p.id, codigo: p.codigo, titulo: p.titulo, numero: p.vigente!.numero }));
    return NextResponse.json({ success: true, data: pendentes });
  } catch (erro) {
    return erroInterno("GET /api/politicas/pendentes", erro, "Erro ao listar as políticas pendentes.");
  }
}
