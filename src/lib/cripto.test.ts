import { beforeAll, describe, expect, it } from "vitest";

beforeAll(() => {
  // Chave só de teste (32 bytes)
  process.env.APP_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
});

describe("cripto", () => {
  it("cifra e decifra o mesmo texto, com IV diferente a cada chamada", async () => {
    const { cifrar, decifrar } = await import("./cripto");
    const a = cifrar("segredo-de-teste");
    const b = cifrar("segredo-de-teste");
    expect(a).not.toBe(b);
    expect(a.startsWith("enc:v1:")).toBe(true);
    expect(decifrar(a)).toBe("segredo-de-teste");
  });

  it("recusa tag de autenticação truncada", async () => {
    const { cifrar, decifrar } = await import("./cripto");
    const partes = cifrar("x").split(":");
    partes[3] = Buffer.from(partes[3], "base64").subarray(0, 4).toString("base64");
    expect(() => decifrar(partes.join(":"))).toThrow();
  });

  it("recusa dado adulterado", async () => {
    const { cifrar, decifrar } = await import("./cripto");
    const partes = cifrar("valor original").split(":");
    const dados = Buffer.from(partes[4], "base64");
    dados[0] ^= 0xff;
    partes[4] = dados.toString("base64");
    expect(() => decifrar(partes.join(":"))).toThrow();
  });

  it("lê valor legado em texto puro e trata vazio como null", async () => {
    const { decifrar } = await import("./cripto");
    expect(decifrar("texto-antigo")).toBe("texto-antigo");
    expect(decifrar(null)).toBeNull();
    expect(decifrar("")).toBeNull();
  });

  it("compara em tempo constante sem aceitar prefixo", async () => {
    const { iguaisTempoConstante } = await import("./cripto");
    expect(iguaisTempoConstante("abc", "abc")).toBe(true);
    expect(iguaisTempoConstante("abc", "abcd")).toBe(false);
    expect(iguaisTempoConstante("abc", "abd")).toBe(false);
  });
});
