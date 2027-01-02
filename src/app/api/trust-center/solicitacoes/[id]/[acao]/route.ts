// src/app/api/trust-center/solicitacoes/[id]/[acao]/route.ts
//
// POST { motivo?, validadeDias?, maxDownloads? } (ADMIN e AUDITOR): aprovar, recusar ou revogar um pedido
// de acesso sob NDA. Na aprovação o servidor gera o token (256 bits), grava só o SHA-256 e manda o link por
// e-mail; sem SMTP configurado, o link volta na resposta uma única vez para ser enviado por outro canal.
// O banco confere quem decide, a transição e o prazo (até 30 dias).
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { obterMensageiro } from "@/lib/email";
import { origemEsperada } from "@/lib/origem";
import { ACOES_SOLICITACAO, decisaoSolicitacaoSchema, type AcaoSolicitacao } from "@/lib/trust";
import { agoraDoBanco, carregarConfig, corpoEmailAcesso, gerarToken, violouRegraTrust } from "@/lib/trust-servidor";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string; acao: string }> };
const naoEncontrada = () => NextResponse.json({ success: false, message: "Solicitação não encontrada." }, { status: 404 });

export async function POST(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const p = await params;
  const id = idSchema.safeParse(p.id);
  if (!id.success || !(ACOES_SOLICITACAO as readonly string[]).includes(p.acao)) return naoEncontrada();
  const acao = p.acao as AcaoSolicitacao;
  const v = decisaoSolicitacaoSchema.safeParse((await lerJson(req)) ?? {});
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  if (acao === "recusar" && !v.data.motivo) return erroValidacao("Informe o motivo da recusa.");
  try {
    const s = await prisma.solicitacaoTrust.findUnique({ where: { id: id.data }, select: { status: true, nome: true, email: true, documentos: { select: { documento: { select: { titulo: true } } } } } });
    if (!s) return naoEncontrada();
    const ip = obterIp(req);

    if (acao === "aprovar") {
      if (s.status !== "PENDENTE") return NextResponse.json({ success: false, message: "Só pedido pendente é aprovado." }, { status: 409 });
      const [config, agora] = await Promise.all([carregarConfig(), agoraDoBanco(prisma)]);
      const dias = v.data.validadeDias ?? config.validadeLinkDias;
      const maxDownloads = v.data.maxDownloads ?? config.maxDownloads;
      const expiraEm = new Date(agora.getTime() + dias * 86_400_000);
      const { token, hash } = gerarToken();
      await prisma.$transaction(async (tx) => {
        await tx.solicitacaoTrust.update({ where: { id: id.data, status: "PENDENTE" }, data: { status: "APROVADA", decididoPorId: sessao.usuario.id, decididoEm: agora, motivoDecisao: v.data.motivo ?? null, tokenHash: hash, expiraEm, maxDownloads } });
        await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "TRUST_SOLICITACAO_APROVADA", detalhes: `Aprovou o pedido ${id.data} sob NDA (${s.documentos.length} documento(s), ${dias} dia(s), até ${maxDownloads} download(s)).`, ip } });
      });
      const link = `${origemEsperada(req.url)}/trust/acesso#${token}`;
      let enviado = false;
      try {
        const mensageiro = await obterMensageiro();
        if (mensageiro) {
          const sistema = await prisma.configuracaoSistema.findUnique({ where: { id: "global_config" }, select: { nomeEmpresa: true } });
          const email = corpoEmailAcesso({ nome: s.nome, empresaSistema: sistema?.nomeEmpresa ?? "GRCWeb", link, expiraEm, maxDownloads, documentos: s.documentos.map((d) => d.documento.titulo) });
          await mensageiro.enviar(s.email, email.assunto, email.html);
          enviado = true;
        }
      } catch {
        enviado = false; // o link volta na resposta para envio por outro canal
      }
      await prisma.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: enviado ? "TRUST_LINK_ENVIADO" : "TRUST_LINK_EXIBIDO", detalhes: enviado ? `Link do pedido ${id.data} enviado por e-mail.` : `Link do pedido ${id.data} exibido uma vez para envio manual (SMTP indisponível).`, ip } });
      return NextResponse.json({ success: true, data: { enviado, link: enviado ? null : link, expiraEm, maxDownloads } });
    }

    if (acao === "recusar") {
      if (s.status !== "PENDENTE") return NextResponse.json({ success: false, message: "Só pedido pendente é recusado." }, { status: 409 });
      await prisma.$transaction(async (tx) => {
        await tx.solicitacaoTrust.update({ where: { id: id.data, status: "PENDENTE" }, data: { status: "RECUSADA", decididoPorId: sessao.usuario.id, decididoEm: new Date(), motivoDecisao: v.data.motivo } });
        await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "TRUST_SOLICITACAO_RECUSADA", detalhes: `Recusou o pedido ${id.data} sob NDA.`, ip } });
      });
      return NextResponse.json({ success: true });
    }

    if (s.status !== "APROVADA") return NextResponse.json({ success: false, message: "Só link aprovado é revogado." }, { status: 409 });
    await prisma.$transaction(async (tx) => {
      await tx.solicitacaoTrust.update({ where: { id: id.data, status: "APROVADA" }, data: { status: "REVOGADA", revogadoPorId: sessao.usuario.id, revogadoEm: new Date() } });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "TRUST_LINK_REVOGADO", detalhes: `Revogou o link do pedido ${id.data}.`, ip } });
    });
    return NextResponse.json({ success: true });
  } catch (erro) {
    if ((erro as { code?: string })?.code === "P2025") return NextResponse.json({ success: false, message: "A solicitação mudou enquanto você decidia. Recarregue." }, { status: 409 });
    const regra = violouRegraTrust(erro);
    if (regra) return NextResponse.json({ success: false, message: regra }, { status: 409 });
    return erroInterno("POST /api/trust-center/solicitacoes/:id/:acao", erro, "Erro ao registrar a decisão.");
  }
}
