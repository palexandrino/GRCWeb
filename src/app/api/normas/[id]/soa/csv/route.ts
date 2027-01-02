// src/app/api/normas/[id]/soa/csv/route.ts
//
// GET: Declaração de Aplicabilidade em CSV para Excel (BOM, ponto e vírgula, proteção contra
// injeção de fórmula). Sem `versao`, o estado atual (rascunho); com `versao=N`, a versão aprovada,
// com número, data, quem aprovou e o hash no rodapé.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, LEITURA, erroInterno } from "@/lib/sessao";
import { idSchema } from "@/lib/validacao";
import { csvDaSoa, itensParaVersao, type ConteudoSoa } from "@/lib/soa";
import { carregarSoa } from "@/lib/soa-consulta";
import { hashSoa } from "@/lib/soa-hash";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };

const naoEncontrada = () => NextResponse.json({ success: false, message: "Norma ou versão não encontrada." }, { status: 404 });

/** Nome de arquivo só com letras, dígitos, ponto, hífen e sublinhado. */
function nomeArquivo(norma: string, sufixo: string): string {
  const base = norma.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "norma";
  return `SoA-${base}-${sufixo}.csv`;
}

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrada();
  const versao = req.nextUrl.searchParams.get("versao");
  if (versao !== null && !/^\d{1,6}$/.test(versao)) return naoEncontrada();

  try {
    let norma: string;
    let csv: string;
    let sufixo: string;
    if (versao !== null) {
      const v = await prisma.versaoSoa.findUnique({ where: { normaId_numero: { normaId: id.data, numero: Number(versao) } }, select: { conteudo: true, hash: true } });
      if (!v) return naoEncontrada();
      const c = v.conteudo as unknown as ConteudoSoa;
      // Conteúdo que não confere com o hash gravado não sai com cara de íntegro.
      if (hashSoa(c) !== v.hash) return NextResponse.json({ success: false, message: "O conteúdo desta versão não confere com o hash gravado. Exportação recusada." }, { status: 409 });
      norma = c.norma.nome;
      sufixo = `v${c.numero}`;
      csv = csvDaSoa(norma, c.itens, `Versão ${c.numero} aprovada em ${c.aprovadoEm.slice(0, 10)} por ${c.aprovadoPor}. SHA-256: ${v.hash}`);
    } else {
      const soa = await carregarSoa(id.data);
      if (!soa) return naoEncontrada();
      norma = soa.norma.nome;
      sufixo = "rascunho";
      csv = csvDaSoa(norma, itensParaVersao(soa.itens), `Rascunho gerado em ${new Date().toISOString().slice(0, 10)} (não aprovado).`);
    }
    await prisma.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "SOA_EXPORTADA", detalhes: `Exportou a Declaração de Aplicabilidade de "${norma}" (${sufixo}) em CSV.`, ip: obterIp(req) } });
    return new NextResponse(csv, {
      headers: {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="${nomeArquivo(norma, sufixo)}"`,
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      },
    });
  } catch (erro) {
    return erroInterno("GET /api/normas/:id/soa/csv", erro, "Erro ao exportar a Declaração de Aplicabilidade.");
  }
}
