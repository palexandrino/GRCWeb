import { randomUUID } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chaveRedis, criarArmazenamentoMemoria, criarArmazenamentoRedis, problemaUrlRedis, urlRedisValida } from "./rate-limit";

const SEGREDO = Buffer.alloc(32, 7);

afterEach(() => vi.useRealTimers());

describe("limite em memória", () => {
  it("bloqueia depois do limite e libera quando a janela expira", async () => {
    vi.useFakeTimers();
    const m = criarArmazenamentoMemoria();
    for (let i = 0; i < 3; i++) expect((await m.consumir("teste:janela", 3, 60_000)).permitido).toBe(true);
    const bloqueado = await m.consumir("teste:janela", 3, 60_000);
    expect(bloqueado.permitido).toBe(false);
    expect(bloqueado.tentarEmSegundos).toBeGreaterThan(0);
    vi.advanceTimersByTime(60_001);
    expect((await m.consumir("teste:janela", 3, 60_000)).permitido).toBe(true);
  });

  it("zerar libera a chave e não afeta outras", async () => {
    const m = criarArmazenamentoMemoria();
    await m.consumir("a", 1, 60_000);
    await m.consumir("b", 1, 60_000);
    await m.zerar("a");
    expect((await m.consumir("a", 1, 60_000)).permitido).toBe(true);
    expect((await m.consumir("b", 1, 60_000)).permitido).toBe(false);
  });

  it("tem teto de contadores: os mais antigos saem primeiro, sem crescer sem limite", async () => {
    const m = criarArmazenamentoMemoria(100);
    await m.consumir("alvo", 1, 60_000);
    expect((await m.consumir("alvo", 1, 60_000)).permitido).toBe(false);
    for (let i = 0; i < 100; i++) await m.consumir(`lixo:${i}`, 1, 60_000);
    // "alvo" era o mais antigo e saiu; o último lixo continua contado
    expect((await m.consumir("alvo", 1, 60_000)).permitido).toBe(true);
    expect((await m.consumir("lixo:99", 1, 60_000)).permitido).toBe(false);
  });

  it("duas instâncias em memória NÃO compartilham a contagem (motivo do Redis)", async () => {
    const [a, b] = [criarArmazenamentoMemoria(), criarArmazenamentoMemoria()];
    for (let i = 0; i < 3; i++) await a.consumir("login:conta:x", 3, 60_000);
    expect((await a.consumir("login:conta:x", 3, 60_000)).permitido).toBe(false);
    expect((await b.consumir("login:conta:x", 3, 60_000)).permitido).toBe(true);
  });
});

