// src/lib/biblioteca/guarda.ts
//
// Respostas da aplicação para as travas da biblioteca. O banco repete a regra (GR005): esta camada
// existe para responder 409 com uma mensagem clara em vez de erro interno.
import { NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";

type Cliente = Prisma.TransactionClient | typeof prisma;

export const MENSAGEM_TRAVA_BIBLIOTECA =
  "Esta norma vem da biblioteca de frameworks: os requisitos não são criados, editados nem excluídos à mão. Para trazer a redação nova, use Atualizar na Biblioteca.";

export const respostaTravaBiblioteca = () => NextResponse.json({ success: false, message: MENSAGEM_TRAVA_BIBLIOTECA }, { status: 409 });

/** A norma foi adicionada pela biblioteca? */
export async function normaDaBiblioteca(db: Cliente, normaId: string): Promise<boolean> {
  const n = await db.norma.findUnique({ where: { id: normaId }, select: { origemBiblioteca: true } });
  return Boolean(n?.origemBiblioteca);
}

/** Erro do banco pela trava da biblioteca (SQLSTATE GR005)? */
export function ehTravaBiblioteca(erro: unknown): boolean {
  const texto = erro instanceof Error ? `${erro.message} ${JSON.stringify(erro)}` : String(erro);
  return texto.includes("GR005");
}

/** Sinaliza, de dentro de uma transação, que a operação esbarrou na trava. */
export class TravaBiblioteca extends Error {}
