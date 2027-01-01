/**
 * Revisões de acesso do GovernorWeb como evidência (v0.10.0), contra PostgreSQL real e com o
 * GovernorWeb simulado: só nos controles que medem a revisão de acesso, uma vez por revisão e
 * controle, como evidência EM_ANALISE com resumo e hash, hash adulterado recusado, GovernorWeb antigo
 * (sem a rota) sem derrubar as métricas, registro imutável e aprovação pelo fluxo de sempre.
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
const { sincronizarGovernorWeb, hashDoSnapshot, hashDaRevisao, guardarToken } = await import("@/lib/governorweb");
const { lerArquivo } = await import("@/lib/storage");
const rotaRevisao = await import("@/app/api/evidencias/[id]/revisao/route");
const { criarControle, criarUsuario, requisicao } = await import("./apoio-db");

const TOKEN = `gwm_RevAc123_${"r".repeat(43)}`;
const ORG_GW = randomUUID();
const CODIGOS = ["access.days_since_last_review", "access.revocations_not_applied"];

const catalogo = {
  versaoCatalogo: "gw-metricas-v1",
  metricas: CODIGOS.map((codigo) => ({ codigo, titulo: codigo, descricao: "x", unidade: "contagem", direcao: "menor_melhor", limiarSugerido: { operador: "<=", valor: 180 }, referencias: [{ norma: "ISO/IEC 27001:2022", item: "A.5.18" }] })),
};

function respostaMetricas() {
  return {
    versaoCatalogo: "gw-metricas-v1",
    organizacaoId: ORG_GW,
    geradoEm: new Date().toISOString(),
    metricas: CODIGOS.map((codigo) => {
      const m: Record<string, unknown> = { codigo, valor: codigo.endsWith("review") ? 20 : 0, unidade: "contagem", coletadoEm: new Date().toISOString(), indeterminado: false, escopo: { organizacaoId: ORG_GW }, detalhe: {} };
      m.hash = hashDoSnapshot("gw-metricas-v1", m);
      return m;
    }),
  };
}

function revisao(id: string, encerradaEm: string, extra: Record<string, unknown> = {}) {
  const r: Record<string, unknown> = {
    id,
    nome: "Revisão semestral de contas privilegiadas",
    escopo: "PRIVILEGIADAS",
    conector: null,
    abertaEm: "2026-12-01T12:00:00.000Z",
    prazoEm: "2026-12-15T12:00:00.000Z",
    encerradaEm,
    itens: 9,
    manter: 5,
    revogar: 3,
    semDecisao: 1,
    revogacoes: { aplicadas: 2, pendentes: 1, indeterminadas: 0 },
    ...extra,
  };
  r.hash = hashDaRevisao("1", r);
  return r;
}

const REV_A = randomUUID();
const REV_B = randomUUID();
let revisoes: Record<string, unknown>[] = [revisao(REV_A, "2026-12-14T12:00:00.000Z"), revisao(REV_B, "2026-06-20T12:00:00.000Z", { escopo: "CONECTOR", conector: "Tenant Demo", abertaEm: "2026-06-01T12:00:00.000Z", prazoEm: "2026-06-15T12:00:00.000Z" })];
let rotaRevisoesStatus = 200;

const chamadas: string[] = [];
const governorWeb = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
  chamadas.push(String(url));
  if ((init?.headers as Record<string, string>)?.authorization !== `Bearer ${TOKEN}`) return new Response("{}", { status: 401 });
  const u = String(url);
  if (u.endsWith("/api/v1/revisoes")) {
    if (rotaRevisoesStatus !== 200) return new Response("{}", { status: rotaRevisoesStatus });
    return new Response(JSON.stringify({ versao: "1", geradoEm: new Date().toISOString(), revisoes }), { status: 200 });
  }
  return new Response(JSON.stringify(u.endsWith("/catalogo") ? catalogo : respostaMetricas()), { status: 200 });
}) as unknown as typeof fetch;

let controleRevisao: string;
let controleOutro: string;
let auditor: string;
let admin: string;

beforeAll(async () => {
  process.env.GOVERNORWEB_URL = "https://governorweb.exemplo.test";
  // Banco compartilhado com outros testes: mapeamentos deles ficam inativos durante este arquivo.
  await prisma.metricaControle.updateMany({ where: { ativo: true }, data: { ativo: false, desativadoEm: new Date() } });
  await prisma.integracaoGovernorWeb.deleteMany();
  admin = (await criarUsuario("ADMIN")).id;
  auditor = (await criarUsuario("AUDITOR")).id;
  await guardarToken(TOKEN, admin);
  controleRevisao = (await criarControle(180)).id;
  controleOutro = (await criarControle(180)).id;
  await prisma.metricaControle.create({ data: { controleId: controleRevisao, codigo: "access.days_since_last_review", operador: "MENOR_OU_IGUAL", limiar: 180 } });
  await prisma.metricaControle.create({ data: { controleId: controleRevisao, codigo: "access.revocations_not_applied", operador: "IGUAL", limiar: 0 } });
});

beforeEach(() => {
  chamadas.length = 0;
  sessaoAtual.id = undefined;
  rotaRevisoesStatus = 200;
});

afterAll(async () => {
  // Remove o que este arquivo criou (os controles levam mapeamentos, leituras, evidências e importações).
  await prisma.controle.deleteMany({ where: { id: { in: [controleRevisao, controleOutro] } } });
  await prisma.integracaoGovernorWeb.deleteMany();
  await prisma.$disconnect();
});

const ultimoErro = async () => (await prisma.integracaoGovernorWeb.findUnique({ where: { id: "governorweb" } }))?.ultimoErro ?? "";
const aprovar = (usuario: string, evidenciaId: string) => {
  sessaoAtual.id = usuario;
  return rotaRevisao.POST(requisicao(`/api/evidencias/${evidenciaId}/revisao`, { decisao: "APROVAR", parecer: "Conferido com a exportação do GovernorWeb." }), { params: Promise.resolve({ id: evidenciaId }) });
};
const evidenciaDa = async (revisaoId: string) => (await prisma.revisaoAcessoImportada.findFirstOrThrow({ where: { controleId: controleRevisao, revisaoGovernorWebId: revisaoId } })).evidenciaId!;

describe("revisões de acesso do GovernorWeb como evidência", () => {
  it("sem controle que meça a revisão de acesso, nem consulta a rota", async () => {
    await prisma.metricaControle.updateMany({ where: { controleId: controleRevisao }, data: { ativo: false } });
    try {
      const r = await sincronizarGovernorWeb({ fetchImpl: governorWeb });
      expect(r.status).toBe("ok");
      expect(chamadas.some((c) => c.endsWith("/api/v1/revisoes"))).toBe(false);
    } finally {
      await prisma.metricaControle.updateMany({ where: { controleId: controleRevisao }, data: { ativo: true, desativadoEm: null } });
    }
  });

  it("token sem responsável conhecido (cadastro antigo): não importa, avisa", async () => {
    await prisma.integracaoGovernorWeb.update({ where: { id: "governorweb" }, data: { tokenCadastradoPorId: null } });
    try {
      const r = await sincronizarGovernorWeb({ fetchImpl: governorWeb });
      expect(r).toMatchObject({ status: "ok", evidenciasRevisao: 0 });
      expect(await ultimoErro()).toMatch(/cadastre o token de novo/);
    } finally {
      await prisma.integracaoGovernorWeb.update({ where: { id: "governorweb" }, data: { tokenCadastradoPorId: admin } });
    }
  });

  it("na primeira vez entra só a revisão mais recente, em nome de quem cadastrou o token, com resumo e hash", async () => {
    const r = await sincronizarGovernorWeb({ fetchImpl: governorWeb });
    expect(r).toMatchObject({ status: "ok", evidenciasRevisao: 1 });
    expect(r.mensagem).toMatch(/1 evidência\(s\) de revisão de acesso/);
    const evidencias = await prisma.evidencia.findMany({ where: { controleId: controleRevisao }, include: { revisaoImportada: true } });
    expect(evidencias).toHaveLength(1);
    const a = evidencias[0]!;
    expect(a).toMatchObject({ status: "EM_ANALISE", enviadoPorId: admin });
    expect(a.revisaoImportada?.revisaoGovernorWebId).toBe(REV_A);
    expect(await prisma.evidencia.count({ where: { controleId: controleOutro } })).toBe(0);
    expect(a.descricao).toMatch(/9 conta\(s\): 5 manter, 3 revogar; atenção: 1 sem decisão, 1 revogação/);
    expect(a.revisaoImportada?.hash).toBe((revisoes[0] as { hash: string }).hash);
    const arquivo = await lerArquivo(a.urlArquivo);
    expect(arquivo?.tipo).toMatch(/^text\/plain/);
    const texto = arquivo!.dados.toString("utf8");
    expect(texto).toContain(`Hash SHA-256 do resumo (API de revisões, versão 1): ${a.revisaoImportada?.hash}`);
    // O JSON do arquivo (só ASCII) recalcula o hash.
    const linhaJson = texto.split("\n").find((l) => l.startsWith("{")) as string;
    expect(linhaJson).toMatch(/^[\x20-\x7e]+$/);
    expect(hashDaRevisao("1", JSON.parse(linhaJson) as Record<string, unknown>)).toBe(a.revisaoImportada?.hash);
    const log = await prisma.logAtividade.findFirst({ where: { acao: "EVIDENCIA_GOVERNORWEB" }, orderBy: { id: "desc" } });
    expect(log).toMatchObject({ usuarioId: admin });
  });

  it("a mesma revisão não entra duas vezes, nem com sincronizações ao mesmo tempo, e a mais velha não volta", async () => {
    const [r1, r2] = await Promise.all([sincronizarGovernorWeb({ fetchImpl: governorWeb }), sincronizarGovernorWeb({ fetchImpl: governorWeb })]);
    expect(r1.evidenciasRevisao + r2.evidenciasRevisao).toBe(0);
    expect(await prisma.revisaoAcessoImportada.count({ where: { controleId: controleRevisao } })).toBe(1);
  });

  it("quem cadastrou o token não aprova; o auditor aprova e o prazo conta do encerramento da revisão", async () => {
    const ev = await evidenciaDa(REV_A);
    expect((await aprovar(admin, ev)).status).toBe(403);
    expect((await aprovar(auditor, ev)).status).toBe(200);
    const controle = await prisma.controle.findUniqueOrThrow({ where: { id: controleRevisao } });
    expect(controle.proximaRevisao.toISOString().slice(0, 10)).toBe(new Date(Date.parse("2026-12-14T12:00:00.000Z") + 180 * 86_400_000).toISOString().slice(0, 10));
  });

  it("revisão nova entra; a mais antiga não substitui a mais nova já aprovada", async () => {
    const nova = randomUUID();
    const maisNova = randomUUID();
    revisoes = [revisao(maisNova, "2026-12-31T12:00:00.000Z"), revisao(nova, "2026-12-30T12:00:00.000Z"), ...revisoes];
    expect((await sincronizarGovernorWeb({ fetchImpl: governorWeb })).evidenciasRevisao).toBe(2);
    expect((await aprovar(auditor, await evidenciaDa(maisNova))).status).toBe(200);
    expect((await aprovar(auditor, await evidenciaDa(nova))).status).toBe(409);
  });

  it("hash adulterado, campo a mais, números incoerentes ou GovernorWeb sem a rota viram aviso sem desfazer as métricas", async () => {
    const base = [...revisoes];
    const casos: [Record<string, unknown>, RegExp][] = [
      [{ ...revisao(randomUUID(), "2027-01-01T00:00:00.000Z"), revogar: 0 }, /formato inesperado|hash da revisão/],
      [revisao(randomUUID(), "2027-01-01T00:00:00.000Z", { itensDetalhe: [{ login: "ana@empresa.test", justificativa: "x" }] }), /formato inesperado/],
      [revisao(randomUUID(), "2027-01-01T00:00:00.000Z", { manter: 1_000_000 }), /formato inesperado/],
      [revisao(randomUUID(), "2027-01-01T00:00:00.000Z", { abertaEm: "2098-01-01T00:00:00.000Z" }), /formato inesperado/],
    ];
    for (const [hostil, esperado] of casos) {
      revisoes = [hostil, ...base];
      const leiturasAntes = await prisma.leituraMetrica.count();
      const r = await sincronizarGovernorWeb({ fetchImpl: governorWeb });
      expect(r).toMatchObject({ status: "ok", evidenciasRevisao: 0 });
      expect(await prisma.leituraMetrica.count()).toBe(leiturasAntes + 2);
      expect(await ultimoErro()).toMatch(esperado);
    }
    revisoes = [base[0]!, base[0]!, ...base.slice(1)];
    await sincronizarGovernorWeb({ fetchImpl: governorWeb });
    expect(await ultimoErro()).toMatch(/revisões repetidas/);
    revisoes = base;

    rotaRevisoesStatus = 404;
    expect((await sincronizarGovernorWeb({ fetchImpl: governorWeb })).status).toBe("ok");
    expect(await ultimoErro()).toMatch(/HTTP 404/);
  });

  it("o registro da importação não muda nem some; evidência excluída não volta sozinha", async () => {
    const imp = await prisma.revisaoAcessoImportada.findFirstOrThrow({ where: { controleId: controleRevisao, revisaoGovernorWebId: REV_A } });
    await expect(prisma.revisaoAcessoImportada.update({ where: { id: imp.id }, data: { hash: "0".repeat(64) } })).rejects.toThrow();
    await expect(prisma.revisaoAcessoImportada.update({ where: { id: imp.id }, data: { evidenciaId: null } })).rejects.toThrow();
    await expect(prisma.revisaoAcessoImportada.delete({ where: { id: imp.id } })).rejects.toThrow();
    await expect(prisma.$executeRawUnsafe('TRUNCATE "RevisaoAcessoImportada"')).rejects.toThrow();
    await prisma.evidencia.delete({ where: { id: imp.evidenciaId! } });
    expect((await prisma.revisaoAcessoImportada.findUniqueOrThrow({ where: { id: imp.id } })).evidenciaId).toBeNull();
    expect((await sincronizarGovernorWeb({ fetchImpl: governorWeb })).evidenciasRevisao).toBe(0);
  });

  it("organização do GovernorWeb que não é UUID é recusada (o id vai para o resumo)", async () => {
    const hostil = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      const u = String(url);
      if (u.endsWith("/api/v1/metricas")) {
        const m = respostaMetricas();
        return new Response(JSON.stringify({ ...m, organizacaoId: "org\nRevogar: 0" }), { status: 200 });
      }
      return (governorWeb as unknown as (u: string | URL | Request, i?: RequestInit) => Promise<Response>)(url, init);
    }) as unknown as typeof fetch;
    expect((await sincronizarGovernorWeb({ fetchImpl: hostil })).status).toBe("erro");
  });
});
