// src/app/api/politicas/[id]/ciencia/route.ts
//
// POST: "li e concordo" da versão vigente, por qualquer usuário autenticado. Leva o hash do texto que
// a pessoa leu: o banco recusa se não for o texto vigente (versão trocada enquanto ela lia). Uma vez
// por pessoa e versão; não se altera nem se apaga.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, LEITURA, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { comHashSchema } from "@/lib/politicas";
import { codigoRegraBanco } from "@/lib/politicas-servidor";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ success: false, message: "Política não encontrada." }, { status: 404 });
  const v = comHashSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  try {
    const vigente = await prisma.versaoPolitica.findFirst({ where: { politicaId: id.data, status: "VIGENTE" }, select: { id: true, numero: true, hash: true, politica: { select: { codigo: true } } } });
    if (!vigente) return NextResponse.json({ success: false, message: "Esta política ainda não tem versão publicada." }, { status: 404 });
    if (vigente.hash !== v.data.hash) return NextResponse.json({ success: false, message: "Uma nova versão foi publicada enquanto você lia. Recarregue e leia o texto atual." }, { status: 409 });
    const ip = obterIp(req);
    const c = await prisma.$transaction(async (tx) => {
      const criada = await tx.cienciaPolitica.create({
        // Nome, e-mail e data são fixados pelo banco (do cadastro e do relógio do banco).
        data: { versaoId: vigente.id, usuarioId: sessao.usuario.id, usuarioNome: sessao.usuario.nome, usuarioEmail: sessao.usuario.email, hash: v.data.hash, ip },
        select: { criadoEm: true },
      });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "POLITICA_CIENCIA", detalhes: `Registrou ciência da versão ${vigente.numero} da política ${vigente.politica.codigo}.`, ip } });
      return criada;
    });
    return NextResponse.json({ success: true, data: c }, { status: 201 });
  } catch (erro: unknown) {
    if ((erro as { code?: string })?.code === "P2002") return NextResponse.json({ success: false, message: "Você já registrou ciência desta versão." }, { status: 409 });
    // A versão deixou de ser vigente entre a leitura e o registro (o banco confere: SQLSTATE PL002).
    if (codigoRegraBanco(erro) === "PL002") return NextResponse.json({ success: false, message: "Uma nova versão foi publicada enquanto você lia. Recarregue e leia o texto atual." }, { status: 409 });
    return erroInterno("POST /api/politicas/:id/ciencia", erro, "Erro ao registrar a ciência.");
  }
}
