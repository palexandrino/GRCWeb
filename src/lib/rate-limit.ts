// src/lib/rate-limit.ts
//
// Limitador de tentativas (janela fixa) com dois armazenamentos (issue #44):
//
//  - Redis, quando REDIS_URL está configurada: a contagem é compartilhada entre todas as instâncias
//    da aplicação. INCR + PEXPIRE num script Lua, então a contagem é atômica mesmo com pedidos
//    simultâneos em instâncias diferentes.
//  - Memória, sem REDIS_URL ou enquanto o Redis estiver fora: vale por instância. Com o Redis
//    indisponível o limite NÃO é desligado; cada instância passa a contar sozinha até ele voltar.
//
// As chaves levam e-mail, IP e id de usuário. No Redis elas vão como HMAC-SHA256 com chave derivada
// do NEXTAUTH_SECRET: sem o segredo, não dá para reverter por força bruta (o espaço de IPs e de
// e-mails previsíveis é pequeno demais para um hash simples).

import { createHash, createHmac } from "node:crypto";
import { createClient } from "@redis/client";

export type ResultadoLimite = { permitido: boolean; restantes: number; tentarEmSegundos: number };

export interface ArmazenamentoLimite {
  consumir(chave: string, limite: number, janelaMs: number): Promise<ResultadoLimite>;
  zerar(chave: string): Promise<void>;
}

function resultado(contagem: number, limite: number, restanteMs: number): ResultadoLimite {
  const permitido = contagem <= limite;
  return {
    permitido,
    restantes: Math.max(0, limite - contagem),
    tentarEmSegundos: permitido ? 0 : Math.max(1, Math.ceil(restanteMs / 1000)),
  };
}

// ─── Memória ────────────────────────────────────────────────────────────────

// Teto de contadores em memória: acima dele, os mais antigos saem primeiro. Evita que alguém esgote
// a memória criando chaves novas (cada uma é pequena, mas sem teto o Map cresce sem limite).
export const MAXIMO_EM_MEMORIA = 50_000;

export function criarArmazenamentoMemoria(maximo = MAXIMO_EM_MEMORIA): ArmazenamentoLimite {
  const registros = new Map<string, { contagem: number; expiraEm: number }>();
  let ultimaLimpeza = Date.now();
  const limpar = (agora: number) => {
    ultimaLimpeza = agora;
    for (const [k, reg] of registros) if (reg.expiraEm <= agora) registros.delete(k);
  };

  return {
    async consumir(chave, limite, janelaMs) {
      const agora = Date.now();
      if (agora - ultimaLimpeza >= 60_000) limpar(agora);
      const atual = registros.get(chave);
      if (!atual || atual.expiraEm <= agora) {
        if (!atual && registros.size >= maximo) {
          limpar(agora);
          // O Map guarda a ordem de inserção: o primeiro é o mais antigo
          for (const k of registros.keys()) {
            if (registros.size < maximo) break;
            registros.delete(k);
          }
        }
        registros.delete(chave);
        registros.set(chave, { contagem: 1, expiraEm: agora + janelaMs });
        return resultado(1, limite, janelaMs);
      }
      atual.contagem += 1;
      return resultado(atual.contagem, limite, atual.expiraEm - agora);
    },
    async zerar(chave) {
      registros.delete(chave);
    },
  };
}

// ─── Redis ──────────────────────────────────────────────────────────────────

// Incrementa e define a expiração na primeira tentativa da janela. Se a chave existir sem TTL
// (situação anômala), recoloca o TTL para ela não bloquear para sempre.
const SCRIPT_CONSUMIR = `
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end
local ttl = redis.call('PTTL', KEYS[1])
if ttl < 0 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
  ttl = tonumber(ARGV[1])
end
return {n, ttl}
`;

const PREFIXO = "grcweb:limite:";
const TEMPO_MAXIMO_MS = 1_000;

const ESPERA_APOS_FALHA_MS = 30_000;

/** Chave no Redis: HMAC-SHA256 da chave lógica, com segredo próprio do limitador. */
export function chaveRedis(chave: string, segredo: Buffer): string {
  return PREFIXO + createHmac("sha256", segredo).update(chave).digest("hex");
}

/** Segredo do HMAC derivado do NEXTAUTH_SECRET (separado por domínio, nunca o segredo em si). */
function segredoPadrao(): Buffer {
  const base = process.env.NEXTAUTH_SECRET;
  if (!base || base.length < 32) throw new Error("NEXTAUTH_SECRET ausente ou curto: o limite no Redis precisa dele para proteger as chaves.");
  return createHash("sha256").update("grcweb:limite-de-tentativas:").update(base).digest();
}

function comTempoMaximo<T>(promessa: Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("tempo esgotado no Redis")), TEMPO_MAXIMO_MS);
    promessa.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(t);
        reject(e instanceof Error ? e : new Error("falha no Redis"));
      },
    );
  });
}

/**
 * Confere a REDIS_URL antes de usar. Devolve null se estiver boa, ou o motivo (sem repetir a URL,
 * que pode conter senha). O erro mais comum é senha com caracteres reservados sem codificação.
 */
