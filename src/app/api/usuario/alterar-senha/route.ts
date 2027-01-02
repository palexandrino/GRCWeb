// src/app/api/usuario/alterar-senha/route.ts
import { NextRequest, NextResponse } from "next/server";
import bcrypt from "bcrypt";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { exigirSessao, CONTA_PROPRIA, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { senhaSchema, primeiraMensagem } from "@/lib/validacao";
import { consumir, LIMITES } from "@/lib/rate-limit";
import { obterIp } from "@/lib/ip";

export const dynamic = "force-dynamic";

const trocaSchema = z
  .object({ senhaAtual: z.string().min(1, "Informe a senha atual.").max(256), novaSenha: senhaSchema })
  .refine((d) => d.senhaAtual !== d.novaSenha, "A nova senha deve ser diferente da atual.");

export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, CONTA_PROPRIA, { permitirSemMfa: true });
  if (!sessao.ok) return sessao.resposta;

  const limite = await consumir(`senha:${sessao.usuario.id}`, LIMITES.senhaPorConta.limite, LIMITES.senhaPorConta.janelaMs);
  if (!limite.permitido) {
    return NextResponse.json({ success: false, message: "Muitas tentativas. Tente novamente mais tarde." }, { status: 429 });
  }

  const validacao = trocaSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(primeiraMensagem(validacao.error));

  try {
    const usuario = await prisma.usuario.findUnique({ where: { id: sessao.usuario.id }, select: { senha: true, origem: true } });
    // Conta do login corporativo não tem senha no GRCWeb: a senha é a do provedor
    if (usuario && usuario.origem !== "LOCAL") {
      return erroValidacao("Esta conta usa o login corporativo. Troque a senha no provedor de identidade.");
    }
    if (!usuario || !(await bcrypt.compare(validacao.data.senhaAtual, usuario.senha))) {
      return erroValidacao("A senha atual informada está incorreta.");
    }

    // credenciaisAlteradasEm encerra as outras sessões abertas, inclusive esta: o usuário entra de novo
    await prisma.usuario.update({
      where: { id: sessao.usuario.id },
      data: { senha: await bcrypt.hash(validacao.data.novaSenha, 12), credenciaisAlteradasEm: new Date() },
    });
    await prisma.logAtividade.create({
      data: { usuarioId: sessao.usuario.id, acao: "ALTERAR_SENHA", detalhes: "O usuário alterou a própria senha.", ip: obterIp(req) },
    });

    return NextResponse.json({ success: true, message: "Senha alterada com sucesso! Entre novamente.", reautenticar: true });
  } catch (erro) {
    return erroInterno("POST /api/usuario/alterar-senha", erro, "Erro interno ao alterar a senha.");
  }
}
