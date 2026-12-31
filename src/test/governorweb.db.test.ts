/**
 * Ponte com o GovernorWeb contra PostgreSQL real, com o GovernorWeb simulado (fetch falso):
 * token cifrado e nunca devolvido, URL só do ambiente, mapeamento métrica → controle, leitura
 * gravada, achado de métrica sem duplicar, indeterminado como desvio, divergência com o último
 * teste, respostas hostis (redirecionamento, tamanho, formato) e permissões.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";

const sessaoAtual: { id?: string } = {};
vi.mock("next-auth/jwt", () => ({
  getToken: async () => (sessaoAtual.id ? { id: sessaoAtual.id, iat: Math.floor(Date.now() / 1000) } : null),
}));

process.env.NEXTAUTH_SECRET ??= "teste-somente-local-nao-usar-em-producao-000";
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 9).toString("base64");
process.env.CRON_SECRET ??= "cron-teste-somente-local-0000000000000000";

const { prisma } = await import("@/lib/prisma");
const { sincronizarGovernorWeb, urlGovernorWeb, conforme, hashDoSnapshot, guardarToken } = await import("@/lib/governorweb");
const rotaIntegracao = await import("@/app/api/admin/governorweb/route");
const rotaMetricas = await import("@/app/api/controles/[id]/metricas/route");
const rotaMetrica = await import("@/app/api/controles/[id]/metricas/[mapId]/route");
const rotaLinha = await import("@/app/api/controles/[id]/linha-do-tempo/route");
const rotaCron = await import("@/app/api/cron/sincronizar-governorweb/route");
const { criarControle, criarUsuario, requisicao } = await import("./apoio-db");

const TOKEN = `gwm_AbCd1234_${"x".repeat(43)}`;
const ORG_GW = randomUUID();
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const ctx2 = (id: string, mapId: string) => ({ params: Promise.resolve({ id, mapId }) });

const catalogo = {
  versaoCatalogo: "gw-metricas-v1",
  metricas: [
    { codigo: "identity.admins_without_mfa", titulo: "Contas privilegiadas ativas sem MFA", descricao: "x", unidade: "contagem", direcao: "menor_melhor", limiarSugerido: { operador: "=", valor: 0 }, referencias: [{ norma: "PCI DSS v4.0.1", item: "8.4.1" }] },
    { codigo: "identity.mfa_coverage", titulo: "Cobertura de MFA", descricao: "x", unidade: "percentual", direcao: "maior_melhor", limiarSugerido: { operador: ">=", valor: 95 }, referencias: [] },
  ],
};

type Valor = { valor: number; indeterminado?: boolean | null; coletadoEm?: string | null; hashErrado?: boolean };
function metricas(valores: Record<string, Valor>, organizacaoId = ORG_GW) {
  return {
    versaoCatalogo: "gw-metricas-v1",
    organizacaoId,
    geradoEm: new Date().toISOString(),
    metricas: Object.entries(valores).map(([codigo, v]) => {
      const m: Record<string, unknown> = { codigo, valor: v.valor, unidade: "contagem", coletadoEm: v.coletadoEm === undefined ? new Date().toISOString() : v.coletadoEm, escopo: { organizacaoId, conectores: ["c1"] }, detalhe: { regra: "X" } };
      if (v.indeterminado !== null) m.indeterminado = v.indeterminado ?? false;
      // Hash calculado como o GovernorWeb calcula (versão do catálogo + métrica sem o hash).
      m.hash = v.hashErrado ? "f".repeat(64) : hashDoSnapshot("gw-metricas-v1", m);
      return m;
    }),
  };
}

/** GovernorWeb falso: confere o token e devolve catálogo e métricas. */
function governorWeb(valores: Record<string, Valor>, chamadas: { url: string; init?: RequestInit }[] = [], organizacaoId = ORG_GW) {
  return vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    chamadas.push({ url: String(url), init });
    if ((init?.headers as Record<string, string>)?.authorization !== `Bearer ${TOKEN}`) return new Response("{}", { status: 401 });
    const corpo = String(url).endsWith("/catalogo") ? catalogo : metricas(valores, organizacaoId);
    return new Response(JSON.stringify(corpo), { status: 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
}

async function como(id: string) {
  sessaoAtual.id = id;
}

let controleId: string;
let admin: string;
let auditor: string;
let usuario: string;

beforeEach(async () => {
  sessaoAtual.id = undefined;
  process.env.GOVERNORWEB_URL = "https://governorweb.exemplo.test";
  if (!controleId) {
    // Banco compartilhado entre execuções: a sincronização percorre todos os mapeamentos.
    await prisma.metricaControle.deleteMany();
    controleId = (await criarControle()).id;
    admin = (await criarUsuario("ADMIN")).id;
    auditor = (await criarUsuario("AUDITOR")).id;
    usuario = (await criarUsuario("USER")).id;
  }
});

afterAll(async () => {
  delete process.env.GOVERNORWEB_URL;
  await prisma.$disconnect();
});

describe("configuração", () => {
  it("URL só HTTPS (HTTP só localhost fora de produção), sem usuário, senha ou parâmetros", () => {
    expect(urlGovernorWeb({ GOVERNORWEB_URL: "https://gw.exemplo.test/" })?.toString()).toBe("https://gw.exemplo.test/");
    expect(urlGovernorWeb({ GOVERNORWEB_URL: "http://localhost:3001", NODE_ENV: "development" })?.host).toBe("localhost:3001");
    for (const ruim of ["http://gw.exemplo.test", "http://localhost:3001|production", "https://u:p@gw.exemplo.test", "https://gw.exemplo.test/?x=1", "ftp://gw.exemplo.test"]) {
      const [url, env] = ruim.split("|");
      expect(() => urlGovernorWeb({ GOVERNORWEB_URL: url, NODE_ENV: env ?? "development" })).toThrow();
    }
    expect(urlGovernorWeb({})).toBeNull();
  });

  it("só ADMIN cadastra o token; fica cifrado e nunca volta para a tela", async () => {
    await como(auditor);
    expect((await rotaIntegracao.PUT(requisicao("/api/admin/governorweb", { token: TOKEN }, "PUT"))).status).toBe(403);
    await como(admin);
    expect((await rotaIntegracao.PUT(requisicao("/api/admin/governorweb", { token: "abc" }, "PUT"))).status).toBe(400);
    expect((await rotaIntegracao.PUT(requisicao("/api/admin/governorweb", { token: TOKEN }, "PUT"))).status).toBe(200);
    const salvo = await prisma.integracaoGovernorWeb.findUniqueOrThrow({ where: { id: "governorweb" } });
    expect(salvo.tokenCifrado).toMatch(/^enc:v1:/);
    expect(salvo.tokenCifrado).not.toContain(TOKEN.slice(13));
    const r = await rotaIntegracao.GET(requisicao("/api/admin/governorweb"));
    const texto = JSON.stringify(await r.json());
    expect(texto).toContain("gwm_AbCd1234");
    expect(texto).not.toContain(TOKEN.slice(13));
    const logs = await prisma.logAtividade.findMany({ where: { acao: "GOVERNORWEB_TOKEN" } });
    expect(JSON.stringify(logs)).not.toContain(TOKEN.slice(13));
  });
});

describe("sincronização", () => {
  it("grava leitura por mapeamento, abre um achado no desvio e não duplica; dentro do limiar não abre", async () => {
    await como(auditor);
    // Sem catálogo sincronizado não dá para mapear.
    expect((await rotaMetricas.POST(requisicao(`/api/controles/${controleId}/metricas`, { codigo: "identity.admins_without_mfa", operador: "IGUAL", limiar: 0 }), ctx(controleId))).status).toBe(400);
    expect((await sincronizarGovernorWeb({ fetchImpl: governorWeb({}) })).status).toBe("ok");
    const criado = await rotaMetricas.POST(requisicao(`/api/controles/${controleId}/metricas`, { codigo: "identity.admins_without_mfa", operador: "IGUAL", limiar: 0, severidadeDesvio: "CRITICA" }), ctx(controleId));
    expect(criado.status).toBe(201);

    const chamadas: { url: string; init?: RequestInit }[] = [];
    const r1 = await sincronizarGovernorWeb({ fetchImpl: governorWeb({ "identity.admins_without_mfa": { valor: 2 } }, chamadas) });
    expect(r1).toMatchObject({ status: "ok", leituras: 1, desvios: 1, achadosAbertos: 1 });
    expect(chamadas.map((c) => c.url)).toEqual(["https://governorweb.exemplo.test/api/v1/metricas/catalogo", "https://governorweb.exemplo.test/api/v1/metricas"]);
    expect(chamadas[0]?.init?.redirect).toBe("error");

    const r2 = await sincronizarGovernorWeb({ fetchImpl: governorWeb({ "identity.admins_without_mfa": { valor: 3 } }) });
    expect(r2).toMatchObject({ leituras: 1, desvios: 1, achadosAbertos: 0 });
    const abertos = await prisma.achado.findMany({ where: { controleId, origem: "METRICA", status: { not: "ENCERRADO" } } });
    expect(abertos).toHaveLength(1);
    expect(abertos[0]).toMatchObject({ severidade: "CRITICA" });
    expect(abertos[0]?.descricao).toMatch(/hash do snapshot [0-9a-f]{64}/);

    const r3 = await sincronizarGovernorWeb({ fetchImpl: governorWeb({ "identity.admins_without_mfa": { valor: 0 } }) });
    expect(r3).toMatchObject({ leituras: 1, desvios: 0 });
    // Fechar o achado continua manual (com conclusão), mesmo com a métrica de volta ao limiar.
    expect(await prisma.achado.count({ where: { controleId, origem: "METRICA", status: { not: "ENCERRADO" } } })).toBe(1);
    const leituras = await prisma.leituraMetrica.findMany({ where: { codigo: "identity.admins_without_mfa" }, orderBy: { lidoEm: "asc" } });
    expect(leituras.map((l) => l.conforme)).toEqual([false, false, true]);
    await expect(prisma.leituraMetrica.update({ where: { id: leituras[0]!.id }, data: { conforme: true } })).rejects.toThrow();
    await expect(prisma.leituraMetrica.delete({ where: { id: leituras[0]!.id } })).rejects.toThrow();
    // O snapshot guardado recalcula o hash guardado.
    const l = leituras[2]!;
    expect(hashDoSnapshot(l.versaoCatalogo, l.snapshot as Record<string, unknown>)).toBe(l.hashSnapshot);
  });

  it("dado velho, sem data, campo indeterminado ausente e métrica que sumiu: desvio, nunca conforme", async () => {
    const velho = new Date(Date.now() - 4 * 86_400_000).toISOString();
    const r = await sincronizarGovernorWeb({ fetchImpl: governorWeb({ "identity.admins_without_mfa": { valor: 0, coletadoEm: velho } }) });
    expect(r.desvios).toBeGreaterThanOrEqual(1);
    expect(await prisma.leituraMetrica.findFirst({ where: { codigo: "identity.admins_without_mfa" }, orderBy: { lidoEm: "desc" } })).toMatchObject({ conforme: false, indeterminado: true });
    // Versão antiga do GovernorWeb, sem o campo: hash confere sobre o JSON como veio, e a métrica conta como indeterminada.
    const antiga = await sincronizarGovernorWeb({ fetchImpl: governorWeb({ "identity.admins_without_mfa": { valor: 0, indeterminado: null } }) });
    expect(antiga.status).toBe("ok");
    expect(await prisma.leituraMetrica.findFirst({ where: { codigo: "identity.admins_without_mfa" }, orderBy: { lidoEm: "desc" } })).toMatchObject({ conforme: false, indeterminado: true });
    const sumiu = await sincronizarGovernorWeb({ fetchImpl: governorWeb({}) });
    expect(sumiu.ausentes).toContain("identity.admins_without_mfa");
  });

  it("hash que não confere com o conteúdo e token de outra organização do GovernorWeb: a sincronização para", async () => {
    const errado = await sincronizarGovernorWeb({ fetchImpl: governorWeb({ "identity.admins_without_mfa": { valor: 0, hashErrado: true } }) });
    expect(errado).toMatchObject({ status: "erro" });
    expect(errado.mensagem).toMatch(/hash/);
    const outra = await sincronizarGovernorWeb({ fetchImpl: governorWeb({ "identity.admins_without_mfa": { valor: 0 } }, [], randomUUID()) });
    expect(outra.mensagem).toMatch(/outra organização/);
    // Cadastrar o token de novo libera a troca.
    await guardarToken(TOKEN);
    expect((await sincronizarGovernorWeb({ fetchImpl: governorWeb({ "identity.admins_without_mfa": { valor: 0 } }, [], randomUUID()) })).status).toBe("ok");
    await guardarToken(TOKEN);
    expect((await sincronizarGovernorWeb({ fetchImpl: governorWeb({ "identity.admins_without_mfa": { valor: 0 } }) })).status).toBe("ok");
  });

  it("indeterminado conta como desvio, mesmo com valor dentro do limiar", async () => {
    await como(admin);
    await rotaMetricas.POST(requisicao(`/api/controles/${controleId}/metricas`, { codigo: "identity.mfa_coverage", operador: "MAIOR_OU_IGUAL", limiar: 95 }), ctx(controleId));
    const r = await sincronizarGovernorWeb({ fetchImpl: governorWeb({ "identity.admins_without_mfa": { valor: 0 }, "identity.mfa_coverage": { valor: 100, indeterminado: true } }) });
    expect(r.desvios).toBe(1);
    const ultima = await prisma.leituraMetrica.findFirst({ where: { codigo: "identity.mfa_coverage" }, orderBy: { lidoEm: "desc" } });
    expect(ultima).toMatchObject({ conforme: false, indeterminado: true });
    const achado = await prisma.achado.findFirst({ where: { controleId, origem: "METRICA", titulo: { startsWith: "Métrica sem dado" } } });
    expect(achado).not.toBeNull();
  });

  it("divergência: último teste PASSOU e métrica fora do limiar aparece no detalhe do controle", async () => {
    const testador = await criarUsuario("AUDITOR");
    await prisma.testeControle.create({
      data: { controleId, resultado: "PASSOU", metodo: "INSPECAO", periodoInicio: new Date(Date.now() - 90 * 86_400_000), periodoFim: new Date(), procedimento: "x", conclusao: "ok", executadoPorId: testador.id },
    });
    await sincronizarGovernorWeb({ fetchImpl: governorWeb({ "identity.admins_without_mfa": { valor: 5 }, "identity.mfa_coverage": { valor: 99 } }) });
    await como(usuario);
    const r = await rotaLinha.GET(requisicao(`/api/controles/${controleId}/linha-do-tempo`), ctx(controleId));
    const json = await r.json();
    expect(json.data.divergencia).toBe(true);
    expect(json.data.indicadores.map((i: { codigo: string }) => i.codigo).sort()).toEqual(["identity.admins_without_mfa", "identity.mfa_coverage"]);
  });

  it("respostas hostis ou erros viram mensagem própria, sem o token nem o corpo da resposta", async () => {
    const casos: [typeof fetch, RegExp][] = [
      [vi.fn(async () => { throw new TypeError("redirect"); }) as unknown as typeof fetch, /redirecionamento/],
      [vi.fn(async () => new Response("{}", { status: 401 })) as unknown as typeof fetch, /recusou o token/],
      [vi.fn(async () => new Response(JSON.stringify({ versaoCatalogo: "x", metricas: [{ codigo: "<script>" }] }))) as unknown as typeof fetch, /formato inesperado/],
      [vi.fn(async () => new Response("x".repeat(1_100_000))) as unknown as typeof fetch, /grande demais/],
      [vi.fn(async () => new Response("não é json")) as unknown as typeof fetch, /não é JSON/],
    ];
    for (const [f, msg] of casos) {
      const r = await sincronizarGovernorWeb({ fetchImpl: f });
      expect(r.status).toBe("erro");
      expect(r.mensagem).toMatch(msg);
      expect(r.mensagem).not.toContain(TOKEN.slice(13));
    }
    const i = await prisma.integracaoGovernorWeb.findUniqueOrThrow({ where: { id: "governorweb" } });
    expect(i.ultimoErro).toMatch(/JSON/);
  });

  it("sem URL no ambiente: não configurado, nenhuma chamada de rede", async () => {
    delete process.env.GOVERNORWEB_URL;
    const f = vi.fn() as unknown as typeof fetch;
    expect((await sincronizarGovernorWeb({ fetchImpl: f })).status).toBe("nao_configurado");
    expect(f).not.toHaveBeenCalled();
  });
});

describe("permissões e validação", () => {
  it("USER não mapeia; métrica fora do catálogo, código inválido e campo extra são recusados; duplicado é 409", async () => {
    await como(usuario);
    expect((await rotaMetricas.POST(requisicao(`/api/controles/${controleId}/metricas`, { codigo: "identity.mfa_coverage", operador: "IGUAL", limiar: 1 }), ctx(controleId))).status).toBe(403);
    await como(admin);
    const corpo = (c: Record<string, unknown>) => rotaMetricas.POST(requisicao(`/api/controles/${controleId}/metricas`, c), ctx(controleId));
    expect((await corpo({ codigo: "identity.nao_existe", operador: "IGUAL", limiar: 0 })).status).toBe(400);
    expect((await corpo({ codigo: "DROP TABLE", operador: "IGUAL", limiar: 0 })).status).toBe(400);
    expect((await corpo({ codigo: "identity.admins_without_mfa", operador: "IGUAL", limiar: 0, controleId: "x" })).status).toBe(400);
    expect((await corpo({ codigo: "identity.admins_without_mfa", operador: "IGUAL", limiar: 0 })).status).toBe(409);
  });

  it("alterar limiar e remover: só AUDITOR/ADMIN, só no controle certo, com registro no log", async () => {
    const m = await prisma.metricaControle.findFirstOrThrow({ where: { controleId, codigo: "identity.mfa_coverage" } });
    const outro = await criarControle();
    await como(admin);
    expect((await rotaMetrica.PATCH(requisicao(`/x`, { operador: "MAIOR_OU_IGUAL", limiar: 90, severidadeDesvio: "MEDIA" }, "PATCH"), ctx2(outro.id, m.id))).status).toBe(404);
    expect((await rotaMetrica.PATCH(requisicao(`/x`, { operador: "MAIOR_OU_IGUAL", limiar: 90, severidadeDesvio: "MEDIA" }, "PATCH"), ctx2(controleId, m.id))).status).toBe(200);
    await como(usuario);
    expect((await rotaMetrica.DELETE(requisicao(`/x`, undefined, "DELETE"), ctx2(controleId, m.id))).status).toBe(403);
    await como(auditor);
    const leiturasAntes = await prisma.leituraMetrica.count({ where: { mapeamentoId: m.id } });
    expect((await rotaMetrica.DELETE(requisicao(`/x`, undefined, "DELETE"), ctx2(controleId, m.id))).status).toBe(200);
    expect(await prisma.logAtividade.count({ where: { acao: "METRICA_REMOVIDA" } })).toBeGreaterThan(0);
    // Remover só desativa: o histórico de leituras (evidência) continua.
    expect(await prisma.metricaControle.findUniqueOrThrow({ where: { id: m.id } })).toMatchObject({ ativo: false });
    expect(await prisma.leituraMetrica.count({ where: { mapeamentoId: m.id } })).toBe(leiturasAntes);
    // Mapear de novo reativa com o novo limiar.
    const r = await rotaMetricas.POST(requisicao(`/api/controles/${controleId}/metricas`, { codigo: "identity.mfa_coverage", operador: "MAIOR_OU_IGUAL", limiar: 98 }), ctx(controleId));
    expect(r.status).toBe(201);
    expect(await prisma.metricaControle.findUniqueOrThrow({ where: { id: m.id } })).toMatchObject({ ativo: true, limiar: 98 });
  });

  it("cron exige o segredo", async () => {
    const r = await rotaCron.GET(requisicao("/api/cron/sincronizar-governorweb"));
    expect(r.status).toBe(401);
  });

  it("comparação do limiar", () => {
    expect(conforme(0, "IGUAL", 0)).toBe(true);
    expect(conforme(95, "MAIOR_OU_IGUAL", 95)).toBe(true);
    expect(conforme(94.99, "MAIOR_OU_IGUAL", 95)).toBe(false);
    expect(conforme(1, "MENOR_OU_IGUAL", 0)).toBe(false);
  });
});
