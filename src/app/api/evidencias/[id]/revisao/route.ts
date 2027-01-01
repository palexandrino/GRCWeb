// src/app/api/evidencias/[id]/revisao/route.ts
//
// Revisão de evidência com segregação de funções (controle de quatro olhos):
// - só AUDITOR ou ADMIN revisa;
// - quem enviou não aprova nem rejeita o próprio envio
//   (exceção opcional para ADMIN em equipes de uma pessoa: EVIDENCIA_AUTOAPROVACAO=true, registrada no log);
// - só evidências EM_ANALISE podem ser revisadas, e a troca de status é condicional para evitar
//   duas revisões simultâneas da mesma evidência.
// Ao aprovar, a evidência vira ATIVA, a vigente anterior vira SUBSTITUIDA e o prazo do controle é renovado.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, revisaoEvidenciaSchema, primeiraMensagem } from "@/lib/validacao";
import { permitirAutoaprovacao } from "@/lib/env";
import { obterIp } from "@/lib/ip";
import { notificarRevisao } from "@/lib/email";

export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };

class Conflito extends Error {}

export async function POST(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;

  const naoEncontrada = NextResponse.json({ success: false, message: "Evidência não encontrada." }, { status: 404 });
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrada;

  const validacao = revisaoEvidenciaSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));
  const { decisao, parecer } = validacao.data;

  try {
    const evidencia = await prisma.evidencia.findUnique({
      where: { id: id.data },
      include: { controle: { select: { id: true, nome: true, periodicidadeDias: true } }, revisaoImportada: { select: { encerradaEm: true } } },
    });
    if (!evidencia) return naoEncontrada;

    if (evidencia.status !== "EM_ANALISE") {
      return NextResponse.json({ success: false, message: "Esta evidência já foi revisada." }, { status: 409 });
    }

    const propria = evidencia.enviadoPorId === sessao.usuario.id;
    const autoaprovacao = propria && sessao.usuario.role === "ADMIN" && permitirAutoaprovacao();
    if (propria && !autoaprovacao) {
      return NextResponse.json(
        { success: false, message: "Segregação de funções: quem enviou a evidência não pode revisá-la. Peça a outro auditor ou administrador." },
        { status: 403 }
      );
    }

    // Revisão de acesso importada do GovernorWeb (v0.10.0): não substitui uma revisão mais recente já
    // aprovada, e o prazo do controle conta a partir do encerramento da revisão, não da aprovação.
    const importada = evidencia.revisaoImportada;
    if (decisao === "APROVAR" && importada) {
      const maisNova = await prisma.evidencia.findFirst({
        where: { controleId: evidencia.controleId, status: "ATIVA", revisaoImportada: { encerradaEm: { gt: importada.encerradaEm } } },
        select: { id: true },
      });
      if (maisNova) {
        return NextResponse.json({ success: false, message: "Já existe uma revisão de acesso mais recente aprovada neste controle. Rejeite esta ou registre o motivo num comentário." }, { status: 409 });
      }
    }

    const agora = new Date();
    const resultado = await prisma.$transaction(async (tx) => {
      const novoStatus = decisao === "APROVAR" ? "ATIVA" : "REJEITADA";

      // Troca condicional: se outra revisão chegou antes, nada é alterado
      const troca = await tx.evidencia.updateMany({
        where: { id: evidencia.id, status: "EM_ANALISE" },
        data: { status: novoStatus, revisadoPorId: sessao.usuario.id, revisadoEm: agora, parecer: parecer || null },
      });
      if (troca.count !== 1) throw new Conflito();

      let novaRevisao: Date | null = null;
      if (decisao === "APROVAR") {
        await tx.evidencia.updateMany({
          where: { controleId: evidencia.controleId, status: "ATIVA", id: { not: evidencia.id } },
          data: { status: "SUBSTITUIDA" },
        });
        const dias = Number(evidencia.controle.periodicidadeDias) || 30;
        novaRevisao = new Date(importada ? Math.min(importada.encerradaEm.getTime(), agora.getTime()) : agora.getTime());
        novaRevisao.setDate(novaRevisao.getDate() + dias);
        await tx.controle.update({ where: { id: evidencia.controleId }, data: { proximaRevisao: novaRevisao } });
      }

      await tx.comentarioEvidencia.create({
        data: {
          evidenciaId: evidencia.id,
          autorId: sessao.usuario.id,
          tipo: decisao === "APROVAR" ? "APROVACAO" : "REJEICAO",
          texto: parecer || "Evidência aprovada.",
        },
      });

      const acao = decisao === "APROVAR" ? (autoaprovacao ? "AUTOAPROVACAO_EVIDENCIA" : "APROVACAO_EVIDENCIA") : "REJEICAO_EVIDENCIA";
      const complemento =
        decisao === "APROVAR"
          ? ` Próxima revisão do controle em ${novaRevisao!.toLocaleDateString("pt-BR")}.${autoaprovacao ? " Aprovada pelo próprio remetente (EVIDENCIA_AUTOAPROVACAO ativo)." : ""}`
          : "";
      await tx.logAtividade.create({
        data: {
          usuarioId: sessao.usuario.id,
          acao,
          detalhes: `${decisao === "APROVAR" ? "Aprovou" : "Rejeitou"} a evidência "${evidencia.nomeArquivo}" do controle "${evidencia.controle.nome}".${complemento}`,
          ip: obterIp(req),
        },
      });

      return { status: novoStatus, proximaRevisao: novaRevisao };
    });

    // Avisa quem enviou (sem esperar o SMTP; falha de e-mail não desfaz a revisão)
    if (!propria && evidencia.enviadoPorId) {
      void prisma.usuario
        .findUnique({ where: { id: evidencia.enviadoPorId }, select: { email: true } })
        .then((remetente) =>
          remetente
            ? notificarRevisao(remetente.email, {
                decisao,
                nomeArquivo: evidencia.nomeArquivo,
                nomeControle: evidencia.controle.nome,
                parecer: parecer || null,
                nomeRevisor: sessao.usuario.nome,
              })
            : false
        )
        .catch(() => false);
    }

    return NextResponse.json({ success: true, data: resultado });
  } catch (erro) {
    if (erro instanceof Conflito) {
      return NextResponse.json({ success: false, message: "Esta evidência já foi revisada." }, { status: 409 });
    }
    return erroInterno("POST /api/evidencias/:id/revisao", erro, "Erro ao registrar a revisão.");
  }
}
