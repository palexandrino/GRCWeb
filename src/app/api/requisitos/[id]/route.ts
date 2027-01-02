// src/app/api/requisitos/[id]/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, LEITURA, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, requisitoAtualizarSchema, primeiraMensagem } from "@/lib/validacao";
import { obterIp } from "@/lib/ip";
import { travarNorma } from "@/lib/soa-consulta";
import { ehTravaBiblioteca, normaDaBiblioteca, respostaTravaBiblioteca, TravaBiblioteca } from "@/lib/biblioteca/guarda";

type Contexto = { params: Promise<{ id: string }> };

const naoEncontrado = () => NextResponse.json({ success: false, message: "Requisito não encontrado." }, { status: 404 });

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();

  try {
    const requisito = await prisma.requisito.findUnique({
      where: { id: id.data },
      include: { norma: { select: { id: true, nome: true } } },
    });
    return requisito ? NextResponse.json({ success: true, data: requisito }) : naoEncontrado();
  } catch (erro) {
    return erroInterno("GET /api/requisitos/:id", erro, "Erro ao buscar requisito.");
  }
}

export async function PUT(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();

  const validacao = requisitoAtualizarSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));

  try {
    const requisito = await prisma.$transaction(async (tx) => {
      const atual = await tx.requisito.findUnique({ where: { id: id.data }, select: { normaId: true, codigo: true, descricao: true } });
      if (!atual) return null;
      // Trava as normas envolvidas: a mudança e uma aprovação da Declaração de Aplicabilidade não se cruzam.
      const envolvidas = [...new Set([atual.normaId, validacao.data.normaId].filter((x): x is string => Boolean(x)))].sort();
      for (const n of envolvidas) await travarNorma(tx, n);
      // Requisito da biblioteca não se edita, e nenhum requisito entra numa norma da biblioteca.
      for (const n of envolvidas) if (await normaDaBiblioteca(tx, n)) throw new TravaBiblioteca();
      const r = await tx.requisito.update({ where: { id: id.data }, data: validacao.data, include: { norma: { select: { id: true, nome: true } } } });
      // Mudou norma, código ou texto: o banco apaga a decisão da SoA (trigger) e o histórico
      // registra quem mexeu, nas duas normas quando o requisito muda de uma para outra.
      const moveu = r.normaId !== atual.normaId;
      if (moveu || r.codigo !== atual.codigo || r.descricao !== atual.descricao) {
        const tipo = moveu ? "REQUISITO_MOVIDO" : "REQUISITO_ALTERADO";
        const normas = moveu ? [atual.normaId, r.normaId] : [r.normaId];
        await tx.historicoSoa.createMany({ data: normas.map((normaId) => ({ normaId, requisitoId: r.id, codigo: r.codigo, tipo, usuarioId: sessao.usuario.id })) });
      }
      await tx.logAtividade.create({
        data: { usuarioId: sessao.usuario.id, acao: "UPDATE_REQUISITO", detalhes: `Atualizou o requisito "${r.codigo}".`, ip: obterIp(req) },
      });
      return r;
    });
    if (!requisito) return naoEncontrado();
    return NextResponse.json({ success: true, data: requisito });
  } catch (erro: unknown) {
    const codigo = (erro as { code?: string })?.code;
    if (codigo === "P2025") return naoEncontrado();
    if (codigo === "P2002") return NextResponse.json({ success: false, message: "Já existe um Requisito com esse código nesta Norma." }, { status: 409 });
    if (codigo === "P2003") return NextResponse.json({ success: false, message: "A Norma informada não foi encontrada." }, { status: 404 });
    if (erro instanceof TravaBiblioteca || ehTravaBiblioteca(erro)) return respostaTravaBiblioteca();
    return erroInterno("PUT /api/requisitos/:id", erro, "Erro ao atualizar requisito.");
  }
}

export async function DELETE(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();

  try {
    const requisito = await prisma.$transaction(async (tx) => {
      const atual = await tx.requisito.findUnique({ where: { id: id.data }, select: { normaId: true } });
      if (!atual) return null;
      await travarNorma(tx, atual.normaId);
      if (await normaDaBiblioteca(tx, atual.normaId)) throw new TravaBiblioteca();
      const r = await tx.requisito.delete({ where: { id: id.data } });
      // O requisito some da Declaração de Aplicabilidade: quem excluiu não aprova a próxima versão.
      await tx.historicoSoa.create({ data: { normaId: r.normaId, requisitoId: r.id, codigo: r.codigo, tipo: "REQUISITO_EXCLUIDO", usuarioId: sessao.usuario.id } });
      await tx.logAtividade.create({
        data: { usuarioId: sessao.usuario.id, acao: "DELETE_REQUISITO", detalhes: `Excluiu o requisito "${r.codigo}".`, ip: obterIp(req) },
      });
      return r;
    });
    if (!requisito) return naoEncontrado();
    return new NextResponse(null, { status: 204 });
  } catch (erro: unknown) {
    if ((erro as { code?: string })?.code === "P2025") return naoEncontrado();
    if (erro instanceof TravaBiblioteca || ehTravaBiblioteca(erro)) return respostaTravaBiblioteca();
    return erroInterno("DELETE /api/requisitos/:id", erro, "Erro ao excluir requisito.");
  }
}