describe("configuração do Redis", () => {
  it("aceita só redis:// e rediss://", () => {
    expect(urlRedisValida("redis://localhost:6379")).toBe(true);
    expect(urlRedisValida("rediss://usuario:senha@cache.exemplo.test:6380/0")).toBe(true);
    for (const url of ["http://localhost:6379", "localhost:6379", "redis://", ""]) expect(urlRedisValida(url)).toBe(false);
    expect(() => criarArmazenamentoRedis("http://localhost", { segredo: SEGREDO })).toThrow(/redis:\/\//);
  });

  it("senha com caracteres reservados sem codificação: mensagem clara, sem repetir a senha", () => {
    for (const url of ["redis://:ab/cd+e=@redis:6379", "redis://:x@redis:6379/abc", "redis://:a%ZZ@redis:6379"]) {
      const problema = problemaUrlRedis(url);
      expect(problema).toMatch(/codifi/);
      expect(problema).not.toMatch(/ab\/cd|a%ZZ/);
    }
    expect(urlRedisValida(`redis://:${encodeURIComponent("ab/cd+e=")}@redis:6379/0`)).toBe(true);
  });

  it("REDIS_URL inválida não derruba o login: avisa e conta em memória", async () => {
    vi.resetModules();
    vi.stubEnv("REDIS_URL", "redis://:senha/com/barra@redis:6379");
    const erro = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const { consumir } = await import("./rate-limit");
      expect((await consumir("x", 1, 60_000)).permitido).toBe(true);
      expect((await consumir("x", 1, 60_000)).permitido).toBe(false);
      expect(erro).toHaveBeenCalledTimes(1);
      expect(String(erro.mock.calls[0]?.[0])).not.toContain("senha/com/barra");
    } finally {
      erro.mockRestore();
      vi.unstubAllEnvs();
    }
  });

  it("a chave vai como HMAC: sem e-mail ou IP em claro e sem reverter sem o segredo", () => {
    const k = chaveRedis("login:conta:ana@exemplo.test", SEGREDO);
    expect(k).toMatch(/^grcweb:limite:[0-9a-f]{64}$/);
    expect(k).not.toContain("ana");
    expect(chaveRedis("login:conta:ana@exemplo.test", Buffer.alloc(32, 8))).not.toBe(k);
  });

  it("Redis fora do ar: continua limitando em memória e o aviso não expõe a URL", async () => {
    const avisos: string[] = [];
    // Porta fechada: a conexão falha na hora
    const r = criarArmazenamentoRedis("redis://:senha-secreta@127.0.0.1:1/0", { aoFalhar: (e) => avisos.push(e), segredo: SEGREDO });
    try {
      for (let i = 0; i < 2; i++) expect((await r.consumir("x", 2, 60_000)).permitido).toBe(true);
      // Depois da primeira falha, não espera o Redis de novo a cada pedido (circuit breaker)
      const inicio = Date.now();
      expect((await r.consumir("x", 2, 60_000)).permitido).toBe(false);
      await r.zerar("y");
      expect(Date.now() - inicio).toBeLessThan(100);
      expect(avisos.length).toBe(1);
      expect(avisos.join(" ")).not.toContain("senha-secreta");
    } finally {
      await r.fechar().catch(() => undefined);
    }
  });
});

// Precisa de um Redis descartável: REDIS_URL_TESTE=redis://localhost:6379 (o CI sobe um serviço).
const urlTeste = process.env.REDIS_URL_TESTE;

describe.skipIf(!urlTeste)("limite no Redis com duas instâncias", () => {
  it("a contagem é compartilhada: o bloqueio de uma instância vale na outra", async () => {
    const [a, b] = [criarArmazenamentoRedis(urlTeste!, { segredo: SEGREDO }), criarArmazenamentoRedis(urlTeste!, { segredo: SEGREDO })];
    const chave = `login:conta:${randomUUID()}@exemplo.test`;
    try {
      expect((await a.consumir(chave, 3, 60_000)).restantes).toBe(2);
      expect((await b.consumir(chave, 3, 60_000)).restantes).toBe(1);
      expect((await a.consumir(chave, 3, 60_000)).permitido).toBe(true);
      const bloqueado = await b.consumir(chave, 3, 60_000);
      expect(bloqueado.permitido).toBe(false);
      expect(bloqueado.tentarEmSegundos).toBeGreaterThan(0);
      // Zerar numa instância libera nas duas (login bem-sucedido)
      await a.zerar(chave);
      expect((await b.consumir(chave, 3, 60_000)).permitido).toBe(true);
    } finally {
      await Promise.all([a.fechar(), b.fechar()]);
    }
  });

  it("pedidos simultâneos nas duas instâncias não passam do limite (contagem atômica)", async () => {
    const [a, b] = [criarArmazenamentoRedis(urlTeste!, { segredo: SEGREDO }), criarArmazenamentoRedis(urlTeste!, { segredo: SEGREDO })];
    const chave = `login:ip:${randomUUID()}`;
    try {
      const respostas = await Promise.all(Array.from({ length: 40 }, (_, i) => (i % 2 ? a : b).consumir(chave, 10, 60_000)));
      expect(respostas.filter((r) => r.permitido).length).toBe(10);
    } finally {
      await Promise.all([a.fechar(), b.fechar()]);
    }
  });

  it("a janela expira no Redis", async () => {
    const a = criarArmazenamentoRedis(urlTeste!, { segredo: SEGREDO });
    const chave = `teste:${randomUUID()}`;
    try {
      await a.consumir(chave, 1, 300);
      expect((await a.consumir(chave, 1, 300)).permitido).toBe(false);
      await new Promise((r) => setTimeout(r, 400));
      expect((await a.consumir(chave, 1, 300)).permitido).toBe(true);
    } finally {
      await a.fechar();
    }
  });
});
