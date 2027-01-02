/**
 * Trust Center (v0.15.0), contra PostgreSQL real: página pública só quando publicada e sem dado interno,
 * documentos públicos e sob NDA, termo versionado imutável, pedido com aceite imutável, decisão só pela
 * gestão, token guardado só como hash, contagem de downloads atômica no limite, revogação e vencimento
 * valendo na hora, retenção (LGPD) e proxy. Cada regra tem o caso negado, na aplicação e no banco (GR004).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createHash, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";

const sessaoAtual: { id?: string; role?: string } = {};
vi.mock("next-auth/jwt", () => ({
  getToken: async () => (sessaoAtual.id ? { id: sessaoAtual.id, iat: Math.floor(Date.now() / 1000), role: sessaoAtual.role, mfa: true } : null),
}));

process.env.NEXTAUTH_SECRET ??= "teste-somente-local-nao-usar-em-producao-000";
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 9).toString("base64");
process.env.TRUST_PROXY = "true"; // cada requisição do teste vem de um IP diferente (limite por IP)

const { prisma } = await import("@/lib/prisma");
const { violouRegraTrust } = await import("@/lib/trust-servidor");
const { proxy } = await import("@/proxy");
const rotaPublica = await import("@/app/api/trust/route");
const rotaDocPublico = await import("@/app/api/trust/documentos/[id]/route");
const rotaSolicitar = await import("@/app/api/trust/solicitacoes/route");
const rotaAcesso = await import("@/app/api/trust/acesso/route");
const rotaBaixarNda = await import("@/app/api/trust/acesso/documentos/[id]/route");
const rotaGestao = await import("@/app/api/trust-center/route");
const rotaConfig = await import("@/app/api/trust-center/config/route");
const rotaTermos = await import("@/app/api/trust-center/termos/route");
const rotaDocs = await import("@/app/api/trust-center/documentos/route");
const rotaDoc = await import("@/app/api/trust-center/documentos/[id]/route");
const rotaCert = await import("@/app/api/trust-center/certificacoes/route");
const rotaSub = await import("@/app/api/trust-center/subprocessadores/[fornecedorId]/route");
const rotaDecidir = await import("@/app/api/trust-center/solicitacoes/[id]/[acao]/route");
const rotaRetencao = await import("@/app/api/trust-center/retencao/route");
const { criarControle, criarUsuario, requisicao } = await import("./apoio-db");

const DIA = 86_400_000;
const agora = Date.now();
const TERMO = "Termo de confidencialidade de teste. O destinatário se compromete a não divulgar os documentos a terceiros.";
let admin = "";
let auditor = "";
let usuario = "";
let normaId = "";
let fornecedorId = "";
let docPublico = "";
let docNda = "";
let docNda2 = "";
let termoAtual = "";
let termoAntigo = "";

const como = (id: string | undefined, role?: string) => {
  sessaoAtual.id = id;
  sessaoAtual.role = role;
};
const json = async (r: Response) => (await r.json()) as { success: boolean; message?: string; data?: Record<string, unknown> & { id?: string } };
const sha = (t: string) => createHash("sha256").update(t, "utf8").digest("hex");
const comIp = (url: string, corpo?: unknown, metodo?: string, extras: Record<string, string> = {}) =>
  new NextRequest(`http://localhost${url}`, { method: metodo ?? (corpo === undefined ? "GET" : "POST"), headers: { "content-type": "application/json", "x-forwarded-for": `10.9.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`, ...extras }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });

async function regraDoBanco(p: Promise<unknown>) {
  let erro: unknown = null;
  try {
    await p;
  } catch (e) {
    erro = e;
  }
  expect(erro, "o banco deveria recusar").not.toBeNull();
  expect(violouRegraTrust(erro), String((erro as Error)?.message)).not.toBeNull();
}

async function cadastrarDocumento(titulo: string, acesso: "PUBLICO" | "SOB_NDA", conteudo: string) {
  const form = new FormData();
  form.append("arquivo", new File([`%PDF-1.4\n${conteudo}\n`], `${titulo.replace(/\W+/g, "-")}.pdf`, { type: "application/pdf" }));
  for (const [k, v] of Object.entries({ titulo, descricao: "Documento de teste", categoria: "RELATORIO", acesso, publicado: "true", ordem: "0" })) form.append(k, v);
  const r = await rotaDocs.POST(new NextRequest("http://localhost/api/trust-center/documentos", { method: "POST", body: form }));
  expect(r.status, JSON.stringify(await r.clone().json())).toBe(201);
  return (await json(r)).data!.id!;
}

const solicitar = (corpo: Record<string, unknown>) => rotaSolicitar.POST(comIp("/api/trust/solicitacoes", corpo));
const pedido = (email: string, extra: Record<string, unknown> = {}) => ({ nome: "Pessoa Avaliadora", email, empresa: "Cliente Fictício S.A.", documentoIds: [docNda], termoId: termoAtual, aceite: true, ...extra });
const decidir = (id: string, acao: string, corpo: Record<string, unknown> = {}) => rotaDecidir.POST(requisicao(`/x`, corpo), { params: Promise.resolve({ id, acao }) });
const acesso = (token: string) => rotaAcesso.GET(comIp("/api/trust/acesso", undefined, "GET", { "x-token-acesso": token }));
const baixar = (token: string, id: string) => rotaBaixarNda.POST(comIp(`/api/trust/acesso/documentos/${id}`, undefined, "POST", { "x-token-acesso": token }), { params: Promise.resolve({ id }) });

async function aprovar(email: string, extra: Record<string, unknown> = {}, documentoIds = [docNda]) {
  como(undefined);
  expect((await solicitar(pedido(email, { documentoIds }))).status).toBe(201);
  const s = await prisma.solicitacaoTrust.findFirstOrThrow({ where: { email }, orderBy: { criadoEm: "desc" } });
  como(auditor, "AUDITOR");
  const r = await json(await decidir(s.id, "aprovar", extra));
  const link = String(r.data!.link);
  return { id: s.id, token: link.split("#")[1]!, link };
}

beforeAll(async () => {
  admin = (await criarUsuario("ADMIN")).id;
  auditor = (await criarUsuario("AUDITOR")).id;
  usuario = (await criarUsuario("USER")).id;
  // Páginas e pedidos de outros testes não interferem: começa despublicado e sem termo.
  await prisma.configTrustCenter.upsert({ where: { id: "trust" }, create: { id: "trust" }, update: { publicado: false } });
  const norma = await prisma.norma.create({ data: { nome: `ISO 27001 trust ${randomUUID().slice(0, 6)}`, requisitos: { create: [{ codigo: "A.5.1", descricao: "Políticas" }, { codigo: "A.5.2", descricao: "Papéis" }] } }, include: { requisitos: true } });
  normaId = norma.id;
  const controle = await criarControle(365);
  await prisma.controleRequisito.create({ data: { controleId: controle.id, requisitoId: norma.requisitos[0]!.id } });
  await prisma.aplicabilidadeRequisito.createMany({ data: norma.requisitos.map((r) => ({ requisitoId: r.id, aplicavel: true, justificativa: "Aplicável ao escopo" })) });
  fornecedorId = (await prisma.fornecedor.create({ data: { nome: "Nuvem Fictícia Ltda.", servico: "Hospedagem", criticidade: "ALTA", responsavelEmail: "segredo-interno@empresa.test" } })).id;
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("Trust Center: configuração, termo e documentos", () => {
  it("fechado enquanto não publicado; só ADMIN publica", async () => {
    como(undefined);
    expect((await rotaPublica.GET(comIp("/api/trust"))).status).toBe(404);
    const corpo = { publicado: true, titulo: "Trust Center da Empresa Demo", apresentacao: "Como protegemos os dados.", contatoSeguranca: "seguranca@empresa.test", mostrarSubprocessadores: true, validadeLinkDias: 7, maxDownloads: 10, normaIds: [normaId] };
    como(auditor, "AUDITOR");
    expect((await rotaConfig.PUT(requisicao("/x", corpo, "PUT"))).status).toBe(403);
    como(admin, "ADMIN");
    expect((await rotaConfig.PUT(requisicao("/x", { ...corpo, validadeLinkDias: 90 }, "PUT"))).status).toBe(400);
    expect((await rotaConfig.PUT(requisicao("/x", corpo, "PUT"))).status).toBe(200);
  });

  it("termo de NDA: só ADMIN publica; o banco numera, calcula o hash e não deixa mudar", async () => {
    como(auditor, "AUDITOR");
    expect((await rotaTermos.POST(requisicao("/x", { texto: TERMO }))).status).toBe(403);
    como(admin, "ADMIN");
    const v1 = await json(await rotaTermos.POST(requisicao("/x", { texto: TERMO })));
    termoAntigo = v1.data!.id!;
    expect(v1.data!.hash).toBe(sha(TERMO));
    const v2 = await json(await rotaTermos.POST(requisicao("/x", { texto: `${TERMO} Vigência de dois anos.` })));
    termoAtual = v2.data!.id!;
    expect(Number(v2.data!.numero)).toBe(Number(v1.data!.numero) + 1);
    await regraDoBanco(prisma.termoNda.update({ where: { id: termoAntigo }, data: { texto: `${TERMO} alterado` } }));
    await regraDoBanco(prisma.termoNda.delete({ where: { id: termoAntigo } }));
    await regraDoBanco(prisma.termoNda.create({ data: { texto: TERMO, criadoPorId: auditor } }));
  });

  it("a gestão cadastra documentos; usuário comum não; o arquivo não muda depois", async () => {
    como(usuario, "USER");
    expect((await rotaDocs.POST(new NextRequest("http://localhost/x", { method: "POST", body: new FormData() }))).status).toBe(403);
    como(auditor, "AUDITOR");
    docPublico = await cadastrarDocumento("Resumo do programa de segurança", "PUBLICO", "publico");
    docNda = await cadastrarDocumento("Relatório de pentest 2026", "SOB_NDA", "pentest");
    docNda2 = await cadastrarDocumento("Relatório SOC 2", "SOB_NDA", "soc2");
    await regraDoBanco(prisma.documentoTrust.update({ where: { id: docNda }, data: { sha256: "0".repeat(64) } }));
    await regraDoBanco(prisma.documentoTrust.update({ where: { id: docNda }, data: { urlArquivo: "armazenamento:outro.pdf" } }));
  });

  it("a página pública mostra certificação válida, conformidade agregada e subprocessadores, sem dado interno", async () => {
    como(auditor, "AUDITOR");
    expect((await rotaCert.POST(requisicao("/x", { nome: "ISO/IEC 27001:2022", emissor: "Certificadora Fictícia", escopo: "Plataforma de pagamentos", emitidaEm: new Date(agora - 100 * DIA), validaAte: new Date(agora + 900 * DIA), documentoId: docPublico }))).status).toBe(201);
    expect((await rotaCert.POST(requisicao("/x", { nome: "Certificação vencida", emissor: "Emissor antigo", emitidaEm: new Date(agora - 900 * DIA), validaAte: new Date(agora - DIA) }))).status).toBe(201);
    expect((await rotaSub.PUT(requisicao("/x", { finalidade: "Hospedagem da aplicação", localizacao: "Brasil (São Paulo)" }, "PUT"), { params: Promise.resolve({ fornecedorId }) })).status).toBe(200);
    como(undefined);
    const r = await json(await rotaPublica.GET(comIp("/api/trust")));
    const d = r.data as Record<string, unknown>;
    const certs = d.certificacoes as { nome: string; documentoPublicoId: string | null }[];
    expect(certs.map((c) => c.nome)).toEqual(["ISO/IEC 27001:2022"]);
    expect(certs[0]!.documentoPublicoId).toBe(docPublico);
    expect(d.subprocessadores).toEqual([{ nome: "Nuvem Fictícia Ltda.", finalidade: "Hospedagem da aplicação", localizacao: "Brasil (São Paulo)" }]);
    const conf = (d.conformidade as { requisitos: number; aplicaveis: number; percentual: number | null }[])[0]!;
    expect(conf).toMatchObject({ requisitos: 2, aplicaveis: 2 });
    expect((d.documentosSobNda as { id: string }[]).map((x) => x.id).sort()).toEqual([docNda, docNda2].sort());
    const texto = JSON.stringify(d);
    for (const proibido of ["segredo-interno", "urlArquivo", "nomeArquivo", "sha256", "criadoPor", "armazenamento:", "justificativa"]) expect(texto, proibido).not.toContain(proibido);
  });

  it("documento público baixa e fica registrado; o sob NDA pela rota pública é 404", async () => {
    como(undefined);
    const ok = await rotaDocPublico.GET(comIp(`/api/trust/documentos/${docPublico}`), { params: Promise.resolve({ id: docPublico }) });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-disposition")).toMatch(/^attachment/);
    expect(await prisma.downloadTrust.count({ where: { documentoId: docPublico, solicitacaoId: null } })).toBe(1);
    expect((await rotaDocPublico.GET(comIp(`/api/trust/documentos/${docNda}`), { params: Promise.resolve({ id: docNda }) })).status).toBe(404);
    await regraDoBanco(prisma.downloadTrust.create({ data: { documentoId: docNda } }));
    await regraDoBanco(prisma.downloadTrust.deleteMany({ where: { documentoId: docPublico } }));
  });
});

describe("pedido de acesso sob NDA", () => {
  it("registra o aceite da versão vigente com o hash; versão antiga e documento público são recusados", async () => {
    como(undefined);
    expect((await solicitar(pedido("a@cliente.test", { termoId: termoAntigo }))).status).toBe(409);
    expect((await solicitar(pedido("a@cliente.test", { documentoIds: [docPublico] }))).status).toBe(409);
    expect((await solicitar(pedido("a@cliente.test", { aceite: false }))).status).toBe(400);
    const r = await solicitar(pedido("A@Cliente.test"));
    expect(r.status).toBe(201);
    const s = await prisma.solicitacaoTrust.findFirstOrThrow({ where: { email: "a@cliente.test" } });
    const termo = await prisma.termoNda.findUniqueOrThrow({ where: { id: termoAtual } });
    expect(s).toMatchObject({ status: "PENDENTE", termoHash: termo.hash, tokenHash: null });
    expect(s.ip).not.toBe("");
    await regraDoBanco(prisma.solicitacaoTrust.update({ where: { id: s.id }, data: { empresa: "Outra" } }));
    await regraDoBanco(prisma.solicitacaoTrust.update({ where: { id: s.id }, data: { termoHash: "0".repeat(64) } }));
    await regraDoBanco(prisma.solicitacaoTrust.create({ data: { nome: "Direto", email: "d@x.test", empresa: "X Corp", termoId: termoAtual, status: "APROVADA", tokenHash: "1".repeat(64), expiraEm: new Date(agora + DIA), maxDownloads: 1 } }));
    await regraDoBanco(prisma.solicitacaoDocumento.create({ data: { solicitacaoId: s.id, documentoId: docNda2 } })); // fora da transação do pedido
    await regraDoBanco(prisma.solicitacaoTrust.delete({ where: { id: s.id } })); // pendente não some
  });

  it("robô (campo armadilha) e excesso por e-mail recebem a mesma resposta, sem registro", async () => {
    como(undefined);
    const antes = await prisma.solicitacaoTrust.count();
    const robo = await json(await solicitar(pedido("robo@x.test", { site: "http://spam" })));
    expect(robo.success).toBe(true);
    expect(await prisma.solicitacaoTrust.count()).toBe(antes);
    for (let i = 0; i < 4; i++) expect((await solicitar(pedido("repetido@cliente.test"))).status).toBe(201);
    expect(await prisma.solicitacaoTrust.count({ where: { email: "repetido@cliente.test" } })).toBe(3);
  });

  it("só a gestão decide; recusa exige motivo; usuário comum e o banco recusam o resto", async () => {
    const s = await prisma.solicitacaoTrust.findFirstOrThrow({ where: { email: "a@cliente.test" } });
    como(usuario, "USER");
    expect((await decidir(s.id, "aprovar")).status).toBe(403);
    como(auditor, "AUDITOR");
    expect((await decidir(s.id, "recusar")).status).toBe(400);
    expect((await decidir(s.id, "recusar", { motivo: "Sem relação comercial ativa." })).status).toBe(200);
    expect((await decidir(s.id, "aprovar")).status).toBe(409);
    await regraDoBanco(prisma.solicitacaoTrust.update({ where: { id: s.id }, data: { status: "PENDENTE", decididoEm: null } }));
    const outra = await prisma.solicitacaoTrust.findFirstOrThrow({ where: { email: "repetido@cliente.test" } });
    await regraDoBanco(prisma.solicitacaoTrust.update({ where: { id: outra.id }, data: { status: "APROVADA", decididoPorId: usuario, decididoEm: new Date(), tokenHash: "2".repeat(64), expiraEm: new Date(agora + DIA), maxDownloads: 1 } }));
    await regraDoBanco(prisma.solicitacaoTrust.update({ where: { id: outra.id }, data: { status: "APROVADA", decididoPorId: auditor, decididoEm: new Date(), tokenHash: "2".repeat(64), expiraEm: new Date(agora + 60 * DIA), maxDownloads: 1 } }));
  });
});

describe("link de acesso", () => {
  it("sem SMTP o link volta uma vez; o banco guarda só o hash; o link libera só o que foi concedido", async () => {
    const { id, token, link } = await aprovar("b@cliente.test", { maxDownloads: 2 });
    expect(link).toMatch(/\/trust\/acesso#[A-Za-z0-9_-]{43}$/);
    const s = await prisma.solicitacaoTrust.findUniqueOrThrow({ where: { id } });
    expect(s.tokenHash).toBe(sha(token));
    expect(JSON.stringify(s, (_k, v) => (typeof v === "bigint" ? String(v) : v))).not.toContain(token);
    como(undefined);
    const a = await json(await acesso(token));
    expect((a.data!.documentos as { id: string }[]).map((d) => d.id)).toEqual([docNda]);
    expect(a.data!.downloadsRestantes).toBe(2);
    expect((await acesso(`${token.slice(0, 42)}A`)).status).toBe(404);
    expect((await baixar(token, docNda2)).status).toBe(404); // não concedido
    expect((await baixar(token, docPublico)).status).toBe(404);
  });

  it("a contagem é atômica: com limite 2, cinco downloads simultâneos dão exatamente 2", async () => {
    const { id, token } = await aprovar("c@cliente.test", { maxDownloads: 2 });
    como(undefined);
    const r = await Promise.all(Array.from({ length: 5 }, () => baixar(token, docNda)));
    expect(r.filter((x) => x.status === 200)).toHaveLength(2);
    expect(r.filter((x) => x.status === 404)).toHaveLength(3);
    expect((await prisma.solicitacaoTrust.findUniqueOrThrow({ where: { id } })).downloads).toBe(2);
    expect(await prisma.downloadTrust.count({ where: { solicitacaoId: id } })).toBe(2);
    expect((await acesso(token)).status).toBe(404); // esgotado
    await regraDoBanco(prisma.solicitacaoTrust.update({ where: { id }, data: { downloads: 3 } }));
  });

  it("revogar corta na hora e não se desfaz; link vencido também para", async () => {
    const { id, token } = await aprovar("d@cliente.test");
    como(undefined);
    expect((await baixar(token, docNda)).status).toBe(200);
    como(auditor, "AUDITOR");
    expect((await decidir(id, "revogar")).status).toBe(200);
    expect((await decidir(id, "revogar")).status).toBe(409);
    como(undefined);
    expect((await acesso(token)).status).toBe(404);
    expect((await baixar(token, docNda)).status).toBe(404);
    await regraDoBanco(prisma.solicitacaoTrust.update({ where: { id }, data: { status: "APROVADA", revogadoEm: null } }));

    const v = await aprovar("e@cliente.test");
    await prisma.$transaction([prisma.$executeRawUnsafe("SET LOCAL session_replication_role = replica"), prisma.$executeRawUnsafe(`UPDATE "SolicitacaoTrust" SET "expiraEm" = now() - interval '1 minute' WHERE "id" = '${v.id}'`)]);
    como(undefined);
    expect((await acesso(v.token)).status).toBe(404);
    expect((await baixar(v.token, docNda)).status).toBe(404);
    await regraDoBanco(prisma.solicitacaoTrust.update({ where: { id: v.id }, data: { downloads: 1 } }));
  });

  it("documento já pedido não muda de nível de acesso nem some; despublicar tira do link", async () => {
    como(auditor, "AUDITOR");
    const meta = { titulo: "Relatório de pentest 2026", descricao: "Documento de teste", categoria: "RELATORIO", acesso: "PUBLICO", publicado: true, ordem: 0 };
    expect((await rotaDoc.PUT(requisicao("/x", meta, "PUT"), { params: Promise.resolve({ id: docNda }) })).status).toBe(409);
    expect((await rotaDoc.DELETE(requisicao("/x", undefined, "DELETE"), { params: Promise.resolve({ id: docNda }) })).status).toBe(409);
    const { token } = await aprovar("f@cliente.test");
    como(auditor, "AUDITOR");
    expect((await rotaDoc.PUT(requisicao("/x", { ...meta, acesso: "SOB_NDA", publicado: false }, "PUT"), { params: Promise.resolve({ id: docNda }) })).status).toBe(200);
    como(undefined);
    expect((await baixar(token, docNda)).status).toBe(404);
    expect((await json(await acesso(token))).data!.documentos).toEqual([]);
  });
});

describe("retenção, gestão e proxy", () => {
  it("ADMIN apaga pedidos encerrados há mais de N dias; pendente e link válido ficam; downloads ficam sem vínculo", async () => {
    const recusada = await prisma.solicitacaoTrust.findFirstOrThrow({ where: { email: "a@cliente.test" } });
    const revogada = await prisma.solicitacaoTrust.findFirstOrThrow({ where: { email: "d@cliente.test" } });
    await prisma.$transaction([
      prisma.$executeRawUnsafe("SET LOCAL session_replication_role = replica"),
      prisma.$executeRawUnsafe(`UPDATE "SolicitacaoTrust" SET "decididoEm" = now() - interval '60 days' WHERE "id" = '${recusada.id}'`),
      prisma.$executeRawUnsafe(`UPDATE "SolicitacaoTrust" SET "revogadoEm" = now() - interval '60 days' WHERE "id" = '${revogada.id}'`),
    ]);
    como(auditor, "AUDITOR");
    expect((await rotaRetencao.POST(requisicao("/x", { dias: 30 }))).status).toBe(403);
    como(admin, "ADMIN");
    expect((await rotaRetencao.POST(requisicao("/x", { dias: 10 }))).status).toBe(400);
    const r = await json(await rotaRetencao.POST(requisicao("/x", { dias: 30 })));
    expect(r.data!.apagadas).toBe(2);
    expect(await prisma.solicitacaoTrust.count({ where: { id: { in: [recusada.id, revogada.id] } } })).toBe(0);
    expect(await prisma.solicitacaoTrust.count({ where: { email: "repetido@cliente.test", status: "PENDENTE" } })).toBe(3);
    expect(await prisma.downloadTrust.count({ where: { solicitacaoId: null, documentoId: docNda } })).toBe(1); // o download da revogada
  });

  it("a gestão vê a situação derivada; usuário comum não entra", async () => {
    como(usuario, "USER");
    expect((await rotaGestao.GET(requisicao("/api/trust-center"))).status).toBe(403);
    como(auditor, "AUDITOR");
    const g = await json(await rotaGestao.GET(requisicao("/api/trust-center")));
    const situacoes = (g.data!.solicitacoes as { email: string; situacao: string }[]).map((s) => `${s.email}:${s.situacao}`);
    expect(situacoes).toContain("c@cliente.test:ESGOTADA");
    expect(situacoes).toContain("e@cliente.test:EXPIRADA");
  });

  it("proxy: /trust e /api/trust são públicos; /trust-center e /api/trust-center não", async () => {
    como(undefined);
    expect((await proxy(new NextRequest("http://localhost/trust"))).status).toBe(200);
    expect((await proxy(new NextRequest("http://localhost/trust/acesso"))).status).toBe(200);
    expect((await proxy(new NextRequest("http://localhost/api/trust"))).status).toBe(200);
    expect((await proxy(new NextRequest("http://localhost/trust-center"))).headers.get("location")).toMatch(/\/login/);
    expect((await proxy(new NextRequest("http://localhost/api/trust-center"))).status).toBe(401);
    expect((await proxy(new NextRequest("http://localhost/trustfoo"))).headers.get("location")).toMatch(/\/login/);
  });

  it("retirar a página do ar fecha tudo, inclusive o link válido", async () => {
    const { token } = await aprovar("g@cliente.test", {}, [docNda2]);
    como(admin, "ADMIN");
    await rotaConfig.PUT(requisicao("/x", { publicado: false, titulo: "Trust Center", apresentacao: "", contatoSeguranca: "", mostrarSubprocessadores: true, validadeLinkDias: 7, maxDownloads: 10, normaIds: [] }, "PUT"));
    como(undefined);
    expect((await rotaPublica.GET(comIp("/api/trust"))).status).toBe(404);
    expect((await acesso(token)).status).toBe(404);
    expect((await rotaDocPublico.GET(comIp(`/api/trust/documentos/${docPublico}`), { params: Promise.resolve({ id: docPublico }) })).status).toBe(404);
  });
});
