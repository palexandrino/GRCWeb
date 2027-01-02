// src/app/api/admin/reset/route.ts
//
// Apaga normas, requisitos, controles, evidências, testes, riscos e achados. Exige ADMIN e a frase de confirmação no corpo,
// para que uma requisição acidental ou forjada não destrua os dados.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { excluirArquivo } from "@/lib/storage";
import { obterIp } from "@/lib/ip";

const FRASE_CONFIRMACAO = "APAGAR TODOS OS DADOS";

export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;

  const corpo = await lerJson<{ confirmacao?: string }>(req);
  if (corpo?.confirmacao !== FRASE_CONFIRMACAO) {
    return erroValidacao(`Para confirmar, envie a frase "${FRASE_CONFIRMACAO}".`);
  }

  try {
    // Só os arquivos das evidências apagadas saem do disco: os anexos das avaliações de fornecedores
    // (evidência imutável de avaliação concluída) ficam.
    const arquivos = await prisma.$transaction(async (tx) => {
      const evidencias = await tx.evidencia.findMany({ select: { urlArquivo: true } });
      await tx.achado.deleteMany({}); // ações caem em cascata
      await tx.risco.deleteMany({}); // vínculos e aceites caem em cascata
      await tx.norma.deleteMany({}); // requisitos e vínculos caem em cascata
      await tx.controle.deleteMany({}); // evidências e testes caem em cascata
      await tx.logAtividade.create({
        data: {
          usuarioId: sessao.usuario.id,
          acao: "CLEAR_SYSTEM",
          detalhes: "Executou o reset global: normas, requisitos, controles, evidências, testes, riscos e achados apagados.",
          ip: obterIp(req),
        },
      });
      return evidencias.map((e) => e.urlArquivo);
    });

    await Promise.allSettled(arquivos.map((u) => excluirArquivo(u)));
    return NextResponse.json({ success: true, message: "Base de GRC e arquivos de evidência apagados." });
  } catch (erro) {
    if ((erro as { code?: string })?.code === "P2003") {
      return NextResponse.json({ success: false, message: "O reset foi recusado: há registros que precisam ficar (incidentes ligados a riscos ou controles, versões aprovadas da Declaração de Aplicabilidade, normas no escopo de auditorias externas). Nada foi apagado." }, { status: 409 });
    }
    return erroInterno("POST /api/admin/reset", erro, "Erro ao executar o reset.");
  }
}
