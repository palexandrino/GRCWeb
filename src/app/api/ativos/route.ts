// src/app/api/ativos/route.ts
//
// Inventário de ativos com BIA. GET: todos os perfis (o fornecedor que hospeda o ativo só para ADMIN e
// AUDITOR, como o resto do TPRM). POST: ADMIN e AUDITOR, com a BIA opcional no cadastro.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, LEITURA, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { primeiraMensagem } from "@/lib/validacao";
import { ativoCriarSchema, biaVencida, criticidadeDaBia } from "@/lib/ativos";
import { agoraDoBanco } from "@/lib/soa-consulta";
import { obterIp } from "@/lib/ip";

export async function GET(req: NextRequest) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;
  const gestao = GESTAO.includes(sessao.usuario.role);
  try {
    const [ativos, agora] = await Promise.all([
      prisma.ativo.findMany({
        orderBy: [{ ativo: "desc" }, { codigo: "asc" }],
        omit: { criadoPorId: true, biaRevisadaPorId: true, fornecedorId: true },
        include: { fornecedor: { select: { id: true, nome: true } }, _count: { select: { riscos: true, controles: true, incidentes: true } } },
      }),
      agoraDoBanco(prisma),
    ]);
    return NextResponse.json({
      success: true,
      data: ativos.map(({ fornecedor, _count, ...a }) => ({
        ...a,
        // Fornecedor e incidentes ligados só para ADMIN e AUDITOR.
        _count: gestao ? _count : { riscos: _count.riscos, controles: _count.controles },
        ...(gestao && { fornecedor }),
        criticidade: criticidadeDaBia(a),
        biaVencida: biaVencida(a.biaRevisadaEm, agora),
      })),
    });
  } catch (erro) {
    return erroInterno("GET /api/ativos", erro, "Erro ao listar os ativos.");
  }
}

export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const v = ativoCriarSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  const { riscosIds, controlesIds, bia, ...dados } = v.data;
  try {
    const a = await prisma.$transaction(async (tx) => {
      const riscos = [...new Set(riscosIds)];
      const controles = [...new Set(controlesIds)];
      if (riscos.length && (await tx.risco.count({ where: { id: { in: riscos } } })) !== riscos.length) throw Object.assign(new Error("vinculo"), { code: "VINCULO" });
      if (controles.length && (await tx.controle.count({ where: { id: { in: controles } } })) !== controles.length) throw Object.assign(new Error("vinculo"), { code: "VINCULO" });
      if (dados.fornecedorId && !(await tx.fornecedor.findUnique({ where: { id: dados.fornecedorId }, select: { id: true } }))) throw Object.assign(new Error("vinculo"), { code: "VINCULO" });
      const agora = await agoraDoBanco(tx);
      const criado = await tx.ativo.create({
        data: {
          ...dados,
          ...(bia && { ...bia, biaRevisadaEm: agora, biaRevisadaPorId: sessao.usuario.id }),
          criadoPorId: sessao.usuario.id,
          riscos: { create: riscos.map((riscoId) => ({ riscoId })) },
          controles: { create: controles.map((controleId) => ({ controleId })) },
        },
        select: { id: true, codigo: true, nome: true },
      });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "ATIVO_CRIADO", detalhes: `Cadastrou o ativo ${criado.codigo} "${criado.nome}"${bia ? ` com BIA (RTO ${bia.rtoHoras} h, RPO ${bia.rpoHoras} h)` : ""}.`, ip: obterIp(req) } });
      return criado;
    });
    return NextResponse.json({ success: true, data: a }, { status: 201 });
  } catch (erro: unknown) {
    const codigo = (erro as { code?: string })?.code;
    if (codigo === "P2002") return NextResponse.json({ success: false, message: "Já existe um ativo com esse código." }, { status: 409 });
    if (codigo === "VINCULO" || codigo === "P2003") return erroValidacao("Algum risco, controle ou fornecedor informado não existe.");
    return erroInterno("POST /api/ativos", erro, "Erro ao cadastrar o ativo.");
  }
}
