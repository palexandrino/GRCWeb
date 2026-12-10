// src/app/api/evidencias/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { salvarArquivo, excluirArquivo, ErroUpload, TAMANHO_MAXIMO_BYTES } from "@/lib/storage";
import { exigirSessao, ADMIN, LEITURA, erroInterno, erroValidacao } from "@/lib/sessao";
import { idSchema, envioEvidenciaSchema, primeiraMensagem } from "@/lib/validacao";
import { consumir, LIMITES } from "@/lib/rate-limit";
import { obterIp } from "@/lib/ip";
import { permitirAutoaprovacao } from "@/lib/env";

export const dynamic = "force-dynamic";

// O caminho interno do arquivo nunca vai para o cliente: ele recebe só a rota autenticada de download
function urlDownload(id: string) {
  return `/api/evidencias/${id}/arquivo`;
}

// GET: lista evidências e expira as ATIVAS de controles vencidos
export async function GET(req: NextRequest) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;

  const controleIdBruto = req.nextUrl.searchParams.get("controleId");
  const controleId = controleIdBruto ? idSchema.safeParse(controleIdBruto) : null;
  if (controleId && !controleId.success) return erroValidacao("controleId inválido.");

  try {
    const hoje = new Date();
    hoje.setHours(0, 0, 0, 0);

    await prisma.evidencia.updateMany({
      where: { status: "ATIVA", controle: { proximaRevisao: { lt: hoje } } },
      data: { status: "EXPIRADA" },
    });

    const evidencias = await prisma.evidencia.findMany({
      where: controleId?.success ? { controleId: controleId.data } : undefined,
      orderBy: { dataUpload: "desc" },
      include: {
        controle: { select: { id: true, nome: true, responsavelEmail: true } },
        enviadoPor: { select: { id: true, nome: true } },
        revisadoPor: { select: { id: true, nome: true } },
        _count: { select: { comentarios: true } },
      },
    });

    const dados = evidencias.map((e) => ({ ...e, urlArquivo: urlDownload(e.id) }));
    return NextResponse.json({ success: true, data: dados, total: dados.length, autoaprovacao: permitirAutoaprovacao() });
  } catch (erro) {
    return erroInterno("GET /api/evidencias", erro, "Erro ao buscar evidências.");
  }
}

// POST: upload de evidência (multipart) ou pedido de link de visualização (?visualizarId=)
export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;
  const ip = obterIp(req);

  const visualizarId = req.nextUrl.searchParams.get("visualizarId");
  if (visualizarId) {
    const id = idSchema.safeParse(visualizarId);
    if (!id.success) return NextResponse.json({ success: false, message: "Evidência não encontrada." }, { status: 404 });
    const existe = await prisma.evidencia.findUnique({ where: { id: id.data }, select: { id: true } });
    if (!existe) return NextResponse.json({ success: false, message: "Evidência não encontrada." }, { status: 404 });
    // O acesso é registrado na própria rota de download, que exige sessão
    return NextResponse.json({ success: true, url: urlDownload(existe.id) });
  }

  const limite = consumir(`upload:${sessao.usuario.id}`, LIMITES.uploadPorUsuario.limite, LIMITES.uploadPorUsuario.janelaMs);
  if (!limite.permitido) {
    return NextResponse.json({ success: false, message: "Muitos envios em sequência. Tente novamente em alguns minutos." }, { status: 429 });
  }

  if (Number(req.headers.get("content-length") ?? 0) > TAMANHO_MAXIMO_BYTES + 1024 * 1024) {
    return NextResponse.json({ success: false, message: "Arquivo excede o limite de 20 MB." }, { status: 413 });
  }

  try {
    const formData = await req.formData();
    const arquivo = formData.get("arquivo");
    if (!(arquivo instanceof File) || arquivo.size === 0) return erroValidacao("Nenhum arquivo enviado.");

    const campos = envioEvidenciaSchema.safeParse({
      controleId: formData.get("controleId"),
      descricao: formData.get("descricao") ?? undefined,
      periodoReferencia: formData.get("periodoReferencia") ?? undefined,
    });
    if (!campos.success) return erroValidacao(primeiraMensagem(campos.error));

    const controle = await prisma.controle.findUnique({ where: { id: campos.data.controleId } });
    if (!controle) return NextResponse.json({ success: false, message: "Controle não encontrado." }, { status: 404 });

    const upload = await salvarArquivo(arquivo);

    try {
      // A evidência entra EM_ANALISE: só substitui a vigente e renova o prazo do controle depois de aprovada
      const evidencia = await prisma.$transaction(async (tx) => {
        const nova = await tx.evidencia.create({
          data: {
            controleId: controle.id,
            urlArquivo: upload.urlArquivo,
            nomeArquivo: upload.nomeArquivo,
            status: "EM_ANALISE",
            descricao: campos.data.descricao,
            periodoReferencia: campos.data.periodoReferencia,
            enviadoPorId: sessao.usuario.id,
          },
        });

        await tx.logAtividade.create({
          data: {
            usuarioId: sessao.usuario.id,
            acao: "UPLOAD_EVIDENCIA",
            detalhes: `Enviou a evidência "${upload.nomeArquivo}" para revisão no controle "${controle.nome}".`,
            ip,
          },
        });
        return nova;
      });

      return NextResponse.json({ success: true, data: { ...evidencia, urlArquivo: urlDownload(evidencia.id) } }, { status: 201 });
    } catch (erroBanco) {
      await excluirArquivo(upload.urlArquivo).catch(() => undefined); // não deixa arquivo órfão
      throw erroBanco;
    }
  } catch (erro) {
    if (erro instanceof ErroUpload) return erroValidacao(erro.message);
    return erroInterno("POST /api/evidencias", erro, "Erro no upload da evidência.");
  }
}

// A mudança de status acontece só pelo fluxo de revisão: POST /api/evidencias/[id]/revisao

// DELETE: exclui a evidência e o arquivo (?id=)
export async function DELETE(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse(req.nextUrl.searchParams.get("id"));
  if (!id.success) return erroValidacao("ID ausente ou inválido.");

  try {
    const evidencia = await prisma.evidencia.findUnique({ where: { id: id.data }, include: { controle: { select: { nome: true } } } });
    if (!evidencia) return NextResponse.json({ success: false, message: "Não encontrada." }, { status: 404 });

    await prisma.$transaction(async (tx) => {
      await tx.evidencia.delete({ where: { id: evidencia.id } });
      await tx.logAtividade.create({
        data: {
          usuarioId: sessao.usuario.id,
          acao: "REMOCAO_EVIDENCIA",
          detalhes: `Removeu a evidência "${evidencia.nomeArquivo}" do controle "${evidencia.controle?.nome ?? "não identificado"}".`,
          ip: obterIp(req),
        },
      });
    });

    await excluirArquivo(evidencia.urlArquivo).catch((e) => console.error("[DELETE /api/evidencias] arquivo:", e));
    return NextResponse.json({ success: true, message: "Evidência excluída com sucesso." });
  } catch (erro) {
    return erroInterno("DELETE /api/evidencias", erro, "Erro ao excluir a evidência.");
  }
}
