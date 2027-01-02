// src/proxy.ts (no Next 16, "proxy" substitui o antigo middleware.ts)
//
// Primeira barreira de acesso e Content Security Policy com nonce.
// A barreira definitiva continua nas rotas (exigirSessao), que relê o usuário no banco:
// o proxy só lê o JWT e serve para bloquear cedo e redirecionar páginas.

import { NextRequest, NextResponse } from "next/server";
import { getToken } from "next-auth/jwt";
import { origemEsperada, origemPermitida } from "@/lib/origem";

// Trust Center (v0.15.0): a página de confiança e a do link de acesso são públicas; /trust-center (gestão) não.
const ROTAS_PUBLICAS_API = [/^\/api\/auth\//, /^\/api\/cron\//, /^\/api\/trust(\/|$)/];
const PAGINAS_PUBLICAS = [/^\/login\/?$/, /^\/trust(\/acesso)?\/?$/];
const PAGINAS_ADMIN = [/^\/admin(\/|$)/, /^\/importar(\/|$)/];
// Única página liberada para quem ainda não ativou o MFA (obrigatório)
const PAGINA_MFA = "/configuracoes/seguranca";
// Auditor externo (v0.14.0): só a área do auditor e a própria segurança (MFA e senha). As rotas
// também o recusam (exigirSessao), isto só bloqueia cedo.
const PAGINAS_AUDITOR_EXTERNO = [/^\/auditor(\/|$)/, /^\/configuracoes\/seguranca\/?$/];
const APIS_AUDITOR_EXTERNO = [/^\/api\/auditor(\/|$)/, /^\/api\/usuario\/(mfa|alterar-senha)\/?$/];
const PORTAL_AUDITOR = /^\/auditor(\/|$)/;

function politicaCsp(nonce: string): string {
  const dev = process.env.NODE_ENV !== "production";
  const https = (process.env.NEXTAUTH_URL ?? "").startsWith("https://");
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${dev ? " ws:" : ""}`,
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(https ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}

export async function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const ehApi = pathname.startsWith("/api/");

  // CSRF: rotas de API que alteram dados só aceitam requisições da própria origem
  const dadosOrigem = {
    metodo: req.method,
    caminho: pathname,
    origin: req.headers.get("origin"),
    secFetchSite: req.headers.get("sec-fetch-site"),
  };
  if (!origemPermitida(dadosOrigem, origemEsperada(req.url))) {
    return NextResponse.json({ success: false, message: "Origem da requisição não permitida." }, { status: 403 });
  }

  const publica =
    ROTAS_PUBLICAS_API.some((r) => r.test(pathname)) ||
    PAGINAS_PUBLICAS.some((r) => r.test(pathname)) ||
    (pathname === "/api/admin/config" && req.method === "GET");

  if (!publica) {
    const token = await getToken({ req, secret: process.env.NEXTAUTH_SECRET });

    if (!token) {
      if (ehApi) return NextResponse.json({ success: false, message: "Não autenticado." }, { status: 401 });
      const login = new URL("/login", req.url);
      login.searchParams.set("callbackUrl", pathname);
      return NextResponse.redirect(login);
    }

    // MFA obrigatório: sem segundo fator ativo, só a página de ativação abre (as APIs checam no banco)
    if (!ehApi && token.mfa !== true && pathname !== PAGINA_MFA) {
      const destino = new URL(PAGINA_MFA, req.url);
      destino.searchParams.set("mfa", "obrigatorio");
      return NextResponse.redirect(destino);
    }

    if (token.role === "AUDITOR_EXTERNO") {
      if (ehApi && !APIS_AUDITOR_EXTERNO.some((r) => r.test(pathname))) {
        return NextResponse.json({ success: false, message: "Acesso negado para o seu perfil." }, { status: 403 });
      }
      if (!ehApi && !PAGINAS_AUDITOR_EXTERNO.some((r) => r.test(pathname))) return NextResponse.redirect(new URL("/auditor", req.url));
    } else if (!ehApi && PORTAL_AUDITOR.test(pathname)) {
      // O portal é só do auditor externo; a equipe interna acompanha em /auditorias.
      return NextResponse.redirect(new URL("/auditorias", req.url));
    }

    if (!ehApi && PAGINAS_ADMIN.some((r) => r.test(pathname)) && token.role !== "ADMIN") {
      return NextResponse.redirect(new URL("/", req.url));
    }
  }

  if (ehApi) return NextResponse.next();

  // Páginas: CSP com nonce por requisição. O Next aplica o nonce aos próprios scripts.
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = politicaCsp(nonce);
  const cabecalhos = new Headers(req.headers);
  cabecalhos.set("x-nonce", nonce);
  cabecalhos.set("Content-Security-Policy", csp);

  const resposta = NextResponse.next({ request: { headers: cabecalhos } });
  resposta.headers.set("Content-Security-Policy", csp);
  return resposta;
}

export const config = {
  matcher: [
    // Tudo, exceto arquivos estáticos do Next e da pasta public
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};
