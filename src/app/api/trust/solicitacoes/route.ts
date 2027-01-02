// src/app/api/trust/solicitacoes/route.ts
//
// Rota PÚBLICA: pedido de acesso a documentos sob NDA. Registra nome, e-mail, empresa, o aceite da versão
// vigente do termo (o banco grava o hash e a data), o IP e o navegador. A resposta é sempre a mesma, com
// ou sem pedido anterior do e-mail; o campo armadilha descarta robôs sem avisar. Limite por IP e e-mail.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { primeiraMensagem } from "@/lib/validacao";
import { consumir } from "@/lib/rate-limit";
import { obterIp } from "@/lib/ip";
import { solicitacaoPublicaSchema } from "@/lib/trust";
import { carregarConfig, violouRegraTrust } from "@/lib/trust-servidor";

const RESPOSTA = { success: true, message: "Recebemos o seu pedido. Se for aprovado, você receberá um link pessoal por e-mail." };

export async function POST(req: NextRequest) {
  const ip = obterIp(req);
  const porIp = await consumir(`trust:solicitacao:ip:${ip}`, 5, 60 * 60_000);
  if (!porIp.permitido) return NextResponse.json({ success: false, message: "Muitos pedidos deste endereço. Tente mais tarde." }, { status: 429 });
  const v = solicitacaoPublicaSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  // O aceite (literal true) já foi conferido pelo schema; o banco grava a versão e o hash do termo.
  const { site, documentoIds, nome, email, empresa, motivo, termoId } = v.data;
  const dados = { nome, email, empresa, motivo: motivo ?? null, termoId };
  if (site) return NextResponse.json(RESPOSTA, { status: 201 }); // robô: finge que deu certo
  const porEmail = await consumir(`trust:solicitacao:email:${dados.email}`, 3, 24 * 60 * 60_000);
  if (!porEmail.permitido) return NextResponse.json(RESPOSTA, { status: 201 }); // não revela que o e-mail já pediu
  try {
    const config = await carregarConfig();
    if (!config.publicado) return NextResponse.json({ success: false, message: "Trust Center não publicado." }, { status: 404 });
    const s = await prisma.$transaction(async (tx) => {
      const criada = await tx.solicitacaoTrust.create({
        data: { ...dados, ip: ip.slice(0, 64), agenteUsuario: req.headers.get("user-agent")?.slice(0, 300) ?? null, documentos: { create: [...new Set(documentoIds)].map((documentoId) => ({ documentoId })) } },
        select: { id: true },
      });
      await tx.logAtividade.create({ data: { usuarioId: null, acao: "TRUST_SOLICITACAO_RECEBIDA", detalhes: `Pedido de acesso sob NDA recebido (${criada.id}, ${documentoIds.length} documento(s)).`, ip } });
      return criada;
    });
    void s;
    return NextResponse.json(RESPOSTA, { status: 201 });
  } catch (erro) {
    const regra = violouRegraTrust(erro);
    if (regra) return NextResponse.json({ success: false, message: "A página mudou enquanto você preenchia. Recarregue e tente de novo." }, { status: 409 });
    return erroInterno("POST /api/trust/solicitacoes", erro, "Erro ao registrar o pedido.");
  }
}
