import { describe, expect, it } from "vitest";
import { calcular, diasAteReavaliar, normalizarCnpj, perguntasAplicaveis, resultadoPermitido } from "./fornecedores";

const perfil = { acessoSistemas: false, dadosPessoais: false, dadosSensiveis: false, dadosCartao: false };
const todasSim = (ids: string[]) => Object.fromEntries(ids.map((k) => [k, { resposta: "SIM" as const }]));

describe("CNPJ", () => {
  it("valida o numérico e o alfanumérico (ASCII − 48, módulo 11) e normaliza", () => {
    expect(normalizarCnpj("11.222.333/0001-81")).toBe("11222333000181");
    expect(normalizarCnpj("12.abc.345/01de-35")).toBe("12ABC34501DE35"); // exemplo da Receita Federal
    expect(normalizarCnpj("12ABC34501DE36")).toBeNull();
    expect(normalizarCnpj("11111111111111")).toBeNull();
    expect(normalizarCnpj("12ABC34501DEA5")).toBeNull(); // dígitos verificadores são numéricos
  });
});

describe("questionário e pontuação", () => {
  it("perguntas pelo perfil", () => {
    const base = perguntasAplicaveis("tprm-v1", perfil).map((p) => p.id);
    expect(base).not.toContain("A1");
    const completo = perguntasAplicaveis("tprm-v1", { acessoSistemas: true, dadosPessoais: true, dadosSensiveis: true, dadosCartao: true }).map((p) => p.id);
    expect(completo).toEqual(expect.arrayContaining(["A1", "A2", "L1", "L2", "L3", "K1"]));
  });

  it("crítica com Não → não apto; Parcial em crítica impede apto; Não se aplica fica fora da conta", () => {
    const ids = perguntasAplicaveis("tprm-v1", perfil).map((p) => p.id);
    expect(calcular("tprm-v1", perfil, todasSim(ids))).toMatchObject({ pontuacao: 100, sugestao: "APTO", pendentes: [] });
    expect(calcular("tprm-v1", perfil, { ...todasSim(ids), C1: { resposta: "NAO", observacao: "Sem cláusula" } }).sugestao).toBe("NAO_APTO");
    expect(calcular("tprm-v1", perfil, { ...todasSim(ids), C1: { resposta: "PARCIAL", observacao: "Cláusula genérica" } }).sugestao).toBe("APTO_COM_RESSALVAS");
    const na = calcular("tprm-v1", perfil, { ...todasSim(ids), P4: { resposta: "NA", observacao: "Sem subcontratados" } });
    expect(na).toMatchObject({ pontuacao: 100, pendentes: [] });
    // Não se aplica em crítica e observação ausente viram pendência.
    expect(calcular("tprm-v1", perfil, { ...todasSim(ids), C2: { resposta: "NA", observacao: "Não tem" }, P1: { resposta: "NAO" } }).pendentes).toEqual(["C2", "P1"]);
  });

  it("resultado nunca melhor que o sugerido; reavaliação pela criticidade e pelo resultado", () => {
    expect(resultadoPermitido("APTO", "APTO_COM_RESSALVAS")).toBe(false);
    expect(resultadoPermitido("NAO_APTO", "APTO")).toBe(true);
    expect(diasAteReavaliar("CRITICA", "APTO")).toBe(180);
    expect(diasAteReavaliar("BAIXA", "APTO_COM_RESSALVAS")).toBe(180);
    expect(diasAteReavaliar("MEDIA", "NAO_APTO")).toBe(90);
  });
});
