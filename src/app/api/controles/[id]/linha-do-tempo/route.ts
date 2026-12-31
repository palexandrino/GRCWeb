// src/app/api/controles/[id]/linha-do-tempo/route.ts
// Tudo o que aconteceu com o controle (evidências, testes, achados, ações e riscos) numa resposta só.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, LEITURA, erroInterno } from "@/lib/sessao";
import { idSchema } from "@/lib/validacao";
import { montarLinhaDoTempo } from "@/lib/achados";

type Contexto = { params: Promise<{ id: string }> };

const nome = { select: { nome: true } } as const;

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;

  const naoEncontrado = NextResponse.json({ success: false, message: "Controle não encontrado." }, { status: 404 });
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado;

  try {
    const controle = await prisma.controle.findUnique({
      where: { id: id.data },
      include: {
        controlesRequisitos: { include: { requisito: { select: { id: true, codigo: true, norma: { select: { nome: true } } } } } },
        evidencias: { orderBy: { dataUpload: "desc" }, take: 200, include: { enviadoPor: nome, revisadoPor: nome } },
        testes: { orderBy: { criadoEm: "desc" }, take: 200, include: { executadoPor: nome, evidencia: { select: { id: true, nomeArquivo: true } } } },
        achados: {
          orderBy: { criadoEm: "desc" },
          take: 200,
          include: { criadoPor: nome, encerradoPor: nome, acoes: { include: { concluidaPor: nome } } },
        },
        riscos: { include: { risco: { select: { id: true, titulo: true } } } },
        metricas: { where: { ativo: true }, orderBy: { criadoEm: "asc" }, include: { leituras: { orderBy: { lidoEm: "desc" }, take: 1 } } },
      },
    });
    if (!controle) return naoEncontrado;

    const eventos = montarLinhaDoTempo({ evidencias: controle.evidencias, testes: controle.testes, achados: controle.achados, riscos: controle.riscos });
    const { evidencias, testes, achados, riscos, metricas, ...dados } = controle;
    // Leitura com mais de 48 horas: a sincronização parou (token revogado, GovernorWeb fora do ar) e o verde não vale mais.
    const limite = Date.now() - 48 * 3_600_000;
    const indicadores = metricas.map(({ leituras, ...m }) => {
      const ultima = leituras[0] ?? null;
      // O snapshot bruto fica no banco (perícia); a tela não precisa dele.
      const ultimaLeitura = ultima ? Object.fromEntries(Object.entries(ultima).filter(([k]) => k !== "snapshot")) : null;
      // Mapeamento ainda sem leitura não é "desatualizado": aguarda a primeira sincronização.
      return { ...m, ultimaLeitura, desatualizada: !!ultima && ultima.lidoEm.getTime() < limite };
    });
    // Divergência: o último teste diz que o controle funciona e alguma métrica do GovernorWeb não comprova (fora, sem dado ou desatualizada).
    const divergencia = testes[0]?.resultado === "PASSOU" && indicadores.some((i) => i.desatualizada || (i.ultimaLeitura && !(i.ultimaLeitura as { conforme?: boolean }).conforme));

    return NextResponse.json({
      success: true,
      data: {
        controle: dados,
        ultimoTeste: testes[0] ?? null,
        testes,
        achadosAbertos: achados.filter((a) => a.status !== "ENCERRADO").map((a) => ({ id: a.id, titulo: a.titulo, severidade: a.severidade, prazo: a.prazo, status: a.status })),
        evidenciasAprovadas: evidencias.filter((e) => ["ATIVA", "SUBSTITUIDA", "EXPIRADA"].includes(e.status)).map((e) => ({ id: e.id, nomeArquivo: e.nomeArquivo, status: e.status })),
        riscos: riscos.map((r) => r.risco),
        indicadores,
        divergencia,
        eventos,
      },
    });
  } catch (erro) {
    return erroInterno("GET /api/controles/:id/linha-do-tempo", erro, "Erro ao montar a linha do tempo.");
  }
}
