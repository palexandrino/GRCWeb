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
import { obterIp } from "./ip";
import { verificarTotp } from "./totp";
import { decifrar, hashSha256 } from "./cripto";

// Hash fixo usado quando o e-mail não existe, para o tempo de resposta não revelar contas válidas.
const HASH_FICTICIO = "$2b$12$3qKSLjq9.6DQ/3qeLZdOFuGWOcUNahERzrusl9dG7iT.2AsPTgrmq";

// Mensagens lidas pela tela de login
export const ERRO_CREDENCIAIS = "CREDENCIAIS_INVALIDAS";
export const ERRO_MFA_REQUERIDO = "MFA_REQUERIDO";
export const ERRO_MFA_INVALIDO = "MFA_INVALIDO";
export const ERRO_BLOQUEADO = "MUITAS_TENTATIVAS";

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

        // Limite por IP e por conta, antes de qualquer verificação de senha
        const porIp = consumir(`login:ip:${ip}`, LIMITES.loginPorIp.limite, LIMITES.loginPorIp.janelaMs);
        const porConta = consumir(`login:conta:${email}`, LIMITES.loginPorConta.limite, LIMITES.loginPorConta.janelaMs);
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

        if (usuario.mfaAtivo) {
          if (!codigo) throw new Error(ERRO_MFA_REQUERIDO);

          const porMfa = consumir(`mfa:conta:${usuario.id}`, LIMITES.mfaPorConta.limite, LIMITES.mfaPorConta.janelaMs);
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
          zerar(`mfa:conta:${usuario.id}`);
        }

        zerar(`login:conta:${email}`);
        await registrar("LOGIN_SUCCESS", `Sessão criada (MFA ativo: ${usuario.mfaAtivo}).`, ip, usuario.id);

        return { id: usuario.id, name: usuario.nome, email: usuario.email, role: usuario.role, mfa: usuario.mfaAtivo };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user, trigger }) {
      if (user) {
        token.id = user.id;
        token.role = (user as { role?: string }).role;
        token.mfa = (user as { mfa?: boolean }).mfa === true;
      }
      // Depois de ativar o MFA, a tela chama update(): o estado é relido do banco, nunca do navegador
      if (trigger === "update" && token.id) {
        const atual = await prisma.usuario.findUnique({ where: { id: token.id as string }, select: { mfaAtivo: true } });
        token.mfa = atual?.mfaAtivo === true;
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
