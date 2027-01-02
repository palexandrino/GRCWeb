// src/lib/auth.ts
//
// Configuração do NextAuth (credenciais + MFA TOTP/códigos de recuperação).
// Fica fora do route handler porque o Next só permite exportar handlers HTTP em route.ts.

import type { AuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import bcrypt from "bcrypt";
import { prisma } from "./prisma";
import { segredoNextAuth } from "./env";
import { consumir, zerar, LIMITES } from "./rate-limit";
import { IP_DESCONHECIDO, obterIp } from "./ip";
import { verificarTotp } from "./totp";
import { decifrar, hashSha256 } from "./cripto";
import { avaliarPerfilSso, lerConfigSso, provedoresSso } from "./sso";
import { provisionarUsuarioSso } from "./sso-provisionar";

// Hash fixo usado quando o e-mail não existe, para o tempo de resposta não revelar contas válidas.
const HASH_FICTICIO = "$2b$12$3qKSLjq9.6DQ/3qeLZdOFuGWOcUNahERzrusl9dG7iT.2AsPTgrmq";

// Mensagens lidas pela tela de login
export const ERRO_CREDENCIAIS = "CREDENCIAIS_INVALIDAS";
export const ERRO_MFA_REQUERIDO = "MFA_REQUERIDO";
export const ERRO_MFA_INVALIDO = "MFA_INVALIDO";
export const ERRO_BLOQUEADO = "MUITAS_TENTATIVAS";
export const ERRO_USE_SSO = "USE_SSO";
export const ERRO_AUDITOR_FORA_DA_JANELA = "AUDITOR_FORA_DA_JANELA";

const SESSAO_HORAS = 8;

async function registrar(acao: string, detalhes: string, ip: string, usuarioId?: string) {
  await prisma.logAtividade.create({ data: { acao, detalhes, ip, usuarioId: usuarioId ?? null } });
}

export const authOptions: AuthOptions = {
  session: { strategy: "jwt", maxAge: SESSAO_HORAS * 60 * 60 },
  jwt: { maxAge: SESSAO_HORAS * 60 * 60 },
  providers: [
    CredentialsProvider({
      name: "Credentials",
      credentials: {
        email: { label: "Email", type: "text" },
        senha: { label: "Senha", type: "password" },
        codigoMfa: { label: "CodigoMfa", type: "text" },
      },
      async authorize(credentials, req) {
        const ip = obterIp({ headers: new Headers((req?.headers ?? {}) as Record<string, string>) });
        const email = String(credentials?.email ?? "").trim().toLowerCase().slice(0, 254);
        const senha = String(credentials?.senha ?? "");
        const codigo = String(credentials?.codigoMfa ?? "").trim().toUpperCase();

        if (!email || !senha || senha.length > 256) throw new Error(ERRO_CREDENCIAIS);

        // Limite por IP e por conta, antes de qualquer verificação de senha.
        // Sem IP confiável (TRUST_PROXY desligado), todos cairiam no mesmo balde "desconhecido" e 20
        // tentativas de qualquer um bloqueariam o login de todos: vale só o limite por conta.
        // A conta só é contada se o IP ainda estiver liberado, para um cliente já bloqueado não criar
        // contadores novos sem limite (um por e-mail inventado).
        const porIp = ip === IP_DESCONHECIDO ? { permitido: true } : await consumir(`login:ip:${ip}`, LIMITES.loginPorIp.limite, LIMITES.loginPorIp.janelaMs);
        const porConta = porIp.permitido ? await consumir(`login:conta:${email}`, LIMITES.loginPorConta.limite, LIMITES.loginPorConta.janelaMs) : { permitido: false };
        if (!porIp.permitido || !porConta.permitido) {
          await registrar("LOGIN_BLOQUEADO", "Login bloqueado temporariamente por excesso de tentativas.", ip);
          throw new Error(ERRO_BLOQUEADO);
        }

        const usuario = await prisma.usuario.findUnique({ where: { email } });
        const senhaCorreta = await bcrypt.compare(senha, usuario?.senha ?? HASH_FICTICIO);

        if (!usuario || !senhaCorreta) {
          await registrar("LOGIN_FAILED_CREDENTIALS", "Tentativa de login com credenciais inválidas.", ip, usuario?.id);
          throw new Error(ERRO_CREDENCIAIS);
        }

        // Conta vinculada ao Entra ID ou ao Google: só entra pelo provedor (o desligamento no diretório vale)
        if (usuario.origem !== "LOCAL") {
          await registrar("LOGIN_SSO_EXIGIDO", `Tentativa de login por senha em conta ${usuario.origem}.`, ip, usuario.id);
          throw new Error(ERRO_USE_SSO);
        }

        // Auditor externo (v0.14.0): só entra com acesso ativo a uma auditoria aberta, dentro da janela.
        if (usuario.role === "AUDITOR_EXTERNO") {
          const [vigente] = await prisma.$queryRaw<{ ok: boolean }[]>`
            SELECT EXISTS (SELECT 1 FROM "AcessoAuditor" a WHERE a."usuarioId" = ${usuario.id} AND a."revogadoEm" IS NULL
              AND grc_auditor_vigente(a."usuarioId", a."auditoriaId")) AS ok`;
          if (!vigente?.ok) {
            await registrar("LOGIN_AUDITOR_FORA_DA_JANELA", "Auditor externo sem acesso ativo ou fora da janela da auditoria.", ip, usuario.id);
            throw new Error(ERRO_AUDITOR_FORA_DA_JANELA);
          }
        }

        if (usuario.mfaAtivo) {
          if (!codigo) throw new Error(ERRO_MFA_REQUERIDO);

          const porMfa = await consumir(`mfa:conta:${usuario.id}`, LIMITES.mfaPorConta.limite, LIMITES.mfaPorConta.janelaMs);
          if (!porMfa.permitido) {
            await registrar("MFA_BLOQUEADO", "Segundo fator bloqueado temporariamente por excesso de tentativas.", ip, usuario.id);
            throw new Error(ERRO_BLOQUEADO);
          }

          if (/^\d{6}$/.test(codigo)) {
            const segredo = decifrar(usuario.mfaSecret);
            const passo = segredo ? await verificarTotp(segredo, codigo, usuario.mfaUltimoPasso) : null;
            if (passo == null) {
              await registrar("MFA_FAILED_TOKEN", "Código TOTP inválido, expirado ou reutilizado.", ip, usuario.id);
              throw new Error(ERRO_MFA_INVALIDO);
            }
            await prisma.usuario.update({ where: { id: usuario.id }, data: { mfaUltimoPasso: passo } });
          } else if (/^[0-9A-F]{4}-[0-9A-F]{4}$/.test(codigo)) {
            // Consome o código de recuperação de forma atômica: só um login vence a corrida
            const consumido = await prisma.codigoRecuperacao.updateMany({
              where: { usuarioId: usuario.id, codigo: hashSha256(codigo), usado: false },
              data: { usado: true, usadoEm: new Date() },
            });
            if (consumido.count !== 1) {
              await registrar("MFA_FAILED_BACKUP", "Código de recuperação inválido ou já utilizado.", ip, usuario.id);
              throw new Error(ERRO_MFA_INVALIDO);
            }
            await registrar("MFA_BACKUP_USED", "Login com código de recuperação.", ip, usuario.id);
          } else {
            throw new Error(ERRO_MFA_INVALIDO);
          }
          await zerar(`mfa:conta:${usuario.id}`);
        }

        await zerar(`login:conta:${email}`);
        await registrar("LOGIN_SUCCESS", `Sessão criada (MFA ativo: ${usuario.mfaAtivo}).`, ip, usuario.id);

        return { id: usuario.id, name: usuario.nome, email: usuario.email, role: usuario.role, mfa: usuario.mfaAtivo };
      },
    }),
    ...provedoresSso(),
  ],
  callbacks: {
    // Login SSO: valida o token de ID (tenant, domínio, grupo de acesso) e cria ou atualiza a conta
    async signIn({ account, profile }) {
      if (!account || account.provider === "credentials") return true;
      const claims = (profile ?? {}) as Record<string, unknown>;
      const perfil = avaliarPerfilSso(account.provider, claims, lerConfigSso());
      if (!perfil.ok) {
        await registrar("SSO_NEGADO", `${account.provider}: ${perfil.motivo}`, "sso");
        return false;
      }
      const provisao = await provisionarUsuarioSso(perfil, "sso");
      if (!provisao.ok) {
        await registrar("SSO_NEGADO", `${account.provider}: ${provisao.motivo}`, "sso");
        return false;
      }
      return true;
    },
    async jwt({ token, user, account, profile, trigger }) {
      if (account && account.provider !== "credentials") {
        // O id do token passa a ser o do GRCWeb, não o do provedor
        const perfil = avaliarPerfilSso(account.provider, (profile ?? {}) as Record<string, unknown>, lerConfigSso());
        const origem = perfil.ok ? perfil.origem : undefined;
        const usuario = origem
          ? await prisma.usuario.findUnique({ where: { origem_idExterno: { origem, idExterno: account.providerAccountId } } })
          : null;
        if (!usuario || !perfil.ok) throw new Error("Conta SSO não encontrada.");
        token.id = usuario.id;
        token.sub = usuario.id;
        token.role = usuario.role;
        token.mfaIdp = perfil.mfaDoProvedor;
        token.mfa = usuario.mfaAtivo || perfil.mfaDoProvedor;
      } else if (user) {
        token.id = user.id;
        token.role = (user as { role?: string }).role;
        token.mfa = (user as { mfa?: boolean }).mfa === true;
      }
      // Depois de ativar o MFA, a tela chama update(): o estado é relido do banco, nunca do navegador
      if (trigger === "update" && token.id) {
        const atual = await prisma.usuario.findUnique({ where: { id: token.id as string }, select: { mfaAtivo: true } });
        token.mfa = atual?.mfaAtivo === true || token.mfaIdp === true;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as { id?: string; role?: string }).id = token.id as string;
        (session.user as { id?: string; role?: string }).role = token.role as string;
      }
      return session;
    },
  },
  pages: { signIn: "/login" },
  secret: segredoNextAuth(),
};
