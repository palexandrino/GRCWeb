import { describe, expect, it } from "vitest";
import { origemPermitida } from "./origem";

const ESPERADA = "https://grc.exemplo.test";
const base = { caminho: "/api/controles", secFetchSite: null as string | null };

describe("checagem de origem (CSRF)", () => {
  it("libera métodos seguros e páginas", () => {
    expect(origemPermitida({ ...base, metodo: "GET", origin: null }, ESPERADA)).toBe(true);
    expect(origemPermitida({ ...base, caminho: "/controles", metodo: "POST", origin: null }, ESPERADA)).toBe(true);
  });

  it("aceita POST da própria origem", () => {
    expect(origemPermitida({ ...base, metodo: "POST", origin: ESPERADA, secFetchSite: "same-origin" }, ESPERADA)).toBe(true);
  });

  it("recusa POST de outro site, sem Origin ou com Origin inválido", () => {
    expect(origemPermitida({ ...base, metodo: "POST", origin: "https://atacante.test" }, ESPERADA)).toBe(false);
    expect(origemPermitida({ ...base, metodo: "DELETE", origin: null }, ESPERADA)).toBe(false);
    expect(origemPermitida({ ...base, metodo: "PUT", origin: "null" }, ESPERADA)).toBe(false);
    expect(origemPermitida({ ...base, metodo: "POST", origin: "https://grc.exemplo.test.atacante.test" }, ESPERADA)).toBe(false);
  });

  it("recusa Sec-Fetch-Site cross-site mesmo com Origin igual", () => {
    expect(origemPermitida({ ...base, metodo: "POST", origin: ESPERADA, secFetchSite: "cross-site" }, ESPERADA)).toBe(false);
  });

  it("isenta NextAuth e cron", () => {
    expect(origemPermitida({ ...base, caminho: "/api/auth/callback/credentials", metodo: "POST", origin: null }, ESPERADA)).toBe(true);
    expect(origemPermitida({ ...base, caminho: "/api/cron/disparar-alertas", metodo: "POST", origin: null }, ESPERADA)).toBe(true);
  });
});
