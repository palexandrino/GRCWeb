// src/app/api/trust/acesso/documentos/[id]/route.ts
//
// Rota PÚBLICA: download sob NDA. POST (o token vai no cabeçalho, nunca na URL). A contagem sobe no banco
// numa única instrução condicionada ao prazo e ao limite, então dois cliques simultâneos não passam do
// limite. O download fica registrado e o arquivo é conferido pelo SHA-256.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { erroInterno } from "@/lib/sessao";
import { idSchema } from "@/lib/validacao";
import { lerArquivo } from "@/lib/storage";
import { consumir } from "@/lib/rate-limit";
import { obterIp } from "@/lib/ip";
import { carregarConfig, hashToken, tokenDaRequisicao, violouRegraTrust } from "@/lib/trust-servidor";
import { cabecalhosArquivo, sha256 } from "@/lib/auditoria-externa-servidor";

type Contexto = { params: Promise<{ id: string }> };
const invalido = () => NextResponse.json({ success: false, message: "Link inválido, vencido, esgotado ou revogado." }, { status: 404 });

export async function POST(req: NextRequest, { params }: Contexto) {
  const ip = obterIp(req);
  const limite = await consumir(`trust:acesso:${ip}`, 30, 10 * 60_000);
  if (!limite.permitido) return NextResponse.json({ success: false, message: "Muitas tentativas. Tente mais tarde." }, { status: 429 });
  const token = tokenDaRequisicao(req);
  const id = idSchema.safeParse((await params).id);
  if (!token || !id.success) return invalido();
  try {
    if (!(await carregarConfig()).publicado) return invalido();
    const doc = await prisma.documentoTrust.findFirst({
      where: { id: id.data, acesso: "SOB_NDA", publicado: true, OR: [{ validoAte: null }, { validoAte: { gt: new Date() } }], solicitacoes: { some: { solicitacao: { tokenHash: hashToken(token) } } } },
      select: { id: true, titulo: true, urlArquivo: true, nomeArquivo: true, sha256: true },
    });
    if (!doc) return invalido();
    const arquivo = await lerArquivo(doc.urlArquivo);
    if (!arquivo) return invalido();
    if (sha256(arquivo.dados) !== doc.sha256) return NextResponse.json({ success: false, message: "O arquivo não confere com o registrado." }, { status: 409 });
    const baixou = await prisma.$transaction(async (tx) => {
      // Conta o download só se o link está aprovado, no prazo e abaixo do limite (relógio do banco).
      const linhas = await tx.$queryRaw<{ id: string }[]>`
        UPDATE "SolicitacaoTrust" SET "downloads" = "downloads" + 1
         WHERE "tokenHash" = ${hashToken(token)} AND "status" = 'APROVADA' AND "expiraEm" > clock_timestamp() AND "downloads" < "maxDownloads"
         RETURNING "id"`;
      const s = linhas[0];
      if (!s) return null;
      await tx.downloadTrust.create({ data: { documentoId: doc.id, solicitacaoId: s.id, ip: ip.slice(0, 64) } });
      await tx.logAtividade.create({ data: { usuarioId: null, acao: "TRUST_DOCUMENTO_BAIXADO", detalhes: `Download sob NDA de "${doc.titulo}" pela solicitação ${s.id}.`, ip } });
      return s;
    });
    if (!baixou) return invalido();
    const cab = cabecalhosArquivo(arquivo.tipo, doc.nomeArquivo, arquivo.dados.length, doc.sha256);
    cab["Content-Disposition"] = `attachment; filename*=UTF-8''${encodeURIComponent(doc.nomeArquivo)}`;
    cab["Referrer-Policy"] = "no-referrer";
    return new NextResponse(new Uint8Array(arquivo.dados), { headers: cab });
  } catch (erro) {
    if (violouRegraTrust(erro)) return invalido();
    return erroInterno("POST /api/trust/acesso/documentos/:id", erro, "Erro ao baixar o documento.");
  }
}
