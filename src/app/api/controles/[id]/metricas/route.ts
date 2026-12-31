// src/app/api/controles/[id]/metricas/route.ts
//
// Métricas do GovernorWeb mapeadas no controle, com o limiar que o GRCWeb usa para julgar.
// GET: qualquer perfil. POST: AUDITOR e ADMIN.
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, LEITURA, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { SEVERIDADES } from "@/lib/achados";
import { CODIGO_METRICA, OPERADORES_LIMIAR } from "@/lib/governorweb";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };

const naoEncontrado = () => NextResponse.json({ success: false, message: "Controle não encontrado." }, { status: 404 });

const mapeamentoSchema = z.strictObject({
  codigo: z.string().trim().regex(CODIGO_METRICA, "Código de métrica inválido."),
  operador: z.enum(OPERADORES_LIMIAR),
  limiar: z.number().finite().min(-1e12).max(1e12),
  severidadeDesvio: z.enum(SEVERIDADES).default("ALTA"),
});

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();
  try {
    const mapeamentos = await prisma.metricaControle.findMany({
      where: { controleId: id.data, ativo: true },
      orderBy: { criadoEm: "asc" },
      include: { leituras: { orderBy: { lidoEm: "desc" }, take: 10 } },
    });
    return NextResponse.json({ success: true, data: mapeamentos });
  } catch (erro) {
    return erroInterno("GET /api/controles/:id/metricas", erro);
  }
}

export async function POST(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();
  const v = mapeamentoSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  try {
    const controle = await prisma.controle.findUnique({ where: { id: id.data }, select: { id: true, nome: true } });
    if (!controle) return naoEncontrado();
    // Só métrica do catálogo sincronizado (sem catálogo, sincronize antes).
    const integracao = await prisma.integracaoGovernorWeb.findUnique({ where: { id: "governorweb" }, select: { catalogo: true } });
    const catalogo = Array.isArray(integracao?.catalogo) ? (integracao.catalogo as { codigo?: unknown }[]) : null;
    if (!catalogo) return erroValidacao("Sincronize com o GovernorWeb antes de mapear métricas (Administração → Integrações).");
    if (!catalogo.some((m) => m?.codigo === v.data.codigo)) return erroValidacao("Métrica fora do catálogo do GovernorWeb.");
    const criado = await prisma.$transaction(async (tx) => {
      // Mapeamento desativado antes volta a valer com o novo limiar (as leituras antigas ficam).
      const existente = await tx.metricaControle.findUnique({ where: { controleId_codigo: { controleId: controle.id, codigo: v.data.codigo } } });
      if (existente?.ativo) throw Object.assign(new Error("duplicado"), { code: "P2002" });
      const m = existente
        ? await tx.metricaControle.update({ where: { id: existente.id }, data: { ...v.data, ativo: true, desativadoEm: null } })
        : await tx.metricaControle.create({ data: { ...v.data, controleId: controle.id, criadoPorId: sessao.usuario.id } });
      await tx.logAtividade.create({
        data: { usuarioId: sessao.usuario.id, acao: "METRICA_MAPEADA", detalhes: `Mapeou ${v.data.codigo} (${v.data.operador} ${v.data.limiar}) no controle "${controle.nome}".`, ip: obterIp(req) },
      });
      return m;
    });
    return NextResponse.json({ success: true, data: criado }, { status: 201 });
  } catch (erro: unknown) {
    if ((erro as { code?: string })?.code === "P2002") return NextResponse.json({ success: false, message: "Esta métrica já está mapeada neste controle." }, { status: 409 });
    return erroInterno("POST /api/controles/:id/metricas", erro);
  }
}
