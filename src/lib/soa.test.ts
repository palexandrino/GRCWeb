import { describe, expect, it } from "vitest";
import { aprovarSoaSchema, avaliarControle, avaliarRequisito, campoCsv, compararCodigos, csvDaSoa, decisaoSoaSchema, resumirSoa, type ControleSoa } from "./soa";

const agora = new Date("2027-01-02T12:00:00Z");
const ok: ControleSoa = { id: "c1", nome: "Revisão de acessos", temEvidenciaAtiva: true, proximaRevisao: new Date("2027-03-01T00:00:00Z"), ultimoTeste: "PASSOU", achadosGravesAbertos: 0 };
const aplicavel = { aplicavel: true, justificativa: "Tratamento do risco R-03." };

describe("situação pela evidência dos controles", () => {
  it("controle efetivo e cada motivo de lacuna", () => {
    expect(avaliarControle(ok, agora)).toEqual({ efetivo: true, motivos: [] });
    const ruim = avaliarControle({ ...ok, temEvidenciaAtiva: false, proximaRevisao: new Date("2026-12-01T00:00:00Z"), ultimoTeste: "FALHOU", achadosGravesAbertos: 2 }, agora);
    expect(ruim.efetivo).toBe(false);
    expect(ruim.motivos).toEqual([
      '"Revisão de acessos" sem evidência aprovada vigente',
      '"Revisão de acessos" com revisão vencida',
      'último teste de "Revisão de acessos" reprovado',
      '"Revisão de acessos" com 2 achado(s) alto(s) ou crítico(s) aberto(s)',
    ]);
    // Teste ainda não feito não é lacuna por si só.
    expect(avaliarControle({ ...ok, ultimoTeste: null }, agora).efetivo).toBe(true);
  });
  it("requisito: sem decisão, excluído, sem controle, parcial e implementado", () => {
    expect(avaliarRequisito(null, [ok], agora).situacao).toBe("SEM_DECISAO");
    expect(avaliarRequisito({ aplicavel: false, justificativa: "Não há desenvolvimento." }, [], agora)).toMatchObject({ situacao: "EXCLUIDO", motivos: [] });
    expect(avaliarRequisito(aplicavel, [], agora)).toMatchObject({ situacao: "NAO_IMPLEMENTADO", motivos: ["nenhum controle mapeado"] });
    const vencido = { ...ok, id: "c2", nome: "Backup", proximaRevisao: new Date("2026-01-01T00:00:00Z") };
    expect(avaliarRequisito(aplicavel, [ok, vencido], agora)).toMatchObject({ situacao: "PARCIAL", motivos: ['"Backup" com revisão vencida'] });
    expect(avaliarRequisito(aplicavel, [vencido], agora).situacao).toBe("NAO_IMPLEMENTADO");
    expect(avaliarRequisito(aplicavel, [ok], agora)).toMatchObject({ situacao: "IMPLEMENTADO", controles: [{ id: "c1", nome: "Revisão de acessos", efetivo: true }] });
  });
  it("resumo e percentual sobre os aplicáveis", () => {
    const r = resumirSoa([{ situacao: "IMPLEMENTADO" }, { situacao: "PARCIAL" }, { situacao: "EXCLUIDO" }, { situacao: "SEM_DECISAO" }]);
    expect(r).toMatchObject({ total: 4, aplicaveis: 2, IMPLEMENTADO: 1, PARCIAL: 1, EXCLUIDO: 1, SEM_DECISAO: 1, percentualImplementado: 50 });
    expect(resumirSoa([{ situacao: "EXCLUIDO" }]).percentualImplementado).toBeNull();
  });
  it("ordem natural dos códigos", () => {
    expect(["A.5.10", "A.5.2", "A.8.1", "A.5.1"].sort(compararCodigos)).toEqual(["A.5.1", "A.5.2", "A.5.10", "A.8.1"]);
    expect(["Art. 46", "Art. 7"].sort(compararCodigos)).toEqual(["Art. 7", "Art. 46"]);
  });
});

describe("validação", () => {
  it("justificativa obrigatória, aparada e com limites; campo a mais recusado", () => {
    expect(decisaoSoaSchema.safeParse({ aplicavel: true, justificativa: "  Tratamento do risco R-03.  " }).data?.justificativa).toBe("Tratamento do risco R-03.");
    expect(decisaoSoaSchema.safeParse({ aplicavel: true, justificativa: "curta" }).success).toBe(false);
    expect(decisaoSoaSchema.safeParse({ aplicavel: true, justificativa: "x".repeat(2001) }).success).toBe(false);
    expect(decisaoSoaSchema.safeParse({ aplicavel: "sim", justificativa: "Tratamento do risco R-03." }).success).toBe(false);
    expect(decisaoSoaSchema.safeParse({ aplicavel: true, justificativa: "Tratamento do risco R-03.", atualizadoPorId: "x" }).success).toBe(false);
    const assinatura = "a".repeat(64);
    expect(aprovarSoaSchema.safeParse({}).success).toBe(false);
    expect(aprovarSoaSchema.safeParse({ assinatura }).success).toBe(true);
    expect(aprovarSoaSchema.safeParse({ assinatura, observacao: "   " }).data?.observacao).toBeUndefined();
    expect(aprovarSoaSchema.safeParse({ assinatura, observacao: "x".repeat(1001) }).success).toBe(false);
  });
});

describe("CSV para Excel", () => {
  it("neutraliza fórmula e escapa aspas", () => {
    expect(campoCsv('=HYPERLINK("http://x","clique")')).toBe(`"'=HYPERLINK(""http://x"",""clique"")"`);
    for (const p of ["+1", "-1", "@SUM(A1)", "\tx", "\rx"]) expect(campoCsv(p).startsWith(`"'`)).toBe(true);
    expect(campoCsv("Texto normal; com ponto e vírgula")).toBe('"Texto normal; com ponto e vírgula"');
    // Forma de largura total e espaço antes do sinal também são neutralizados.
    expect(campoCsv("＝1+1").startsWith(`"'`)).toBe(true);
    expect(campoCsv("  =1+1").startsWith(`"'`)).toBe(true);
  });
  it("BOM, ponto e vírgula, cabeçalho e rodapé", () => {
    const csv = csvDaSoa("ISO/IEC 27001:2022", [{ codigo: "A.5.1", descricao: "Políticas", aplicavel: true, justificativa: "Exigido", situacao: "IMPLEMENTADO", motivos: [], controles: ["Política de SI", "Revisão anual"] }], "Versão 1");
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const linhas = csv.slice(1).split("\r\n");
    expect(linhas[0]).toBe('"Código";"Requisito";"Aplicável";"Justificativa";"Situação";"Controles";"Lacunas"');
    expect(linhas[1]).toBe('"A.5.1";"Políticas";"Sim";"Exigido";"Implementado";"Política de SI | Revisão anual";""');
    expect(csv).toContain('"Versão 1"');
  });
});
