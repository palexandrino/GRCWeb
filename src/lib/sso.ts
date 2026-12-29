// src/lib/sso.ts
//
// Login corporativo (OIDC) com Microsoft Entra ID e Google Workspace.
//
// Regras:
//  - Entra ID: só o tenant configurado (claim tid). O perfil vem dos grupos do diretório a cada login,
//    então mudar o grupo no Entra muda o perfil no próximo acesso. Com SSO_GRUPO_ACESSO definido,
//    quem não está no grupo não entra.
//  - Google: só e-mail verificado e, se configurado, domínio (hd) permitido. O Google não envia grupos
//    no token, então o perfil é o definido no GRCWeb (conta nova entra como USER).
//  - MFA: o login pelo Entra cumpre o MFA obrigatório quando o token traz "mfa" no claim amr ou quando
//    SSO_ENTRA_MFA_GARANTIDO=true (o acesso condicional do tenant exige MFA para este aplicativo).
//    Nos demais casos, vale o TOTP do GRCWeb.
//  - Conta SSO não entra com senha local: o desligamento no diretório vale no próximo login.

import type { Provider } from "next-auth/providers/index";
import AzureADProvider from "next-auth/providers/azure-ad";
import GoogleProvider from "next-auth/providers/google";
import { randomBytes } from "node:crypto";
import bcrypt from "bcrypt";
import type { Papel } from "./sessao";

export type OrigemSso = "ENTRA" | "GOOGLE";

export const PROVEDOR_ENTRA = "azure-ad";
export const PROVEDOR_GOOGLE = "google";

export type ConfigSso = {
  entraTenantId?: string;
  grupoAdmin?: string;
  grupoAuditor?: string;
  grupoAcesso?: string;
  dominiosPermitidos: string[];
  // Aceita "mfa" no claim amr do Entra como segundo fator
  aceitarMfaDoProvedor: boolean;
  // O acesso condicional do tenant exige MFA para o aplicativo: todo login pelo Entra já teve MFA
  mfaGarantidoEntra: boolean;
};

export function lerConfigSso(env: Record<string, string | undefined> = process.env): ConfigSso {
  return {
    entraTenantId: env.AZURE_AD_TENANT_ID?.trim() || undefined,
    grupoAdmin: env.SSO_GRUPO_ADMIN?.trim() || undefined,
    grupoAuditor: env.SSO_GRUPO_AUDITOR?.trim() || undefined,
    grupoAcesso: env.SSO_GRUPO_ACESSO?.trim() || undefined,
    dominiosPermitidos: (env.SSO_DOMINIOS_PERMITIDOS ?? "")
      .split(",")
      .map((d) => d.trim().toLowerCase())
      .filter(Boolean),
    aceitarMfaDoProvedor: env.SSO_ACEITAR_MFA_DO_PROVEDOR !== "false",
    mfaGarantidoEntra: env.SSO_ENTRA_MFA_GARANTIDO === "true",
  };
}

// Provedores ligados só quando as variáveis estão completas
export function provedoresSso(env: Record<string, string | undefined> = process.env): Provider[] {
  const lista: Provider[] = [];
  const tenant = env.AZURE_AD_TENANT_ID?.trim();
  if (env.AZURE_AD_CLIENT_ID && env.AZURE_AD_CLIENT_SECRET && tenant && tenant !== "common" && tenant !== "organizations") {
    lista.push(
      AzureADProvider({
        clientId: env.AZURE_AD_CLIENT_ID,
        clientSecret: env.AZURE_AD_CLIENT_SECRET,
        tenantId: tenant,
        authorization: { params: { scope: "openid profile email" } },
        // Perfil lido do token de ID (claims tid, oid, groups e amr), não do endpoint userinfo
        idToken: true,
        checks: ["pkce", "state", "nonce"],
        // Sem chamada ao Graph para buscar foto: só os dados do token de ID
        profile(perfil) {
          return {
            id: String(perfil.oid ?? perfil.sub),
            name: perfil.name ?? null,
            email: String(perfil.email ?? perfil.preferred_username ?? "").toLowerCase() || null,
            image: null,
          };
        },
      })
    );
  }
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    lista.push(
      GoogleProvider({
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        authorization: { params: { prompt: "select_account" } },
      })
    );
  }
  return lista;
}

