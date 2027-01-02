// src/lib/soa-hash.ts
//
// Hash das versões da Declaração de Aplicabilidade (só servidor: usa node:crypto).
import { createHash } from "node:crypto";
import { jsonCanonico } from "./governorweb";
import type { ConteudoSoa, ItemVersaoSoa } from "./soa";

/** SHA-256 do conteúdo inteiro da versão, em JSON canônico (chaves em ordem). */
export function hashSoa(conteudo: ConteudoSoa): string {
  return createHash("sha256").update(jsonCanonico(conteudo), "utf8").digest("hex");
}

/** Só o que a declaração diz (os itens), sem número, data nem autor: para saber se algo mudou. */
export function assinaturaDoConteudo(itens: readonly ItemVersaoSoa[]): string {
  return createHash("sha256").update(jsonCanonico(itens), "utf8").digest("hex");
}
