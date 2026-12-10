// src/lib/totp.ts
//
// TOTP (RFC 6238) com otplib, tolerância de um passo (±30 s) e proteção contra reuso do mesmo código.

import { generateSecret, generateURI, verify } from "otplib";

const TOLERANCIA_SEGUNDOS = 30;

export function novoSegredoTotp(): string {
  return generateSecret();
}

export function uriTotp(email: string, segredo: string): string {
  const emissor = process.env.NEXT_PUBLIC_APP_NAME || "GRCWeb";
  return generateURI({ issuer: emissor, label: email, secret: segredo });
}

// Retorna o passo de tempo aceito (para gravar e impedir replay) ou null se o código for inválido.
export async function verificarTotp(
  segredo: string,
  codigo: string,
  ultimoPassoUsado?: number | null
): Promise<number | null> {
  if (!/^\d{6}$/.test(codigo)) return null;
  try {
    const resultado = await verify({
      secret: segredo,
      token: codigo,
      epochTolerance: TOLERANCIA_SEGUNDOS,
      ...(ultimoPassoUsado != null ? { afterTimeStep: ultimoPassoUsado } : {}),
    });
    if (!resultado.valid) return null;
    const passo = (resultado as { timeStep?: number }).timeStep;
    return typeof passo === "number" ? passo : null;
  } catch {
    return null;
  }
}
