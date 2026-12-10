// src/app/api/usuario/mfa/route.ts
//
// Ativação e desativação do MFA (TOTP) pelo próprio usuário.
import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import qrcode from "qrcode";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { exigirSessao, LEITURA, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { novoSegredoTotp, uriTotp, verificarTotp } from "@/lib/totp";
import { cifrar, decifrar, hashSha256 } from "@/lib/cripto";
import { consumir, LIMITES } from "@/lib/rate-limit";
import { obterIp } from "@/lib/ip";

export const dynamic = "force-dynamic";

const corpoSchema = z.object({
  codigo: z.string().trim().regex(/^\d{6}$/, "O código deve ter 6 dígitos."),
  acao: z.enum(["ATIVAR", "DESATIVAR"]).optional(),
});

// GET: estado do MFA e, se ainda não estiver ativo, um segredo novo para pareamento
export async function GET(req: NextRequest) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;

  try {
    const usuario = await prisma.usuario.findUnique({ where: { id: sessao.usuario.id }, select: { id: true, email: true, mfaAtivo: true } });
    if (!usuario) return NextResponse.json({ success: false, message: "Usuário não localizado." }, { status: 404 });
    if (usuario.mfaAtivo) return NextResponse.json({ success: true, mfaAtivo: true });

    const segredo = novoSegredoTotp();
    const qrCode = await qrcode.toDataURL(uriTotp(usuario.email, segredo));
    await prisma.usuario.update({ where: { id: usuario.id }, data: { mfaSecret: cifrar(segredo), mfaUltimoPasso: null } });

    return NextResponse.json({ success: true, mfaAtivo: false, secret: segredo, qrCode });
  } catch (erro) {
    return erroInterno("GET /api/usuario/mfa", erro, "Erro ao iniciar a configuração do MFA.");
  }
}

// POST: ativa (código do app confirma o pareamento) ou desativa (exige código válido)
export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;
  const ip = obterIp(req);

  if (!consumir(`mfa-config:${sessao.usuario.id}`, LIMITES.mfaPorConta.limite, LIMITES.mfaPorConta.janelaMs).permitido) {
    return NextResponse.json({ success: false, message: "Muitas tentativas. Tente novamente mais tarde." }, { status: 429 });
  }

  const validacao = corpoSchema.safeParse(await lerJson(req));
  if (!validacao.success) return erroValidacao(validacao.error.issues[0]?.message);
  const { codigo, acao } = validacao.data;

  try {
    const usuario = await prisma.usuario.findUnique({ where: { id: sessao.usuario.id } });
    if (!usuario) return NextResponse.json({ success: false, message: "Usuário não encontrado." }, { status: 404 });

    const segredo = decifrar(usuario.mfaSecret);
    if (!segredo) return erroValidacao("Configuração do MFA não iniciada.");

    const passo = await verificarTotp(segredo, codigo, usuario.mfaUltimoPasso);
    if (passo == null) {
      await prisma.logAtividade.create({ data: { usuarioId: usuario.id, acao: "MFA_FAILED_TOKEN", detalhes: "Código inválido na configuração do MFA.", ip } });
      return erroValidacao("Código incorreto ou expirado.");
    }

    if (acao === "DESATIVAR") {
      if (!usuario.mfaAtivo) return erroValidacao("O MFA já está desativado.");
      await prisma.$transaction([
        prisma.usuario.update({
          where: { id: usuario.id },
          data: { mfaAtivo: false, mfaSecret: null, mfaUltimoPasso: null, credenciaisAlteradasEm: new Date() },
        }),
        prisma.codigoRecuperacao.deleteMany({ where: { usuarioId: usuario.id } }),
        prisma.logAtividade.create({ data: { usuarioId: usuario.id, acao: "MFA_DISABLED", detalhes: "O usuário desativou o próprio MFA.", ip } }),
      ]);
      return NextResponse.json({ success: true, message: "MFA desativado. Entre novamente.", reautenticar: true });
    }

    if (usuario.mfaAtivo) return erroValidacao("O MFA já está ativo.");

    // Kit de emergência: 8 códigos de uso único (32 bits cada), guardados só como hash
    const codigos = Array.from({ length: 8 }, () => {
      const hex = crypto.randomBytes(4).toString("hex").toUpperCase();
      return `${hex.slice(0, 4)}-${hex.slice(4)}`;
    });

    await prisma.$transaction([
      prisma.codigoRecuperacao.deleteMany({ where: { usuarioId: usuario.id } }),
      prisma.usuario.update({ where: { id: usuario.id }, data: { mfaAtivo: true, mfaUltimoPasso: passo } }),
      prisma.codigoRecuperacao.createMany({ data: codigos.map((c) => ({ codigo: hashSha256(c), usuarioId: usuario.id })) }),
      prisma.logAtividade.create({ data: { usuarioId: usuario.id, acao: "MFA_ENABLED", detalhes: "O usuário ativou o MFA e gerou 8 códigos de recuperação.", ip } }),
    ]);

    return NextResponse.json({ success: true, message: "MFA ativado com sucesso!", codigosBackup: codigos });
  } catch (erro) {
    return erroInterno("POST /api/usuario/mfa", erro, "Erro ao processar o MFA.");
  }
}
