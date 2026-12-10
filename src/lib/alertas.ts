// src/lib/alertas.ts
//
// Motor de alertas por e-mail de controles vencidos ou próximos do vencimento.
// Usado pelo cron (com CRON_SECRET) e pelo disparo manual do painel admin (com sessão ADMIN).
import nodemailer from "nodemailer";
import { prisma } from "./prisma";
import { decifrar } from "./cripto";
import { escaparHtml } from "./html";

export type ResultadoAlertas = { mensagem: string; controlesAvaliados: number; mensagensDespachadas: number };

function corpoEmail(nome: string, descricao: string | null, prazo: Date, diasRestantes: number): { assunto: string; html: string } {
  const vencido = diasRestantes < 0;
  const dias = Math.abs(diasRestantes);
  const nomeSeguro = escaparHtml(nome);
  const descricaoSegura = escaparHtml(descricao || "Sem descrição fornecida.");
  const prazoTexto = prazo.toLocaleDateString("pt-BR");
  // O assunto é texto puro: remove quebras de linha para não injetar cabeçalhos
  const nomeAssunto = nome.replace(/[\r\n]+/g, " ").slice(0, 120);

  const cor = vencido ? "#dc2626" : "#ea580c";
  const titulo = vencido ? "Ação requerida: controle vencido" : "Revisão de controle próxima";
  const situacao = vencido
    ? `<strong style="color:${cor}">${dias} ${dias === 1 ? "dia" : "dias"} de atraso</strong>`
    : `restam ${dias} ${dias === 1 ? "dia" : "dias"}`;

  return {
    assunto: vencido ? `GRCWeb: controle vencido (${nomeAssunto})` : `GRCWeb: revisão de controle próxima (${nomeAssunto})`,
    html: `
      <div style="font-family:sans-serif;max-width:600px;color:#1e293b;line-height:1.6;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden">
        <div style="background-color:${cor};padding:16px;text-align:center">
          <h2 style="color:#ffffff;margin:0;font-size:18px">${titulo}</h2>
        </div>
        <div style="padding:24px;background-color:#ffffff">
          <p>Olá, responsável pelo controle.</p>
          <div style="border-left:4px solid ${cor};padding:12px 15px;margin:20px 0;background:#f8fafc">
            <p style="margin:0 0 8px 0"><strong>Controle:</strong> ${nomeSeguro}</p>
            <p style="margin:0 0 8px 0"><strong>Descrição:</strong> ${descricaoSegura}</p>
            <p style="margin:0"><strong>Prazo:</strong> ${prazoTexto} (${situacao})</p>
          </div>
          <p>Acesse a plataforma de GRC, revise o procedimento e anexe as evidências.</p>
          <p style="font-size:11px;color:#94a3b8;text-align:center;margin-top:30px">Mensagem automática do GRCWeb.</p>
        </div>
      </div>`,
  };
}

export async function dispararAlertas(): Promise<ResultadoAlertas> {
  const config = await prisma.configNotificacao.findUnique({ where: { id: "global_notification" } });
  if (!config || !config.notificacaoAtiva || !config.smtpServidor || !config.smtpUsuario) {
    return { mensagem: "O envio de e-mails está desativado ou não configurado.", controlesAvaliados: 0, mensagensDespachadas: 0 };
  }

  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const limite = new Date(hoje);
  limite.setDate(hoje.getDate() + 7);

  const controles = await prisma.controle.findMany({ where: { proximaRevisao: { lte: limite } }, orderBy: { proximaRevisao: "asc" } });
  if (controles.length === 0) {
    return { mensagem: "Nenhum controle vencido ou vencendo nos próximos 7 dias.", controlesAvaliados: 0, mensagensDespachadas: 0 };
  }

  const adicionais = (await prisma.destinatarioAdicional.findMany({ select: { email: true } })).map((a) => a.email.trim().toLowerCase());

  const transportador = nodemailer.createTransport({
    host: config.smtpServidor,
    port: config.smtpPorta,
    secure: config.smtpPorta === 465,
    requireTLS: config.smtpPorta !== 465, // nunca envia a senha sem TLS
    auth: { user: config.smtpUsuario, pass: decifrar(config.smtpSenha) ?? "" },
  });

  let enviados = 0;
  for (const controle of controles) {
    const destino = controle.responsavelEmail?.trim().toLowerCase();
    if (!destino) continue;

    const prazo = new Date(controle.proximaRevisao);
    prazo.setHours(0, 0, 0, 0);
    const diasRestantes = Math.ceil((prazo.getTime() - hoje.getTime()) / 86_400_000);
    const { assunto, html } = corpoEmail(controle.nome, controle.descricao, prazo, diasRestantes);

    try {
      await transportador.sendMail({
        from: { name: process.env.NEXT_PUBLIC_APP_NAME || "Sistema GRC", address: config.smtpUsuario },
        to: destino,
        bcc: adicionais.length ? adicionais : undefined,
        subject: assunto,
        html,
      });
      enviados++;
    } catch (erro) {
      console.error(`[alertas] falha ao enviar o alerta do controle ${controle.id}:`, erro instanceof Error ? erro.message : erro);
    }
  }

  return { mensagem: "Processamento concluído.", controlesAvaliados: controles.length, mensagensDespachadas: enviados };
}
