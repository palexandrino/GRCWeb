// src/app/api/fornecedores/[id]/avaliacao/[acao]/route.ts
//
// POST enviar   → congela o conteúdo (fornecedor, perguntas, respostas, anexos, pontuação) com hash;
//                 exige todas as perguntas aplicáveis respondidas.
// POST devolver → volta ao rascunho, com o motivo no log.
// POST concluir → quem não preencheu a avaliação decide o resultado (não melhor que o calculado) e o
//                 parecer, com o hash do conteúdo que revisou; a próxima avaliação sai da criticidade.
// Só ADMIN e AUDITOR. Autoconclusão só com EVIDENCIA_AUTOAPROVACAO=true, marcada e registrada.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { concluirSchema, devolverSchema, proximaAvaliacao, resultadoPermitido, ROTULO_RESULTADO, type Criticidade, type Respostas, type Resultado } from "@/lib/fornecedores";
import { agoraDoBanco, codigoRegraGrc, hashConfere, montarConteudo, travarAvaliacaoAberta, travarFornecedor } from "@/lib/fornecedores-servidor";
import { permitirAutoaprovacao } from "@/lib/env";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string; acao: string }> };
const recusa = (status: number, message: string) => NextResponse.json({ success: false, message }, { status });

class Recusa extends Error {
  constructor(readonly status: number, mensagem: string) {
    super(mensagem);
  }
}

