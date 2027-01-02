// src/app/api/ativos/[id]/route.ts
//
// GET: ativo com riscos, controles e incidentes (todos os perfis; fornecedor e incidentes só para
// ADMIN e AUDITOR). PUT: dados, vínculos e BIA (a BIA vale por 365 dias e guarda quem a revisou), com
// o valor antigo e o novo no log. DELETE: só ativo sem incidente (ADMIN); os demais se desativam.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, GESTAO, LEITURA, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { ativoAtualizarSchema, biaVencida, criticidadeDaBia } from "@/lib/ativos";
import { agoraDoBanco } from "@/lib/soa-consulta";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };
const naoEncontrado = () => NextResponse.json({ success: false, message: "Ativo não encontrado." }, { status: 404 });

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();
  const gestao = GESTAO.includes(sessao.usuario.role);
  try {
    const [a, agora] = await Promise.all([
      prisma.ativo.findUnique({
        where: { id: id.data },
        omit: { criadoPorId: true, biaRevisadaPorId: true, fornecedorId: true },
        include: {
          fornecedor: { select: { id: true, nome: true } },
          biaRevisadaPor: { select: { nome: true } },
          riscos: { select: { risco: { select: { id: true, titulo: true } } } },
          controles: { select: { controle: { select: { id: true, nome: true } } } },
          incidentes: { select: { incidente: { select: { id: true, codigo: true, titulo: true, status: true, severidade: true } } } },
        },
      }),
      agoraDoBanco(prisma),
    ]);
    if (!a) return naoEncontrado();
    const { fornecedor, biaRevisadaPor, riscos, controles, incidentes, ...dados } = a;
    return NextResponse.json({
      success: true,
      data: {
        ...dados,
        ...(gestao && { fornecedor, incidentes: incidentes.map((x) => x.incidente) }),
        biaRevisadaPor: biaRevisadaPor?.nome ?? null,
        riscos: riscos.map((x) => x.risco),
        controles: controles.map((x) => x.controle),
        criticidade: criticidadeDaBia(a),
        biaVencida: biaVencida(a.biaRevisadaEm, agora),
      },
    });
  } catch (erro) {
    return erroInterno("GET /api/ativos/:id", erro, "Erro ao buscar o ativo.");
  }
}

const curto = (v: unknown) => (v === null || v === undefined || v === "" ? "vazio" : `"${String(v).replace(/\s+/g, " ").slice(0, 120)}"`);

export async function PUT(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();
  const v = ativoAtualizarSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  const { riscosIds, controlesIds, bia, ...dados } = v.data;
  try {
    const r = await prisma.$transaction(async (tx) => {
      const travado = await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Ativo" WHERE "id" = ${id.data} FOR UPDATE`;
      if (!travado.length) return null;
      const antes = await tx.ativo.findUniqueOrThrow({ where: { id: id.data }, include: { riscos: { select: { riscoId: true } }, controles: { select: { controleId: true } } } });
      if (dados.fornecedorId && !(await tx.fornecedor.findUnique({ where: { id: dados.fornecedorId }, select: { id: true } }))) throw Object.assign(new Error("vinculo"), { code: "VINCULO" });
      const mudancas: string[] = [];
      for (const [k, novo] of Object.entries(dados)) {
        if (novo === undefined) continue;
        const velho = (antes as Record<string, unknown>)[k];
        if (velho !== novo) mudancas.push(`${k} de ${curto(velho)} para ${curto(novo)}`);
      }
      const agora = await agoraDoBanco(tx);
      if (bia) {
        const anterior = antes.biaRevisadaEm ? `RTO ${antes.rtoHoras} h, RPO ${antes.rpoHoras} h, impactos ${antes.impactoFinanceiro}/${antes.impactoOperacional}/${antes.impactoLegal}/${antes.impactoReputacional}` : "sem BIA";
        mudancas.push(`BIA de (${anterior}) para (RTO ${bia.rtoHoras} h, RPO ${bia.rpoHoras} h, impactos ${bia.impactoFinanceiro}/${bia.impactoOperacional}/${bia.impactoLegal}/${bia.impactoReputacional})`);
      }
      if (riscosIds) {
        const unicos = [...new Set(riscosIds)];
        if (unicos.length && (await tx.risco.count({ where: { id: { in: unicos } } })) !== unicos.length) throw Object.assign(new Error("vinculo"), { code: "VINCULO" });
        const antigos = new Set(antes.riscos.map((x) => x.riscoId));
        if (unicos.length !== antigos.size || unicos.some((x) => !antigos.has(x))) mudancas.push(`riscos ligados: ${unicos.length}`);
        await tx.ativoRisco.deleteMany({ where: { ativoId: id.data } });
        if (unicos.length) await tx.ativoRisco.createMany({ data: unicos.map((riscoId) => ({ ativoId: id.data, riscoId })) });
      }
      if (controlesIds) {
        const unicos = [...new Set(controlesIds)];
        if (unicos.length && (await tx.controle.count({ where: { id: { in: unicos } } })) !== unicos.length) throw Object.assign(new Error("vinculo"), { code: "VINCULO" });
        const antigos = new Set(antes.controles.map((x) => x.controleId));
        if (unicos.length !== antigos.size || unicos.some((x) => !antigos.has(x))) mudancas.push(`controles ligados: ${unicos.length}`);
        await tx.ativoControle.deleteMany({ where: { ativoId: id.data } });
        if (unicos.length) await tx.ativoControle.createMany({ data: unicos.map((controleId) => ({ ativoId: id.data, controleId })) });
      }
      const a = await tx.ativo.update({
        where: { id: id.data },
        data: { ...dados, ...(bia && { ...bia, biaRevisadaEm: agora, biaRevisadaPorId: sessao.usuario.id }), atualizadoEm: agora },
        select: { id: true, codigo: true },
      });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: bia ? "ATIVO_BIA_REVISADA" : "ATIVO_ATUALIZADO", detalhes: `Atualizou o ativo ${a.codigo}: ${mudancas.length ? mudancas.join("; ") : "sem mudança efetiva"}.`.slice(0, 2000), ip: obterIp(req) } });
      return a;
    });
    if (!r) return naoEncontrado();
    return NextResponse.json({ success: true, data: r });
  } catch (erro: unknown) {
    const codigo = (erro as { code?: string })?.code;
    if (codigo === "VINCULO" || codigo === "P2003") return erroValidacao("Algum risco, controle ou fornecedor informado não existe.");
    return erroInterno("PUT /api/ativos/:id", erro, "Erro ao atualizar o ativo.");
  }
}

export async function DELETE(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();
  try {
    const a = await prisma.ativo.findUnique({ where: { id: id.data }, select: { codigo: true, _count: { select: { incidentes: true } } } });
    if (!a) return naoEncontrado();
    if (a._count.incidentes > 0) return NextResponse.json({ success: false, message: "Ativo ligado a incidente não se exclui (o registro do incidente é guardado por cinco anos): desative-o." }, { status: 409 });
    await prisma.$transaction([
      prisma.ativo.delete({ where: { id: id.data } }),
      prisma.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "ATIVO_EXCLUIDO", detalhes: `Excluiu o ativo ${a.codigo}.`, ip: obterIp(req) } }),
    ]);
    return new NextResponse(null, { status: 204 });
  } catch (erro: unknown) {
    if ((erro as { code?: string })?.code === "P2003") return NextResponse.json({ success: false, message: "Ativo ligado a incidente não se exclui: desative-o." }, { status: 409 });
    return erroInterno("DELETE /api/ativos/:id", erro, "Erro ao excluir o ativo.");
  }
}
