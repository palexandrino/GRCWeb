/**
 * Testes de controle, achados e planos de ação contra PostgreSQL real: independência do testador,
 * achado automático no teste reprovado, imutabilidade do teste, permissões no plano de ação,
 * segregação no encerramento, rotina de vencimento idempotente e linha do tempo.
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const sessaoAtual: { id?: string } = {};
vi.mock("next-auth/jwt", () => ({
  getToken: async () => (sessaoAtual.id ? { id: sessaoAtual.id, iat: Math.floor(Date.now() / 1000) } : null),
}));

process.env.NEXTAUTH_SECRET ??= "teste-somente-local-nao-usar-em-producao-000";

const { prisma } = await import("@/lib/prisma");
const testes = await import("@/app/api/controles/[id]/testes/route");
const linha = await import("@/app/api/controles/[id]/linha-do-tempo/route");
const achados = await import("@/app/api/achados/route");
const achado = await import("@/app/api/achados/[id]/route");
const acoes = await import("@/app/api/achados/[id]/acoes/route");
const acao = await import("@/app/api/achados/[id]/acoes/[acaoId]/route");
const encerrar = await import("@/app/api/achados/[id]/encerrar/route");
const { abrirAchadosDeVencidos } = await import("@/lib/achados-rotina");
const { criarControle, criarEvidencia, criarUsuario, requisicao } = await import("./apoio-db");

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const emDias = (d: number) => new Date(Date.now() + d * 86_400_000).toISOString();

const dadosTeste = (extra: Record<string, unknown> = {}) => ({
  resultado: "PASSOU",
  metodo: "INSPECAO",
  periodoInicio: emDias(-90),
  periodoFim: emDias(-1),
  procedimento: "Inspeção de amostra de 25 contas privilegiadas",
  conclusao: "Todas as contas da amostra com MFA ativo",
  ...extra,
});

async function como(usuarioId: string) {
  sessaoAtual.id = usuarioId;
}

async function registrarTeste(controleId: string, extra: Record<string, unknown> = {}) {
  const r = await testes.POST(requisicao(`/api/controles/${controleId}/testes`, dadosTeste(extra)), ctx(controleId));
  return { status: r.status, json: await r.json() };
}

beforeEach(() => {
  sessaoAtual.id = undefined;
  delete process.env.EVIDENCIA_AUTOAPROVACAO;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("testes de controle", () => {
  it("USER não testa; o responsável pelo controle também não (independência)", async () => {
    const controle = await criarControle();
    await como((await criarUsuario("USER")).id);
    expect((await registrarTeste(controle.id)).status).toBe(403);

    const responsavel = await criarUsuario("AUDITOR");
    await prisma.controle.update({ where: { id: controle.id }, data: { responsavelEmail: responsavel.email.toUpperCase() } });
    await como(responsavel.id);
    const r = await registrarTeste(controle.id);
    expect(r.status).toBe(403);
    expect(r.json.message).toMatch(/Independência/);
  });

  it("teste reprovado abre achado com o responsável do controle e prazo pela severidade", async () => {
    const controle = await criarControle();
    await como((await criarUsuario("AUDITOR")).id);
    const r = await registrarTeste(controle.id, { resultado: "FALHOU", severidadeAchado: "CRITICA", conclusao: "Duas contas sem MFA na amostra" });
    expect(r.status).toBe(201);
    expect(r.json.data.achado).toBeTruthy();

    const a = await prisma.achado.findUnique({ where: { testeId: r.json.data.id } });
    expect(a?.origem).toBe("TESTE");
    expect(a?.severidade).toBe("CRITICA");
    expect(a?.responsavelEmail).toBe(controle.responsavelEmail);
    const dias = (a!.prazo.getTime() - Date.now()) / 86_400_000;
    expect(dias).toBeGreaterThan(6.9);
    expect(dias).toBeLessThan(7.1);

    const passou = await registrarTeste(controle.id);
    expect(passou.json.data.achado).toBeNull();
  });

  it("evidência do teste precisa ser deste controle e aprovada", async () => {
    const controle = await criarControle();
    const outro = await criarControle();
    const auditor = await criarUsuario("AUDITOR");
    const emAnalise = await criarEvidencia(controle.id, auditor.id, "EM_ANALISE");
    const deOutro = await criarEvidencia(outro.id, auditor.id, "ATIVA");
    const aprovada = await criarEvidencia(controle.id, auditor.id, "ATIVA");
    await como(auditor.id);
    expect((await registrarTeste(controle.id, { evidenciaId: emAnalise.id })).status).toBe(400);
    expect((await registrarTeste(controle.id, { evidenciaId: deOutro.id })).status).toBe(400);
    expect((await registrarTeste(controle.id, { evidenciaId: aprovada.id })).status).toBe(201);
  });

  it("o banco recusa alterar ou apagar um teste, mas aceita a exclusão do controle", async () => {
    const controle = await criarControle();
    await como((await criarUsuario("AUDITOR")).id);
    const { json } = await registrarTeste(controle.id);
    await expect(prisma.testeControle.update({ where: { id: json.data.id }, data: { resultado: "FALHOU" } })).rejects.toThrow(/não pode ser alterado/);
    await expect(prisma.testeControle.delete({ where: { id: json.data.id } })).rejects.toThrow(/não pode ser apagado/);
    await prisma.controle.delete({ where: { id: controle.id } });
    expect(await prisma.testeControle.count({ where: { id: json.data.id } })).toBe(0);
  });
});

describe("achados e plano de ação", () => {
  async function achadoManual(criadorId: string, responsavelEmail: string) {
    await como(criadorId);
    const r = await achados.POST(requisicao("/api/achados", { titulo: "Backup sem teste de restauração", severidade: "ALTA", responsavelEmail, prazo: emDias(15) }));
    expect(r.status).toBe(201);
    return (await r.json()).data;
  }

  it("USER não registra achado; o responsável inclui e conclui ações; terceiros não", async () => {
    const dono = await criarUsuario("USER");
    const estranho = await criarUsuario("USER");
    await como(dono.id);
    expect((await achados.POST(requisicao("/api/achados", { titulo: "x".repeat(5), severidade: "BAIXA", responsavelEmail: dono.email, prazo: emDias(5) }))).status).toBe(403);

    const a = await achadoManual((await criarUsuario("AUDITOR")).id, dono.email);

    await como(estranho.id);
    const negado = await acoes.POST(requisicao(`/api/achados/${a.id}/acoes`, { tipo: "CORRETIVA", descricao: "Testar restauração", responsavelEmail: estranho.email, prazo: emDias(10) }), ctx(a.id));
    expect(negado.status).toBe(403);

    await como(dono.id);
    const r = await acoes.POST(requisicao(`/api/achados/${a.id}/acoes`, { tipo: "CORRETIVA", descricao: "Testar restauração", responsavelEmail: dono.email, prazo: emDias(10) }), ctx(a.id));
    expect(r.status).toBe(201);
    const corpo = (await r.json()).data;
    expect(corpo.status).toBe("EM_TRATAMENTO");
    const acaoId = corpo.acoes[0].id;

    await como(estranho.id);
    expect((await acao.PATCH(requisicao(`/api/achados/${a.id}/acoes/${acaoId}`, { observacao: "Feito" }, "PATCH"), { params: Promise.resolve({ id: a.id, acaoId }) })).status).toBe(403);

    await como(dono.id);
    const ok = await acao.PATCH(requisicao(`/api/achados/${a.id}/acoes/${acaoId}`, { observacao: "Restauração testada" }, "PATCH"), { params: Promise.resolve({ id: a.id, acaoId }) });
    expect(ok.status).toBe(200);
    const denovo = await acao.PATCH(requisicao(`/api/achados/${a.id}/acoes/${acaoId}`, { observacao: "De novo" }, "PATCH"), { params: Promise.resolve({ id: a.id, acaoId }) });
    expect(denovo.status).toBe(409);
  });

  it("encerramento: plano concluído, sem o responsável encerrar o próprio achado, e só uma vez", async () => {
    const responsavel = await criarUsuario("AUDITOR");
    const auditor = await criarUsuario("AUDITOR");
    const a = await achadoManual(auditor.id, responsavel.email);
    const conclusao = { conclusao: "Restauração refeita e conferida pelo auditor em amostra" };

    await como(auditor.id);
    let r = await encerrar.POST(requisicao(`/api/achados/${a.id}/encerrar`, conclusao), ctx(a.id));
    expect(r.status).toBe(409);
    expect((await r.json()).message).toMatch(/ao menos uma ação/);

    await acoes.POST(requisicao(`/api/achados/${a.id}/acoes`, { tipo: "CORRETIVA", descricao: "Testar restauração", responsavelEmail: responsavel.email, prazo: emDias(10) }), ctx(a.id));
    r = await encerrar.POST(requisicao(`/api/achados/${a.id}/encerrar`, conclusao), ctx(a.id));
    expect((await r.json()).message).toMatch(/pendente/);

    await prisma.acaoAchado.updateMany({ where: { achadoId: a.id }, data: { concluidaEm: new Date(), observacao: "ok" } });

    await como(responsavel.id);
    r = await encerrar.POST(requisicao(`/api/achados/${a.id}/encerrar`, conclusao), ctx(a.id));
    expect(r.status).toBe(403);

    await como(auditor.id);
    r = await encerrar.POST(requisicao(`/api/achados/${a.id}/encerrar`, conclusao), ctx(a.id));
    expect(r.status).toBe(200);
    expect((await r.json()).data.encerradoPor.id).toBe(auditor.id);
    expect((await encerrar.POST(requisicao(`/api/achados/${a.id}/encerrar`, conclusao), ctx(a.id))).status).toBe(409);

    // Encerrado não muda nem recebe ações
    expect((await achado.PUT(requisicao(`/api/achados/${a.id}`, { severidade: "BAIXA" }, "PUT"), ctx(a.id))).status).toBe(409);
    expect((await acoes.POST(requisicao(`/api/achados/${a.id}/acoes`, { tipo: "PREVENTIVA", descricao: "Mais uma", responsavelEmail: auditor.email, prazo: emDias(5) }), ctx(a.id))).status).toBe(409);

    const log = await prisma.logAtividade.findFirst({ where: { acao: "ENCERRAMENTO_ACHADO", usuarioId: auditor.id } });
    expect(log).toBeTruthy();
  });

  it("só achado manual pode ser excluído, e só por ADMIN", async () => {
    const admin = await criarUsuario("ADMIN");
    const auditor = await criarUsuario("AUDITOR");
    const manual = await achadoManual(auditor.id, "dono@exemplo.test");
    expect((await achado.DELETE(requisicao(`/api/achados/${manual.id}`, undefined, "DELETE"), ctx(manual.id))).status).toBe(403);

    const controle = await criarControle();
    const { json } = await registrarTeste(controle.id, { resultado: "FALHOU" });
    const doTeste = await prisma.achado.findUnique({ where: { testeId: json.data.id } });

    await como(admin.id);
    expect((await achado.DELETE(requisicao(`/api/achados/${doTeste!.id}`, undefined, "DELETE"), ctx(doTeste!.id))).status).toBe(409);
    expect((await achado.DELETE(requisicao(`/api/achados/${manual.id}`, undefined, "DELETE"), ctx(manual.id))).status).toBe(200);
  });
});

describe("rotina de vencimento e linha do tempo", () => {
  it("controle vencido abre um único achado, mesmo com execuções simultâneas", async () => {
    const controle = await criarControle();
    await prisma.controle.update({ where: { id: controle.id }, data: { proximaRevisao: new Date(Date.now() - 3 * 86_400_000) } });
    await Promise.all([abrirAchadosDeVencidos(), abrirAchadosDeVencidos(), abrirAchadosDeVencidos()]);
    await abrirAchadosDeVencidos();
    const abertos = await prisma.achado.findMany({ where: { controleId: controle.id, origem: "VENCIMENTO" } });
    expect(abertos).toHaveLength(1);

    // Depois de encerrado, um novo vencimento pode abrir outro achado
    await prisma.achado.update({ where: { id: abertos[0].id }, data: { status: "ENCERRADO", encerradoEm: new Date(), conclusao: "Evidência aprovada" } });
    await abrirAchadosDeVencidos();
    expect(await prisma.achado.count({ where: { controleId: controle.id, origem: "VENCIMENTO" } })).toBe(2);
  });

  it("linha do tempo reúne teste e achado do controle", async () => {
    const controle = await criarControle();
    await como((await criarUsuario("AUDITOR")).id);
    await registrarTeste(controle.id, { resultado: "FALHOU" });
    await como((await criarUsuario("USER")).id);
    const r = await linha.GET(requisicao(`/api/controles/${controle.id}/linha-do-tempo`), ctx(controle.id));
    expect(r.status).toBe(200);
    const { data } = await r.json();
    expect(data.ultimoTeste.resultado).toBe("FALHOU");
    expect(data.achadosAbertos).toHaveLength(1);
    expect(data.eventos.map((e: { tipo: string }) => e.tipo)).toEqual(expect.arrayContaining(["TESTE", "ACHADO_ABERTO"]));
  });
});
