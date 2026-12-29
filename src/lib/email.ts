// src/lib/email.ts
//
// Envio de e-mail pelo SMTP configurado no painel (Admin > Notificações).
// A senha do SMTP fica cifrada no banco e nunca é enviada sem TLS.
import nodemailer from "nodemailer";
import { prisma } from "./prisma";
import { decifrar } from "./cripto";
import { escaparHtml } from "./html";

export type Mensageiro = { remetente: string; enviar: (para: string, assunto: string, html: string) => Promise<void> };

// Devolve null quando o envio está desligado ou incompleto
export async function obterMensageiro(): Promise<Mensageiro | null> {
  const config = await prisma.configNotificacao.findUnique({ where: { id: "global_notification" } });
  if (!config || !config.notificacaoAtiva || !config.smtpServidor || !config.smtpUsuario) return null;

  const transportador = nodemailer.createTransport({
    host: config.smtpServidor,
    port: config.smtpPorta,
    secure: config.smtpPorta === 465,
    requireTLS: config.smtpPorta !== 465, // nunca envia a senha sem TLS
    auth: { user: config.smtpUsuario, pass: decifrar(config.smtpSenha) ?? "" },
  });
  const remetente = config.smtpUsuario;
  const nome = process.env.NEXT_PUBLIC_APP_NAME || "Sistema GRC";

  return {
    remetente,
    async enviar(para, assunto, html) {
      // Assunto é texto puro: sem quebra de linha, para não injetar cabeçalhos
      await transportador.sendMail({ from: { name: nome, address: remetente }, to: para, subject: assunto.replace(/[\r\n]+/g, " ").slice(0, 200), html });
    },
  };
}

export type DadosRevisao = {
  decisao: "APROVAR" | "REJEITAR";
  nomeArquivo: string;
  nomeControle: string;
  parecer: string | null;
  nomeRevisor: string;
};

export function corpoEmailRevisao(d: DadosRevisao): { assunto: string; html: string } {
  const aprovada = d.decisao === "APROVAR";
  const cor = aprovada ? "#16a34a" : "#dc2626";
  const titulo = aprovada ? "Evidência aprovada" : "Evidência rejeitada";
  const parecer = d.parecer
    ? `<p style="margin:0"><strong>Parecer:</strong> ${escaparHtml(d.parecer)}</p>`
    : "";
  return {
    assunto: `GRCWeb: ${titulo.toLowerCase()} (${d.nomeControle})`,
    html: `
      <div style="font-family:sans-serif;max-width:600px;color:#1e293b;line-height:1.6;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden">
        <div style="background-color:${cor};padding:16px;text-align:center">
          <h2 style="color:#ffffff;margin:0;font-size:18px">${titulo}</h2>
        </div>
        <div style="padding:24px;background-color:#ffffff">
          <div style="border-left:4px solid ${cor};padding:12px 15px;margin:0 0 20px 0;background:#f8fafc">
            <p style="margin:0 0 8px 0"><strong>Controle:</strong> ${escaparHtml(d.nomeControle)}</p>
            <p style="margin:0 0 8px 0"><strong>Arquivo:</strong> ${escaparHtml(d.nomeArquivo)}</p>
            <p style="margin:0 0 8px 0"><strong>Revisado por:</strong> ${escaparHtml(d.nomeRevisor)}</p>
            ${parecer}
          </div>
          <p>${aprovada ? "A evidência passou a ser a vigente do controle." : "Corrija o que o parecer aponta e envie uma nova evidência."}</p>
          <p style="font-size:11px;color:#94a3b8;text-align:center;margin-top:30px">Mensagem automática do GRCWeb.</p>
        </div>
      </div>`,
  };
}

// Avisa quem enviou a evidência. Falha de e-mail nunca desfaz a revisão: só fica no log do servidor.
export async function notificarRevisao(paraEmail: string, dados: DadosRevisao): Promise<boolean> {
  try {
    const mensageiro = await obterMensageiro();
    if (!mensageiro) return false;
    const { assunto, html } = corpoEmailRevisao(dados);
    await mensageiro.enviar(paraEmail, assunto, html);
    return true;
  } catch (erro) {
    console.error("[email] falha ao avisar o remetente da revisão:", erro instanceof Error ? erro.message : erro);
    return false;
  }
}
