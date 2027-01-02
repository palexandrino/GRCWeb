// src/app/api/trust-center/documentos/route.ts
//
// POST (multipart: arquivo + titulo, descricao, categoria, acesso, publicado, validoAte, ordem), ADMIN e
// AUDITOR: cadastra um documento do Trust Center. Mesmas regras de arquivo das evidências (tipo e assinatura
// conferidos, fora de public/, 20 MB), com SHA-256 gravado. O arquivo não muda depois (trigger).
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno, erroValidacao } from "@/lib/sessao";
import { primeiraMensagem } from "@/lib/validacao";
import { salvarArquivo, excluirArquivo, lerArquivo, ErroUpload, TAMANHO_MAXIMO_BYTES } from "@/lib/storage";
import { consumir, LIMITES } from "@/lib/rate-limit";
import { documentoMetaSchema } from "@/lib/trust";
import { sha256 } from "@/lib/auditoria-externa-servidor";
import { obterIp } from "@/lib/ip";

export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const limite = await consumir(`upload:${sessao.usuario.id}`, LIMITES.uploadPorUsuario.limite, LIMITES.uploadPorUsuario.janelaMs);
  if (!limite.permitido) return NextResponse.json({ success: false, message: "Muitos envios em sequência." }, { status: 429 });
  if (Number(req.headers.get("content-length") ?? 0) > TAMANHO_MAXIMO_BYTES + 1024 * 1024) return NextResponse.json({ success: false, message: "Arquivo acima de 20 MB." }, { status: 413 });
  let salvo: string | null = null;
  try {
    const form = await req.formData();
    const arquivo = form.get("arquivo");
    if (!(arquivo instanceof File) || arquivo.size === 0) return erroValidacao("Escolha o arquivo.");
    const meta = documentoMetaSchema.safeParse({
      titulo: form.get("titulo") ?? "", descricao: form.get("descricao") ?? "", categoria: form.get("categoria") ?? "", acesso: form.get("acesso") ?? "",
      publicado: form.get("publicado") === "true", validoAte: form.get("validoAte") ?? "", ordem: form.get("ordem") ?? 0,
    });
    if (!meta.success) return erroValidacao(primeiraMensagem(meta.error));
    const upload = await salvarArquivo(arquivo);
    salvo = upload.urlArquivo;
    const lido = await lerArquivo(upload.urlArquivo);
    if (!lido) throw new Error("arquivo gravado não encontrado");
    const doc = await prisma.$transaction(async (tx) => {
      const d = await tx.documentoTrust.create({
        data: { ...meta.data, urlArquivo: upload.urlArquivo, nomeArquivo: upload.nomeArquivo, tamanhoBytes: upload.tamanhoBytes, mimeType: upload.mimeType, sha256: sha256(lido.dados), criadoPorId: sessao.usuario.id },
        select: { id: true, titulo: true, acesso: true },
      });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "TRUST_DOCUMENTO_CADASTRADO", detalhes: `Cadastrou o documento "${d.titulo}" (${d.acesso === "PUBLICO" ? "público" : "sob NDA"}) no Trust Center.`, ip: obterIp(req) } });
      return d;
    });
    return NextResponse.json({ success: true, data: doc }, { status: 201 });
  } catch (erro) {
    if (salvo) await excluirArquivo(salvo).catch(() => undefined);
    if (erro instanceof ErroUpload) return erroValidacao(erro.message);
    return erroInterno("POST /api/trust-center/documentos", erro, "Erro ao cadastrar o documento.");
  }
}
