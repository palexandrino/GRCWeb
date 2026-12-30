// src/lib/alertas.ts
//
// Motor de alertas por e-mail: controles vencidos ou próximos do vencimento e aceites de risco
// que vencem nos próximos 7 dias (ou venceram na última semana sem renovação), e achados com prazo
// nos próximos 7 dias ou estourado.
// Usado pelo cron (com CRON_SECRET) e pelo disparo manual do painel admin (com sessão ADMIN).
import { prisma } from "./prisma";
import { escaparHtml } from "./html";
import { obterMensageiro } from "./email";

export type ResultadoAlertas = { mensagem: string; controlesAvaliados: number; mensagensDespachadas: number; aceitesAvaliados?: number; achadosAvaliados?: number };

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

function corpoEmailAceite(titulo: string, validoAte: Date, diasRestantes: number): { assunto: string; html: string } {
  const vencido = diasRestantes < 0;
  const cor = vencido ? "#dc2626" : "#ea580c";
  const tituloSeguro = escaparHtml(titulo);
  const tituloAssunto = titulo.replace(/[\r\n]+/g, " ").slice(0, 120);
  const dias = Math.abs(diasRestantes);
  return {
    assunto: vencido ? `GRCWeb: aceite de risco vencido (${tituloAssunto})` : `GRCWeb: aceite de risco vence em breve (${tituloAssunto})`,
    html: `
      <div style="font-family:sans-serif;max-width:600px;color:#1e293b;line-height:1.6;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden">
        <div style="background-color:${cor};padding:16px;text-align:center">
          <h2 style="color:#ffffff;margin:0;font-size:18px">${vencido ? "Aceite de risco vencido" : "Aceite de risco vencendo"}</h2>
        </div>
        <div style="padding:24px;background-color:#ffffff">
          <div style="border-left:4px solid ${cor};padding:12px 15px;margin:0 0 20px 0;background:#f8fafc">
            <p style="margin:0 0 8px 0"><strong>Risco:</strong> ${tituloSeguro}</p>
            <p style="margin:0"><strong>Aceite válido até:</strong> ${validoAte.toLocaleDateString("pt-BR")} (${vencido ? `vencido há ${dias} ${dias === 1 ? "dia" : "dias"}` : `faltam ${dias} ${dias === 1 ? "dia" : "dias"}`})</p>
          </div>
          <p>Renove o aceite com nova justificativa ou volte a tratar o risco no GRCWeb.</p>
          <p style="font-size:11px;color:#94a3b8;text-align:center;margin-top:30px">Mensagem automática do GRCWeb.</p>
        </div>
      </div>`,
  };
}

function corpoEmailAchado(titulo: string, severidade: string, prazo: Date, diasRestantes: number, pendentes: number): { assunto: string; html: string } {
  const vencido = diasRestantes < 0;
  const cor = vencido ? "#dc2626" : "#ea580c";
  const dias = Math.abs(diasRestantes);
  const tituloAssunto = titulo.replace(/[\r\n]+/g, " ").slice(0, 120);
  return {
    assunto: vencido ? `GRCWeb: achado com prazo estourado (${tituloAssunto})` : `GRCWeb: prazo de achado próximo (${tituloAssunto})`,
    html: `
      <div style="font-family:sans-serif;max-width:600px;color:#1e293b;line-height:1.6;border:1px solid #e2e8f0;border-radius:8px;overflow:hidden">
        <div style="background-color:${cor};padding:16px;text-align:center">
          <h2 style="color:#ffffff;margin:0;font-size:18px">${vencido ? "Achado com prazo estourado" : "Prazo de achado próximo"}</h2>
        </div>
        <div style="padding:24px;background-color:#ffffff">
          <div style="border-left:4px solid ${cor};padding:12px 15px;margin:0 0 20px 0;background:#f8fafc">
            <p style="margin:0 0 8px 0"><strong>Achado:</strong> ${escaparHtml(titulo)}</p>
            <p style="margin:0 0 8px 0"><strong>Severidade:</strong> ${escaparHtml(severidade)}</p>
            <p style="margin:0 0 8px 0"><strong>Ações pendentes:</strong> ${pendentes}</p>
            <p style="margin:0"><strong>Prazo:</strong> ${prazo.toLocaleDateString("pt-BR")} (${vencido ? `${dias} ${dias === 1 ? "dia" : "dias"} de atraso` : `faltam ${dias} ${dias === 1 ? "dia" : "dias"}`})</p>
          </div>
          <p>Atualize o plano de ação no GRCWeb.</p>
          <p style="font-size:11px;color:#94a3b8;text-align:center;margin-top:30px">Mensagem automática do GRCWeb.</p>
        </div>
      </div>`,
  };
}

