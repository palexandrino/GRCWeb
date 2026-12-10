// src/app/api/evidencias/[id]/arquivo/route.ts
//
// Download autenticado de evidência. Única forma de acessar os arquivos, que ficam fora de public/.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, LEITURA, erroInterno } from "@/lib/sessao";
import { idSchema } from "@/lib/validacao";
import { lerArquivo } from "@/lib/storage";
import { obterIp } from "@/lib/ip";

export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;

  const naoEncontrada = NextResponse.json({ success: false, message: "Evidência não encontrada." }, { status: 404 });
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrada;

  try {
    const evidencia = await prisma.evidencia.findUnique({ where: { id: id.data }, include: { controle: { select: { nome: true } } } });
    if (!evidencia) return naoEncontrada;

    const arquivo = await lerArquivo(evidencia.urlArquivo);
    if (!arquivo) return naoEncontrada;

    await prisma.logAtividade.create({
      data: {
        usuarioId: sessao.usuario.id,
        acao: "VISUALIZAR_EVIDENCIA",
        detalhes: `Acessou a evidência "${evidencia.nomeArquivo}" do controle "${evidencia.controle?.nome ?? "não identificado"}".`,
        ip: obterIp(req),
      },
    });

    // PDF e imagens abrem no navegador; o resto vai como download. Nunca é servido como HTML.
    const exibivel = /^(application\/pdf|image\/(png|jpeg|gif|webp))$/.test(arquivo.tipo);
    const nomeCodificado = encodeURIComponent(evidencia.nomeArquivo);

    return new NextResponse(new Uint8Array(arquivo.dados), {
      status: 200,
      headers: {
        "Content-Type": arquivo.tipo,
        "Content-Length": String(arquivo.dados.length),
        "Content-Disposition": `${exibivel ? "inline" : "attachment"}; filename*=UTF-8''${nomeCodificado}`,
        "X-Content-Type-Options": "nosniff",
        // O sandbox impede scripts em arquivos abertos no navegador; o visualizador de PDF do Chrome não funciona com ele
        "Content-Security-Policy": `default-src 'none'; img-src 'self'; style-src 'unsafe-inline'${arquivo.tipo === "application/pdf" ? "" : "; sandbox"}`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (erro) {
    return erroInterno("GET /api/evidencias/:id/arquivo", erro, "Erro ao abrir a evidência.");
  }
}
