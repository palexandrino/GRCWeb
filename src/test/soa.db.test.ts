/**
 * Declaração de Aplicabilidade (v0.11.0), contra PostgreSQL real: quem decide e quem aprova,
 * segregação de funções, situação pelos controles, versão congelada com hash, imutabilidade no
 * banco e exportação em CSV.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";

const sessaoAtual: { id?: string } = {};
vi.mock("next-auth/jwt", () => ({
  getToken: async () => (sessaoAtual.id ? { id: sessaoAtual.id, iat: Math.floor(Date.now() / 1000) } : null),
}));

process.env.NEXTAUTH_SECRET ??= "teste-somente-local-nao-usar-em-producao-000";
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 9).toString("base64");

const { prisma } = await import("@/lib/prisma");
const { hashSoa } = await import("@/lib/soa-hash");
const rotaSoa = await import("@/app/api/normas/[id]/soa/route");
const rotaDecisao = await import("@/app/api/normas/[id]/soa/[requisitoId]/route");
const rotaVersoes = await import("@/app/api/normas/[id]/soa/versoes/route");
const rotaVersao = await import("@/app/api/normas/[id]/soa/versoes/[numero]/route");
const rotaCsv = await import("@/app/api/normas/[id]/soa/csv/route");
const rotaRequisito = await import("@/app/api/requisitos/[id]/route");
const rotaNorma = await import("@/app/api/normas/[id]/route");
const { criarControle, criarEvidencia, criarUsuario, requisicao } = await import("./apoio-db");

let normaId = "";
let outraNormaId = "";
const req: Record<string, string> = {};
let admin = "";
let admin2 = "";
let auditor = "";
let usuario = "";
let controleOk = "";

const ctx = () => ({ params: Promise.resolve({ id: normaId }) });
const como = (id: string) => (sessaoAtual.id = id);
const decidir = (codigo: string, corpo: unknown, n = normaId) => rotaDecisao.PUT(requisicao(`/api/normas/${n}/soa/${req[codigo]}`, corpo, "PUT"), { params: Promise.resolve({ id: n, requisitoId: req[codigo] ?? "" }) });
const aprovarCom = (corpo: unknown) => rotaVersoes.POST(requisicao(`/api/normas/${normaId}/soa/versoes`, corpo), ctx());
// Aprova o que a tela mostraria agora (assinatura do GET).
const aprovar = async (extra: Record<string, unknown> = {}) => aprovarCom({ assinatura: (await soa()).assinatura, ...extra });
const soa = async () => (await (await rotaSoa.GET(requisicao(`/api/normas/${normaId}/soa`), ctx())).json()).data;

beforeAll(async () => {
  admin = (await criarUsuario("ADMIN")).id;
  admin2 = (await criarUsuario("ADMIN")).id;
  auditor = (await criarUsuario("AUDITOR")).id;
  usuario = (await criarUsuario("USER")).id;
  const sufixo = randomUUID().slice(0, 6);
  const norma = await prisma.norma.create({ data: { nome: `ISO/IEC 27001:2022 teste ${sufixo}`, requisitos: { create: [{ codigo: "A.5.10", descricao: "Uso aceitável" }, { codigo: "A.5.2", descricao: "Papéis e responsabilidades" }, { codigo: "A.8.25", descricao: "Ciclo de vida de desenvolvimento seguro" }] } }, include: { requisitos: true } });
  normaId = norma.id;
  for (const r of norma.requisitos) req[r.codigo] = r.id;
  outraNormaId = (await prisma.norma.create({ data: { nome: `Outra ${sufixo}`, requisitos: { create: [{ codigo: "1.1", descricao: "x" }] } } })).id;
  // A.5.2 com um controle efetivo (evidência aprovada, no prazo); A.5.10 com um vencido.
  const c1 = await criarControle(365);
  await prisma.controle.update({ where: { id: c1.id }, data: { proximaRevisao: new Date(Date.now() + 90 * 86_400_000) } });
  await criarEvidencia(c1.id, usuario, "ATIVA");
  controleOk = c1.id;
  const c2 = await criarControle(30);
  await prisma.controle.update({ where: { id: c2.id }, data: { proximaRevisao: new Date(Date.now() - 86_400_000) } });
  await prisma.controleRequisito.createMany({ data: [{ controleId: c1.id, requisitoId: req["A.5.2"]! }, { controleId: c2.id, requisitoId: req["A.5.10"]! }] });
});

beforeEach(() => {
  sessaoAtual.id = undefined;
});

afterAll(async () => {
  // Norma com versão aprovada não se exclui (por desenho): fica no banco descartável dos testes.
  await prisma.norma.deleteMany({ where: { id: outraNormaId } });
  await prisma.$disconnect();
});

describe("Declaração de Aplicabilidade", () => {
  it("todos leem; ordem natural; sem decisão de início", async () => {
    como(usuario);
    const d = await soa();
    expect(d.itens.map((i: { codigo: string }) => i.codigo)).toEqual(["A.5.2", "A.5.10", "A.8.25"]);
    expect(d.resumo).toMatchObject({ total: 3, SEM_DECISAO: 3 });
    expect(d.ultimaVersao).toBeNull();
    expect(JSON.stringify(d)).not.toContain("decididoPorId");
  });

  it("USER não decide; requisito de outra norma é 404; justificativa curta ou campo a mais é 400", async () => {
    como(usuario);
    expect((await decidir("A.5.2", { aplicavel: true, justificativa: "Exigido pela política." })).status).toBe(403);
    como(auditor);
    expect((await decidir("A.5.2", { aplicavel: true, justificativa: "Exigido pela política." }, outraNormaId)).status).toBe(404);
    expect((await decidir("A.5.2", { aplicavel: true, justificativa: "curta" })).status).toBe(400);
    expect((await decidir("A.5.2", { aplicavel: true, justificativa: "Exigido pela política.", atualizadoPorId: admin2 })).status).toBe(400);
  });

  it("AUDITOR decide; situação sai dos controles; log sem a justificativa", async () => {
    como(auditor);
    expect((await decidir("A.5.2", { aplicavel: true, justificativa: "Exigido pela política de SI." })).status).toBe(200);
    expect((await decidir("A.5.10", { aplicavel: true, justificativa: "Tratamento do risco R-07." })).status).toBe(200);
    const d = await soa();
    const porCodigo = Object.fromEntries(d.itens.map((i: { codigo: string }) => [i.codigo, i]));
    expect(porCodigo["A.5.2"]).toMatchObject({ situacao: "IMPLEMENTADO", decisao: { aplicavel: true, atualizadoPor: expect.stringContaining("AUDITOR") } });
    expect(porCodigo["A.5.10"].situacao).toBe("NAO_IMPLEMENTADO");
    expect(porCodigo["A.5.10"].motivos.join(" ")).toMatch(/sem evidência aprovada vigente.*revisão vencida/);
    const log = await prisma.logAtividade.findFirst({ where: { acao: "SOA_DECISAO", usuarioId: auditor }, orderBy: { id: "desc" } });
    expect(log?.detalhes).toMatch(/A\.5\.10/);
    expect(log?.detalhes).not.toMatch(/R-07/);
  });

  it("aprovar: só ADMIN, exige a assinatura, só com tudo decidido e não por quem decidiu", async () => {
    como(auditor);
    expect((await aprovar()).status).toBe(403);
    como(admin);
    expect((await aprovarCom({})).status).toBe(400);
    expect((await aprovarCom({ assinatura: "x" })).status).toBe(400);
    como(admin);
    const semTudo = await aprovar();
    expect(semTudo.status).toBe(409);
    expect((await semTudo.json()).message).toMatch(/1 requisito/);
    // O próprio admin decide o que falta: não pode mais aprovar esta versão.
    expect((await decidir("A.8.25", { aplicavel: false, justificativa: "A empresa não desenvolve software." })).status).toBe(200);
    const propria = await aprovar();
    expect(propria.status).toBe(403);
    expect((await propria.json()).message).toMatch(/Segregação/);
  });

  it("outro ADMIN aprova: conteúdo congelado, hash que confere, log com o hash", async () => {
    como(admin2);
    // A assinatura de uma tela aberta antes de uma mudança é recusada.
    const velha = (await soa()).assinatura;
    como(auditor);
    expect((await decidir("A.5.10", { aplicavel: true, justificativa: "Tratamento do risco R-07 e R-08." })).status).toBe(200);
    como(admin2);
    const recusada = await aprovarCom({ assinatura: velha });
    expect(recusada.status).toBe(409);
    expect((await recusada.json()).message).toMatch(/mudou desde que você abriu/);
    const r = await aprovar({ observacao: "Revisão anual do SGSI" });
    expect(r.status).toBe(201);
    const { numero, hash } = (await r.json()).data;
    expect(numero).toBe(1);
    const v = await (await rotaVersao.GET(requisicao(`/api/normas/${normaId}/soa/versoes/1`), { params: Promise.resolve({ id: normaId, numero: "1" }) })).json();
    expect(v.data).toMatchObject({ hash, integra: true, conteudo: { numero: 1, observacao: "Revisão anual do SGSI", aprovadoPorEmail: expect.stringMatching(/@exemplo\.test$/), resumo: { aplicaveis: 2, EXCLUIDO: 1, IMPLEMENTADO: 1, percentualImplementado: 50 } } });
    expect(hashSoa(v.data.conteudo)).toBe(hash);
    expect((await prisma.logAtividade.findFirst({ where: { acao: "SOA_APROVADA", usuarioId: admin2 }, orderBy: { id: "desc" } }))?.detalhes).toContain(hash);
    // Nada mudou: não há o que aprovar de novo.
    expect((await aprovar()).status).toBe(409);
  });

  it("depois de uma mudança, quem não mexeu aprova a versão 2; a situação mudou com o controle", async () => {
    await prisma.controle.update({ where: { id: controleOk }, data: { proximaRevisao: new Date(Date.now() - 86_400_000) } });
    como(admin2);
    const r = await aprovar();
    expect(r.status).toBe(201);
    expect((await r.json()).data.numero).toBe(2);
    const versoes = await (await rotaVersoes.GET(requisicao(`/api/normas/${normaId}/soa/versoes`), ctx())).json();
    expect(versoes.data.map((v: { numero: number }) => v.numero)).toEqual([2, 1]);
  });

  it("o banco recusa alterar, apagar ou truncar uma versão aprovada", async () => {
    const v = await prisma.versaoSoa.findFirstOrThrow({ where: { normaId, numero: 1 } });
    await expect(prisma.versaoSoa.update({ where: { id: v.id }, data: { hash: "0".repeat(64) } })).rejects.toThrow();
    await expect(prisma.versaoSoa.update({ where: { id: v.id }, data: { aprovadoPorId: null } })).rejects.toThrow();
    await expect(prisma.versaoSoa.delete({ where: { id: v.id } })).rejects.toThrow();
    await expect(prisma.$executeRawUnsafe('TRUNCATE "VersaoSoa"')).rejects.toThrow();
  });

  it("CSV: rascunho e versão, com nome de arquivo seguro, fórmula neutralizada e log", async () => {
    como(auditor);
    expect((await decidir("A.8.25", { aplicavel: false, justificativa: "=HYPERLINK(\"http://x\") sem desenvolvimento" })).status).toBe(200);
    const r = await rotaCsv.GET(requisicao(`/api/normas/${normaId}/soa/csv`), ctx());
    expect(r.headers.get("content-type")).toMatch(/^text\/csv/);
    expect(r.headers.get("content-disposition")).toMatch(/^attachment; filename="SoA-ISO-IEC-27001-2022-teste-[a-z0-9]+-rascunho\.csv"$/);
    const texto = await r.text();
    expect(texto).toContain(`"'=HYPERLINK(""http://x"") sem desenvolvimento"`);
    expect(texto).toContain("Rascunho gerado em");
    const v = await (await rotaCsv.GET(requisicao(`/api/normas/${normaId}/soa/csv?versao=1`), ctx())).text();
    expect(v).toMatch(/Versão 1 aprovada em .* SHA-256: [0-9a-f]{64}/);
    expect((await rotaCsv.GET(requisicao(`/api/normas/${normaId}/soa/csv?versao=1;DROP`), ctx())).status).toBe(404);
    expect(await prisma.logAtividade.count({ where: { acao: "SOA_EXPORTADA", usuarioId: auditor } })).toBe(2);
  });

  it("norma com versão aprovada não se exclui (rota e banco)", async () => {
    como(admin);
    const r = await rotaNorma.DELETE(requisicao(`/api/normas/${normaId}`, undefined, "DELETE"), ctx());
    expect(r.status).toBe(409);
    await expect(prisma.norma.delete({ where: { id: normaId } })).rejects.toThrow();
  });

  it("quem mexe na estrutura (move, edita ou exclui requisito) perde a decisão e não aprova a próxima versão", async () => {
    // Admin monta uma norma rascunho com um requisito decidido por ele e o move para a norma aprovada.
    const sufixo = randomUUID().slice(0, 6);
    const rascunho = await prisma.norma.create({ data: { nome: `Rascunho ${sufixo}`, requisitos: { create: [{ codigo: "A.5.99", descricao: "Requisito plantado" }] } }, include: { requisitos: true } });
    const plantado = rascunho.requisitos[0]!.id;
    como(admin);
    expect((await rotaDecisao.PUT(requisicao(`/api/normas/${rascunho.id}/soa/${plantado}`, { aplicavel: true, justificativa: "Decisão antiga do admin." }, "PUT"), { params: Promise.resolve({ id: rascunho.id, requisitoId: plantado }) })).status).toBe(200);
    expect((await rotaRequisito.PUT(requisicao(`/api/requisitos/${plantado}`, { normaId }, "PUT"), { params: Promise.resolve({ id: plantado }) })).status).toBe(200);
    // A decisão não viaja com o requisito.
    expect(await prisma.aplicabilidadeRequisito.findUnique({ where: { requisitoId: plantado } })).toBeNull();
    // Outro decide; mesmo assim o admin que moveu não aprova.
    como(auditor);
    req["A.5.99"] = plantado;
    expect((await decidir("A.5.99", { aplicavel: true, justificativa: "Revisado pelo auditor." })).status).toBe(200);
    como(admin);
    const r = await aprovar();
    expect(r.status).toBe(403);
    // Editar o texto de um requisito decidido também apaga a decisão.
    expect((await rotaRequisito.PUT(requisicao(`/api/requisitos/${plantado}`, { descricao: "Texto trocado depois da decisão" }, "PUT"), { params: Promise.resolve({ id: plantado }) })).status).toBe(200);
    expect(await prisma.aplicabilidadeRequisito.findUnique({ where: { requisitoId: plantado } })).toBeNull();
    // Excluir também conta no histórico.
    expect((await rotaRequisito.DELETE(requisicao(`/api/requisitos/${plantado}`, undefined, "DELETE"), { params: Promise.resolve({ id: plantado }) })).status).toBe(204);
    const tipos = (await prisma.historicoSoa.findMany({ where: { requisitoId: plantado }, orderBy: { id: "asc" } })).map((h) => `${h.tipo}:${h.normaId === normaId ? "N" : "R"}`);
    expect(tipos).toEqual(["DECISAO:R", "REQUISITO_MOVIDO:R", "REQUISITO_MOVIDO:N", "DECISAO:N", "REQUISITO_ALTERADO:N", "REQUISITO_EXCLUIDO:N"]);
    await prisma.norma.delete({ where: { id: rascunho.id } });
  });

  it("quem decidiu antes de outra pessoa regravar a mesma decisão continua sem aprovar", async () => {
    como(admin2);
    expect((await decidir("A.5.2", { aplicavel: true, justificativa: "Exigido pela política de SI (revisão)." })).status).toBe(200);
    como(auditor);
    expect((await decidir("A.5.2", { aplicavel: true, justificativa: "Exigido pela política de SI (revisão)." })).status).toBe(200);
    como(admin2);
    expect((await aprovar()).status).toBe(403);
    // O admin que moveu o requisito no teste anterior também mexeu: segue barrado.
    como(admin);
    expect((await aprovar()).status).toBe(403);
    // Um admin que não mexeu em nada desde a última versão aprova.
    como((await criarUsuario("ADMIN")).id);
    expect((await aprovar()).status).toBe(201);
  });

  it("histórico só de acréscimo", async () => {
    const h = await prisma.historicoSoa.findFirstOrThrow({ where: { normaId } });
    await expect(prisma.historicoSoa.update({ where: { id: h.id }, data: { usuarioId: null } })).rejects.toThrow();
    await expect(prisma.historicoSoa.delete({ where: { id: h.id } })).rejects.toThrow();
    await expect(prisma.$executeRawUnsafe('TRUNCATE "HistoricoSoa"')).rejects.toThrow();
  });

  it("teste 'não testado' depois de uma reprovação não torna o controle efetivo", async () => {
    const c = await criarControle(365);
    await criarEvidencia(c.id, usuario, "ATIVA");
    await prisma.controleRequisito.create({ data: { controleId: c.id, requisitoId: req["A.8.25"]! } });
    const base = { metodo: "INSPECAO" as const, periodoInicio: new Date(), periodoFim: new Date(), procedimento: "x", conclusao: "y", executadoPorId: auditor };
    await prisma.testeControle.create({ data: { ...base, controleId: c.id, resultado: "FALHOU" } });
    await prisma.testeControle.create({ data: { ...base, controleId: c.id, resultado: "NAO_TESTADO" } });
    como(auditor);
    expect((await decidir("A.8.25", { aplicavel: true, justificativa: "Agora a empresa desenvolve." })).status).toBe(200);
    const item = (await soa()).itens.find((i: { codigo: string }) => i.codigo === "A.8.25");
    expect(item.situacao).toBe("NAO_IMPLEMENTADO");
    expect(item.motivos.join(" ")).toMatch(/reprovado/);
  });
});
