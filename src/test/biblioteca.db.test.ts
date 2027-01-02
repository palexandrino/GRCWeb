/**
 * Biblioteca de frameworks (v0.16.0), contra PostgreSQL real: nada entra sem o ADMIN adicionar,
 * conflito de nome, texto travado na aplicação (409) e no banco (GR005), atualização com diferença
 * (alterado perde a decisão da SoA, removido fica revogado com o mapeamento, revogado sai da SoA,
 * restauração) e exclusão da norma inteira.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const sessaoAtual: { id?: string; role?: string } = {};
vi.mock("next-auth/jwt", () => ({
  getToken: async () => (sessaoAtual.id ? { id: sessaoAtual.id, iat: Math.floor(Date.now() / 1000), role: sessaoAtual.role, mfa: true } : null),
}));
process.env.NEXTAUTH_SECRET ??= "teste-somente-local-nao-usar-em-producao-000";

const { prisma } = await import("@/lib/prisma");
const { FRAMEWORKS, obterFramework } = await import("@/lib/biblioteca/catalogo");
const { atualizarFramework } = await import("@/lib/biblioteca/aplicar");
const { ehTravaBiblioteca } = await import("@/lib/biblioteca/guarda");
const { carregarSoa } = await import("@/lib/soa-consulta");
const rotaLista = await import("@/app/api/biblioteca/route");
const rotaItem = await import("@/app/api/biblioteca/[id]/route");
const rotaRequisitos = await import("@/app/api/requisitos/route");
const rotaRequisito = await import("@/app/api/requisitos/[id]/route");
const rotaNorma = await import("@/app/api/normas/[id]/route");
const rotaImportar = await import("@/app/api/importar/route");
const rotaDecisao = await import("@/app/api/normas/[id]/soa/[requisitoId]/route");
const { criarControle, criarUsuario, requisicao } = await import("./apoio-db");

type Resposta = { success: boolean; message?: string; data?: unknown };
const json = async (r: Response) => (await r.json()) as Resposta;
const como = (id: string | undefined, role?: string) => {
  sessaoAtual.id = id;
  sessaoAtual.role = role;
};
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const listar = async () => (await json(await rotaLista.GET(requisicao("/api/biblioteca")))).data as { id: string; situacao: string; norma: { id: string; vigentes: number; revogados: number } | null; diferenca: Record<string, string[]> | null }[];
const aplicar = (id: string, acao: string) => rotaItem.POST(requisicao(`/api/biblioteca/${id}`, { acao }), ctx(id));

async function recusaDoBanco(p: Promise<unknown>) {
  let erro: unknown = null;
  try {
    await p;
  } catch (e) {
    erro = e;
  }
  expect(erro, "o banco deveria recusar").not.toBeNull();
  expect(ehTravaBiblioteca(erro), String((erro as Error)?.message)).toBe(true);
}

const CMN = obterFramework("cmn-4893")!;
const BCB = obterFramework("bcb-85")!;
let admin = "";
let auditor = "";
let usuario = "";
let normaCmn = "";
let normaManual = "";
let reqManual = "";

beforeAll(async () => {
  admin = (await criarUsuario("ADMIN")).id;
  auditor = (await criarUsuario("AUDITOR")).id;
  usuario = (await criarUsuario("USER")).id;
  const manual = await prisma.norma.create({ data: { nome: "Norma interna de teste", requisitos: { create: [{ codigo: "N.1", descricao: "Requisito interno" }] } }, include: { requisitos: true } });
  normaManual = manual.id;
  reqManual = manual.requisitos[0]!.id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("catálogo e permissões", () => {
  it("lista para ADMIN e AUDITOR, nada adicionado por padrão; USER não vê", async () => {
    como(usuario, "USER");
    expect((await rotaLista.GET(requisicao("/api/biblioteca"))).status).toBe(403);
    como(auditor, "AUDITOR");
    const itens = await listar();
    expect(itens.map((i) => i.id)).toEqual(FRAMEWORKS.map((f) => f.id));
    expect(itens.every((i) => i.situacao === "DISPONIVEL" && i.norma === null)).toBe(true);
    expect(await prisma.norma.count({ where: { origemBiblioteca: { not: null } } })).toBe(0);
    const det = await json(await rotaItem.GET(requisicao("/api/biblioteca/cmn-4893"), ctx("cmn-4893")));
    expect((det.data as { requisitos: unknown[] }).requisitos).toHaveLength(CMN.requisitos.length);
    expect((await rotaItem.GET(requisicao("/api/biblioteca/nao-existe"), ctx("nao-existe"))).status).toBe(404);
    expect((await rotaItem.GET(requisicao("/api/biblioteca/..%2F"), ctx("../x"))).status).toBe(404);
  });

  it("só o ADMIN adiciona", async () => {
    como(auditor, "AUDITOR");
    expect((await aplicar("cmn-4893", "adicionar")).status).toBe(403);
    como(admin, "ADMIN");
    expect((await aplicar("cmn-4893", "apagar")).status).toBe(400);
    expect((await aplicar("nao-existe", "adicionar")).status).toBe(404);
    expect(await prisma.norma.count({ where: { origemBiblioteca: { not: null } } })).toBe(0);
  });
});

describe("adicionar", () => {
  it("cria a norma com origem, versão, hash e todos os requisitos, com histórico e log", async () => {
    como(admin, "ADMIN");
    const r = await aplicar("cmn-4893", "adicionar");
    expect(r.status, JSON.stringify(await r.clone().json())).toBe(201);
    const norma = await prisma.norma.findUniqueOrThrow({ where: { origemBiblioteca: "cmn-4893" }, include: { requisitos: true } });
    normaCmn = norma.id;
    expect(norma.nome).toBe(CMN.nome);
    expect(norma.versaoBiblioteca).toBe(CMN.versao);
    expect(norma.hashBiblioteca).toMatch(/^[0-9a-f]{64}$/);
    expect(norma.requisitos).toHaveLength(CMN.requisitos.length);
    expect(norma.requisitos.every((q) => q.chaveBiblioteca && q.temaBiblioteca && !q.revogadoEm)).toBe(true);
    expect(await prisma.historicoSoa.count({ where: { normaId: norma.id, tipo: "REQUISITO_BIBLIOTECA", usuarioId: admin } })).toBe(CMN.requisitos.length);
    expect(await prisma.logAtividade.count({ where: { acao: "BIBLIOTECA_ADICIONAR", usuarioId: admin } })).toBe(1);
    const item = (await listar()).find((i) => i.id === "cmn-4893")!;
    expect(item.situacao).toBe("ADICIONADA");
    expect(item.norma?.vigentes).toBe(CMN.requisitos.length);
  });

  it("não adiciona duas vezes nem por cima de norma manual com o mesmo nome", async () => {
    como(admin, "ADMIN");
    expect((await aplicar("cmn-4893", "adicionar")).status).toBe(409);
    const manual = await prisma.norma.create({ data: { nome: BCB.nome } });
    expect((await listar()).find((i) => i.id === "bcb-85")!.situacao).toBe("CONFLITO_NOME");
    const r = await aplicar("bcb-85", "adicionar");
    expect(r.status).toBe(409);
    expect((await json(r)).message).toMatch(/cadastrada à mão/);
    await prisma.norma.delete({ where: { id: manual.id } });
    expect((await aplicar("bcb-85", "adicionar")).status).toBe(201);
    expect(await prisma.norma.count({ where: { origemBiblioteca: { not: null } } })).toBe(2);
  });
});

describe("texto travado", () => {
  it("na aplicação: criar, editar, mover para e excluir requisito de norma da biblioteca dá 409", async () => {
    como(admin, "ADMIN");
    const alvo = await prisma.requisito.findFirstOrThrow({ where: { normaId: normaCmn, chaveBiblioteca: "art2" } });
    expect((await rotaRequisitos.POST(requisicao("/api/requisitos", { normaId: normaCmn, codigo: "Art. 99", descricao: "Inventado" }))).status).toBe(409);
    expect((await rotaRequisito.PUT(requisicao("/x", { descricao: "Texto trocado" }, "PUT"), ctx(alvo.id))).status).toBe(409);
    expect((await rotaRequisito.PUT(requisicao("/x", { normaId: normaManual }, "PUT"), ctx(alvo.id))).status).toBe(409);
    expect((await rotaRequisito.PUT(requisicao("/x", { normaId: normaCmn }, "PUT"), ctx(reqManual))).status).toBe(409);
    expect((await rotaRequisito.DELETE(requisicao("/x", undefined, "DELETE"), ctx(alvo.id))).status).toBe(409);
    expect((await prisma.requisito.findUniqueOrThrow({ where: { id: alvo.id } })).descricao).toBe(alvo.descricao);
    expect((await prisma.requisito.findUniqueOrThrow({ where: { id: reqManual } })).normaId).toBe(normaManual);
  });

  it("na aplicação: nome da norma não muda (descrição pode), e planilha não carrega na norma", async () => {
    como(admin, "ADMIN");
    expect((await rotaNorma.PUT(requisicao("/x", { nome: "Outro nome" }, "PUT"), ctx(normaCmn))).status).toBe(409);
    expect((await rotaNorma.PUT(requisicao("/x", { descricao: "Anotação interna" }, "PUT"), ctx(normaCmn))).status).toBe(200);
    const imp = await rotaImportar.POST(requisicao("/api/importar", { linhas: [{ codigoNorma: CMN.nome, codigoRequisito: "Art. 2º", descricao: "Texto trocado" }] }));
    expect(imp.status).toBe(409);
    expect(await prisma.requisito.count({ where: { normaId: normaCmn } })).toBe(CMN.requisitos.length);
  });

  it("norma e requisitos manuais continuam editáveis", async () => {
    como(admin, "ADMIN");
    expect((await rotaRequisito.PUT(requisicao("/x", { descricao: "Requisito interno revisto" }, "PUT"), ctx(reqManual))).status).toBe(200);
    expect((await rotaNorma.PUT(requisicao("/x", { nome: "Norma interna de teste (rev.)" }, "PUT"), ctx(normaManual))).status).toBe(200);
  });

  it("no banco (GR005): nada muda por fora da rotina da biblioteca", async () => {
    const alvo = await prisma.requisito.findFirstOrThrow({ where: { normaId: normaCmn, chaveBiblioteca: "art4" } });
    await recusaDoBanco(prisma.requisito.update({ where: { id: alvo.id }, data: { descricao: "Texto trocado direto" } }));
    await recusaDoBanco(prisma.requisito.update({ where: { id: alvo.id }, data: { revogadoEm: new Date() } }));
    await recusaDoBanco(prisma.requisito.delete({ where: { id: alvo.id } }));
    await recusaDoBanco(prisma.requisito.create({ data: { normaId: normaCmn, codigo: "Art. 98", descricao: "Inventado" } }));
    await recusaDoBanco(prisma.requisito.update({ where: { id: reqManual }, data: { normaId: normaCmn } }));
    await recusaDoBanco(prisma.requisito.create({ data: { normaId: normaManual, codigo: "N.2", descricao: "Falsa", chaveBiblioteca: "falsa" } }));
    await recusaDoBanco(prisma.norma.update({ where: { id: normaCmn }, data: { hashBiblioteca: "0".repeat(64) } }));
    await recusaDoBanco(prisma.norma.update({ where: { id: normaCmn }, data: { nome: "Renomeada" } }));
    await recusaDoBanco(prisma.norma.update({ where: { id: normaManual }, data: { origemBiblioteca: "falsa", versaoBiblioteca: "2026-01-01", hashBiblioteca: "0".repeat(64) } }));
    await recusaDoBanco(prisma.norma.create({ data: { nome: "Falsa", origemBiblioteca: "falsa", versaoBiblioteca: "2026-01-01", hashBiblioteca: "0".repeat(64) } }));
    // A liberação vale só dentro da transação que a liga.
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT set_config('grcweb.biblioteca', 'aplicar', true)`;
    });
    await recusaDoBanco(prisma.requisito.update({ where: { id: alvo.id }, data: { descricao: "Depois da transação" } }));
  });
});

describe("atualizar", () => {
  let controleId = "";

  it("aplica a redação nova: alterado perde a decisão, removido fica revogado com o mapeamento, código reaproveitado não colide", async () => {
    const reqs = await prisma.requisito.findMany({ where: { normaId: normaCmn } });
    const por = (chave: string) => reqs.find((r) => r.chaveBiblioteca === chave)!;
    controleId = (await criarControle(365)).id;
    await prisma.controleRequisito.create({ data: { controleId, requisitoId: por("art4").id } });
    await prisma.aplicabilidadeRequisito.createMany({
      data: ["art2", "art4", "art5"].map((c) => ({ requisitoId: por(c).id, aplicavel: true, justificativa: "Aplicável à instituição", atualizadoPorId: auditor })),
    });

    // Redação fictícia: muda o art. 2º, tira o 4º e o 5º e cria um requisito novo que usa o código do 5º.
    const requisitos = CMN.requisitos
      .filter((r) => r.chave !== "art4" && r.chave !== "art5")
      .map((r) => (r.chave === "art2" ? { ...r, descricao: `${r.descricao} (redação fictícia de teste)` } : r))
      .concat([{ chave: "art5-novo", codigo: "Art. 5º", descricao: "Requisito fictício que ocupa o código do art. 5º.", tema: "Política e governança" }]);
    const r = await atualizarFramework({ ...CMN, versao: "2030-01-01", requisitos }, admin);
    expect(r.novos).toEqual(["Art. 5º"]);
    expect(r.alterados).toEqual(["Art. 2º"]);
    expect(r.revogados.sort()).toEqual(["Art. 4º", "Art. 5º"]);

    const depois = await prisma.requisito.findMany({ where: { normaId: normaCmn }, include: { aplicabilidade: true, controles: true } });
    const d = (chave: string) => depois.find((x) => x.chaveBiblioteca === chave)!;
    expect(d("art2").aplicabilidade).toBeNull(); // texto mudou: decisão apagada pelo trigger da SoA
    expect(d("art4").revogadoEm).not.toBeNull();
    expect(d("art4").controles).toHaveLength(1); // mapeamento preservado
    expect(d("art5").codigo).toBe("Art. 5º (revogado)");
    expect(d("art5-novo").codigo).toBe("Art. 5º");
    const norma = await prisma.norma.findUniqueOrThrow({ where: { id: normaCmn } });
    expect(norma.versaoBiblioteca).toBe("2030-01-01");
    const tipos = await prisma.historicoSoa.groupBy({ by: ["tipo"], where: { normaId: normaCmn, tipo: { not: "REQUISITO_BIBLIOTECA" } }, _count: true });
    expect(Object.fromEntries(tipos.map((t) => [t.tipo, t._count]))).toEqual({ REQUISITO_ALTERADO: 1, REQUISITO_REVOGADO: 2 });
    expect(await prisma.historicoSoa.count({ where: { normaId: normaCmn, tipo: "REQUISITO_BIBLIOTECA" } })).toBe(CMN.requisitos.length + 1);
  });

  it("revogado sai da SoA e não recebe decisão", async () => {
    const soa = await carregarSoa(normaCmn);
    const codigos = soa!.itens.map((i) => i.codigo);
    expect(codigos).not.toContain("Art. 4º");
    expect(codigos).not.toContain("Art. 5º (revogado)");
    expect(codigos).toContain("Art. 5º");
    const revogado = await prisma.requisito.findFirstOrThrow({ where: { normaId: normaCmn, chaveBiblioteca: "art4" } });
    como(auditor, "AUDITOR");
    const r = await rotaDecisao.PUT(requisicao("/x", { aplicavel: true, justificativa: "Tentativa em revogado" }, "PUT"), { params: Promise.resolve({ id: normaCmn, requisitoId: revogado.id }) });
    expect(r.status).toBe(404);
  });

  it("a tela mostra a diferença para a redação do catálogo, e a atualização pela rota restaura tudo", async () => {
    como(auditor, "AUDITOR");
    const item = (await listar()).find((i) => i.id === "cmn-4893")!;
    expect(item.situacao).toBe("ATUALIZACAO");
    expect(item.diferenca).toEqual({ novos: [], alterados: ["Art. 2º"], revogados: ["Art. 5º"], restaurados: ["Art. 4º", "Art. 5º"] });
    expect(item.norma?.revogados).toBe(2);

    expect((await aplicar("cmn-4893", "atualizar")).status).toBe(403);
    como(admin, "ADMIN");
    const r = await aplicar("cmn-4893", "atualizar");
    expect(r.status, JSON.stringify(await r.clone().json())).toBe(200);
    const reqs = await prisma.requisito.findMany({ where: { normaId: normaCmn } });
    const por = (c: string) => reqs.find((x) => x.chaveBiblioteca === c)!;
    expect(por("art4").revogadoEm).toBeNull();
    expect(por("art5").codigo).toBe("Art. 5º");
    expect(por("art5").revogadoEm).toBeNull();
    expect(por("art5-novo").revogadoEm).not.toBeNull();
    expect(por("art5-novo").codigo).toBe("Art. 5º (revogado)");
    expect(por("art2").descricao).toBe(CMN.requisitos.find((x) => x.chave === "art2")!.descricao);
    expect((await listar()).find((i) => i.id === "cmn-4893")!.situacao).toBe("ADICIONADA");
    expect((await aplicar("cmn-4893", "atualizar")).status).toBe(409);
    expect(await prisma.logAtividade.count({ where: { acao: "BIBLIOTECA_ATUALIZAR" } })).toBe(1);
  });

  it("atualizar o que não foi adicionado dá 404", async () => {
    await prisma.norma.delete({ where: { origemBiblioteca: "bcb-85" } }); // a exclusão da norma inteira continua possível
    como(admin, "ADMIN");
    expect((await aplicar("bcb-85", "atualizar")).status).toBe(404);
    expect((await listar()).find((i) => i.id === "bcb-85")!.situacao).toBe("DISPONIVEL");
  });
});
