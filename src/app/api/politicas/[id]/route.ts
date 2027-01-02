// src/app/api/politicas/[id]/route.ts
//
// GET: detalhe da política (vigente com o texto, versões, controles, adesão e a ciência de quem
// pergunta; o rascunho só para ADMIN e AUDITOR, e para quem só lê a política nunca publicada não
// existe). PUT: título, descrição, periodicidade e controles (ADMIN e AUDITOR). Título e
// periodicidade fazem parte do que se aprova: depois da primeira publicação só mudam com um rascunho
// aberto, e quem os muda vira autor dele. DELETE: só política que nunca foi publicada (ADMIN).
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, GESTAO, LEITURA, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { percentualAdesao, politicaAtualizarSchema, proximaRevisao, revisaoVencida } from "@/lib/politicas";
import { agoraDoBanco, hashRevisao, travarPolitica, travarRascunho } from "@/lib/politicas-servidor";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };
const naoEncontrada = () => NextResponse.json({ success: false, message: "Política não encontrada." }, { status: 404 });

class Recusa extends Error {
  constructor(readonly status: number, mensagem: string) {
    super(mensagem);
  }
}

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrada();
  const gestao = GESTAO.includes(sessao.usuario.role);
  try {
    const [p, usuarios, agora] = await Promise.all([
      prisma.politica.findUnique({
        where: { id: id.data },
        select: {
          id: true,
          codigo: true,
          titulo: true,
          descricao: true,
          periodicidadeRevisaoDias: true,
          controles: { select: { controle: { select: { id: true, nome: true } } } },
          versoes: {
            orderBy: { numero: "desc" },
            // O texto (até 100 mil caracteres) só da vigente e do rascunho; das antigas, só os metadados.
            select: {
              id: true, numero: true, status: true, hash: true, resumoMudancas: true, autoresIds: true, titulo: true, periodicidadeRevisaoDias: true, autoaprovacao: true, aprovadoEm: true, substituidaEm: true,
              aprovadoPor: { select: { nome: true } },
              _count: { select: { ciencias: { where: { usuarioId: { not: null } } } } },
              ciencias: { where: { usuarioId: sessao.usuario.id }, select: { criadoEm: true } },
            },
          },
        },
      }),
      prisma.usuario.count({ where: { role: { not: "AUDITOR_EXTERNO" } } }), // auditor externo não adere às políticas internas
      agoraDoBanco(prisma),
    ]);
    if (!p) return naoEncontrada();
    const vigente = p.versoes.find((v) => v.status === "VIGENTE") ?? null;
    // Quem só lê não sabe da existência de política nunca publicada.
    if (!vigente && !gestao) return naoEncontrada();
    const rascunho = gestao ? (p.versoes.find((v) => v.status === "RASCUNHO") ?? null) : null;
    const textos = await prisma.versaoPolitica.findMany({ where: { id: { in: [vigente?.id, rascunho?.id].filter((x): x is string => !!x) } }, select: { id: true, conteudo: true } });
    const textoDe = (versaoId: string) => textos.find((t) => t.id === versaoId)?.conteudo ?? "";
    const autores = rascunho ? await prisma.usuario.findMany({ where: { id: { in: rascunho.autoresIds } }, select: { id: true, nome: true } }) : [];
    const periodicidade = vigente?.periodicidadeRevisaoDias ?? p.periodicidadeRevisaoDias;
    const cienciasExcluidos = vigente ? await prisma.cienciaPolitica.count({ where: { versaoId: vigente.id, usuarioId: null } }) : 0;
    return NextResponse.json({
      success: true,
      data: {
        politica: {
          id: p.id,
          codigo: p.codigo,
          // Título e periodicidade aprovados na vigente; os atuais da política valem para a próxima versão.
          titulo: vigente?.titulo ?? p.titulo,
          descricao: p.descricao,
          periodicidadeRevisaoDias: periodicidade,
        },
        controles: p.controles.map((c) => c.controle),
        vigente: vigente && {
          numero: vigente.numero,
          conteudo: textoDe(vigente.id),
          hash: vigente.hash,
          resumoMudancas: vigente.resumoMudancas,
          aprovadoEm: vigente.aprovadoEm,
          aprovadoPor: vigente.aprovadoPor?.nome ?? null,
          autoaprovacao: vigente.autoaprovacao,
          proximaRevisao: vigente.aprovadoEm && proximaRevisao(vigente.aprovadoEm, periodicidade),
          revisaoVencida: revisaoVencida(vigente.aprovadoEm, periodicidade, agora),
          ciencias: vigente._count.ciencias,
          cienciasExcluidos,
          usuarios,
          adesao: percentualAdesao(vigente._count.ciencias, usuarios),
          minhaCiencia: vigente.ciencias[0]?.criadoEm ?? null,
        },
        ...(gestao && {
          rascunho: rascunho && (() => {
            const conteudo = textoDe(rascunho.id);
            const nomes = rascunho.autoresIds.map((a) => autores.find((u) => u.id === a)?.nome ?? "(usuário excluído)");
            return {
              numero: rascunho.numero,
              conteudo,
              hash: rascunho.hash,
              resumoMudancas: rascunho.resumoMudancas,
              // O que será aprovado junto com o texto.
              titulo: p.titulo,
              periodicidadeRevisaoDias: p.periodicidadeRevisaoDias,
              hashRevisao: hashRevisao({ conteudo, resumoMudancas: rascunho.resumoMudancas, titulo: p.titulo, periodicidadeRevisaoDias: p.periodicidadeRevisaoDias }),
              autores: nomes,
              souAutor: rascunho.autoresIds.includes(sessao.usuario.id),
            };
          })(),
        }),
        versoes: p.versoes
          .filter((v) => v.status !== "RASCUNHO")
          .map((v) => ({ numero: v.numero, status: v.status, titulo: v.titulo, hash: v.hash, resumoMudancas: v.resumoMudancas, aprovadoEm: v.aprovadoEm, aprovadoPor: v.aprovadoPor?.nome ?? null, autoaprovacao: v.autoaprovacao, substituidaEm: v.substituidaEm, ciencias: v._count.ciencias })),
      },
    });
  } catch (erro) {
    return erroInterno("GET /api/politicas/:id", erro, "Erro ao buscar a política.");
  }
}

