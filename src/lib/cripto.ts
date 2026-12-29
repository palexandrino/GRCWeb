// src/lib/cripto.ts
//
// Cifragem simétrica (AES-256-GCM) para segredos persistidos no banco.
// Formato gravado: enc:v1:<iv base64>:<tag base64>:<dados base64>

import crypto from "crypto";
import { chaveCriptografia } from "./env";

const PREFIXO = "enc:v1:";
const TAMANHO_IV = 12;
// Tag de autenticação sempre com 16 bytes: sem fixar o tamanho, o GCM aceitaria tags truncadas
const TAMANHO_TAG = 16;

export function cifrar(texto: string): string {
  const iv = crypto.randomBytes(TAMANHO_IV);
  const cifra = crypto.createCipheriv("aes-256-gcm", chaveCriptografia(), iv, { authTagLength: TAMANHO_TAG });
  const dados = Buffer.concat([cifra.update(texto, "utf8"), cifra.final()]);
  const tag = cifra.getAuthTag();
  return `${PREFIXO}${iv.toString("base64")}:${tag.toString("base64")}:${dados.toString("base64")}`;
}

// Aceita valores antigos em texto puro (gravados antes desta versão) para não quebrar a migração.
export function decifrar(valor: string | null | undefined): string | null {
  if (!valor) return null;
  if (!valor.startsWith(PREFIXO)) return valor;

  const [ivB64, tagB64, dadosB64] = valor.slice(PREFIXO.length).split(":");
  const iv = Buffer.from(ivB64 ?? "", "base64");
  const tag = Buffer.from(tagB64 ?? "", "base64");
  if (iv.length !== TAMANHO_IV || tag.length !== TAMANHO_TAG || dadosB64 === undefined) {
    throw new Error("Valor cifrado em formato inválido.");
  }
  const decifra = crypto.createDecipheriv("aes-256-gcm", chaveCriptografia(), iv, { authTagLength: TAMANHO_TAG });
  decifra.setAuthTag(tag);
  return Buffer.concat([decifra.update(Buffer.from(dadosB64, "base64")), decifra.final()]).toString("utf8");
}

export function hashSha256(texto: string): string {
  return crypto.createHash("sha256").update(texto).digest("hex");
}

// Comparação em tempo constante, inclusive quando os tamanhos diferem.
export function iguaisTempoConstante(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb) && a.length === b.length;
}
