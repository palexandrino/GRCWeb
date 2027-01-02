// src/app/api/auditor/amostras/route.ts
//
// POST { controleId, tamanho, periodoInicio?, periodoFim?, prazo }: sorteio reprodutível. A semente vem
// de crypto.randomBytes; o banco calcula a população (evidências aprovadas do controle no período), o
// hash dela e os itens (os n menores SHA-256(semente:id)). Na mesma transação abre o pedido que lista os
// itens sorteados. Amostra não muda nem se apaga.
import { randomBytes } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { primeiraMensagem } from "@/lib/validacao";
import { consumir } from "@/lib/rate-limit";
import { amostraCriarSchema } from "@/lib/auditoria-externa";
import { exigirAuditorExterno, violouRegraAuditoria } from "@/lib/auditoria-externa-servidor";
import { obterIp } from "@/lib/ip";

const dataBr = (d: Date) => d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

export async function POST(req: NextRequest) {
  const ctx = await exigirAuditorExterno(req);
  if (!ctx.ok) return ctx.resposta;
  const limite = await consumir(`auditor:amostra:${ctx.usuario.id}`, 30, 60 * 60_000);
  if (!limite.permitido) return NextResponse.json({ success: false, message: "Muitos sorteios em sequência. Tente novamente mais tarde." }, { status: 429 });
  const v = amostraCriarSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  const { auditoria } = ctx;
  const periodoInicio = v.data.periodoInicio ?? auditoria.periodoInicio;
  const periodoFim = v.data.periodoFim ?? auditoria.periodoFim;
  try {
    const r = await prisma.$transaction(async (tx) => {
      const amostra = await tx.amostraAuditoria.create({
        data: { auditoriaId: auditoria.id, controleId: v.data.controleId, periodoInicio, periodoFim, semente: randomBytes(32).toString("hex"), tamanhoSolicitado: v.data.tamanho, criadoPorId: ctx.usuario.id },
        select: { id: true, numero: true, controleNome: true, tamanhoPopulacao: true, tamanhoAmostra: true, itensIds: true, hashPopulacao: true },
      });
      const itens = await tx.evidencia.findMany({ where: { id: { in: amostra.itensIds } }, select: { id: true, nomeArquivo: true, dataUpload: true, periodoReferencia: true } });
      const porId = new Map(itens.map((e) => [e.id, e]));
      const lista = amostra.itensIds.map((id, i) => {
        const e = porId.get(id);
        return `${i + 1}. ${e ? `${e.nomeArquivo} (enviada em ${dataBr(e.dataUpload)}${e.periodoReferencia ? `, período ${e.periodoReferencia}` : ""})` : id}`;
      });
      const descricao = [
        `Amostra ${amostra.numero}: ${amostra.tamanhoAmostra} de ${amostra.tamanhoPopulacao} evidência(s) aprovada(s) do controle "${amostra.controleNome}" entre ${dataBr(periodoInicio)} e ${dataBr(periodoFim)}.`,
        "Para cada item, apresentar a evidência da execução do controle e o registro de revisão/aprovação:",
        ...lista,
        `Hash da população (SHA-256): ${amostra.hashPopulacao}`,
      ].join("\n").slice(0, 4000);
      const pedido = await tx.pedidoEvidencia.create({
        data: { auditoriaId: auditoria.id, titulo: `Amostra ${amostra.numero} — ${amostra.controleNome}`.slice(0, 200), descricao, amostraId: amostra.id, prazo: v.data.prazo, criadoPorId: ctx.usuario.id },
        select: { numero: true },
      });
      await tx.logAtividade.create({
        data: { usuarioId: ctx.usuario.id, acao: "AUDITOR_AMOSTRA_SORTEADA", detalhes: `Auditor externo sorteou a amostra ${amostra.numero} (${amostra.tamanhoAmostra} de ${amostra.tamanhoPopulacao}) do controle "${amostra.controleNome}" na auditoria ${auditoria.codigo}; pedido ${pedido.numero} aberto.`, ip: obterIp(req) },
      });
      return { numero: amostra.numero, pedido: pedido.numero, tamanhoAmostra: amostra.tamanhoAmostra, tamanhoPopulacao: amostra.tamanhoPopulacao };
    });
    return NextResponse.json({ success: true, data: r }, { status: 201 });
  } catch (erro) {
    const regra = violouRegraAuditoria(erro);
    if (regra) return NextResponse.json({ success: false, message: regra }, { status: 409 });
    return erroInterno("POST /api/auditor/amostras", erro, "Erro ao sortear a amostra.");
  }
}
