/**
 * Biblioteca de frameworks (v0.16.0): integridade do catálogo e comparação com o banco.
 */
import { describe, expect, it } from "vitest";
import { FRAMEWORKS, hashFramework, obterFramework } from "./biblioteca/catalogo";
import { compararComBanco, temMudanca, type RequisitoNoBanco } from "./biblioteca/diff";

const TEMAS = ["Política e governança", "Controles de segurança", "Pix, STR e RSFN", "Incidentes e continuidade", "Nuvem e terceiros", "Relatórios e registros"];

describe("catálogo", () => {
  it("tem as duas resoluções de segurança cibernética", () => {
    expect(FRAMEWORKS.map((f) => f.id)).toEqual(["cmn-4893", "bcb-85"]);
    expect(obterFramework("cmn-4893")?.nome).toBe("Resolução CMN nº 4.893/2021");
    expect(obterFramework("bcb-85")?.alteradoPor).toContain("Resolução BCB nº 538/2025");
    expect(obterFramework("iso-27001")).toBeNull();
  });

  for (const f of FRAMEWORKS) {
    describe(f.nome, () => {
      it("chaves e códigos únicos, no formato aceito pelo banco", () => {
        const chaves = f.requisitos.map((r) => r.chave);
        const codigos = f.requisitos.map((r) => r.codigo);
        expect(new Set(chaves).size).toBe(chaves.length);
        expect(new Set(codigos).size).toBe(codigos.length);
        for (const c of chaves) expect(c).toMatch(/^[a-z0-9-]{2,60}$/);
        expect(f.id).toMatch(/^[a-z0-9-]{3,40}$/);
        expect(f.versao).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      });

      it("textos preenchidos, dentro dos limites e com tema conhecido", () => {
        expect(f.requisitos.length).toBeGreaterThan(100);
        for (const r of f.requisitos) {
          expect(r.codigo.length).toBeLessThanOrEqual(50);
          expect(r.descricao.length).toBeGreaterThan(20);
          expect(r.descricao.length).toBeLessThanOrEqual(4000);
          expect(TEMAS).toContain(r.tema);
        }
      });

      it("cobre as inclusões de dezembro de 2025", () => {
        const codigos = new Set(f.requisitos.map((r) => r.codigo));
        for (const c of ["Art. 3º, § 2º, XIV", "Art. 3º-A, I, b", "Art. 3º, § 9º, III", "Art. 22-A, I", "Art. 22-B", "Art. 8º, § 1º, V", "Art. 23, X"]) expect(codigos.has(c), c).toBe(true);
        const incluidos = f.requisitos.filter((r) => r.origem?.tipo === "INCLUIDO");
        expect(incluidos.length).toBeGreaterThan(40);
        expect(new Set(incluidos.map((r) => r.origem!.por)).size).toBe(1);
      });

      it("aponta para o texto oficial no site do Banco Central", () => {
        expect(new URL(f.fonteOficial).hostname).toBe("www.bcb.gov.br");
      });
    });
  }

  it("as duas normas têm a mesma estrutura, com a norma de alteração certa em cada uma", () => {
    const [cmn, bcb] = FRAMEWORKS;
    expect(cmn!.requisitos.map((r) => r.chave)).toEqual(bcb!.requisitos.map((r) => r.chave));
    expect(cmn!.requisitos.find((r) => r.chave === "art22a-i1")?.origem?.por).toBe("Resolução CMN nº 5.274/2025");
    expect(bcb!.requisitos.find((r) => r.chave === "art22a-i1")?.origem?.por).toBe("Resolução BCB nº 538/2025");
    expect(cmn!.requisitos.find((r) => r.chave === "art2-p3")?.descricao).toMatch(/cooperativo/);
    expect(bcb!.requisitos.find((r) => r.chave === "art2-p3")?.descricao).not.toMatch(/cooperativo/);
  });

  it("o hash é estável e muda com o texto", () => {
    const f = FRAMEWORKS[0]!;
    expect(hashFramework(f)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashFramework(f)).toBe(hashFramework({ ...f }));
    const alterado = { ...f, requisitos: f.requisitos.map((r, i) => (i === 0 ? { ...r, descricao: r.descricao + " (nova redação)" } : r)) };
    expect(hashFramework(alterado)).not.toBe(hashFramework(f));
    expect(hashFramework({ ...f, versao: "2030-01-01" })).not.toBe(hashFramework(f));
  });
});

describe("compararComBanco", () => {
  const cat = [
    { chave: "a", codigo: "Art. 1º", descricao: "Texto A", tema: "Controles de segurança" as const },
    { chave: "b", codigo: "Art. 2º", descricao: "Texto B novo", tema: "Controles de segurança" as const },
    { chave: "c", codigo: "Art. 3º", descricao: "Texto C", tema: "Controles de segurança" as const },
    { chave: "e", codigo: "Art. 5º", descricao: "Texto E", tema: "Controles de segurança" as const },
  ];
  const banco: RequisitoNoBanco[] = [
    { id: "1", chave: "a", codigo: "Art. 1º", descricao: "Texto A", revogadoEm: null },
    { id: "2", chave: "b", codigo: "Art. 2º", descricao: "Texto B", revogadoEm: null },
    { id: "4", chave: "d", codigo: "Art. 4º", descricao: "Texto D", revogadoEm: null },
    { id: "5", chave: "e", codigo: "Art. 5º", descricao: "Texto E", revogadoEm: new Date() },
    { id: "6", chave: "f", codigo: "Art. 6º", descricao: "Texto F", revogadoEm: new Date() },
  ];

  it("separa novos, alterados, revogados e restaurados", () => {
    const d = compararComBanco(cat, banco);
    expect(d.novos.map((r) => r.chave)).toEqual(["c"]);
    expect(d.alterados.map((a) => a.atual.id)).toEqual(["2"]);
    expect(d.revogados.map((r) => r.id)).toEqual(["4"]); // o "f" já estava revogado
    expect(d.restaurados.map((a) => a.atual.id)).toEqual(["5"]);
    expect(d.iguais).toBe(1);
    expect(temMudanca(d)).toBe(true);
  });

  it("sem diferença quando o banco está igual ao catálogo", () => {
    const d = compararComBanco(cat.slice(0, 1), banco.slice(0, 1));
    expect(temMudanca(d)).toBe(false);
  });
});
