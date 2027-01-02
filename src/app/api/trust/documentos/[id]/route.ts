// src/app/api/trust/documentos/[id]/route.ts
//
// Rota PÚBLICA: download de documento PÚBLICO e publicado do Trust Center, com o SHA-256 conferido e
// o download registrado (só acréscimo). Documento sob NDA, despublicado ou vencido: 404.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { erroInterno } from "@/lib/sessao";
import { idSchema } from "@/lib/validacao";
import { lerArquivo } from "@/lib/storage";
import { consumir } from "@/lib/rate-limit";
import { obterIp } from "@/lib/ip";
import { documentoVisivel } from "@/lib/trust";
import { agoraDoBanco, carregarConfig } from "@/lib/trust-servidor";
import { cabecalhosArquivo, sha256 } from "@/lib/auditoria-externa-servidor";

export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };
const naoEncontrado = () => NextResponse.json({ success: false, message: "Documento não encontrado." }, { status: 404 });

export async function GET(req: NextRequest, { params }: Contexto) {
  const ip = obterIp(req);
  const limite = await consumir(`trust:download:${ip}`, 60, 10 * 60_000);
  if (!limite.permitido) return NextResponse.json({ success: false, message: "Muitos downloads. Tente mais tarde." }, { status: 429 });
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();
  try {
    const [config, doc, agora] = await Promise.all([
      carregarConfig(),
      prisma.documentoTrust.findFirst({ where: { id: id.data, acesso: "PUBLICO" }, select: { id: true, publicado: true, validoAte: true, urlArquivo: true, nomeArquivo: true, sha256: true } }),
      agoraDoBanco(prisma),
    ]);
    if (!config.publicado || !doc || !documentoVisivel(doc, agora)) return naoEncontrado();
    const arquivo = await lerArquivo(doc.urlArquivo);
    if (!arquivo) return naoEncontrado();
    if (sha256(arquivo.dados) !== doc.sha256) return NextResponse.json({ success: false, message: "O arquivo não confere com o registrado." }, { status: 409 });
    await prisma.downloadTrust.create({ data: { documentoId: doc.id, ip: ip.slice(0, 64) } });
    const cab = cabecalhosArquivo(arquivo.tipo, doc.nomeArquivo, arquivo.dados.length, doc.sha256);
    cab["Content-Disposition"] = `attachment; filename*=UTF-8''${encodeURIComponent(doc.nomeArquivo)}`;
    return new NextResponse(new Uint8Array(arquivo.dados), { headers: cab });
  } catch (erro) {
    return erroInterno("GET /api/trust/documentos/:id", erro, "Erro ao baixar o documento.");
  }
}
