// src/app/api/auditorias/[id]/pedidos/[numero]/responder/route.ts
//
// POST (multipart: texto, arquivo (até 10), evidenciaId (até 20)): a equipe interna (ADMIN ou AUDITOR)
// responde ao pedido do auditor externo. Anexos com as mesmas regras das evidências (tipos permitidos,
// assinatura conferida, fora de public/) e SHA-256 gravado; evidências do repositório entram só se
// aprovadas e de controle do escopo, com o SHA-256 do arquivo no momento da citação. O banco confere
// segregação (auditor externo não responde), status e auditoria aberta.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno, erroValidacao } from "@/lib/sessao";
import { idSchema } from "@/lib/validacao";
import { salvarArquivo, excluirArquivo, lerArquivo, ErroUpload, TAMANHO_MAXIMO_BYTES } from "@/lib/storage";
import { consumir, LIMITES } from "@/lib/rate-limit";
import { pedidoEmAberto } from "@/lib/auditoria-externa";
import { evidenciaAprovadaNoEscopo, sha256, violouRegraAuditoria } from "@/lib/auditoria-externa-servidor";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string; numero: string }> };
const recusa = (status: number, message: string) => NextResponse.json({ success: false, message }, { status });
const MAXIMO_ARQUIVOS = 10;
const MAXIMO_EVIDENCIAS = 20;
const MAXIMO_TOTAL_BYTES = 60 * 1024 * 1024; // cada arquivo até 20 MB (storage), a resposta toda até 60 MB

export async function POST(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const p = await params;
  const id = idSchema.safeParse(p.id);
  const numero = Number(p.numero);
  if (!id.success || !Number.isInteger(numero) || numero < 1 || numero > 1_000_000) return recusa(404, "Pedido não encontrado.");
  const limite = await consumir(`upload:${sessao.usuario.id}`, LIMITES.uploadPorUsuario.limite, LIMITES.uploadPorUsuario.janelaMs);
  if (!limite.permitido) return recusa(429, "Muitos envios em sequência. Tente novamente em alguns minutos.");
  if (Number(req.headers.get("content-length") ?? 0) > MAXIMO_TOTAL_BYTES) return recusa(413, "Envio acima de 60 MB.");

  const salvos: string[] = [];
  try {
    const form = await req.formData();
    const textoBruto = form.get("texto");
    const texto = typeof textoBruto === "string" ? textoBruto.trim() : "";
    if (texto.length < 3 || texto.length > 4000 || texto.includes("\u0000")) return erroValidacao("Escreva a resposta (de 3 a 4000 caracteres).");
    const arquivos = form.getAll("arquivo").filter((f): f is File => f instanceof File && f.size > 0);
    if (arquivos.length > MAXIMO_ARQUIVOS) return erroValidacao(`Até ${MAXIMO_ARQUIVOS} arquivos por resposta.`);
    if (arquivos.some((f) => f.size > TAMANHO_MAXIMO_BYTES) || arquivos.reduce((t, f) => t + f.size, 0) > MAXIMO_TOTAL_BYTES) return erroValidacao("Cada arquivo até 20 MB e a resposta toda até 60 MB.");
    const evidenciaIds = [...new Set(form.getAll("evidenciaId").map(String))];
    if (evidenciaIds.length > MAXIMO_EVIDENCIAS || evidenciaIds.some((e) => !idSchema.safeParse(e).success)) return erroValidacao(`Até ${MAXIMO_EVIDENCIAS} evidências do repositório, válidas.`);

    const pedido = await prisma.pedidoEvidencia.findUnique({
      where: { auditoriaId_numero: { auditoriaId: id.data, numero } },
      select: { id: true, status: true, auditoria: { select: { codigo: true, status: true, normas: { select: { normaId: true } } } } },
    });
    if (!pedido) return recusa(404, "Pedido não encontrado.");
    if (pedido.auditoria.status !== "ABERTA") return recusa(409, "Auditoria encerrada: o pedido não recebe mais respostas.");
    if (!pedidoEmAberto(pedido.status)) return recusa(409, "Pedido já concluído.");

    // Evidências citadas: aprovadas e de controle do escopo; o SHA-256 do arquivo fica registrado.
    const normaIds = pedido.auditoria.normas.map((n) => n.normaId);
    const evidencias = evidenciaIds.length
      ? await prisma.evidencia.findMany({ where: { id: { in: evidenciaIds }, ...evidenciaAprovadaNoEscopo(normaIds) }, select: { id: true, urlArquivo: true, nomeArquivo: true } })
      : [];
    if (evidencias.length !== evidenciaIds.length) return erroValidacao("Só evidência aprovada de controle do escopo da auditoria pode ser citada.");
    const citadas: { evidenciaId: string; nomeArquivo: string; sha256: string }[] = [];
    for (const e of evidencias) {
      const lido = await lerArquivo(e.urlArquivo);
      if (!lido) return recusa(409, `O arquivo da evidência "${e.nomeArquivo}" não está no armazenamento.`);
      citadas.push({ evidenciaId: e.id, nomeArquivo: e.nomeArquivo, sha256: sha256(lido.dados) });
    }

    const anexos: { urlArquivo: string; nomeArquivo: string; tamanhoBytes: number; mimeType: string; sha256: string }[] = [];
    for (const arquivo of arquivos) {
      const upload = await salvarArquivo(arquivo);
      salvos.push(upload.urlArquivo);
      const lido = await lerArquivo(upload.urlArquivo);
      if (!lido) throw new Error("arquivo gravado não encontrado");
      anexos.push({ urlArquivo: upload.urlArquivo, nomeArquivo: upload.nomeArquivo, tamanhoBytes: upload.tamanhoBytes, mimeType: upload.mimeType, sha256: sha256(lido.dados) });
    }

    const mov = await prisma.$transaction(async (tx) => {
      const m = await tx.movimentoPedido.create({
        data: { pedidoId: pedido.id, tipo: "RESPOSTA", texto, autorId: sessao.usuario.id, anexos: { create: anexos }, evidencias: { create: citadas } },
        select: { id: true },
      });
      await tx.logAtividade.create({
        data: { usuarioId: sessao.usuario.id, acao: "AUDITORIA_PEDIDO_RESPONDIDO", detalhes: `Respondeu ao pedido ${numero} da auditoria ${pedido.auditoria.codigo} (${anexos.length} anexo(s), ${citadas.length} evidência(s) do repositório).`, ip: obterIp(req) },
      });
      return m;
    });
    return NextResponse.json({ success: true, data: mov }, { status: 201 });
  } catch (erro) {
    await Promise.allSettled(salvos.map((u) => excluirArquivo(u))); // não deixa arquivo órfão
    if (erro instanceof ErroUpload) return erroValidacao(erro.message);
    const regra = violouRegraAuditoria(erro);
    if (regra) return recusa(409, regra);
    return erroInterno("POST /api/auditorias/:id/pedidos/:numero/responder", erro, "Erro ao registrar a resposta.");
  }
}
