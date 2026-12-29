import { afterEach, describe, expect, it, vi } from "vitest";
import { consumir, zerar } from "./rate-limit";

afterEach(() => vi.useRealTimers());

describe("rate limit", () => {
  it("bloqueia depois do limite e libera quando a janela expira", () => {
    vi.useFakeTimers();
    const chave = "teste:janela";
    for (let i = 0; i < 3; i++) expect(consumir(chave, 3, 60_000).permitido).toBe(true);
    const bloqueado = consumir(chave, 3, 60_000);
    expect(bloqueado.permitido).toBe(false);
    expect(bloqueado.tentarEmSegundos).toBeGreaterThan(0);
    vi.advanceTimersByTime(60_001);
    expect(consumir(chave, 3, 60_000).permitido).toBe(true);
  });

  it("zerar libera a chave e não afeta outras", () => {
    consumir("a", 1, 60_000);
    consumir("b", 1, 60_000);
    zerar("a");
    expect(consumir("a", 1, 60_000).permitido).toBe(true);
    expect(consumir("b", 1, 60_000).permitido).toBe(false);
  });
});
