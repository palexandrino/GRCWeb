// src/lib/env.ts
//
// Leitura centralizada das variáveis de ambiente obrigatórias.
// Em produção, a aplicação falha ao subir se um segredo estiver ausente ou fraco,
// em vez de cair num valor padrão conhecido.

const emProducao = process.env.NODE_ENV === "production";
const emBuild = process.env.NEXT_PHASE === "phase-production-build";

function obrigatoria(nome: string, tamanhoMinimo = 1): string {
  const valor = process.env[nome];
  if (!valor || valor.length < tamanhoMinimo) {
    if (emBuild) return ""; // o build não precisa dos segredos; a execução sim
    throw new Error(
      `Variável de ambiente ${nome} ausente ou curta demais (mínimo ${tamanhoMinimo} caracteres). Veja o .env.example.`
    );
  }
  return valor;
}

export function segredoNextAuth(): string {
  return obrigatoria("NEXTAUTH_SECRET", 32);
}

export function segredoCron(): string {
  return obrigatoria("CRON_SECRET", 32);
}

// Chave de 32 bytes em base64 usada para cifrar segredos guardados no banco
// (semente do MFA e senha do SMTP). Gere com: openssl rand -base64 32
export function chaveCriptografia(): Buffer {
  const bruta = obrigatoria("APP_ENCRYPTION_KEY", 44);
  const chave = Buffer.from(bruta, "base64");
  if (chave.length !== 32 && !emBuild) {
    throw new Error("APP_ENCRYPTION_KEY precisa ter exatamente 32 bytes em base64 (openssl rand -base64 32).");
  }
  return chave;
}

// Só confie em cabeçalhos de proxy (X-Forwarded-For) se a aplicação estiver atrás de um proxy conhecido.
export function confiarEmProxy(): boolean {
  return process.env.TRUST_PROXY === "true";
}

// Equipes de uma pessoa só: permite que um ADMIN aprove a evidência que ele mesmo enviou.
// Desligado por padrão, porque quebra a segregação de funções. Quando usado, fica marcado no log.
export function permitirAutoaprovacao(): boolean {
  return process.env.EVIDENCIA_AUTOAPROVACAO === "true";
}

export { emProducao };
