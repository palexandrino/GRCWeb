// src/app/api/biblioteca/route.ts
//
// GET: frameworks da biblioteca (catálogo embutido) e a situação de cada um no ambiente.
import { NextRequest, NextResponse } from "next/server";
import { exigirSessao, GESTAO, erroInterno } from "@/lib/sessao";
import { situacaoBiblioteca } from "@/lib/biblioteca/aplicar";

export async function GET(req: NextRequest) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  try {
    const itens = await situacaoBiblioteca();
    return NextResponse.json({
      success: true,
      data: itens.map(({ framework, hash, situacao, norma, diferenca }) => ({
        id: framework.id,
        nome: framework.nome,
        titulo: framework.titulo,
        orgao: framework.orgao,
        versao: framework.versao,
        alteradoPor: framework.alteradoPor,
        aplicabilidade: framework.aplicabilidade,
        observacoes: framework.observacoes,
        fonteOficial: framework.fonteOficial,
        totalRequisitos: framework.requisitos.length,
        hash,
        situacao,
        norma,
        diferenca,
      })),
    });
  } catch (erro) {
    return erroInterno("GET /api/biblioteca", erro, "Erro ao carregar a biblioteca.");
  }
}
