// src/app/api/fornecedores/[id]/avaliacao/anexos/route.ts
//
// POST (multipart: arquivo e descrição opcional): evidência do fornecedor na avaliação em rascunho
// (relatório SOC 2, certificado ISO 27001, AOC PCI DSS, contrato). Mesmas regras de arquivo das
// evidências (tipos permitidos, assinatura conferida, fora de public/), com o SHA-256 guardado. Quem
// anexa vira autor da avaliação. Até 20 anexos por avaliação. Só ADMIN e AUDITOR.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno, erroValidacao } from "@/lib/sessao";
import { idSchema } from "@/lib/validacao";
import { salvarArquivo, excluirArquivo, lerArquivo, ErroUpload, TAMANHO_MAXIMO_BYTES } from "@/lib/storage";
import { consumir, LIMITES } from "@/lib/rate-limit";
import { codigoRegraGrc, sha256, travarAvaliacaoAberta } from "@/lib/fornecedores-servidor";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };
const recusa = (status: number, message: string) => NextResponse.json({ success: false, message }, { status });
const MAXIMO_ANEXOS = 20;

class Recusa extends Error {
  constructor(readonly status: number, mensagem: string) {
    super(mensagem);
  }
}

export async function POST(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return recusa(404, "Fornecedor não encontrado.");
  const limite = await consumir(`upload:${sessao.usuario.id}`, LIMITES.uploadPorUsuario.limite, LIMITES.uploadPorUsuario.janelaMs);
  if (!limite.permitido) return recusa(429, "Muitos envios em sequência. Tente novamente em alguns minutos.");
  if (Number(req.headers.get("content-length") ?? 0) > TAMANHO_MAXIMO_BYTES + 1024 * 1024) return recusa(413, "Arquivo excede o limite de 20 MB.");

  let urlSalva: string | null = null;
  try {
    const form = await req.formData();
    const arquivo = form.get("arquivo");
    if (!(arquivo instanceof File) || arquivo.size === 0) return erroValidacao("Nenhum arquivo enviado.");
    const descricaoBruta = form.get("descricao");
    const descricao = typeof descricaoBruta === "string" && descricaoBruta.trim() ? descricaoBruta.trim().replace(/\u0000/g, "") : null;
    if (descricao && descricao.length > 500) return erroValidacao("Descrição de até 500 caracteres.");
    // Confere antes de gravar no disco: fornecedor com avaliação em rascunho e espaço para mais um anexo.
    const previa = await prisma.avaliacaoFornecedor.findFirst({ where: { fornecedorId: id.data, status: "RASCUNHO" }, select: { _count: { select: { anexos: true } } } });
    if (!previa) return recusa(409, "Anexos só entram com a avaliação em rascunho.");
    if (previa._count.anexos >= MAXIMO_ANEXOS) return recusa(409, `A avaliação já tem ${MAXIMO_ANEXOS} anexos.`);

    const upload = await salvarArquivo(arquivo);
    urlSalva = upload.urlArquivo;
    const lido = await lerArquivo(upload.urlArquivo);
    if (!lido) throw new Error("arquivo gravado não encontrado");
    const hash = sha256(lido.dados);

    const anexo = await prisma.$transaction(async (tx) => {
      const a = await travarAvaliacaoAberta(tx, id.data);
      if (!a || a.status !== "RASCUNHO") throw new Recusa(409, "Anexos só entram com a avaliação em rascunho.");
      if ((await tx.anexoAvaliacao.count({ where: { avaliacaoId: a.id } })) >= MAXIMO_ANEXOS) throw new Recusa(409, `A avaliação já tem ${MAXIMO_ANEXOS} anexos.`);
      const criado = await tx.anexoAvaliacao.create({
        data: { avaliacaoId: a.id, urlArquivo: upload.urlArquivo, nomeArquivo: upload.nomeArquivo, descricao, tamanhoBytes: upload.tamanhoBytes, mimeType: upload.mimeType, sha256: hash, enviadoPorId: sessao.usuario.id },
        select: { id: true, nomeArquivo: true, tamanhoBytes: true, sha256: true, descricao: true },
      });
      if (!a.autoresIds.includes(sessao.usuario.id)) await tx.avaliacaoFornecedor.update({ where: { id: a.id }, data: { autoresIds: [...a.autoresIds, sessao.usuario.id] } });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "FORNECEDOR_ANEXO_ENVIADO", detalhes: `Anexou "${criado.nomeArquivo}" à avaliação ${a.numero} (SHA-256 ${hash}).`, ip: obterIp(req) } });
      return criado;
    });
    return NextResponse.json({ success: true, data: anexo }, { status: 201 });
  } catch (erro: unknown) {
    if (urlSalva) await excluirArquivo(urlSalva).catch(() => undefined); // não deixa arquivo órfão
    if (erro instanceof ErroUpload) return erroValidacao(erro.message);
    if (erro instanceof Recusa) return recusa(erro.status, erro.message);
    if (codigoRegraGrc(erro)) return recusa(409, "Anexos só entram com a avaliação em rascunho.");
    return erroInterno("POST /api/fornecedores/:id/avaliacao/anexos", erro, "Erro ao anexar o arquivo.");
  }
}