export async function POST(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const p = await params;
  const id = idSchema.safeParse(p.id);
  if (!id.success) return recusa(404, "Fornecedor não encontrado.");
  if (!["enviar", "devolver", "concluir"].includes(p.acao)) return recusa(404, "Ação desconhecida.");
  const corpo = p.acao === "enviar" ? {} : await lerJson(req);
  const dev = p.acao === "devolver" ? devolverSchema.safeParse(corpo) : null;
  const con = p.acao === "concluir" ? concluirSchema.safeParse(corpo) : null;
  if (dev && !dev.success) return erroValidacao(primeiraMensagem(dev.error));
  if (con && !con.success) return erroValidacao(primeiraMensagem(con.error));
  const ip = obterIp(req);
  try {
    const r = await prisma.$transaction(async (tx) => {
      if (!(await travarFornecedor(tx, id.data))) throw new Recusa(404, "Fornecedor não encontrado.");
      const a = await travarAvaliacaoAberta(tx, id.data);
      if (!a) throw new Recusa(409, "Este fornecedor não tem avaliação aberta (pode ter acabado de ser concluída). Atualize a página.");
      const f = await tx.fornecedor.findUniqueOrThrow({ where: { id: id.data } });

      if (p.acao === "enviar") {
        if (a.status !== "RASCUNHO") throw new Recusa(409, "A avaliação já foi enviada.");
        const anexos = await tx.anexoAvaliacao.findMany({ where: { avaliacaoId: a.id }, select: { nomeArquivo: true, sha256: true, tamanhoBytes: true, descricao: true } });
        const { conteudo, hash, calculo } = montarConteudo(a.questionario, f, a.numero, (a.respostas ?? {}) as Respostas, anexos);
        if (calculo.pendentes.length) throw new Recusa(400, `Responda todas as perguntas aplicáveis antes de enviar (observação obrigatória em Parcial, Não e Não se aplica; pergunta crítica não aceita Não se aplica): ${calculo.pendentes.join(", ")}.`);
        // Quem envia assume o conteúdo enviado: entra na lista de autores e não conclui (o banco confere).
        const autoresIds = a.autoresIds.includes(sessao.usuario.id) ? a.autoresIds : [...a.autoresIds, sessao.usuario.id];
        await tx.avaliacaoFornecedor.update({ where: { id: a.id }, data: { status: "EM_ANALISE", conteudo, hash, pontuacao: calculo.pontuacao, sugestao: calculo.sugestao, enviadoPorId: sessao.usuario.id, autoresIds } });
        await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "FORNECEDOR_AVALIACAO_ENVIADA", detalhes: `Enviou para análise a avaliação ${a.numero} do fornecedor "${f.nome}": ${calculo.pontuacao} pontos, sugestão ${ROTULO_RESULTADO[calculo.sugestao]} (SHA-256 ${hash}).`, ip } });
        return { numero: a.numero, status: "EM_ANALISE", hash, pontuacao: calculo.pontuacao, sugestao: calculo.sugestao };
      }

      if (a.status !== "EM_ANALISE") throw new Recusa(409, "A avaliação ainda é rascunho: envie-a antes.");
      if (p.acao === "devolver") {
        // O motivo fica na avaliação (à vista de quem vai corrigir), não no log.
        await tx.avaliacaoFornecedor.update({ where: { id: a.id }, data: { status: "RASCUNHO", motivoDevolucao: dev!.data.motivo } });
        await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "FORNECEDOR_AVALIACAO_DEVOLVIDA", detalhes: `Devolveu ao rascunho a avaliação ${a.numero} do fornecedor "${f.nome}" (motivo registrado na avaliação).`, ip } });
        return { numero: a.numero, status: "RASCUNHO" };
      }

      // concluir
      const c = con!.data;
      if (!hashConfere(a.conteudo, a.hash)) throw new Recusa(409, "O conteúdo guardado da avaliação não confere com o hash: ela não pode ser concluída. Devolva-a e envie de novo.");
      if (a.hash !== c.hash) throw new Recusa(409, "A avaliação mudou desde que você abriu a página. Recarregue e revise antes de concluir.");
      const propria = a.autoresIds.includes(sessao.usuario.id) || a.enviadoPorId === sessao.usuario.id;
      if (propria && !permitirAutoaprovacao()) throw new Recusa(403, "Segregação de funções: quem preencheu ou enviou a avaliação não a conclui.");
      const sugestao = a.sugestao as Resultado;
      if (!resultadoPermitido(c.resultado, sugestao)) throw new Recusa(400, `O resultado não pode ser melhor que o calculado pelas respostas (${ROTULO_RESULTADO[sugestao]}).`);
      const criticidade = (a.conteudo as { fornecedor: { criticidade: Criticidade } }).fornecedor.criticidade;
      const agora = await agoraDoBanco(tx);
      const proxima = proximaAvaliacao(agora, criticidade, c.resultado);
      const concluida = await tx.avaliacaoFornecedor.update({
        where: { id: a.id },
        data: { status: "CONCLUIDA", resultado: c.resultado, parecer: c.parecer, proximaAvaliacao: proxima, concluidoPorId: sessao.usuario.id, autoaprovacao: propria },
        select: { numero: true, status: true, resultado: true, concluidoEm: true, proximaAvaliacao: true },
      });
      await tx.logAtividade.create({
        data: {
          usuarioId: sessao.usuario.id,
          acao: propria ? "AUTOAPROVACAO_AVALIACAO_FORNECEDOR" : "FORNECEDOR_AVALIACAO_CONCLUIDA",
          detalhes: `Concluiu a avaliação ${a.numero} do fornecedor "${f.nome}": ${ROTULO_RESULTADO[c.resultado]} (sugestão ${ROTULO_RESULTADO[sugestao]}), próxima avaliação em ${proxima.toISOString().slice(0, 10)} (SHA-256 ${a.hash}).`,
          ip,
        },
      });
      return concluida;
    });
    return NextResponse.json({ success: true, data: r });
  } catch (erro: unknown) {
    if (erro instanceof Recusa) return recusa(erro.status, erro.message);
    if (codigoRegraGrc(erro)) return recusa(409, "A operação foi recusada pelas regras de segregação e imutabilidade da avaliação. Atualize a página.");
    return erroInterno(`POST /api/fornecedores/:id/avaliacao/${p.acao}`, erro, "Erro ao processar a avaliação.");
  }
}
