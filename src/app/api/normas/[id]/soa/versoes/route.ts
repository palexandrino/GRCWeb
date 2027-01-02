// src/app/api/normas/[id]/soa/versoes/route.ts
//
// GET: versões aprovadas da Declaração de Aplicabilidade (sem o conteúdo).
// POST: aprova uma nova versão. Só ADMIN, com todas as decisões tomadas, com a assinatura do
// conteúdo que ele revisou na tela, e sem ter mexido na declaração (decisão ou requisito) desde a
// última versão (segregação de funções pelo histórico; autoaprovação só com
// EVIDENCIA_AUTOAPROVACAO=true e registrada no log). Tudo numa transação com a norma travada e o
// relógio do banco. O conteúdo fica congelado com hash SHA-256, e o banco recusa alterar ou apagar.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, LEITURA, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { aprovarSoaSchema, FORMATO_SOA, itensParaVersao, VERSAO_FORMATO_SOA, type ConteudoSoa, type ItemVersaoSoa } from "@/lib/soa";
import { assinaturaDoConteudo, hashSoa } from "@/lib/soa-hash";
import { agoraDoBanco, carregarSoa, mexeuDesde, travarNorma } from "@/lib/soa-consulta";
import { permitirAutoaprovacao } from "@/lib/env";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };

const naoEncontrada = () => NextResponse.json({ success: false, message: "Norma não encontrada." }, { status: 404 });

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrada();
  try {
    const versoes = await prisma.versaoSoa.findMany({
      where: { normaId: id.data },
      orderBy: { numero: "desc" },
      select: { numero: true, hash: true, observacao: true, aprovadoEm: true, aprovadoPor: { select: { nome: true } } },
    });
    return NextResponse.json({ success: true, data: versoes.map((v) => ({ ...v, aprovadoPor: v.aprovadoPor?.nome ?? null })) });
  } catch (erro) {
    return erroInterno("GET /api/normas/:id/soa/versoes", erro, "Erro ao listar as versões.");
  }
}

/** Recusa com status e mensagem, de dentro da transação. */
class Recusa extends Error {
  constructor(
    readonly status: number,
    mensagem: string,
  ) {
    super(mensagem);
  }
}

export async function POST(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrada();

  const validacao = aprovarSoaSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));

  try {
    const resultado = await prisma.$transaction(async (tx) => {
      if (!(await travarNorma(tx, id.data))) throw new Recusa(404, "Norma não encontrada.");
      const agora = await agoraDoBanco(tx);
      const soa = await carregarSoa(id.data, agora, tx);
      if (!soa) throw new Recusa(404, "Norma não encontrada.");
      if (soa.itens.length === 0) throw new Recusa(409, "A norma não tem requisitos.");

      const semDecisao = soa.itens.filter((i) => !i.decisao).length;
      if (semDecisao > 0) throw new Recusa(409, `Há ${semDecisao} requisito(s) sem decisão de aplicabilidade.`);

      const itens = itensParaVersao(soa.itens);
      // O que o aprovador revisou é o que vai ser congelado.
      if (assinaturaDoConteudo(itens) !== validacao.data.assinatura) {
        throw new Recusa(409, "A declaração mudou desde que você abriu a página. Recarregue e revise antes de aprovar.");
      }

      // Segregação de funções: quem mexeu na declaração desde a última versão (qualquer decisão ou
      // requisito, não só a última palavra em cada item) não a aprova.
      const propria = await mexeuDesde(tx, id.data, sessao.usuario.id, soa.ultimaVersao?.aprovadoEm ?? null);
      if (propria && !permitirAutoaprovacao()) {
        throw new Recusa(403, "Segregação de funções: quem alterou a declaração desde a última versão não aprova a nova.");
      }

      if (soa.ultimaVersao) {
        const anterior = await tx.versaoSoa.findUnique({ where: { id: soa.ultimaVersao.id }, select: { conteudo: true } });
        const itensAnteriores = (anterior?.conteudo as { itens?: ItemVersaoSoa[] } | null)?.itens ?? [];
        if (assinaturaDoConteudo(itensAnteriores) === assinaturaDoConteudo(itens)) throw new Recusa(409, "Nada mudou desde a última versão aprovada.");
      }

      const numero = (soa.ultimaVersao?.numero ?? 0) + 1;
      const conteudo: ConteudoSoa = {
        formato: FORMATO_SOA,
        versao: VERSAO_FORMATO_SOA,
        norma: soa.norma,
        numero,
        aprovadoEm: agora.toISOString(),
        aprovadoPor: sessao.usuario.nome,
        aprovadoPorEmail: sessao.usuario.email,
        observacao: validacao.data.observacao ?? null,
        itens,
        resumo: soa.resumo,
      };
      const hash = hashSoa(conteudo);
      const versao = await tx.versaoSoa.create({
        data: { normaId: soa.norma.id, numero, conteudo, hash, observacao: conteudo.observacao, aprovadoPorId: sessao.usuario.id, aprovadoEm: agora },
        select: { numero: true, hash: true, aprovadoEm: true },
      });
      await tx.logAtividade.create({
        data: {
          usuarioId: sessao.usuario.id,
          acao: propria ? "AUTOAPROVACAO_SOA" : "SOA_APROVADA",
          detalhes: `Aprovou a versão ${numero} da Declaração de Aplicabilidade de "${soa.norma.nome}" (SHA-256 ${hash}).`,
          ip: obterIp(req),
        },
      });
      return versao;
    }, { timeout: 20_000 });
    return NextResponse.json({ success: true, data: resultado }, { status: 201 });
  } catch (erro: unknown) {
    if (erro instanceof Recusa) return NextResponse.json({ success: false, message: erro.message }, { status: erro.status });
    // Duas aprovações ao mesmo tempo: a trava e o índice único (norma, número) seguram a segunda.
    if ((erro as { code?: string })?.code === "P2002") return NextResponse.json({ success: false, message: "Outra versão acabou de ser aprovada. Atualize a página." }, { status: 409 });
    return erroInterno("POST /api/normas/:id/soa/versoes", erro, "Erro ao aprovar a versão.");
  }
}
