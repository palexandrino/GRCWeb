// src/app/api/importar/route.ts
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma"; 
import { exigirSessao, ADMIN, lerJson } from "@/lib/sessao";
import { obterIp } from "@/lib/ip";
import { z } from "zod";
import { ehTravaBiblioteca, MENSAGEM_TRAVA_BIBLIOTECA } from "@/lib/biblioteca/guarda";

// Validação de cada linha da planilha: campos obrigatórios e tamanhos máximos
const linhaImportacaoSchema = z.object({
  codigoNorma: z.string().trim().min(1, "Código da norma é obrigatório.").max(150),
  descricaoNorma: z.string().trim().max(2000).optional().transform((s) => s ?? ""),
  codigoRequisito: z.string().trim().min(1, "Código do requisito é obrigatório.").max(50),
  descricao: z.string().trim().max(4000).optional().transform((s) => s || "Sem descrição fornecida"),
});

// Limite de linhas por carga para evitar transações gigantes e esgotamento de memória
const payloadImportacaoSchema = z.object({
  linhas: z.array(linhaImportacaoSchema).min(1, "A planilha não tem linhas.").max(5000, "Máximo de 5.000 linhas por carga."),
});

export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;
  const ipOrigem = obterIp(req);

  try {
    const body = await lerJson(req, 10_000_000);

    // 2. Validação Estrita do Payload com Zod
    const resultadoValidacao = payloadImportacaoSchema.safeParse(body);
    if (!resultadoValidacao.success) {
      return NextResponse.json({
        success: false,
        message: "Dados de planilha inválidos ou corrompidos.",
        errors: resultadoValidacao.error.issues.slice(0, 10).map((i) => ({ linha: i.path[1], campo: i.path[2], mensagem: i.message }))
      }, { status: 400 });
    }

    const { linhas } = resultadoValidacao.data;

    // Normas da biblioteca não recebem carga por planilha (o texto vem do catálogo).
    const nomes = [...new Set(linhas.map((l) => l.codigoNorma))];
    const travadas = await prisma.norma.findMany({ where: { nome: { in: nomes }, origemBiblioteca: { not: null } }, select: { nome: true } });
    if (travadas.length > 0) {
      return NextResponse.json({ success: false, message: `${MENSAGEM_TRAVA_BIBLIOTECA} Normas na planilha: ${travadas.map((n) => n.nome).join(", ")}.` }, { status: 409 });
    }
    let registrosCriados = 0;

    // 3. Execução Atômica via Transaction (Se uma linha falhar, o banco inteiro retrocede)
    await prisma.$transaction(async (tx) => {
      
      // Otimização Sênior: Mapeia todas as normas existentes no banco de uma vez só (Evita N+1 query)
      const todasNormas = await tx.norma.findMany();
      const mapaNormas = new Map<string, string>(); // Chave: NomeNorma, Valor: ID_Norma
      todasNormas.forEach(n => mapaNormas.set(n.nome, n.id));

      // Loop Otimizado de Processamento
      for (const linha of linhas) {
        const { codigoNorma, descricaoNorma, codigoRequisito, descricao } = linha;
        let normaId = mapaNormas.get(codigoNorma);

        // Se a norma não existir no mapa local, faz o Upsert e atualiza o mapa em memória
        if (!normaId) {
          const normaBanco = await tx.norma.upsert({
            where: { nome: codigoNorma },
            update: {
              descricao: descricaoNorma !== "" ? descricaoNorma : undefined
            },
            create: {
              nome: codigoNorma,
              descricao: descricaoNorma !== "" ? descricaoNorma : `${codigoNorma} - Carga Automática`,
            },
          });
          normaId = normaBanco.id;
          mapaNormas.set(codigoNorma, normaId);
        }

        // Verifica a existência do requisito associado à norma pai
        const requisitoExistente = await tx.requisito.findFirst({
          where: {
            codigo: codigoRequisito,
            normaId: normaId,
          },
        });

        if (!requisitoExistente) {
          const criado = await tx.requisito.create({
            data: {
              codigo: codigoRequisito,
              descricao: descricao,
              normaId: normaId,
            },
          });
          registrosCriados++;
          // Histórico da Declaração de Aplicabilidade: quem importou mexeu na estrutura da norma.
          await tx.historicoSoa.create({ data: { normaId, requisitoId: criado.id, codigo: codigoRequisito, tipo: "REQUISITO_IMPORTADO", usuarioId: sessao.usuario.id } });
        } else if (requisitoExistente.descricao !== descricao) {
          // Texto novo: o banco apaga a decisão da SoA (trigger) e o histórico registra quem importou.
          await tx.requisito.update({
            where: { id: requisitoExistente.id },
            data: { descricao: descricao },
          });
          await tx.historicoSoa.create({ data: { normaId, requisitoId: requisitoExistente.id, codigo: codigoRequisito, tipo: "REQUISITO_IMPORTADO", usuarioId: sessao.usuario.id } });
        }
      }

      // 4. Gravação da Trilha de Auditoria Forense Inviolável (Dentro da transação)
      const nomeOperador = sessao.usuario.nome || sessao.usuario.email;
      await tx.logAtividade.create({
        data: {
          acao: "IMPORTAR_PLANILHA",
          detalhes: `Carga massiva de requisitos executada por ${nomeOperador}. Total de ${registrosCriados} novos itens persistidos.`,
          usuarioId: sessao.usuario.id,
          ip: ipOrigem
        },
      });
    }, {
      timeout: 60_000 // cargas de até 5.000 linhas
    });

    return NextResponse.json({
      success: true,
      message: "Planilha processada e gravada com sucesso de forma íntegra!",
      count: registrosCriados,
    });

  } catch (error: unknown) {
    if (ehTravaBiblioteca(error)) return NextResponse.json({ success: false, message: MENSAGEM_TRAVA_BIBLIOTECA }, { status: 409 });
    console.error("[POST /api/importar]", error instanceof Error ? error.message : error);
    return NextResponse.json(
      { success: false, message: "Falha técnica interna no processamento e persistência da carga de dados." },
      { status: 500 }
    );
  }
}