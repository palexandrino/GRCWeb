// src/app/api/fornecedores/route.ts
//
// Riscos de fornecedores (TPRM), só ADMIN e AUDITOR: a gestão de terceiros é função da equipe de GRC,
// e o cadastro traz contato e dados do contrato.
// GET: fornecedores com a última avaliação, a reavaliação vencida e a avaliação aberta.
// POST: cadastra o fornecedor, com os riscos e os controles ligados.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { primeiraMensagem } from "@/lib/validacao";
import { fornecedorCriarSchema } from "@/lib/fornecedores";
import { resumoFornecedores } from "@/lib/fornecedores-servidor";
import { obterIp } from "@/lib/ip";

export async function GET(req: NextRequest) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  try {
    return NextResponse.json({ success: true, data: await resumoFornecedores() });
  } catch (erro) {
    return erroInterno("GET /api/fornecedores", erro, "Erro ao listar os fornecedores.");
  }
}

export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const v = fornecedorCriarSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  const { riscosIds, controlesIds, ...dados } = v.data;
  try {
    const f = await prisma.$transaction(async (tx) => {
      const riscos = [...new Set(riscosIds)];
      const controles = [...new Set(controlesIds)];
      if (riscos.length && (await tx.risco.count({ where: { id: { in: riscos } } })) !== riscos.length) throw Object.assign(new Error("vinculo"), { code: "VINCULO" });
      if (controles.length && (await tx.controle.count({ where: { id: { in: controles } } })) !== controles.length) throw Object.assign(new Error("vinculo"), { code: "VINCULO" });
      const criado = await tx.fornecedor.create({
        data: {
          ...dados,
          criadoPorId: sessao.usuario.id,
          riscos: { create: riscos.map((riscoId) => ({ riscoId })) },
          controles: { create: controles.map((controleId) => ({ controleId })) },
        },
        select: { id: true, nome: true, criticidade: true },
      });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "FORNECEDOR_CRIADO", detalhes: `Cadastrou o fornecedor "${criado.nome}" (criticidade ${criado.criticidade}).`, ip: obterIp(req) } });
      return criado;
    });
    return NextResponse.json({ success: true, data: f }, { status: 201 });
  } catch (erro: unknown) {
    const codigo = (erro as { code?: string })?.code;
    if (codigo === "P2002") return NextResponse.json({ success: false, message: "Já existe um fornecedor com esse CNPJ." }, { status: 409 });
    if (codigo === "VINCULO") return erroValidacao("Algum risco ou controle informado não existe.");
    return erroInterno("POST /api/fornecedores", erro, "Erro ao cadastrar o fornecedor.");
  }
}
