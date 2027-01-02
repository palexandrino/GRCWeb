// src/app/api/politicas/[id]/rascunho/route.ts
//
// Rascunho da próxima versão (ADMIN e AUDITOR):
//  POST  cria a partir do texto vigente (corpo vazio) ou de um texto novo;
//  PUT   edita o texto e o resumo das mudanças (quem edita vira autor e não aprova);
//  DELETE descarta o rascunho.
// Edição, aprovação e descarte travam o rascunho e o releem depois da trava: não se cruzam, e uma
// corrida perdida responde 409 (não 500).
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { rascunhoCriarSchema, rascunhoEditarSchema } from "@/lib/politicas";
import { agoraDoBanco, codigoRegraBanco, travarPolitica, travarRascunho } from "@/lib/politicas-servidor";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };
const naoEncontrada = () => NextResponse.json({ success: false, message: "Política não encontrada." }, { status: 404 });
const recusa = (status: number, message: string) => NextResponse.json({ success: false, message }, { status });
const MUDOU = "O rascunho acabou de ser aprovado ou descartado. Atualize a página.";

class Recusa extends Error {
  constructor(readonly status: number, mensagem: string) {
    super(mensagem);
  }
}

/** Corpo do POST: vazio vale como "copiar a vigente"; JSON inválido ou grande demais é 400. */
async function corpoDoPost(req: NextRequest): Promise<{ ok: true; valor: unknown } | { ok: false }> {
  const texto = await req.text();
  if (texto.length > 1_000_000) return { ok: false };
  if (!texto.trim()) return { ok: true, valor: {} };
  try {
    return { ok: true, valor: JSON.parse(texto) };
  } catch {
    return { ok: false };
  }
}

export async function POST(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrada();
  const corpo = await corpoDoPost(req);
  if (!corpo.ok) return erroValidacao("Corpo da requisição inválido.");
  const v = rascunhoCriarSchema.safeParse(corpo.valor);
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  try {
    const r = await prisma.$transaction(async (tx) => {
      if (!(await travarPolitica(tx, id.data))) return null;
      const politica = await tx.politica.findUniqueOrThrow({ where: { id: id.data }, select: { codigo: true, versoes: { orderBy: { numero: "desc" }, select: { numero: true, status: true, conteudo: true } } } });
      if (politica.versoes.some((x) => x.status === "RASCUNHO")) throw new Recusa(409, "Já existe um rascunho desta política.");
      const vigente = politica.versoes.find((x) => x.status === "VIGENTE");
      const conteudo = v.data.conteudo ?? vigente?.conteudo;
      if (!conteudo) throw new Recusa(400, "Informe o texto do rascunho.");
      const numero = (politica.versoes[0]?.numero ?? 0) + 1;
      const criado = await tx.versaoPolitica.create({
        data: { politicaId: id.data, numero, conteudo, resumoMudancas: v.data.resumoMudancas ?? null, autoresIds: [sessao.usuario.id], criadoPorId: sessao.usuario.id },
        select: { numero: true, hash: true },
      });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "POLITICA_RASCUNHO", detalhes: `Abriu o rascunho da versão ${numero} da política ${politica.codigo}.`, ip: obterIp(req) } });
      return criado;
    });
    if (!r) return naoEncontrada();
    return NextResponse.json({ success: true, data: r }, { status: 201 });
  } catch (erro: unknown) {
    if (erro instanceof Recusa) return recusa(erro.status, erro.message);
    if ((erro as { code?: string })?.code === "P2002") return recusa(409, "Já existe um rascunho desta política.");
    return erroInterno("POST /api/politicas/:id/rascunho", erro, "Erro ao criar o rascunho.");
  }
}

export async function PUT(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrada();
  const v = rascunhoEditarSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  try {
    const r = await prisma.$transaction(async (tx) => {
      const rascunho = await travarRascunho(tx, id.data);
      if (!rascunho) return null;
      const atual = await tx.versaoPolitica.findUniqueOrThrow({ where: { id: rascunho.id }, select: { autoresIds: true, numero: true, politica: { select: { codigo: true } } } });
      const salvo = await tx.versaoPolitica.update({
        where: { id: rascunho.id },
        data: {
          conteudo: v.data.conteudo,
          resumoMudancas: v.data.resumoMudancas ?? null,
          // Quem edita vira autor: não aprova esta versão (segregação de funções).
          autoresIds: atual.autoresIds.includes(sessao.usuario.id) ? atual.autoresIds : [...atual.autoresIds, sessao.usuario.id],
          atualizadoEm: await agoraDoBanco(tx),
        },
        select: { numero: true, hash: true },
      });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "POLITICA_RASCUNHO_EDITADO", detalhes: `Editou o rascunho da versão ${atual.numero} da política ${atual.politica.codigo}.`, ip: obterIp(req) } });
      return salvo;
    });
    if (!r) return recusa(404, "Esta política não tem rascunho.");
    return NextResponse.json({ success: true, data: r });
  } catch (erro) {
    if (codigoRegraBanco(erro)) return recusa(409, MUDOU);
    return erroInterno("PUT /api/politicas/:id/rascunho", erro, "Erro ao salvar o rascunho.");
  }
}

export async function DELETE(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrada();
  try {
    const r = await prisma.$transaction(async (tx) => {
      const rascunho = await travarRascunho(tx, id.data);
      if (!rascunho) return null;
      const atual = await tx.versaoPolitica.findUniqueOrThrow({ where: { id: rascunho.id }, select: { numero: true, politica: { select: { codigo: true } } } });
      // O banco também só deixa apagar se ainda for rascunho.
      await tx.versaoPolitica.delete({ where: { id: rascunho.id } });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "POLITICA_RASCUNHO_DESCARTADO", detalhes: `Descartou o rascunho da versão ${atual.numero} da política ${atual.politica.codigo}.`, ip: obterIp(req) } });
      return atual;
    });
    if (!r) return recusa(404, "Esta política não tem rascunho.");
    return new NextResponse(null, { status: 204 });
  } catch (erro) {
    if (codigoRegraBanco(erro)) return recusa(409, MUDOU);
    return erroInterno("DELETE /api/politicas/:id/rascunho", erro, "Erro ao descartar o rascunho.");
  }
}