/** Texto curto para o log (sem quebras de linha). */
const curto = (v: string | null | undefined) => (v === null || v === undefined ? "vazio" : `"${v.replace(/\s+/g, " ").slice(0, 120)}"`);

export async function PUT(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrada();
  const v = politicaAtualizarSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  const { controles, ...dados } = v.data;
  try {
    const p = await prisma.$transaction(async (tx) => {
      if (!(await travarPolitica(tx, id.data))) return null;
      const antes = await tx.politica.findUniqueOrThrow({
        where: { id: id.data },
        select: { codigo: true, titulo: true, descricao: true, periodicidadeRevisaoDias: true, controles: { select: { controle: { select: { id: true, nome: true } } } }, _count: { select: { versoes: { where: { status: { not: "RASCUNHO" } } } } } },
      });
      const mudancas: string[] = [];
      const mudaAprovado = (dados.titulo !== undefined && dados.titulo !== antes.titulo) || (dados.periodicidadeRevisaoDias !== undefined && dados.periodicidadeRevisaoDias !== antes.periodicidadeRevisaoDias);
      // Título e periodicidade são aprovados junto com o texto: mudam com o rascunho (obrigatório depois
      // da primeira publicação), e quem muda vira autor dele.
      const rascunho = mudaAprovado ? await travarRascunho(tx, id.data) : null;
      if (mudaAprovado && !rascunho && antes._count.versoes > 0) throw new Recusa(409, "Título e periodicidade fazem parte da versão aprovada: abra um rascunho para mudá-los.");
      if (rascunho) {
        const r = await tx.versaoPolitica.findUniqueOrThrow({ where: { id: rascunho.id }, select: { autoresIds: true } });
        await tx.versaoPolitica.update({
          where: { id: rascunho.id },
          data: { autoresIds: r.autoresIds.includes(sessao.usuario.id) ? r.autoresIds : [...r.autoresIds, sessao.usuario.id], atualizadoEm: await agoraDoBanco(tx) },
        });
        mudancas.push("quem mudou passa a ser autor do rascunho");
      }
      if (controles && (await tx.controle.count({ where: { id: { in: controles } } })) !== new Set(controles).size) throw new Recusa(400, "Algum controle informado não existe.");
      if (dados.titulo !== undefined && dados.titulo !== antes.titulo) mudancas.unshift(`título de ${curto(antes.titulo)} para ${curto(dados.titulo)}`);
      if (dados.periodicidadeRevisaoDias !== undefined && dados.periodicidadeRevisaoDias !== antes.periodicidadeRevisaoDias) mudancas.unshift(`periodicidade de ${antes.periodicidadeRevisaoDias} para ${dados.periodicidadeRevisaoDias} dias`);
      if (dados.descricao !== undefined && (dados.descricao ?? null) !== antes.descricao) mudancas.unshift(`descrição de ${curto(antes.descricao)} para ${curto(dados.descricao)}`);
      if (controles) {
        const antigos = new Set(antes.controles.map((c) => c.controle.id));
        const novos = new Set(controles);
        const entram = [...novos].filter((c) => !antigos.has(c));
        const saem = antes.controles.filter((c) => !novos.has(c.controle.id)).map((c) => c.controle.nome);
        if (entram.length) {
          const nomes = await tx.controle.findMany({ where: { id: { in: entram } }, select: { nome: true } });
          mudancas.push(`controles vinculados: ${nomes.map((n) => n.nome).join(", ")}`);
        }
        if (saem.length) mudancas.push(`controles desvinculados: ${saem.join(", ")}`);
      }
      const atualizada = await tx.politica.update({
        where: { id: id.data },
        data: {
          ...dados,
          atualizadoEm: await agoraDoBanco(tx),
          ...(controles && { controles: { deleteMany: {}, create: [...new Set(controles)].map((controleId) => ({ controleId })) } }),
        },
        select: { codigo: true },
      });
      await tx.logAtividade.create({
        data: { usuarioId: sessao.usuario.id, acao: "POLITICA_ATUALIZADA", detalhes: `Atualizou a política ${atualizada.codigo}: ${mudancas.length ? mudancas.join("; ") : "sem mudança efetiva"}.`.slice(0, 2000), ip: obterIp(req) },
      });
      return atualizada;
    });
    if (!p) return naoEncontrada();
    return NextResponse.json({ success: true, data: p });
  } catch (erro: unknown) {
    if (erro instanceof Recusa) return NextResponse.json({ success: false, message: erro.message }, { status: erro.status });
    return erroInterno("PUT /api/politicas/:id", erro, "Erro ao atualizar a política.");
  }
}