export async function dispararAlertas(): Promise<ResultadoAlertas> {
  const mensageiro = await obterMensageiro();
  if (!mensageiro) {
    return { mensagem: "O envio de e-mails está desativado ou não configurado.", controlesAvaliados: 0, mensagensDespachadas: 0 };
  }

  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const limite = new Date(hoje);
  limite.setDate(hoje.getDate() + 7);

  const controles = await prisma.controle.findMany({ where: { proximaRevisao: { lte: limite } }, orderBy: { proximaRevisao: "asc" } });

  // Aceites não revogados que vencem nos próximos 7 dias ou venceram na última semana
  const semanaPassada = new Date(hoje);
  semanaPassada.setDate(hoje.getDate() - 7);
  const aceites = await prisma.aceiteRisco.findMany({
    where: { revogadoEm: null, validoAte: { gte: semanaPassada, lte: limite }, risco: { status: { not: "ENCERRADO" } } },
    include: { risco: { select: { titulo: true, responsavelEmail: true, aceites: { select: { validoAte: true, revogadoEm: true } } } } },
  });
  // Já renovado (há outro aceite vigente além do que vence)? Não avisa.
  const aceitesParaAvisar = aceites.filter((a) => !a.risco.aceites.some((o) => !o.revogadoEm && o.validoAte.getTime() > a.validoAte.getTime()));

  const achados = await prisma.achado.findMany({
    where: { status: { not: "ENCERRADO" }, prazo: { lte: limite } },
    include: { acoes: { select: { concluidaEm: true } } },
  });

  if (controles.length === 0 && aceitesParaAvisar.length === 0 && achados.length === 0) {
    return {
      mensagem: "Nenhum controle, aceite de risco ou achado vencido ou vencendo nos próximos 7 dias.",
      controlesAvaliados: 0,
      mensagensDespachadas: 0,
      aceitesAvaliados: 0,
      achadosAvaliados: 0,
    };
  }

  const adicionais = (await prisma.destinatarioAdicional.findMany({ select: { email: true } })).map((a) => a.email.trim().toLowerCase());


  let enviados = 0;
  for (const controle of controles) {
    const destino = controle.responsavelEmail?.trim().toLowerCase();
    if (!destino) continue;

    const prazo = new Date(controle.proximaRevisao);
    prazo.setHours(0, 0, 0, 0);
    const diasRestantes = Math.ceil((prazo.getTime() - hoje.getTime()) / 86_400_000);
    const { assunto, html } = corpoEmail(controle.nome, controle.descricao, prazo, diasRestantes);

    try {
      // Um envio por destinatário: os adicionais não veem os endereços uns dos outros
      for (const para of [destino, ...adicionais.filter((e) => e !== destino)]) {
        await mensageiro.enviar(para, assunto, html);
      }
      enviados++;
    } catch (erro) {
      console.error(`[alertas] falha ao enviar o alerta do controle ${controle.id}:`, erro instanceof Error ? erro.message : erro);
    }
  }

  for (const aceite of aceitesParaAvisar) {
    const destino = aceite.risco.responsavelEmail?.trim().toLowerCase();
    if (!destino) continue;
    const prazo = new Date(aceite.validoAte);
    prazo.setHours(0, 0, 0, 0);
    const diasRestantes = Math.ceil((prazo.getTime() - hoje.getTime()) / 86_400_000);
    const { assunto, html } = corpoEmailAceite(aceite.risco.titulo, prazo, diasRestantes);
    try {
      for (const para of [destino, ...adicionais.filter((e) => e !== destino)]) {
        await mensageiro.enviar(para, assunto, html);
      }
      enviados++;
    } catch (erro) {
      console.error(`[alertas] falha ao enviar o alerta do aceite ${aceite.id}:`, erro instanceof Error ? erro.message : erro);
    }
  }

  for (const achado of achados) {
    const destino = achado.responsavelEmail?.trim().toLowerCase();
    if (!destino) continue;
    const prazo = new Date(achado.prazo);
    prazo.setHours(0, 0, 0, 0);
    const diasRestantes = Math.ceil((prazo.getTime() - hoje.getTime()) / 86_400_000);
    const pendentes = achado.acoes.filter((a) => !a.concluidaEm).length;
    const { assunto, html } = corpoEmailAchado(achado.titulo, achado.severidade, prazo, diasRestantes, pendentes);
    try {
      for (const para of [destino, ...adicionais.filter((e) => e !== destino)]) {
        await mensageiro.enviar(para, assunto, html);
      }
      enviados++;
    } catch (erro) {
      console.error(`[alertas] falha ao enviar o alerta do achado ${achado.id}:`, erro instanceof Error ? erro.message : erro);
    }
  }

  return {
    mensagem: "Processamento concluído.",
    controlesAvaliados: controles.length,
    mensagensDespachadas: enviados,
    aceitesAvaliados: aceitesParaAvisar.length,
    achadosAvaliados: achados.length,
  };
}
