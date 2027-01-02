// src/lib/sso-provisionar.ts
//
// Cria ou atualiza o usuário do GRCWeb a partir de um login SSO já validado (avaliarPerfilSso).
import { prisma } from "./prisma";
import { senhaInutilizavel, type PerfilAvaliado } from "./sso";

type PerfilValido = Extract<PerfilAvaliado, { ok: true }>;

// Marco de revogação das sessões antigas. O iat do JWT tem precisão de segundos e a sessão nova
// é emitida logo depois deste login: o marco fica no fim do segundo anterior para não revogá-la.
function marcoRevogacao(): Date {
  return new Date(Math.floor(Date.now() / 1000) * 1000 - 1);
}

export type ResultadoProvisao = { ok: true; usuarioId: string } | { ok: false; motivo: string };

export async function provisionarUsuarioSso(perfil: PerfilValido, ip: string): Promise<ResultadoProvisao> {
  const porId = await prisma.usuario.findUnique({
    where: { origem_idExterno: { origem: perfil.origem, idExterno: perfil.idExterno } },
  });

  if (porId) {
    const mudouPapel = perfil.papel !== undefined && perfil.papel !== porId.role;
    await prisma.usuario.update({
      where: { id: porId.id },
      data: {
        nome: perfil.nome,
        email: perfil.email,
        ...(perfil.papel !== undefined ? { role: perfil.papel } : {}),
        // Mudança de perfil no diretório encerra as sessões antigas (exigirSessao confere a data)
        ...(mudouPapel ? { credenciaisAlteradasEm: marcoRevogacao() } : {}),
      },
    });
    if (mudouPapel) {
      await prisma.logAtividade.create({
        data: { usuarioId: porId.id, acao: "SSO_PERFIL_ATUALIZADO", detalhes: `Perfil ${porId.role} → ${perfil.papel} pelo grupo do diretório.`, ip },
      });
    }
    await prisma.logAtividade.create({ data: { usuarioId: porId.id, acao: "SSO_LOGIN", detalhes: `Login por ${perfil.origem}.`, ip } });
    return { ok: true, usuarioId: porId.id };
  }

  const porEmail = await prisma.usuario.findUnique({ where: { email: perfil.email } });
  if (porEmail) {
    // Conta de auditor externo é sempre local e restrita à auditoria: nunca vira login corporativo.
    if (porEmail.role === "AUDITOR_EXTERNO") {
      return { ok: false, motivo: "O e-mail pertence a uma conta de auditor externo." };
    }
    // Vincula só conta local ainda não ligada a outro provedor
    if (porEmail.origem !== "LOCAL") {
      return { ok: false, motivo: `O e-mail já está vinculado a outra conta ${porEmail.origem}.` };
    }
    await prisma.usuario.update({
      where: { id: porEmail.id },
      data: {
        origem: perfil.origem,
        idExterno: perfil.idExterno,
        nome: perfil.nome,
        ...(perfil.papel !== undefined ? { role: perfil.papel } : {}),
        credenciaisAlteradasEm: marcoRevogacao(),
      },
    });
    await prisma.logAtividade.create({
      data: { usuarioId: porEmail.id, acao: "SSO_CONTA_VINCULADA", detalhes: `Conta local vinculada ao ${perfil.origem}; o login por senha deixa de valer.`, ip },
    });
    return { ok: true, usuarioId: porEmail.id };
  }

  const novo = await prisma.usuario.create({
    data: {
      nome: perfil.nome,
      email: perfil.email,
      senha: await senhaInutilizavel(),
      role: perfil.papel ?? "USER",
      origem: perfil.origem,
      idExterno: perfil.idExterno,
    },
  });
  await prisma.logAtividade.create({
    data: { usuarioId: novo.id, acao: "SSO_CONTA_CRIADA", detalhes: `Conta criada no primeiro login por ${perfil.origem} (perfil ${novo.role}).`, ip },
  });
  return { ok: true, usuarioId: novo.id };
}
