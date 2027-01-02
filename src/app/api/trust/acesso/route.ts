// src/app/api/trust/acesso/route.ts
//
// Rota PÚBLICA: o que o link de acesso libera. O token vem no cabeçalho x-token-acesso (no link ele fica
// no fragmento, que não vai ao servidor). Link inválido, vencido, esgotado ou revogado: 404 genérico.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { erroInterno } from "@/lib/sessao";
import { consumir } from "@/lib/rate-limit";
import { obterIp } from "@/lib/ip";
import { documentoVisivel, linkUtilizavel } from "@/lib/trust";
import { agoraDoBanco, carregarConfig, hashToken, tokenDaRequisicao } from "@/lib/trust-servidor";

export const dynamic = "force-dynamic";

const invalido = () => NextResponse.json({ success: false, message: "Link inválido, vencido ou revogado." }, { status: 404 });

export async function GET(req: NextRequest) {
  const limite = await consumir(`trust:acesso:${obterIp(req)}`, 30, 10 * 60_000);
  if (!limite.permitido) return NextResponse.json({ success: false, message: "Muitas tentativas. Tente mais tarde." }, { status: 429 });
  const token = tokenDaRequisicao(req);
  if (!token) return invalido();
  try {
    const [config, s, agora] = await Promise.all([
      carregarConfig(),
      prisma.solicitacaoTrust.findUnique({
        where: { tokenHash: hashToken(token) },
        select: {
          status: true, expiraEm: true, downloads: true, maxDownloads: true, nome: true, empresa: true,
          documentos: { select: { documento: { select: { id: true, titulo: true, descricao: true, categoria: true, tamanhoBytes: true, publicado: true, validoAte: true } } } },
        },
      }),
      agoraDoBanco(prisma),
    ]);
    if (!config.publicado || !s || !linkUtilizavel(s, agora)) return invalido();
    return NextResponse.json({
      success: true,
      data: {
        nome: s.nome,
        empresa: s.empresa,
        expiraEm: s.expiraEm,
        downloadsRestantes: (s.maxDownloads ?? 0) - s.downloads,
        documentos: s.documentos.map((d) => d.documento).filter((d) => documentoVisivel(d, agora)).map((d) => ({ id: d.id, titulo: d.titulo, descricao: d.descricao, categoria: d.categoria, tamanhoBytes: d.tamanhoBytes })),
      },
    }, { headers: { "cache-control": "no-store", "referrer-policy": "no-referrer" } });
  } catch (erro) {
    return erroInterno("GET /api/trust/acesso", erro, "Erro ao abrir o acesso.");
  }
}
