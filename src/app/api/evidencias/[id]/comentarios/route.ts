// src/app/api/evidencias/[id]/comentarios/route.ts
//
// Conversa da evidência entre quem enviou e quem revisa.
// Comentários não são editados nem apagados: fazem parte do histórico de auditoria.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, LEITURA, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, comentarioEvidenciaSchema, primeiraMensagem } from "@/lib/validacao";
import { consumir, LIMITES } from "@/lib/rate-limit";
import { obterIp } from "@/lib/ip";

export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };

const naoEncontrada = () => NextResponse.json({ success: false, message: "Evidência não encontrada." }, { status: 404 });

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrada();

  try {
    const existe = await prisma.evidencia.findUnique({ where: { id: id.data }, select: { id: true } });
    if (!existe) return naoEncontrada();

    const comentarios = await prisma.comentarioEvidencia.findMany({
      where: { evidenciaId: id.data },
      orderBy: { criadoEm: "asc" },
      select: { id: true, tipo: true, texto: true, criadoEm: true, autor: { select: { id: true, nome: true, role: true } } },
    });
    return NextResponse.json({ success: true, data: comentarios });
  } catch (erro) {
    return erroInterno("GET /api/evidencias/:id/comentarios", erro, "Erro ao buscar os comentários.");
  }
}

export async function POST(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrada();

  const limite = await consumir(`comentario:${sessao.usuario.id}`, LIMITES.comentarioPorUsuario.limite, LIMITES.comentarioPorUsuario.janelaMs);
  if (!limite.permitido) {
    return NextResponse.json({ success: false, message: "Muitos comentários em sequência. Tente novamente em alguns minutos." }, { status: 429 });
  }

  const validacao = comentarioEvidenciaSchema.safeParse(await lerJson(req, 20_000));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));

  try {
    const evidencia = await prisma.evidencia.findUnique({
      where: { id: id.data },
      select: { id: true, nomeArquivo: true, controle: { select: { nome: true } } },
    });
    if (!evidencia) return naoEncontrada();

    const comentario = await prisma.$transaction(async (tx) => {
      const novo = await tx.comentarioEvidencia.create({
        data: { evidenciaId: evidencia.id, autorId: sessao.usuario.id, tipo: "COMENTARIO", texto: validacao.data.texto },
        select: { id: true, tipo: true, texto: true, criadoEm: true, autor: { select: { id: true, nome: true, role: true } } },
      });
      await tx.logAtividade.create({
        data: {
          usuarioId: sessao.usuario.id,
          acao: "COMENTARIO_EVIDENCIA",
          detalhes: `Comentou na evidência "${evidencia.nomeArquivo}" do controle "${evidencia.controle.nome}".`,
          ip: obterIp(req),
        },
      });
      return novo;
    });

    return NextResponse.json({ success: true, data: comentario }, { status: 201 });
  } catch (erro) {
    return erroInterno("POST /api/evidencias/:id/comentarios", erro, "Erro ao registrar o comentário.");
  }
}