export function problemaUrlRedis(url: string): string | null {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return "REDIS_URL inválida. Se a senha tiver / + = @ : % ou #, codifique com encodeURIComponent (ex.: / vira %2F).";
  }
  if (u.protocol !== "redis:" && u.protocol !== "rediss:") return "REDIS_URL precisa começar com redis:// ou rediss://.";
  if (!u.hostname) return "REDIS_URL sem host.";
  if (u.pathname && u.pathname !== "/" && !/^\/\d{1,2}$/.test(u.pathname)) {
    return "REDIS_URL: depois do host só pode vir o número do banco (ex.: /0). Se a senha tiver /, codifique como %2F.";
  }
  try {
    decodeURIComponent(u.password);
    decodeURIComponent(u.username);
  } catch {
    return "REDIS_URL: usuário ou senha com % sem codificação válida (use encodeURIComponent).";
  }
  return null;
}

export function urlRedisValida(url: string): boolean {
  return problemaUrlRedis(url) === null;
}

/**
 * Armazenamento no Redis com recurso à memória. `aoFalhar` recebe só o nome do erro (sem a URL,
 * que pode conter senha), no máximo uma vez por minuto.
 */
export function criarArmazenamentoRedis(
  url: string,
  opcoes: { reserva?: ArmazenamentoLimite; aoFalhar?: (erro: string) => void; segredo?: Buffer } = {},
): ArmazenamentoLimite & { fechar(): Promise<void> } {
  const problema = problemaUrlRedis(url);
  if (problema) throw new Error(problema);
  const segredo = opcoes.segredo ?? segredoPadrao();
  const reserva = opcoes.reserva ?? criarArmazenamentoMemoria();
  const aoFalhar = opcoes.aoFalhar ?? ((erro: string) => console.warn(`[limite] Redis indisponível (${erro}); contando em memória nesta instância.`));
  let ultimoAviso = 0;
  const avisar = (e: unknown) => {
    const agora = Date.now();
    if (agora - ultimoAviso < 60_000) return;
    ultimoAviso = agora;
    aoFalhar(e instanceof Error ? e.name + ": " + e.message.replace(/redis(s)?:\/\/\S+/gi, "<url>") : "desconhecido");
  };

  const cliente = createClient({
    url,
    // Sem fila offline: com o Redis fora, o comando falha na hora e o pedido usa a memória.
    disableOfflineQueue: true,
    socket: { connectTimeout: 2_000, reconnectStrategy: (tentativas: number) => Math.min(tentativas * 500, 5_000) },
  });
  cliente.on("error", avisar);
  // Circuit breaker: depois de uma falha (conexão, senha errada, tempo esgotado), os pedidos vão
  // direto para a memória por 30 s, sem esperar o Redis a cada login. Enquanto isso o cliente
  // continua tentando reconectar sozinho; quando ele volta (isReady), o Redis é usado de novo.
  let conectando: Promise<unknown> | null = null;
  let foraAte = 0;
  const marcarFora = (e: unknown) => {
    foraAte = Date.now() + ESPERA_APOS_FALHA_MS;
    avisar(e);
  };
  const disponivel = async (): Promise<boolean> => {
    if (cliente.isReady) return true;
    if (Date.now() < foraAte) return false;
    try {
      conectando ??= cliente.connect().catch((e: unknown) => {
        conectando = null;
        throw e;
      });
      await comTempoMaximo(conectando);
      return cliente.isReady;
    } catch (e) {
      marcarFora(e);
      return false;
    }
  };

  return {
    async consumir(chave, limite, janelaMs) {
      if (await disponivel()) {
        try {
          const r = (await comTempoMaximo(cliente.eval(SCRIPT_CONSUMIR, { keys: [chaveRedis(chave, segredo)], arguments: [String(janelaMs)] }))) as [number, number];
          return resultado(Number(r[0]), limite, Number(r[1]));
        } catch (e) {
          marcarFora(e);
        }
      }
      return reserva.consumir(chave, limite, janelaMs);
    },
    async zerar(chave) {
      await reserva.zerar(chave);
      if (!(await disponivel())) return;
      try {
        await comTempoMaximo(cliente.del(chaveRedis(chave, segredo)));
      } catch (e) {
        marcarFora(e);
      }
    },
    async fechar() {
      if (cliente.isOpen) await cliente.close();
    },
  };
}

// ─── Instância da aplicação ─────────────────────────────────────────────────

let padrao: ArmazenamentoLimite | null = null;

function armazenamento(): ArmazenamentoLimite {
  if (!padrao) {
    const url = process.env.REDIS_URL;
    if (!url) {
      padrao = criarArmazenamentoMemoria();
    } else {
      // Configuração errada não pode derrubar o login: avisa no log (sem a URL) e conta em memória.
      try {
        padrao = criarArmazenamentoRedis(url);
      } catch (e) {
        console.error(`[limite] ${e instanceof Error ? e.message : "REDIS_URL inválida"} Contando em memória nesta instância até a configuração ser corrigida.`);
        padrao = criarArmazenamentoMemoria();
      }
    }
  }
  return padrao;
}

export function consumir(chave: string, limite: number, janelaMs: number): Promise<ResultadoLimite> {
  return armazenamento().consumir(chave, limite, janelaMs);
}

export function zerar(chave: string): Promise<void> {
  return armazenamento().zerar(chave);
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
