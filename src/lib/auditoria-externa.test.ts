import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import {
  amostraCriarSchema,
  auditoriaCriarSchema,
  conferirAmostra,
  hashPopulacao,
  pedidoAtrasado,
  pedidoCriarSchema,
  situacaoJanela,
  sortearItens,
  tamanhoSugerido,
} from "./auditoria-externa";

const DIA = 86_400_000;
const agora = new Date("2027-01-10T12:00:00Z");
const ID = "ckxxxxxxxxxxxxxxxxxxxxxxx";

describe("tamanho de amostra sugerido", () => {
  it("segue a frequência do controle e nunca passa da população", () => {
    expect(tamanhoSugerido(365)).toBe(1);
    expect(tamanhoSugerido(90)).toBe(2);
    expect(tamanhoSugerido(30)).toBe(2);
    expect(tamanhoSugerido(7)).toBe(5);
    expect(tamanhoSugerido(1)).toBe(25);
    expect(tamanhoSugerido(0)).toBe(40);
    expect(tamanhoSugerido(1, 10)).toBe(10);
    expect(tamanhoSugerido(30, 0)).toBe(0);
  });
});

describe("sorteio reprodutível", () => {
  const populacao = ["e3", "e1", "e5", "e2", "e4"];
  const semente = "a".repeat(64);

  it("o hash da população não depende da ordem e é o SHA-256 dos ids ordenados, um por linha", () => {
    expect(hashPopulacao(populacao)).toBe(hashPopulacao([...populacao].reverse()));
    expect(hashPopulacao(populacao)).toBe(createHash("sha256").update("e1\ne2\ne3\ne4\ne5").digest("hex"));
  });

  it("os itens são os n menores SHA-256(semente:id), sempre os mesmos para a mesma semente", () => {
    const esperado = populacao
      .map((id) => ({ id, h: createHash("sha256").update(`${semente}:${id}`).digest("hex") }))
      .sort((a, b) => (a.h < b.h ? -1 : 1))
      .slice(0, 2)
      .map((x) => x.id);
    expect(sortearItens(populacao, semente, 2)).toEqual(esperado);
    expect(sortearItens([...populacao].reverse(), semente, 2)).toEqual(esperado);
    expect(sortearItens(populacao, "b".repeat(64), 5).sort()).toEqual([...populacao].sort());
    expect(sortearItens(populacao, semente, 50)).toHaveLength(5);
  });

  it("a conferência pega item trocado e população alterada", () => {
    const itensIds = sortearItens(populacao, semente, 2);
    const amostra = { semente, populacaoIds: populacao, itensIds, hashPopulacao: hashPopulacao(populacao), tamanhoAmostra: 2 };
    expect(conferirAmostra(amostra)).toEqual({ hashConfere: true, itensConferem: true });
    const trocado = populacao.find((id) => !itensIds.includes(id))!;
    expect(conferirAmostra({ ...amostra, itensIds: [itensIds[0]!, trocado] }).itensConferem).toBe(false);
    expect(conferirAmostra({ ...amostra, populacaoIds: [...populacao, "e6"] }).hashConfere).toBe(false);
  });
});

describe("janela e prazos", () => {
  const base = { status: "ABERTA", acessoInicio: new Date(agora.getTime() - DIA), acessoFim: new Date(agora.getTime() + DIA) };
  it("situação da janela de acesso", () => {
    expect(situacaoJanela(base, agora)).toBe("VIGENTE");
    expect(situacaoJanela({ ...base, acessoInicio: new Date(agora.getTime() + DIA), acessoFim: new Date(agora.getTime() + 2 * DIA) }, agora)).toBe("FUTURA");
    expect(situacaoJanela({ ...base, acessoFim: new Date(agora.getTime() - 1) }, agora)).toBe("EXPIRADA");
    expect(situacaoJanela({ ...base, status: "ENCERRADA" }, agora)).toBe("ENCERRADA");
  });
  it("atrasado só conta o que está com a equipe", () => {
    const vencido = new Date(agora.getTime() - DIA);
    expect(pedidoAtrasado({ status: "ABERTO", prazo: vencido }, agora)).toBe(true);
    expect(pedidoAtrasado({ status: "DEVOLVIDO", prazo: vencido }, agora)).toBe(true);
    expect(pedidoAtrasado({ status: "RESPONDIDO", prazo: vencido }, agora)).toBe(false);
    expect(pedidoAtrasado({ status: "ACEITO", prazo: vencido }, agora)).toBe(false);
    expect(pedidoAtrasado({ status: "ABERTO", prazo: new Date(agora.getTime() + DIA) }, agora)).toBe(false);
  });
});

describe("validação das entradas", () => {
  const auditoria = {
    titulo: "Certificação ISO 27001",
    empresaAuditora: "Certificadora Fictícia",
    tipo: "CERTIFICACAO",
    normaIds: [ID],
    periodoInicio: "2026-01-01",
    periodoFim: "2026-12-31",
    acessoInicio: "2027-01-10",
    acessoFim: "2027-02-10",
  };
  it("aceita a auditoria coerente e recusa janela longa, datas invertidas e escopo vazio", () => {
    expect(auditoriaCriarSchema.safeParse(auditoria).success).toBe(true);
    expect(auditoriaCriarSchema.safeParse({ ...auditoria, acessoFim: "2027-09-10" }).success).toBe(false);
    expect(auditoriaCriarSchema.safeParse({ ...auditoria, acessoFim: "2027-01-01" }).success).toBe(false);
    expect(auditoriaCriarSchema.safeParse({ ...auditoria, periodoFim: "2025-12-31" }).success).toBe(false);
    expect(auditoriaCriarSchema.safeParse({ ...auditoria, normaIds: [] }).success).toBe(false);
    expect(auditoriaCriarSchema.safeParse({ ...auditoria, tipo: "OUTRO" }).success).toBe(false);
    expect(auditoriaCriarSchema.safeParse({ ...auditoria, titulo: "ab\u0000c" }).success).toBe(false);
  });
  it("pedido e amostra", () => {
    expect(pedidoCriarSchema.safeParse({ titulo: "Lista de acessos", descricao: "Extração com data", prazo: "2027-01-20" }).success).toBe(true);
    expect(pedidoCriarSchema.safeParse({ titulo: "x", descricao: "Extração com data", prazo: "2027-01-20" }).success).toBe(false);
    expect(amostraCriarSchema.safeParse({ controleId: ID, tamanho: 3, prazo: "2027-01-20" }).success).toBe(true);
    expect(amostraCriarSchema.safeParse({ controleId: ID, tamanho: 0, prazo: "2027-01-20" }).success).toBe(false);
    expect(amostraCriarSchema.safeParse({ controleId: ID, tamanho: 500, prazo: "2027-01-20" }).success).toBe(false);
    expect(amostraCriarSchema.safeParse({ controleId: ID, tamanho: 2, periodoInicio: "2026-06-01", periodoFim: "2026-01-01", prazo: "2027-01-20" }).success).toBe(false);
  });
});
