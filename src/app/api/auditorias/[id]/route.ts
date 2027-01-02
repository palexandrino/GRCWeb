// src/app/api/auditorias/[id]/route.ts
//
// GET: detalhe da auditoria para a equipe interna (escopo, auditores, pedidos, amostras).
// PUT: edita enquanto aberta (período auditado trava depois da primeira amostra, no banco).
// DELETE: só a auditoria que nunca teve acesso, pedido nem amostra.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { auditoriaAtualizarSchema, pedidoAtrasado } from "@/lib/auditoria-externa";
import { agoraDoBanco, SELECAO_PEDIDO_LISTA, travarAuditoria, violouRegraAuditoria } from "@/lib/auditoria-externa-servidor";
import { obterIp } from "@/lib/ip";

export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };
const naoEncontrada = () => NextResponse.json({ success: false, message: "Auditoria não encontrada." }, { status: 404 });

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrada();
  try {
    const [a, agora] = await Promise.all([
      prisma.auditoriaExterna.findUnique({
        where: { id: id.data },
        select: {
          id: true, codigo: true, titulo: true, empresaAuditora: true, tipo: true, status: true, observacoes: true, conclusao: true,
          periodoInicio: true, periodoFim: true, acessoInicio: true, acessoFim: true, criadoEm: true, encerradaEm: true,
          criadoPor: { select: { nome: true } },
          encerradaPor: { select: { nome: true } },
          normas: { select: { norma: { select: { id: true, nome: true } } }, orderBy: { norma: { nome: "asc" } } },
          acessos: {
            orderBy: { concedidoEm: "asc" },
            select: {
              id: true, concedidoEm: true, revogadoEm: true,
              usuario: { select: { id: true, nome: true, email: true, mfaAtivo: true } },
              concedidoPor: { select: { nome: true } },
              revogadoPor: { select: { nome: true } },
            },
          },
          amostras: {
            orderBy: { numero: "asc" },
            select: { id: true, numero: true, controleNome: true, periodoInicio: true, periodoFim: true, tamanhoPopulacao: true, tamanhoAmostra: true, hashPopulacao: true, criadoPorNome: true, criadoEm: true },
          },
          pedidos: { orderBy: { numero: "asc" }, select: SELECAO_PEDIDO_LISTA },
        },
      }),
      agoraDoBanco(prisma),
    ]);
    if (!a) return naoEncontrada();
    const { normas, pedidos, ...resto } = a;
    return NextResponse.json({
      success: true,
      agora,
      data: { ...resto, normas: normas.map((n) => n.norma), pedidos: pedidos.map((p) => ({ ...p, atrasado: pedidoAtrasado(p, agora) })) },
    });
  } catch (erro) {
    return erroInterno("GET /api/auditorias/:id", erro, "Erro ao carregar a auditoria.");
  }
}

export async function PUT(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrada();
  const v = auditoriaAtualizarSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  const { normaIds, ...dados } = v.data;
  const novas = [...new Set(normaIds)];
  try {
    if ((await prisma.norma.count({ where: { id: { in: novas } } })) !== novas.length) return erroValidacao("Norma do escopo não encontrada.");
    const r = await prisma.$transaction(async (tx) => {
      const atual = await travarAuditoria(tx, id.data);
      if (!atual) return "naoEncontrada" as const;
      if (atual.status !== "ABERTA") return "encerrada" as const;
      await tx.auditoriaExterna.update({ where: { id: id.data }, data: dados });
      const existentes = (await tx.auditoriaNorma.findMany({ where: { auditoriaId: id.data }, select: { normaId: true } })).map((n) => n.normaId);
      const retirar = existentes.filter((n) => !novas.includes(n));
      const incluir = novas.filter((n) => !existentes.includes(n));
      if (retirar.length) await tx.auditoriaNorma.deleteMany({ where: { auditoriaId: id.data, normaId: { in: retirar } } });
      if (incluir.length) await tx.auditoriaNorma.createMany({ data: incluir.map((normaId) => ({ auditoriaId: id.data, normaId })) });
      const a = await tx.auditoriaExterna.findUnique({ where: { id: id.data }, select: { codigo: true } });
      await tx.logAtividade.create({
        data: { usuarioId: sessao.usuario.id, acao: "AUDITORIA_EXTERNA_ATUALIZADA", detalhes: `Atualizou a auditoria ${a?.codigo} (escopo: ${incluir.length} norma(s) incluída(s), ${retirar.length} retirada(s)).`, ip: obterIp(req) },
      });
      return "ok" as const;
    });
    if (r === "naoEncontrada") return naoEncontrada();
    if (r === "encerrada") return NextResponse.json({ success: false, message: "Auditoria encerrada não muda." }, { status: 409 });
    return NextResponse.json({ success: true });
  } catch (erro) {
    const regra = violouRegraAuditoria(erro);
    if (regra) return NextResponse.json({ success: false, message: regra }, { status: 409 });
    return erroInterno("PUT /api/auditorias/:id", erro, "Erro ao atualizar a auditoria.");
  }
}

export async function DELETE(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrada();
  try {
    const a = await prisma.auditoriaExterna.findUnique({ where: { id: id.data }, select: { codigo: true } });
    if (!a) return naoEncontrada();
    await prisma.$transaction(async (tx) => {
      await tx.auditoriaExterna.delete({ where: { id: id.data } });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "AUDITORIA_EXTERNA_EXCLUIDA", detalhes: `Excluiu a auditoria ${a.codigo}, que não tinha acessos, pedidos nem amostras.`, ip: obterIp(req) } });
    });
    return NextResponse.json({ success: true });
  } catch (erro) {
    if (violouRegraAuditoria(erro)) return NextResponse.json({ success: false, message: "Auditoria com acessos, pedidos ou amostras fica registrada: encerre em vez de excluir." }, { status: 409 });
    return erroInterno("DELETE /api/auditorias/:id", erro, "Erro ao excluir a auditoria.");
  }
}
