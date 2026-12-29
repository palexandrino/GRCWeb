// src/lib/origem.ts
//
// Defesa contra CSRF nas rotas de API que alteram dados.
// O navegador sempre envia Origin em POST/PUT/PATCH/DELETE feitos por fetch; uma página de outro site
// não consegue forjar esse cabeçalho. Requisições sem Origin ou de outra origem são recusadas.
// Rotas do NextAuth (token CSRF próprio) e do cron (segredo no Authorization, sem navegador) ficam de fora.

const METODOS_SEGUROS = new Set(["GET", "HEAD", "OPTIONS"]);
const ROTAS_ISENTAS = [/^\/api\/auth\//, /^\/api\/cron\//];

export type DadosRequisicao = {
  metodo: string;
  caminho: string;
  origin: string | null;
  secFetchSite: string | null;
};

// `esperada` é a origem pública da aplicação (NEXTAUTH_URL) ou, sem ela, a origem da própria requisição.
export function origemPermitida(dados: DadosRequisicao, esperada: string): boolean {
  if (METODOS_SEGUROS.has(dados.metodo.toUpperCase())) return true;
  if (!dados.caminho.startsWith("/api/")) return true;
  if (ROTAS_ISENTAS.some((r) => r.test(dados.caminho))) return true;

  // Sec-Fetch-Site é enviado pelos navegadores atuais e não pode ser definido por script
  if (dados.secFetchSite && dados.secFetchSite !== "same-origin") return false;
  if (!dados.origin) return false;

  try {
    return new URL(dados.origin).origin === new URL(esperada).origin;
  } catch {
    return false;
  }
}

export function origemEsperada(urlRequisicao: string): string {
  const publica = process.env.NEXTAUTH_URL;
  try {
    return new URL(publica || urlRequisicao).origin;
  } catch {
    return new URL(urlRequisicao).origin;
  }
}