export async function DELETE(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrada();
  try {
    const p = await prisma.$transaction(async (tx) => {
      if (!(await travarPolitica(tx, id.data))) return null;
      const politica = await tx.politica.findUniqueOrThrow({ where: { id: id.data }, select: { codigo: true, _count: { select: { versoes: { where: { status: { not: "RASCUNHO" } } } } } } });
      if (politica._count.versoes > 0) throw Object.assign(new Error("publicada"), { code: "PUBLICADA" });
      await tx.versaoPolitica.deleteMany({ where: { politicaId: id.data } });
      await tx.politica.delete({ where: { id: id.data } });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "POLITICA_EXCLUIDA", detalhes: `Excluiu a política ${politica.codigo} (nunca publicada).`, ip: obterIp(req) } });
      return politica;
    });
    if (!p) return naoEncontrada();
    return new NextResponse(null, { status: 204 });
  } catch (erro: unknown) {
    const codigo = (erro as { code?: string })?.code;
    if (codigo === "PUBLICADA" || codigo === "P2003") return NextResponse.json({ success: false, message: "Política já publicada não pode ser excluída: o histórico de versões e de ciência precisa ficar." }, { status: 409 });
    return erroInterno("DELETE /api/politicas/:id", erro, "Erro ao excluir a política.");
  }
}
