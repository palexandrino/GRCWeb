import { afterEach, describe, expect, it, vi } from "vitest";
import { IP_DESCONHECIDO, obterIp } from "./ip";

const req = (h: Record<string, string>) => ({ headers: new Headers(h) });

afterEach(() => vi.unstubAllEnvs());

describe("obterIp", () => {
  it("sem TRUST_PROXY ignora os cabeçalhos (o cliente poderia escolher o IP)", () => {
    vi.stubEnv("TRUST_PROXY", "false");
    expect(obterIp(req({ "x-forwarded-for": "203.0.113.9" }))).toBe(IP_DESCONHECIDO);
  });

  it("com proxy usa o valor da direita: o que o cliente põe à esquerda não conta", () => {
    vi.stubEnv("TRUST_PROXY", "true");
    // Cliente forjou 1.2.3.4; o proxy acrescentou o IP real à direita
    expect(obterIp(req({ "x-forwarded-for": "1.2.3.4, 198.51.100.20" }))).toBe("198.51.100.20");
    expect(obterIp(req({ "x-forwarded-for": "2001:db8::1" }))).toBe("2001:db8::1");
  });

  it("com dois proxies confiáveis usa o segundo a partir da direita", () => {
    vi.stubEnv("TRUST_PROXY", "true");
    vi.stubEnv("TRUST_PROXY_HOPS", "2");
    expect(obterIp(req({ "x-forwarded-for": "1.2.3.4, 198.51.100.20, 10.0.0.5" }))).toBe("198.51.100.20");
  });

  it("valor que não é IP vira desconhecido", () => {
    vi.stubEnv("TRUST_PROXY", "true");
    expect(obterIp(req({ "x-forwarded-for": "nao-e-ip" }))).toBe(IP_DESCONHECIDO);
    expect(obterIp(req({ "x-real-ip": "<script>" }))).toBe(IP_DESCONHECIDO);
    expect(obterIp(req({ "x-real-ip": "192.0.2.1" }))).toBe("192.0.2.1");
  });
});
