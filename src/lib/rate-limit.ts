// src/lib/rate-limit.ts
//
// Limitador de tentativas em memória (janela fixa).
// Suficiente para uma única instância. Com várias instâncias ou serverless,
// troque o Map por um armazenamento compartilhado (Redis, Upstash) mantendo a mesma interface.

type Registro = { contagem: number; expiraEm: number };

const registros = new Map<string, Registro>();
let ultimaLimpeza = Date.now();

function limparExpirados(agora: number) {
  if (agora - ultimaLimpeza < 60_000) return;
  ultimaLimpeza = agora;
  for (const [chave, reg] of registros) {
    if (reg.expiraEm <= agora) registros.delete(chave);
  }
}

export type ResultadoLimite = { permitido: boolean; restantes: number; tentarEmSegundos: number };

export function consumir(chave: string, limite: number, janelaMs: number): ResultadoLimite {
  const agora = Date.now();
  limparExpirados(agora);

  const atual = registros.get(chave);
  if (!atual || atual.expiraEm <= agora) {
    registros.set(chave, { contagem: 1, expiraEm: agora + janelaMs });
    return { permitido: true, restantes: limite - 1, tentarEmSegundos: 0 };
  }

  atual.contagem += 1;
  const permitido = atual.contagem <= limite;
  return {
    permitido,
    restantes: Math.max(0, limite - atual.contagem),
    tentarEmSegundos: permitido ? 0 : Math.ceil((atual.expiraEm - agora) / 1000),
  };
}

export function zerar(chave: string) {
  registros.delete(chave);
}

// Limites usados pela aplicação
export const LIMITES = {
  loginPorIp: { limite: 20, janelaMs: 15 * 60_000 },
  loginPorConta: { limite: 5, janelaMs: 15 * 60_000 },
  mfaPorConta: { limite: 5, janelaMs: 15 * 60_000 },
  senhaPorConta: { limite: 5, janelaMs: 15 * 60_000 },
  uploadPorUsuario: { limite: 30, janelaMs: 10 * 60_000 },
  comentarioPorUsuario: { limite: 60, janelaMs: 10 * 60_000 },
} as const;
