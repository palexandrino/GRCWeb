import { describe, expect, it } from "vitest";
import { certificacaoValida, configTrustSchema, documentoVisivel, linkUtilizavel, percentualImplementado, situacaoSolicitacao, solicitacaoPublicaSchema } from "./trust";

const agora = new Date("2027-01-12T12:00:00Z");
const depois = new Date(agora.getTime() + 86_400_000);
const antes = new Date(agora.getTime() - 86_400_000);
const ID = "ckxxxxxxxxxxxxxxxxxxxxxxx";

describe("situação do pedido e do link", () => {
  it("a aprovada vira vencida ou esgotada sem mudar no banco", () => {
    const base = { status: "APROVADA", expiraEm: depois, downloads: 0, maxDownloads: 3 };
    expect(situacaoSolicitacao(base, agora)).toBe("APROVADA");
    expect(situacaoSolicitacao({ ...base, expiraEm: antes }, agora)).toBe("EXPIRADA");
    expect(situacaoSolicitacao({ ...base, downloads: 3 }, agora)).toBe("ESGOTADA");
    expect(situacaoSolicitacao({ ...base, status: "REVOGADA" }, agora)).toBe("REVOGADA");
    expect(linkUtilizavel(base, agora)).toBe(true);
    expect(linkUtilizavel({ ...base, expiraEm: agora }, agora)).toBe(false);
  });
});

describe("o que aparece na página pública", () => {
  it("documento publicado e dentro da validade; certificação válida", () => {
    expect(documentoVisivel({ publicado: true, validoAte: null }, agora)).toBe(true);
    expect(documentoVisivel({ publicado: true, validoAte: antes }, agora)).toBe(false);
    expect(documentoVisivel({ publicado: false, validoAte: depois }, agora)).toBe(false);
    expect(certificacaoValida({ validaAte: depois }, agora)).toBe(true);
    expect(certificacaoValida({ validaAte: antes }, agora)).toBe(false);
  });
  it("percentual implementado conta parcial como meio e ignora os excluídos", () => {
    expect(percentualImplementado({ IMPLEMENTADO: 6, PARCIAL: 2, NAO_IMPLEMENTADO: 1, SEM_DECISAO: 1 })).toBe(70);
    expect(percentualImplementado({ IMPLEMENTADO: 0, PARCIAL: 0, NAO_IMPLEMENTADO: 0, SEM_DECISAO: 0 })).toBeNull();
  });
});

describe("validação", () => {
  const pedido = { nome: "Pessoa", email: " Pessoa@Cliente.COM ", empresa: "Cliente S.A.", documentoIds: [ID], termoId: ID, aceite: true };
  it("pedido público normaliza o e-mail e exige o aceite", () => {
    const v = solicitacaoPublicaSchema.safeParse(pedido);
    expect(v.success && v.data.email).toBe("pessoa@cliente.com");
    expect(solicitacaoPublicaSchema.safeParse({ ...pedido, aceite: false }).success).toBe(false);
    expect(solicitacaoPublicaSchema.safeParse({ ...pedido, documentoIds: [] }).success).toBe(false);
    expect(solicitacaoPublicaSchema.safeParse({ ...pedido, nome: "a\u0000b" }).success).toBe(false);
  });
  it("configuração limita validade e downloads", () => {
    const c = { publicado: true, titulo: "Trust Center", apresentacao: "", contatoSeguranca: "", mostrarSubprocessadores: true, validadeLinkDias: 7, maxDownloads: 10, normaIds: [] };
    const v = configTrustSchema.safeParse(c);
    expect(v.success && v.data.contatoSeguranca).toBeNull();
    expect(configTrustSchema.safeParse({ ...c, validadeLinkDias: 31 }).success).toBe(false);
    expect(configTrustSchema.safeParse({ ...c, maxDownloads: 0 }).success).toBe(false);
    expect(configTrustSchema.safeParse({ ...c, contatoSeguranca: "nao-e-email" }).success).toBe(false);
  });
});
