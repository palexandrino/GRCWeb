/**
 * Gestão de políticas (v0.12.0), contra PostgreSQL real: quem cria, edita e aprova, segregação de
 * funções (na aplicação e no banco), hash da revisão (texto, resumo, título e periodicidade), hash do
 * texto calculado pelo banco, imutabilidade, ciência presa à versão vigente e ao texto lido, o que
 * quem só lê enxerga, a adesão sem usuários excluídos e a lista de ciência em CSV.
 */
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";

const sessaoAtual: { id?: string } = {};
vi.mock("next-auth/jwt", () => ({
  getToken: async () => (sessaoAtual.id ? { id: sessaoAtual.id, iat: Math.floor(Date.now() / 1000) } : null),
}));

process.env.NEXTAUTH_SECRET ??= "teste-somente-local-nao-usar-em-producao-000";
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 9).toString("base64");

const { prisma } = await import("@/lib/prisma");
const { hashTexto, hashRevisao, codigoRegraBanco } = await import("@/lib/politicas-servidor");
const rotaLista = await import("@/app/api/politicas/route");
const rotaDetalhe = await import("@/app/api/politicas/[id]/route");
const rotaRascunho = await import("@/app/api/politicas/[id]/rascunho/route");
const rotaAprovar = await import("@/app/api/politicas/[id]/aprovar/route");
const rotaCiencia = await import("@/app/api/politicas/[id]/ciencia/route");
const rotaCiencias = await import("@/app/api/politicas/[id]/ciencias/route");
const rotaPendentes = await import("@/app/api/politicas/pendentes/route");
const { criarControle, criarUsuario, requisicao } = await import("./apoio-db");

let admin = "";
let admin2 = "";
let auditor = "";
let usuario = "";
let politicaId = "";
const codigo = `POL-T-${randomUUID().slice(0, 6)}`;
const TEXTO_V1 = "1. Objetivo\nProteger a informação da Empresa Demo.\n2. Regras\nSenhas fortes e MFA em todos os acessos.";
const TEXTO_V2 = `${TEXTO_V1}\n3. Revisão\nEsta política é revisada anualmente.`;

const como = (id: string) => (sessaoAtual.id = id);
const ctx = () => ({ params: Promise.resolve({ id: politicaId }) });
const detalhe = async () => (await (await rotaDetalhe.GET(requisicao(`/api/politicas/${politicaId}`), ctx())).json()).data;
const aprovar = (hash: string) => rotaAprovar.POST(requisicao(`/api/politicas/${politicaId}/aprovar`, { hash }), ctx());
/** Hash da revisão que um ADMIN ou AUDITOR vê na tela (restaura a sessão de quem pediu). */
const revisaoNaTela = async () => {
  const quem = sessaoAtual.id;
  como(admin);
  const h = (await detalhe()).rascunho.hashRevisao as string;
  sessaoAtual.id = quem;
  return h;
};
const putRascunho = (corpo: unknown) => rotaRascunho.PUT(requisicao(`/api/politicas/${politicaId}/rascunho`, corpo, "PUT"), ctx());
const putPolitica = (corpo: unknown) => rotaDetalhe.PUT(requisicao(`/api/politicas/${politicaId}`, corpo, "PUT"), ctx());
const ciencia = (hash: string) => rotaCiencia.POST(requisicao(`/api/politicas/${politicaId}/ciencia`, { hash }), ctx());

