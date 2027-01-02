// src/app/api/fornecedores/[id]/avaliacao/route.ts
//
// Avaliação aberta do fornecedor (ADMIN e AUDITOR):
//  POST   abre um rascunho (uma avaliação aberta por fornecedor), com as respostas da última concluída
//         se ela usou o mesmo questionário e o pedido não disser o contrário;
//  PUT    grava as respostas do rascunho (quem edita vira autor e não conclui a avaliação);
//  DELETE descarta o rascunho e os anexos dele.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { avaliacaoCriarSchema, QUESTIONARIO_ATUAL, QUESTIONARIOS, respostasSchema } from "@/lib/fornecedores";
import { agoraDoBanco, codigoRegraGrc, travarAvaliacaoAberta, travarFornecedor } from "@/lib/fornecedores-servidor";
import { excluirArquivo } from "@/lib/storage";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };
const recusa = (status: number, message: string) => NextResponse.json({ success: false, message }, { status });

class Recusa extends Error {
  constructor(readonly status: number, mensagem: string) {
    super(mensagem);
  }
}

export async function POST(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return recusa(404, "Fornecedor não encontrado.");
  const texto = await req.text();
  let corpo: unknown = {};
  if (texto.trim()) {
    try {
      corpo = texto.length > 10_000 ? null : JSON.parse(texto);
    } catch {
      corpo = null;
    }
  }
  const v = avaliacaoCriarSchema.safeParse(corpo);
  if (!v.success) return erroValidacao(corpo === null ? "Corpo da requisição inválido." : primeiraMensagem(v.error));
  try {
    const r = await prisma.$transaction(async (tx) => {
      if (!(await travarFornecedor(tx, id.data))) throw new Recusa(404, "Fornecedor não encontrado.");
      const f = await tx.fornecedor.findUniqueOrThrow({
        where: { id: id.data },
        select: { nome: true, ativo: true, avaliacoes: { orderBy: { numero: "desc" }, select: { numero: true, status: true, questionario: true, respostas: true } } },
      });
      if (!f.ativo) throw new Recusa(409, "Fornecedor encerrado não é avaliado. Reative-o antes.");
      if (f.avaliacoes.some((a) => a.status !== "CONCLUIDA")) throw new Recusa(409, "Já existe uma avaliação aberta deste fornecedor.");
      const ultima = f.avaliacoes.find((a) => a.status === "CONCLUIDA");
      const respostas = v.data.copiarDaUltima && ultima?.questionario === QUESTIONARIO_ATUAL ? (ultima.respostas ?? {}) : {};
      const numero = (f.avaliacoes[0]?.numero ?? 0) + 1;
      const criada = await tx.avaliacaoFornecedor.create({
        data: { fornecedorId: id.data, numero, questionario: QUESTIONARIO_ATUAL, respostas, autoresIds: [sessao.usuario.id], criadoPorId: sessao.usuario.id },
        select: { numero: true, status: true },
      });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "FORNECEDOR_AVALIACAO_ABERTA", detalhes: `Abriu a avaliação ${numero} do fornecedor "${f.nome}" (${QUESTIONARIO_ATUAL}).`, ip: obterIp(req) } });
      return criada;
    });
    return NextResponse.json({ success: true, data: r }, { status: 201 });
  } catch (erro: unknown) {
    if (erro instanceof Recusa) return recusa(erro.status, erro.message);
    if ((erro as { code?: string })?.code === "P2002") return recusa(409, "Já existe uma avaliação aberta deste fornecedor.");
    return erroInterno("POST /api/fornecedores/:id/avaliacao", erro, "Erro ao abrir a avaliação.");
  }
}

export async function PUT(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return recusa(404, "Fornecedor não encontrado.");
  const v = respostasSchema.safeParse(await lerJson(req, 300_000));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  try {
    const r = await prisma.$transaction(async (tx) => {
      const a = await travarAvaliacaoAberta(tx, id.data);
      if (!a) throw new Recusa(404, "Este fornecedor não tem avaliação aberta.");
      if (a.status !== "RASCUNHO") throw new Recusa(409, "A avaliação está em análise: peça a devolução para editar.");
      const validas = new Set((QUESTIONARIOS[a.questionario] ?? []).map((p) => p.id));
      const desconhecida = Object.keys(v.data.respostas).find((k) => !validas.has(k));
      if (desconhecida) throw new Recusa(400, `A pergunta ${desconhecida} não existe no questionário ${a.questionario}.`);
      const salva = await tx.avaliacaoFornecedor.update({
        where: { id: a.id },
        data: {
          respostas: v.data.respostas,
          // Quem responde vira autor: não conclui esta avaliação (segregação de funções).
          autoresIds: a.autoresIds.includes(sessao.usuario.id) ? a.autoresIds : [...a.autoresIds, sessao.usuario.id],
          atualizadoEm: await agoraDoBanco(tx),
        },
        select: { numero: true },
      });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "FORNECEDOR_AVALIACAO_EDITADA", detalhes: `Editou as respostas da avaliação ${a.numero} (${Object.keys(v.data.respostas).length} respostas).`, ip: obterIp(req) } });
      return salva;
    });
    return NextResponse.json({ success: true, data: r });
  } catch (erro: unknown) {
    if (erro instanceof Recusa) return recusa(erro.status, erro.message);
    if (codigoRegraGrc(erro)) return recusa(409, "A avaliação mudou enquanto você editava. Atualize a página.");
    return erroInterno("PUT /api/fornecedores/:id/avaliacao", erro, "Erro ao salvar as respostas.");
  }
}

export async function DELETE(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return recusa(404, "Fornecedor não encontrado.");
  try {
    const arquivos = await prisma.$transaction(async (tx) => {
      const a = await travarAvaliacaoAberta(tx, id.data);
      if (!a) throw new Recusa(404, "Este fornecedor não tem avaliação aberta.");
      if (a.status !== "RASCUNHO") throw new Recusa(409, "Avaliação em análise não se descarta: devolva-a ao rascunho antes.");
      if (a.enviadaAlgumaVez) throw new Recusa(409, "Avaliação já enviada não se descarta (o número e o hash ficam no registro): corrija e envie de novo.");
      const anexos = await tx.anexoAvaliacao.findMany({ where: { avaliacaoId: a.id }, select: { urlArquivo: true } });
      await tx.anexoAvaliacao.deleteMany({ where: { avaliacaoId: a.id } });
      await tx.avaliacaoFornecedor.delete({ where: { id: a.id } });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "FORNECEDOR_AVALIACAO_DESCARTADA", detalhes: `Descartou o rascunho da avaliação ${a.numero} (${anexos.length} anexo(s)).`, ip: obterIp(req) } });
      return anexos.map((x) => x.urlArquivo);
    });
    // Os arquivos saem depois do commit: se a transação falhar, nada some do disco.
    await Promise.all(arquivos.map((u) => excluirArquivo(u).catch(() => undefined)));
    return new NextResponse(null, { status: 204 });
  } catch (erro: unknown) {
    if (erro instanceof Recusa) return recusa(erro.status, erro.message);
    if (codigoRegraGrc(erro)) return recusa(409, "A avaliação mudou enquanto você descartava. Atualize a página.");
    return erroInterno("DELETE /api/fornecedores/:id/avaliacao", erro, "Erro ao descartar a avaliação.");
  }
}
