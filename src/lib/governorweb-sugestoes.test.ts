import { describe, expect, it } from "vitest";
import { familiaNorma, normalizarItem, sugerirMetricas, type DefinicaoSugerivel } from "./governorweb-sugestoes";

const catalogo: DefinicaoSugerivel[] = [
  {
    codigo: "access.days_since_last_review",
    titulo: "Dias desde a última revisão de acesso concluída",
    limiarSugerido: { operador: "<=", valor: 180 },
    referencias: [{ norma: "ISO/IEC 27001:2022", item: "A.5.18" }, { norma: "PCI DSS v4.0.1", item: "7.2.4" }, { norma: "CIS Controls v8.1", item: "5.1" }],
  },
  { codigo: "identity.admins_without_mfa", titulo: "Admins sem MFA", limiarSugerido: { operador: "=", valor: 0 }, referencias: [{ norma: "PCI DSS v4.0.1", item: "8.4.1" }, { norma: "CIS Controls v8.1", item: "6.5" }] },
  { codigo: "platform.lgpd", titulo: "Exemplo LGPD", limiarSugerido: null, referencias: [{ norma: "LGPD", item: "Art. 46" }] },
];

describe("sugestão de métricas por norma", () => {
  it("reconhece a norma pelas variações de escrita", () => {
    expect(familiaNorma("ISO 27001:2022")).toBe("iso27001:2022");
    expect(familiaNorma("ISO/IEC 27001:2022")).toBe("iso27001:2022");
    expect(familiaNorma("PCI DSS 4.0.1")).toBe("pcidss:4");
    expect(familiaNorma("PCI DSS v4.0.1")).toBe("pcidss:4");
    expect(familiaNorma("CIS Controls v8.1")).toBe("cis:8");
    expect(familiaNorma("CIS Controls 8")).toBe("cis:8");
    expect(familiaNorma("Lei 13.709 (LGPD)")).toBe("lgpd");
    expect(familiaNorma("NIST CSF 2.0")).toBe("nistcsf:2");
    expect(familiaNorma("Política interna")).toBeNull();
    // Sem versão não dá para saber a que item o código se refere.
    expect(familiaNorma("ISO 27001")).toBeNull();
  });
  it("normaliza o item (ISO sem o A., LGPD sem Art.)", () => {
    expect(normalizarItem("iso27001:2022", "A.5.18")).toBe(normalizarItem("iso27001:2022", "5.18"));
    expect(normalizarItem("lgpd", "Art. 46")).toBe(normalizarItem("lgpd", "art 46º"));
  });
  it("sugere pelas referências em comum, com o motivo e o limiar do catálogo", () => {
    const s = sugerirMetricas(catalogo, [{ norma: "ISO 27001:2022", codigo: "A.5.18" }, { norma: "PCI DSS 4.0.1", codigo: "7.2.4" }, { norma: "CIS Controls v8.1", codigo: "5.3" }], new Set());
    expect(s).toEqual([{ codigo: "access.days_since_last_review", titulo: "Dias desde a última revisão de acesso concluída", limiarSugerido: { operador: "<=", valor: 180 }, motivos: ["ISO 27001:2022 A.5.18", "PCI DSS 4.0.1 7.2.4"] }]);
  });
  it("não sugere o que já está mapeado nem item parecido de outra norma", () => {
    expect(sugerirMetricas(catalogo, [{ norma: "ISO 27001:2022", codigo: "A.5.18" }], new Set(["access.days_since_last_review"]))).toEqual([]);
    // 7.2.4 da ISO 27002 não é o 7.2.4 do PCI DSS.
    expect(sugerirMetricas(catalogo, [{ norma: "ISO 27002:2022", codigo: "7.2.4" }], new Set())).toEqual([]);
    expect(sugerirMetricas(catalogo, [{ norma: "Política interna", codigo: "A.5.18" }], new Set())).toEqual([]);
  });
  it("versões diferentes da mesma norma não se confundem", () => {
    expect(sugerirMetricas(catalogo, [{ norma: "ISO 27001:2013", codigo: "A.5.18" }], new Set())).toEqual([]);
    expect(sugerirMetricas(catalogo, [{ norma: "PCI DSS 3.2.1", codigo: "7.2.4" }], new Set())).toEqual([]);
  });
  it("LGPD pelo artigo", () => {
    expect(sugerirMetricas(catalogo, [{ norma: "LGPD", codigo: "Art. 46" }], new Set()).map((x) => x.codigo)).toEqual(["platform.lgpd"]);
  });
});