beforeAll(async () => {
  admin = (await criarUsuario("ADMIN")).id;
  admin2 = (await criarUsuario("ADMIN")).id;
  auditor = (await criarUsuario("AUDITOR")).id;
  usuario = (await criarUsuario("USER")).id;
});
beforeEach(() => {
  sessaoAtual.id = undefined;
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe("gestão de políticas", () => {
  it("USER não cria; AUDITOR cria como rascunho, com controle vinculado; código repetido é 409", async () => {
    const c = await criarControle(365);
    const corpo = { codigo, titulo: "Política de Segurança da Informação", conteudo: TEXTO_V1, controles: [c.id] };
    como(usuario);
    expect((await rotaLista.POST(requisicao("/api/politicas", corpo))).status).toBe(403);
    como(auditor);
    expect((await rotaLista.POST(requisicao("/api/politicas", { ...corpo, controles: ["nao-existe"] }))).status).toBe(400);
    const r = await rotaLista.POST(requisicao("/api/politicas", corpo));
    expect(r.status).toBe(201);
    politicaId = (await r.json()).data.id;
    expect((await rotaLista.POST(requisicao("/api/politicas", corpo))).status).toBe(409);
    const v = await prisma.versaoPolitica.findFirstOrThrow({ where: { politicaId } });
    // O hash é calculado pelo banco e confere com o SHA-256 do texto.
    expect(v).toMatchObject({ numero: 1, status: "RASCUNHO", hash: hashTexto(TEXTO_V1), autoresIds: [auditor] });
    const d = await detalhe();
    expect(d.controles).toEqual([{ id: c.id, nome: c.nome }]);
    expect(d.rascunho).toMatchObject({ numero: 1, souAutor: true });
  });

  it("USER não enxerga política nunca publicada (lista, detalhe e pendentes) nem dá ciência dela", async () => {
    como(usuario);
    expect((await rotaDetalhe.GET(requisicao(`/api/politicas/${politicaId}`), ctx())).status).toBe(404);
    const lista = (await (await rotaLista.GET(requisicao("/api/politicas"))).json()).data as { codigo: string }[];
    expect(lista.map((p) => p.codigo)).not.toContain(codigo);
    expect(JSON.stringify(lista)).not.toContain('"rascunho"');
    expect((await ciencia(hashTexto(TEXTO_V1))).status).toBe(404);
    como(auditor);
    const paraGestao = (await (await rotaLista.GET(requisicao("/api/politicas"))).json()).data.find((p: { codigo: string }) => p.codigo === codigo);
    expect(paraGestao).toMatchObject({ vigente: null, rascunho: { numero: 1 } });
  });

  it("validação: caractere NUL é 400 (não 500); corpo inválido no novo rascunho é 400", async () => {
    como(auditor);
    expect((await putRascunho({ conteudo: `${TEXTO_V1}\u0000`, resumoMudancas: "x" })).status).toBe(400);
    expect((await putPolitica({ titulo: "Título com \u0000 NUL" })).status).toBe(400);
    const malformado = new NextRequest(`http://localhost/api/politicas/${politicaId}/rascunho`, { method: "POST", headers: { "content-type": "application/json" }, body: "{quebrado" });
    expect((await rotaRascunho.POST(malformado, ctx())).status).toBe(400);
  });

  it("quem editou não aprova; revisão diferente da que está na tela é recusada; outro ADMIN publica", async () => {
    como(admin2);
    expect((await putRascunho({ conteudo: TEXTO_V1, resumoMudancas: "Revisão de forma" })).status).toBe(200);
    const r403 = await aprovar(await revisaoNaTela());
    expect(r403.status).toBe(403);
    expect((await r403.json()).message).toMatch(/Segregação/);
    como(auditor);
    expect((await aprovar(await revisaoNaTela())).status).toBe(403);
    como(admin);
    // O hash do texto sozinho não serve: a aprovação leva o hash da revisão inteira.
    expect((await aprovar(hashTexto(TEXTO_V1))).status).toBe(409);
    // Achado da revisão: só o resumo mudou depois que o ADMIN abriu a tela → recusado.
    const vista = await revisaoNaTela();
    como(auditor);
    expect((await putRascunho({ conteudo: TEXTO_V1, resumoMudancas: "Resumo trocado depois da revisão" })).status).toBe(200);
    como(admin);
    expect((await aprovar(vista)).status).toBe(409);
    // Título mudado depois da revisão também: e quem mudou vira autor.
    const vista2 = await revisaoNaTela();
    como(auditor);
    expect((await putPolitica({ titulo: "Política de Segurança da Informação (revisada)" })).status).toBe(200);
    como(admin);
    expect((await aprovar(vista2)).status).toBe(409);
    expect((await detalhe()).rascunho).toMatchObject({ titulo: "Política de Segurança da Informação (revisada)" });
    const final = await revisaoNaTela();
    expect(final).toBe(hashRevisao({ conteudo: TEXTO_V1, resumoMudancas: "Resumo trocado depois da revisão", titulo: "Política de Segurança da Informação (revisada)", periodicidadeRevisaoDias: 365 }));
    const r = await aprovar(final);
    expect(r.status).toBe(200);
    expect((await r.json()).data).toMatchObject({ numero: 1, hash: hashTexto(TEXTO_V1) });
    // O banco congelou o título e a periodicidade aprovados na versão.
    expect(await prisma.versaoPolitica.findFirstOrThrow({ where: { politicaId, numero: 1 } })).toMatchObject({ titulo: "Política de Segurança da Informação (revisada)", periodicidadeRevisaoDias: 365, aprovadoPorId: admin, autoaprovacao: false });
    expect((await prisma.logAtividade.findFirst({ where: { acao: "POLITICA_APROVADA", usuarioId: admin }, orderBy: { id: "desc" } }))?.detalhes).toContain(hashTexto(TEXTO_V1));
    const d = await detalhe();
    expect(d.vigente).toMatchObject({ numero: 1, minhaCiencia: null, ciencias: 0 });
    expect(d.rascunho).toBeNull();
    // Rascunho já aprovado: nova aprovação é 409 (não 500).
    expect((await aprovar(final)).status).toBe(409);
  });

  it("título e periodicidade da versão publicada só mudam com rascunho; o log guarda antes e depois", async () => {
    como(auditor);
    const r = await putPolitica({ periodicidadeRevisaoDias: 1095 });
    expect(r.status).toBe(409);
    expect((await r.json()).message).toMatch(/abra um rascunho/);
    // Descrição e controles mudam livremente, com o valor antigo e o novo no log.
    expect((await putPolitica({ descricao: "Diretrizes gerais do SGSI" })).status).toBe(200);
    expect((await prisma.logAtividade.findFirst({ where: { acao: "POLITICA_ATUALIZADA", usuarioId: auditor }, orderBy: { id: "desc" } }))?.detalhes).toMatch(/descrição de vazio para "Diretrizes gerais do SGSI"/);
    const d = await detalhe();
    expect(d.politica.periodicidadeRevisaoDias).toBe(365);
  });

  it("ciência: só com o hash do texto vigente, uma vez por pessoa; pendentes e adesão", async () => {
    como(usuario);
    expect((await (await rotaPendentes.GET(requisicao("/api/politicas/pendentes"))).json()).data.map((p: { codigo: string }) => p.codigo)).toContain(codigo);
    expect((await ciencia(hashTexto(TEXTO_V2))).status).toBe(409);
    expect((await ciencia(hashTexto(TEXTO_V1))).status).toBe(201);
    expect((await ciencia(hashTexto(TEXTO_V1))).status).toBe(409);
    expect((await (await rotaPendentes.GET(requisicao("/api/politicas/pendentes"))).json()).data.map((p: { codigo: string }) => p.codigo)).not.toContain(codigo);
    const lista = (await (await rotaLista.GET(requisicao("/api/politicas"))).json()).data.find((p: { codigo: string }) => p.codigo === codigo);
    expect(lista.vigente).toMatchObject({ ciencias: 1, minhaCiencia: expect.any(String) });
    expect(lista.vigente.adesao).toBeGreaterThan(0);
  });

  it("nova versão: rascunho a partir da vigente, quem abriu não aprova; a anterior vira substituída e a ciência antiga não vale", async () => {
    como(admin);
    expect((await rotaRascunho.POST(requisicao(`/api/politicas/${politicaId}/rascunho`, {}), ctx())).status).toBe(201);
    expect((await rotaRascunho.POST(requisicao(`/api/politicas/${politicaId}/rascunho`, {}), ctx())).status).toBe(409);
    expect((await putRascunho({ conteudo: TEXTO_V2, resumoMudancas: "Inclui a revisão anual" })).status).toBe(200);
    // Com o rascunho aberto, mudar a periodicidade torna o AUDITOR autor; a vigente segue com 365.
    como(auditor);
    expect((await putPolitica({ periodicidadeRevisaoDias: 730 })).status).toBe(200);
    expect((await prisma.logAtividade.findFirst({ where: { acao: "POLITICA_ATUALIZADA", usuarioId: auditor }, orderBy: { id: "desc" } }))?.detalhes).toMatch(/periodicidade de 365 para 730 dias; quem mudou passa a ser autor do rascunho/);
    expect((await detalhe()).politica.periodicidadeRevisaoDias).toBe(365);
    expect((await prisma.versaoPolitica.findFirstOrThrow({ where: { politicaId, status: "RASCUNHO" } })).autoresIds).toEqual([admin, auditor]);
    como(admin);
    expect((await aprovar(await revisaoNaTela())).status).toBe(403);
    como(admin2);
    expect((await aprovar(await revisaoNaTela())).status).toBe(200);
    const versoes = await prisma.versaoPolitica.findMany({ where: { politicaId }, orderBy: { numero: "asc" } });
    expect(versoes.map((v) => [v.numero, v.status])).toEqual([[1, "SUBSTITUIDA"], [2, "VIGENTE"]]);
    expect(versoes[0]!.substituidaEm).not.toBeNull();
    expect(versoes[1]!.periodicidadeRevisaoDias).toBe(730);
    como(usuario);
    expect((await detalhe()).vigente).toMatchObject({ numero: 2, minhaCiencia: null });
    expect((await detalhe()).politica.periodicidadeRevisaoDias).toBe(730);
    // Ciência direta no banco de uma versão que não é a vigente é recusada pelo trigger.
    const erro = await prisma.cienciaPolitica.create({ data: { versaoId: versoes[0]!.id, usuarioId: auditor, usuarioNome: "x", usuarioEmail: "x@exemplo.test", hash: versoes[0]!.hash } }).catch((e: unknown) => e);
    // A API reconhece a regra pelo SQLSTATE (PL002), não pelo texto da mensagem.
    expect(codigoRegraBanco(erro)).toBe("PL002");
    await expect(prisma.cienciaPolitica.create({ data: { versaoId: versoes[1]!.id, usuarioId: auditor, usuarioNome: "x", usuarioEmail: "x@exemplo.test", hash: versoes[0]!.hash } })).rejects.toThrow();
  });

  it("o banco impõe a segregação, as datas e a substituição, mesmo com escrita direta", async () => {
    const u = await criarUsuario("USER");
    const p = await prisma.politica.create({ data: { codigo: `POL-B-${randomUUID().slice(0, 6)}`, titulo: "Política de teste do banco" } });
    const v1 = await prisma.versaoPolitica.create({ data: { politicaId: p.id, numero: 1, conteudo: TEXTO_V1, autoresIds: [admin] } });
    // Autor não aprova; aprovação sem aprovador não existe; autor não sai da lista.
    await expect(prisma.versaoPolitica.update({ where: { id: v1.id }, data: { status: "VIGENTE", aprovadoPorId: admin, aprovadoEm: new Date() } })).rejects.toThrow();
    await expect(prisma.versaoPolitica.update({ where: { id: v1.id }, data: { status: "VIGENTE", aprovadoEm: new Date() } })).rejects.toThrow();
    await expect(prisma.versaoPolitica.update({ where: { id: v1.id }, data: { autoresIds: [] } })).rejects.toThrow();
    // Data retroativa é ignorada: vale o relógio do banco.
    const antes = Date.now() - 60_000;
    const pub = await prisma.versaoPolitica.update({ where: { id: v1.id }, data: { status: "VIGENTE", aprovadoPorId: admin2, aprovadoEm: new Date("2000-01-01") } });
    expect(pub.aprovadoEm!.getTime()).toBeGreaterThan(antes);
    expect(pub).toMatchObject({ titulo: "Política de teste do banco", periodicidadeRevisaoDias: 365 });
    // Substituir a vigente sem publicar uma nova é recusado no fim da transação.
    await expect(prisma.versaoPolitica.update({ where: { id: v1.id }, data: { status: "SUBSTITUIDA", substituidaEm: new Date("2000-01-01") } })).rejects.toThrow();
    // Ciência: data, nome e e-mail vêm do banco, não do que foi enviado.
    const c = await prisma.cienciaPolitica.create({ data: { versaoId: v1.id, usuarioId: u.id, usuarioNome: "Outra Pessoa", usuarioEmail: "outra@exemplo.test", hash: v1.hash, criadoEm: new Date("1999-01-01") } });
    const cadastro = await prisma.usuario.findUniqueOrThrow({ where: { id: u.id } });
    expect(c).toMatchObject({ usuarioNome: cadastro.nome, usuarioEmail: cadastro.email });
    expect(c.criadoEm.getTime()).toBeGreaterThan(antes);
    // Adesão: a ciência de um usuário excluído sai do percentual e aparece à parte.
    await prisma.usuario.delete({ where: { id: u.id } });
    como(admin);
    const d = await (await rotaDetalhe.GET(requisicao(`/api/politicas/${p.id}`), { params: Promise.resolve({ id: p.id }) })).json();
    expect(d.data.vigente).toMatchObject({ ciencias: 0, cienciasExcluidos: 1, adesao: 0 });
    // TRUNCATE tem mensagem própria (não depende de comparações com NULL).
    await expect(prisma.$executeRawUnsafe('TRUNCATE "VersaoPolitica" CASCADE')).rejects.toThrow(/truncad/);
  });

  it("o banco protege versões publicadas e ciências", async () => {
    const vigente = await prisma.versaoPolitica.findFirstOrThrow({ where: { politicaId, status: "VIGENTE" } });
    await expect(prisma.versaoPolitica.update({ where: { id: vigente.id }, data: { conteudo: "texto trocado depois da aprovação" } })).rejects.toThrow();
    await expect(prisma.versaoPolitica.update({ where: { id: vigente.id }, data: { aprovadoPorId: auditor } })).rejects.toThrow();
    await expect(prisma.versaoPolitica.update({ where: { id: vigente.id }, data: { periodicidadeRevisaoDias: 1095 } })).rejects.toThrow();
    await expect(prisma.versaoPolitica.update({ where: { id: vigente.id }, data: { titulo: "Outro título" } })).rejects.toThrow();
    await expect(prisma.versaoPolitica.update({ where: { id: vigente.id }, data: { status: "RASCUNHO", aprovadoEm: null } })).rejects.toThrow();
    await expect(prisma.versaoPolitica.delete({ where: { id: vigente.id } })).rejects.toThrow();
    await expect(prisma.$executeRawUnsafe('TRUNCATE "VersaoPolitica" CASCADE')).rejects.toThrow();
    await expect(prisma.versaoPolitica.create({ data: { politicaId, numero: 99, status: "VIGENTE", conteudo: "nasce vigente sem aprovação?", aprovadoEm: new Date() } })).rejects.toThrow();
    const c = await prisma.cienciaPolitica.findFirstOrThrow({ where: { usuarioId: usuario } });
    await expect(prisma.cienciaPolitica.update({ where: { id: c.id }, data: { ip: "10.0.0.1" } })).rejects.toThrow();
    await expect(prisma.cienciaPolitica.delete({ where: { id: c.id } })).rejects.toThrow();
  });

  it("política publicada não se exclui; rascunho se descarta", async () => {
    como(admin);
    expect((await rotaDetalhe.DELETE(requisicao(`/api/politicas/${politicaId}`, undefined, "DELETE"), ctx())).status).toBe(409);
    expect((await rotaRascunho.POST(requisicao(`/api/politicas/${politicaId}/rascunho`, {}), ctx())).status).toBe(201);
    expect((await rotaRascunho.DELETE(requisicao(`/api/politicas/${politicaId}/rascunho`, undefined, "DELETE"), ctx())).status).toBe(204);
    expect(await prisma.versaoPolitica.count({ where: { politicaId, status: "RASCUNHO" } })).toBe(0);
    // Aprovar ou editar um rascunho que acabou de ser descartado: 409/404, não 500.
    expect((await aprovar("0".repeat(64))).status).toBe(409);
    expect((await putRascunho({ conteudo: TEXTO_V2 })).status).toBe(404);
  });

  it("lista de ciência em CSV: só ADMIN e AUDITOR, com ciente e pendente e fórmula neutralizada", async () => {
    const perigoso = await prisma.usuario.create({ data: { nome: "=HYPERLINK(\"http://x\")", email: `formula.${randomUUID().slice(0, 6)}@exemplo.test`, senha: "x", role: "USER", mfaAtivo: true } });
    como(perigoso.id);
    expect((await ciencia(hashTexto(TEXTO_V2))).status).toBe(201);
    como(usuario);
    expect((await rotaCiencias.GET(requisicao(`/api/politicas/${politicaId}/ciencias`), ctx())).status).toBe(403);
    como(auditor);
    const r = await rotaCiencias.GET(requisicao(`/api/politicas/${politicaId}/ciencias`), ctx());
    expect(r.headers.get("content-disposition")).toMatch(new RegExp(`^attachment; filename="Ciencia-${codigo}-v2\\.csv"$`));
    const csv = await r.text();
    expect(csv).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(csv).toMatch(/"Ciente";"\d{4}-/);
    expect(csv).toContain('"Pendente"');
    expect(csv).toContain(`Política de Segurança da Informação (revisada) — versão 2 (SHA-256 ${hashTexto(TEXTO_V2)})`);
  });
});
