// src/app/api/trust-center/retencao/route.ts
//
// POST { dias } (só ADMIN): LGPD. Apaga os pedidos encerrados (recusados, revogados ou com o link vencido)
// há mais de N dias (mínimo 30), com os dados pessoais deles. Os registros de download ficam, sem o vínculo
// com o pedido. Pedido pendente ou com link ainda válido nunca é apagado (trigger).
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { primeiraMensagem } from "@/lib/validacao";
import { retencaoSchema } from "@/lib/trust";
import { agoraDoBanco } from "@/lib/trust-servidor";
import { obterIp } from "@/lib/ip";

export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;
  const v = retencaoSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  try {
    const limite = new Date((await agoraDoBanco(prisma)).getTime() - v.data.dias * 86_400_000);
    const apagadas = await prisma.$transaction(async (tx) => {
      const r = await tx.solicitacaoTrust.deleteMany({
        where: {
          OR: [
            { status: "RECUSADA", decididoEm: { lt: limite } },
            { status: "REVOGADA", revogadoEm: { lt: limite } },
            { status: "APROVADA", expiraEm: { lt: limite } },
          ],
        },
      });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "TRUST_RETENCAO_APLICADA", detalhes: `Apagou ${r.count} pedido(s) sob NDA encerrado(s) há mais de ${v.data.dias} dias.`, ip: obterIp(req) } });
      return r.count;
    });
    return NextResponse.json({ success: true, data: { apagadas } });
  } catch (erro) {
    return erroInterno("POST /api/trust-center/retencao", erro, "Erro ao aplicar a retenção.");
  }
}
