// src/app/api/politicas/[id]/aprovar/route.ts
//
// POST: aprova e publica o rascunho (só ADMIN). Quem escreveu ou editou o rascunho (ou mudou o título
// ou a periodicidade) não aprova: segregação de funções, conferida também pelo banco; autoaprovação
// só com EVIDENCIA_AUTOAPROVACAO=true, marcada na versão e registrada. A aprovação leva o hash da
// revisão (texto, resumo das mudanças, título e periodicidade que o aprovador tem na tela): se algo
// mudou, é recusada. A versão vigente anterior passa a substituída. Tudo numa transação, com a
// política e o rascunho travados; datas e título/periodicidade congelados pelo banco.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { comHashSchema } from "@/lib/politicas";
import { codigoRegraBanco, hashRevisao, travarPolitica, travarRascunho } from "@/lib/politicas-servidor";
import { permitirAutoaprovacao } from "@/lib/env";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };

class Recusa extends Error {
  constructor(readonly status: number, mensagem: string) {
    super(mensagem);
  }
}

export async function POST(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ success: false, message: "Política não encontrada." }, { status: 404 });
  const v = comHashSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  try {
    const r = await prisma.$transaction(async (tx) => {
      if (!(await travarPolitica(tx, id.data))) throw new Recusa(404, "Política não encontrada.");
      const rascunho = await travarRascunho(tx, id.data);
      if (!rascunho) throw new Recusa(409, "Esta política não tem rascunho para aprovar (pode ter acabado de ser aprovado ou descartado). Atualize a página.");
      const atual = await tx.versaoPolitica.findUniqueOrThrow({
        where: { id: rascunho.id },
        select: { hash: true, numero: true, conteudo: true, resumoMudancas: true, autoresIds: true, politica: { select: { codigo: true, titulo: true, periodicidadeRevisaoDias: true } } },
      });
      const revisao = hashRevisao({ conteudo: atual.conteudo, resumoMudancas: atual.resumoMudancas, titulo: atual.politica.titulo, periodicidadeRevisaoDias: atual.politica.periodicidadeRevisaoDias });
      if (revisao !== v.data.hash) throw new Recusa(409, "O rascunho (texto, resumo, título ou periodicidade) mudou desde que você abriu a página. Recarregue e revise antes de aprovar.");
      const propria = atual.autoresIds.includes(sessao.usuario.id);
      if (propria && !permitirAutoaprovacao()) throw new Recusa(403, "Segregação de funções: quem escreveu ou editou o rascunho não o aprova.");

      // Primeiro a vigente anterior sai (só pode haver uma vigente), depois o rascunho entra. As datas
      // e o título e a periodicidade aprovados são gravados pelo banco.
      await tx.versaoPolitica.updateMany({ where: { politicaId: id.data, status: "VIGENTE" }, data: { status: "SUBSTITUIDA" } });
      const publicada = await tx.versaoPolitica.update({
        where: { id: rascunho.id },
        data: { status: "VIGENTE", aprovadoPorId: sessao.usuario.id, autoaprovacao: propria },
        select: { numero: true, hash: true, aprovadoEm: true },
      });
      await tx.logAtividade.create({
        data: {
          usuarioId: sessao.usuario.id,
          acao: propria ? "AUTOAPROVACAO_POLITICA" : "POLITICA_APROVADA",
          detalhes: `Aprovou e publicou a versão ${atual.numero} da política ${atual.politica.codigo} "${atual.politica.titulo}", revisão a cada ${atual.politica.periodicidadeRevisaoDias} dias (SHA-256 do texto ${atual.hash}).`,
          ip: obterIp(req),
        },
      });
      return publicada;
    });
    return NextResponse.json({ success: true, data: r });
  } catch (erro) {
    if (erro instanceof Recusa) return NextResponse.json({ success: false, message: erro.message }, { status: erro.status });
    if (codigoRegraBanco(erro)) return NextResponse.json({ success: false, message: "A aprovação foi recusada pelas regras de segregação e imutabilidade. Atualize a página." }, { status: 409 });
    return erroInterno("POST /api/politicas/:id/aprovar", erro, "Erro ao aprovar a política.");
  }
}