export type PerfilAvaliado =
  | {
      ok: true;
      origem: OrigemSso;
      idExterno: string;
      email: string;
      nome: string;
      // Perfil vindo do diretório (só Entra); undefined = manter o do GRCWeb
      papel?: Papel;
      mfaDoProvedor: boolean;
    }
  | { ok: false; motivo: string };

type Claims = Record<string, unknown>;

function texto(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function dominioPermitido(email: string, config: ConfigSso): boolean {
  if (config.dominiosPermitidos.length === 0) return true;
  const dominio = email.split("@")[1]?.toLowerCase() ?? "";
  return config.dominiosPermitidos.includes(dominio);
}

// Valida o token de ID do provedor e decide perfil e MFA. Função pura: testável sem rede nem banco.
export function avaliarPerfilSso(provedor: string, claims: Claims, config: ConfigSso): PerfilAvaliado {
  if (provedor === PROVEDOR_ENTRA) {
    if (!config.entraTenantId || texto(claims.tid) !== config.entraTenantId) {
      return { ok: false, motivo: "Tenant do Entra ID diferente do configurado." };
    }
    const idExterno = texto(claims.oid);
    const email = (texto(claims.email) || texto(claims.preferred_username)).toLowerCase();
    if (!idExterno || !email.includes("@")) return { ok: false, motivo: "Token sem oid ou e-mail." };
    if (!dominioPermitido(email, config)) return { ok: false, motivo: "Domínio de e-mail não permitido." };

    // Excesso de grupos: o Entra omite a lista e manda _claim_names. Sem a lista, não há como decidir o perfil.
    if (claims._claim_names && !Array.isArray(claims.groups)) {
      return { ok: false, motivo: "O token não trouxe os grupos (excesso de grupos). Limite o claim aos grupos atribuídos ao aplicativo." };
    }
    const grupos = Array.isArray(claims.groups) ? claims.groups.map(String) : [];
    if (config.grupoAcesso && !grupos.includes(config.grupoAcesso)) {
      return { ok: false, motivo: "Usuário fora do grupo de acesso ao GRCWeb." };
    }

    let papel: Papel = "USER";
    if (config.grupoAdmin && grupos.includes(config.grupoAdmin)) papel = "ADMIN";
    else if (config.grupoAuditor && grupos.includes(config.grupoAuditor)) papel = "AUDITOR";

    const amr = Array.isArray(claims.amr) ? claims.amr.map(String) : [];
    return {
      ok: true,
      origem: "ENTRA",
      idExterno,
      email,
      nome: texto(claims.name) || email,
      papel,
      mfaDoProvedor: config.mfaGarantidoEntra || (config.aceitarMfaDoProvedor && amr.includes("mfa")),
    };
  }

  if (provedor === PROVEDOR_GOOGLE) {
    const idExterno = texto(claims.sub);
    const email = texto(claims.email).toLowerCase();
    if (!idExterno || !email.includes("@")) return { ok: false, motivo: "Token sem sub ou e-mail." };
    if (claims.email_verified !== true) return { ok: false, motivo: "E-mail do Google não verificado." };
    if (config.dominiosPermitidos.length > 0) {
      // hd identifica a conta do Google Workspace; contas pessoais (gmail.com) não têm hd
      const hd = texto(claims.hd).toLowerCase();
      if (!hd || !config.dominiosPermitidos.includes(hd) || !dominioPermitido(email, config)) {
        return { ok: false, motivo: "Domínio do Google Workspace não permitido." };
      }
    }
    return { ok: true, origem: "GOOGLE", idExterno, email, nome: texto(claims.name) || email, mfaDoProvedor: false };
  }

  return { ok: false, motivo: "Provedor desconhecido." };
}

// Senha inutilizável para contas criadas pelo SSO (o login local é recusado para elas de qualquer forma)
export async function senhaInutilizavel(): Promise<string> {
  return bcrypt.hash(randomBytes(32).toString("base64url"), 12);
}
