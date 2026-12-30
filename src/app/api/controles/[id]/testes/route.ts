// src/app/api/controles/[id]/testes/route.ts
//
// Testes de controle: separam "tem evidência" de "o controle funciona".
// Independência: o responsável pelo controle não testa o próprio controle (salvo EVIDENCIA_AUTOAPROVACAO).
// Teste reprovado abre um achado na mesma transação. O registro é imutável (trigger no banco).
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, LEITURA, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { prazoPadrao, testeCriarSchema } from "@/lib/achados";
import { permitirAutoaprovacao } from "@/lib/env";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };

const naoEncontrado = () => NextResponse.json({ success: false, message: "Controle não encontrado." }, { status: 404 });
const incluirTeste = { executadoPor: { select: { id: true, nome: true } }, evidencia: { select: { id: true, nomeArquivo: true } }, achado: { select: { id: true, status: true } } } as const;

// Evidência que pode sustentar um teste: já aprovada (vigente ou histórica)
const STATUS_EVIDENCIA_APROVADA = ["ATIVA", "SUBSTITUIDA", "EXPIRADA"] as const;

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();

  try {
    const testes = await prisma.testeControle.findMany({ where: { controleId: id.data }, orderBy: { criadoEm: "desc" }, include: incluirTeste });
    return NextResponse.json({ success: true, data: testes });
  } catch (erro) {
    return erroInterno("GET /api/controles/:id/testes", erro, "Erro ao listar os testes.");
  }
}

export async function POST(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();

  const validacao = testeCriarSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));
  const { severidadeAchado, evidenciaId, ...dados } = validacao.data;

  try {
    const controle = await prisma.controle.findUnique({ where: { id: id.data } });
    if (!controle) return naoEncontrado();

    const proprio = controle.responsavelEmail.trim().toLowerCase() === sessao.usuario.email.trim().toLowerCase();
    if (proprio && !permitirAutoaprovacao()) {
      return NextResponse.json(
        { success: false, message: "Independência: o responsável pelo controle não testa o próprio controle." },
        { status: 403 }
      );
    }

    if (evidenciaId) {
      const evidencia = await prisma.evidencia.findFirst({
        where: { id: evidenciaId, controleId: controle.id, status: { in: [...STATUS_EVIDENCIA_APROVADA] } },
        select: { id: true },
      });
      if (!evidencia) return erroValidacao("A evidência precisa ser deste controle e já ter sido aprovada.");
    }

    const teste = await prisma.$transaction(async (tx) => {
      const criado = await tx.testeControle.create({
        data: { ...dados, amostra: dados.amostra ?? null, evidenciaId: evidenciaId ?? null, controleId: controle.id, executadoPorId: sessao.usuario.id },
      });

      if (criado.resultado === "FALHOU") {
        const severidade = severidadeAchado ?? "MEDIA";
        await tx.achado.create({
          data: {
            titulo: `Teste reprovado: ${controle.nome}`.slice(0, 200),
            descricao: criado.conclusao,
            severidade,
            origem: "TESTE",
            responsavelEmail: controle.responsavelEmail,
            prazo: prazoPadrao(severidade),
            controleId: controle.id,
            testeId: criado.id,
            criadoPorId: sessao.usuario.id,
          },
        });
      }

      await tx.logAtividade.create({
        data: {
          usuarioId: sessao.usuario.id,
          acao: proprio ? "AUTOTESTE_CONTROLE" : "TESTE_CONTROLE",
          detalhes: `Registrou teste ${criado.resultado} no controle "${controle.nome}"${criado.resultado === "FALHOU" ? " e abriu achado" : ""}.`,
          ip: obterIp(req),
        },
      });
      return tx.testeControle.findUnique({ where: { id: criado.id }, include: incluirTeste });
    });

    return NextResponse.json({ success: true, data: teste }, { status: 201 });
  } catch (erro) {
    return erroInterno("POST /api/controles/:id/testes", erro, "Erro ao registrar o teste.");
  }
}
