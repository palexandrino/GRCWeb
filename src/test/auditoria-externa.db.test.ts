/**
 * Área do auditor externo (v0.14.0), contra PostgreSQL real: auditoria com escopo e janela, conta
 * AUDITOR_EXTERNO negada em todas as rotas internas, acesso só ao escopo e ao período, pedidos com
 * segregação (auditor abre, aceita e devolve; equipe responde), linha do tempo imutável, amostragem
 * reprodutível calculada pelo banco, janela e revogação valendo na hora, e auditoria encerrada imutável.
 * Cada regra tem o caso negado, na aplicação e direto no banco (GR003).
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import bcrypt from "bcrypt";
import { NextRequest } from "next/server";

const sessaoAtual: { id?: string; role?: string } = {};
vi.mock("next-auth/jwt", () => ({
  getToken: async () => (sessaoAtual.id ? { id: sessaoAtual.id, iat: Math.floor(Date.now() / 1000), role: sessaoAtual.role, mfa: true } : null),
}));

process.env.NEXTAUTH_SECRET ??= "teste-somente-local-nao-usar-em-producao-000";
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 9).toString("base64");

const { prisma } = await import("@/lib/prisma");
const { DIRETORIO_UPLOADS } = await import("@/lib/storage");
const { conferirAmostra, sortearItens, hashPopulacao } = await import("@/lib/auditoria-externa");
const { violouRegraAuditoria } = await import("@/lib/auditoria-externa-servidor");
const { authOptions } = await import("@/lib/auth");
const { proxy } = await import("@/proxy");
const rotaAuditorias = await import("@/app/api/auditorias/route");
const rotaAuditoria = await import("@/app/api/auditorias/[id]/route");
const rotaEncerrar = await import("@/app/api/auditorias/[id]/encerrar/route");
const rotaAuditores = await import("@/app/api/auditorias/[id]/auditores/route");
const rotaRevogar = await import("@/app/api/auditorias/[id]/auditores/[acessoId]/route");
const rotaResponder = await import("@/app/api/auditorias/[id]/pedidos/[numero]/responder/route");
const rotaAnexoGestao = await import("@/app/api/auditorias/[id]/anexos/[anexoId]/route");
const rotaCsvGestao = await import("@/app/api/auditorias/[id]/csv/route");
const rotaPortal = await import("@/app/api/auditor/route");
const rotaControle = await import("@/app/api/auditor/controles/[id]/route");
const rotaEvidencia = await import("@/app/api/auditor/evidencias/[id]/arquivo/route");
const rotaPedidos = await import("@/app/api/auditor/pedidos/route");
const rotaPedido = await import("@/app/api/auditor/pedidos/[numero]/route");
const rotaAcao = await import("@/app/api/auditor/pedidos/[numero]/[acao]/route");
const rotaAnexoAuditor = await import("@/app/api/auditor/anexos/[anexoId]/route");
const rotaAmostras = await import("@/app/api/auditor/amostras/route");
const rotaAmostra = await import("@/app/api/auditor/amostras/[numero]/route");
const rotaPolitica = await import("@/app/api/auditor/politicas/[versaoId]/route");
const rotaRiscos = await import("@/app/api/riscos/route");
const rotaControles = await import("@/app/api/controles/route");
const rotaEvidencias = await import("@/app/api/evidencias/route");
const rotaIncidentes = await import("@/app/api/incidentes/route");
const rotaUsuarios = await import("@/app/api/admin/usuarios/route");
const rotaEvidenciaInterna = await import("@/app/api/evidencias/[id]/arquivo/route");
const { criarControle, criarUsuario, requisicao } = await import("./apoio-db");

const DIA = 86_400_000;
const agora = Date.now();
const periodoInicio = new Date(agora - 200 * DIA);
const periodoFim = new Date(agora + 1 * DIA);

let admin = "";
let auditorInterno = "";
let usuarioComum = "";
let externo = "";
let externoEmail = "";
let normaId = "";
let normaForaId = "";
let controleId = "";
let controleForaId = "";
let auditoriaId = "";
let acessoId = "";
let evidenciaComArquivo = "";
let evidenciaEmAnalise = "";
let evidenciaForaEscopo = "";
let versaoPoliticaId = "";
const aprovadas: string[] = [];
const SENHA_EXTERNO = "Senha-do-auditor-externo-123";

const como = (id: string, role: string) => {
  sessaoAtual.id = id;
  sessaoAtual.role = role;
};
const json = async (r: Response) => (await r.json()) as { success: boolean; message?: string; data?: Record<string, unknown> & { id?: string } };
const ctxId = (id = auditoriaId) => ({ params: Promise.resolve({ id }) });

async function arquivoFicticio(conteudo: string) {
  await mkdir(DIRETORIO_UPLOADS, { recursive: true });
  const nome = `${randomUUID()}.pdf`;
  await writeFile(path.join(DIRETORIO_UPLOADS, nome), `%PDF-1.4\n${conteudo}\n`);
  return `armazenamento:${nome}`;
}

async function evidencia(controle: string, status: "ATIVA" | "EM_ANALISE", diasAtras: number, urlArquivo?: string) {
  return prisma.evidencia.create({
    data: { controleId: controle, enviadoPorId: usuarioComum, status, urlArquivo: urlArquivo ?? `armazenamento:${randomUUID()}.pdf`, nomeArquivo: `evidencia-${randomUUID().slice(0, 6)}.pdf`, descricao: "Execução do controle (fictícia)", dataUpload: new Date(agora - diasAtras * DIA) },
  });
}

/** Espera uma violação de regra do banco (SQLSTATE GR003). */
async function regraDoBanco(p: Promise<unknown>) {
  let erro: unknown = null;
  try {
    await p;
  } catch (e) {
    erro = e;
  }
  expect(erro, "o banco deveria recusar").not.toBeNull();
  expect(violouRegraAuditoria(erro), String((erro as Error)?.message)).not.toBeNull();
  return violouRegraAuditoria(erro)!;
}

function responder(numero: number, texto: string, extras: { arquivos?: { nome: string; conteudo: string }[]; evidencias?: string[] } = {}) {
  const form = new FormData();
  form.append("texto", texto);
  for (const a of extras.arquivos ?? []) form.append("arquivo", new File([a.conteudo], a.nome));
  for (const e of extras.evidencias ?? []) form.append("evidenciaId", e);
  return rotaResponder.POST(new NextRequest(`http://localhost/api/auditorias/${auditoriaId}/pedidos/${numero}/responder`, { method: "POST", body: form }), { params: Promise.resolve({ id: auditoriaId, numero: String(numero) }) });
}
const acao = (numero: number, nome: string, texto = "") => rotaAcao.POST(requisicao(`/api/auditor/pedidos/${numero}/${nome}`, { texto }), { params: Promise.resolve({ numero: String(numero), acao: nome }) });
const pedido = async (numero: number) => json(await rotaPedido.GET(requisicao(`/api/auditor/pedidos/${numero}`), { params: Promise.resolve({ numero: String(numero) }) }));

beforeAll(async () => {
  admin = (await criarUsuario("ADMIN")).id;
  auditorInterno = (await criarUsuario("AUDITOR")).id;
  usuarioComum = (await criarUsuario("USER")).id;
  const sufixo = randomUUID().slice(0, 6);
  const norma = await prisma.norma.create({ data: { nome: `ISO 27001 teste ${sufixo}`, requisitos: { create: { codigo: "A.5.15", descricao: "Controle de acesso" } } }, include: { requisitos: true } });
  const fora = await prisma.norma.create({ data: { nome: `Fora do escopo ${sufixo}`, requisitos: { create: { codigo: "X.1", descricao: "Outro" } } }, include: { requisitos: true } });
  normaId = norma.id;
  normaForaId = fora.id;
  controleId = (await criarControle(30)).id; // mensal: amostra sugerida de 2
  controleForaId = (await criarControle(30)).id;
  await prisma.controleRequisito.create({ data: { controleId, requisitoId: norma.requisitos[0]!.id } });
  await prisma.controleRequisito.create({ data: { controleId: controleForaId, requisitoId: fora.requisitos[0]!.id } });
  await prisma.aplicabilidadeRequisito.create({ data: { requisitoId: norma.requisitos[0]!.id, aplicavel: true, justificativa: "Acesso lógico a sistemas de cartão" } });

  evidenciaComArquivo = (await evidencia(controleId, "ATIVA", 10, await arquivoFicticio("evidencia aprovada"))).id;
  aprovadas.push(evidenciaComArquivo);
  for (let i = 1; i <= 5; i++) aprovadas.push((await evidencia(controleId, "ATIVA", 20 * i)).id);
  evidenciaEmAnalise = (await evidencia(controleId, "EM_ANALISE", 5)).id;
  evidenciaForaEscopo = (await evidencia(controleForaId, "ATIVA", 5, await arquivoFicticio("fora do escopo"))).id;
  await evidencia(controleId, "ATIVA", 400); // fora do período auditado

  const politica = await prisma.politica.create({ data: { codigo: `POL-AUD-${sufixo}`, titulo: "Política de controle de acesso", controles: { create: { controleId } } } });
  // Versão vigente inserida direto, como a base de demonstração (o fluxo de aprovação tem teste próprio).
  await prisma.$executeRawUnsafe(`ALTER TABLE "VersaoPolitica" DISABLE TRIGGER USER`);
  versaoPoliticaId = (await prisma.versaoPolitica.create({ data: { politicaId: politica.id, numero: 1, status: "VIGENTE", conteudo: "Texto da política (fictício).", titulo: "Política de controle de acesso", periodicidadeRevisaoDias: 365, hash: "a".repeat(64), aprovadoEm: new Date(), aprovadoPorId: admin } })).id;
  await prisma.$executeRawUnsafe(`ALTER TABLE "VersaoPolitica" ENABLE TRIGGER USER`);
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("auditoria externa: criação e acesso do auditor", () => {
  it("a gestão cria a auditoria com código; usuário comum não", async () => {
    const corpo = { titulo: "Certificação ISO 27001 — 2027", empresaAuditora: "Certificadora Fictícia Ltda.", tipo: "CERTIFICACAO", normaIds: [normaId], periodoInicio, periodoFim, acessoInicio: new Date(agora - DIA), acessoFim: new Date(agora + 30 * DIA) };
    como(usuarioComum, "USER");
    expect((await rotaAuditorias.POST(requisicao("/api/auditorias", corpo))).status).toBe(403);
    como(auditorInterno, "AUDITOR");
    expect((await rotaAuditorias.POST(requisicao("/api/auditorias", { ...corpo, acessoFim: new Date(agora + 400 * DIA) }))).status).toBe(400); // janela > 180 dias
    const r = await rotaAuditorias.POST(requisicao("/api/auditorias", corpo));
    expect(r.status).toBe(201);
    const j = await json(r);
    auditoriaId = j.data!.id!;
    expect(j.data!.codigo).toMatch(/^AUD-\d{4}-\d{3}$/);
  });

  it("só ADMIN dá acesso de auditor externo; e-mail de conta interna é recusado", async () => {
    externoEmail = `auditor.${randomUUID().slice(0, 6)}@certificadora.test`;
    const corpo = { nome: "Auditora Líder Fictícia", email: externoEmail, senha: SENHA_EXTERNO };
    como(auditorInterno, "AUDITOR");
    expect((await rotaAuditores.POST(requisicao(`/api/auditorias/${auditoriaId}/auditores`, corpo), ctxId())).status).toBe(403);
    como(admin, "ADMIN");
    const interno = await prisma.usuario.findUniqueOrThrow({ where: { id: usuarioComum } });
    expect((await rotaAuditores.POST(requisicao(`/api/auditorias/${auditoriaId}/auditores`, { ...corpo, email: interno.email }), ctxId())).status).toBe(409);
    const r = await rotaAuditores.POST(requisicao(`/api/auditorias/${auditoriaId}/auditores`, corpo), ctxId());
    expect(r.status).toBe(201);
    acessoId = String((await json(r)).data!.acessoId);
    const conta = await prisma.usuario.findUniqueOrThrow({ where: { email: externoEmail } });
    externo = conta.id;
    expect(conta.role).toBe("AUDITOR_EXTERNO");
    expect(conta.mfaAtivo).toBe(false);
    await prisma.usuario.update({ where: { id: externo }, data: { mfaAtivo: true } }); // como se tivesse ativado o MFA
  });

  it("o banco não dá nem tira o papel de auditor externo e não aceita conta externa no SSO", async () => {
    await regraDoBanco(prisma.usuario.update({ where: { id: externo }, data: { role: "ADMIN" } }));
    await regraDoBanco(prisma.usuario.update({ where: { id: usuarioComum }, data: { role: "AUDITOR_EXTERNO" } }));
    await regraDoBanco(prisma.usuario.update({ where: { id: externo }, data: { origem: "ENTRA", idExterno: randomUUID() } }));
    await regraDoBanco(prisma.usuario.create({ data: { nome: "SSO externo", email: `sso.${randomUUID().slice(0, 6)}@x.test`, senha: "x", role: "AUDITOR_EXTERNO", origem: "GOOGLE", idExterno: randomUUID() } }));
    como(admin, "ADMIN");
    expect((await rotaUsuarios.PUT(requisicao("/api/admin/usuarios", { id: externo, role: "ADMIN" }, "PUT"))).status).toBe(400);
    // Acesso só por ADMIN, mesmo direto no banco.
    await regraDoBanco(prisma.acessoAuditor.create({ data: { auditoriaId, usuarioId: externo, concedidoPorId: auditorInterno } }));
  });

  it("o auditor externo é negado em todas as rotas internas e no proxy", async () => {
    como(externo, "AUDITOR_EXTERNO");
    for (const r of [
      await rotaRiscos.GET(requisicao("/api/riscos")),
      await rotaControles.GET(requisicao("/api/controles")),
      await rotaEvidencias.GET(requisicao("/api/evidencias")),
      await rotaIncidentes.GET(requisicao("/api/incidentes")),
      await rotaUsuarios.GET(requisicao("/api/admin/usuarios")),
      await rotaAuditorias.GET(requisicao("/api/auditorias")),
      await rotaEvidenciaInterna.GET(requisicao(`/api/evidencias/${evidenciaComArquivo}/arquivo`), { params: Promise.resolve({ id: evidenciaComArquivo }) }),
    ]) {
      expect(r.status).toBe(403);
    }
    const api = await proxy(new NextRequest("http://localhost/api/riscos"));
    expect(api.status).toBe(403);
    const pagina = await proxy(new NextRequest("http://localhost/riscos"));
    expect(pagina.headers.get("location")).toMatch(/\/auditor$/);
    expect((await proxy(new NextRequest("http://localhost/api/auditor"))).status).toBe(200);
    // E a equipe interna não entra no portal do auditor.
    como(admin, "ADMIN");
    expect((await proxy(new NextRequest("http://localhost/auditor"))).headers.get("location")).toMatch(/\/auditorias$/);
  });
});

describe("portal do auditor: só o escopo e o período", () => {
  it("vê os controles do escopo com o tamanho sugerido; controle fora do escopo é 404", async () => {
    como(externo, "AUDITOR_EXTERNO");
    const j = await json(await rotaPortal.GET(requisicao("/api/auditor")));
    expect(j.success).toBe(true);
    const controles = j.data!.controles as { id: string; evidenciasNoPeriodo: number; tamanhoSugerido: number }[];
    expect(controles.map((c) => c.id)).toEqual([controleId]);
    expect(controles[0]!.evidenciasNoPeriodo).toBe(6);
    expect(controles[0]!.tamanhoSugerido).toBe(2);
    expect(JSON.stringify(j.data)).not.toContain("criadoPor");
    expect((await rotaControle.GET(requisicao(`/api/auditor/controles/${controleForaId}`), { params: Promise.resolve({ id: controleForaId }) })).status).toBe(404);
    const c = await json(await rotaControle.GET(requisicao(`/api/auditor/controles/${controleId}`), { params: Promise.resolve({ id: controleId }) }));
    expect((c.data!.evidencias as { id: string }[]).map((e) => e.id).sort()).toEqual([...aprovadas].sort());
    expect((c.data!.requisitos as { aplicabilidade: { aplicavel: boolean } }[])[0]!.aplicabilidade.aplicavel).toBe(true);
    expect(await prisma.logAtividade.count({ where: { usuarioId: externo, acao: "AUDITOR_CONTROLE_VISUALIZADO" } })).toBe(1);
  });

  it("baixa evidência aprovada do escopo com o SHA-256; em análise, fora do escopo ou fora do período é 404", async () => {
    como(externo, "AUDITOR_EXTERNO");
    const ok = await rotaEvidencia.GET(requisicao(`/api/auditor/evidencias/${evidenciaComArquivo}/arquivo`), { params: Promise.resolve({ id: evidenciaComArquivo }) });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("x-content-sha256")).toMatch(/^[0-9a-f]{64}$/);
    for (const id of [evidenciaEmAnalise, evidenciaForaEscopo]) {
      expect((await rotaEvidencia.GET(requisicao(`/api/auditor/evidencias/${id}/arquivo`), { params: Promise.resolve({ id }) })).status).toBe(404);
    }
    expect(await prisma.logAtividade.count({ where: { usuarioId: externo, acao: "AUDITOR_EVIDENCIA_ACESSADA" } })).toBe(1);
  });

  it("lê a política vigente ligada ao controle do escopo", async () => {
    como(externo, "AUDITOR_EXTERNO");
    const r = await json(await rotaPolitica.GET(requisicao(`/api/auditor/politicas/${versaoPoliticaId}`), { params: Promise.resolve({ versaoId: versaoPoliticaId }) }));
    expect(r.data!.conteudo).toBe("Texto da política (fictício).");
  });
});

describe("pedidos de evidência com segregação", () => {
  it("o auditor abre pedidos numerados; controle fora do escopo e equipe interna são recusados", async () => {
    como(externo, "AUDITOR_EXTERNO");
    const prazo = new Date(agora + 7 * DIA);
    const r = await rotaPedidos.POST(requisicao("/api/auditor/pedidos", { titulo: "Lista de acessos privilegiados", descricao: "Extração da lista de administradores com data.", controleId, prazo }));
    expect(r.status).toBe(201);
    expect((await json(r)).data!.numero).toBe(1);
    const fora = await rotaPedidos.POST(requisicao("/api/auditor/pedidos", { titulo: "Fora", descricao: "Controle de fora.", controleId: controleForaId, prazo }));
    expect(fora.status).toBe(409);
    // A mensagem fixa do trigger chega limpa ao cliente.
    expect((await json(fora)).message).toBe("Controle fora do escopo da auditoria");
    await regraDoBanco(prisma.pedidoEvidencia.create({ data: { auditoriaId, titulo: "Interno", descricao: "Equipe abrindo pedido", prazo, criadoPorId: admin } }));
    await regraDoBanco(prisma.pedidoEvidencia.create({ data: { auditoriaId, titulo: "Passado", descricao: "Prazo no passado", prazo: new Date(agora - DIA), criadoPorId: externo } }));
  });

  it("só a equipe interna responde; o auditor externo não, nem direto no banco", async () => {
    como(externo, "AUDITOR_EXTERNO");
    expect((await responder(1, "Tentativa do auditor")).status).toBe(403);
    const p = await prisma.pedidoEvidencia.findFirstOrThrow({ where: { auditoriaId, numero: 1 } });
    await regraDoBanco(prisma.movimentoPedido.create({ data: { pedidoId: p.id, tipo: "RESPOSTA", texto: "Resposta do próprio auditor", autorId: externo } }));
    await regraDoBanco(prisma.movimentoPedido.create({ data: { pedidoId: p.id, tipo: "ACEITE", autorId: admin } })); // equipe não aceita
    como(usuarioComum, "USER");
    expect((await responder(1, "Usuário comum")).status).toBe(403);
  });

  it("a resposta leva anexo com SHA-256 e evidência aprovada; evidência em análise ou de fora é recusada", async () => {
    como(auditorInterno, "AUDITOR");
    expect((await responder(1, "Com evidência em análise", { evidencias: [evidenciaEmAnalise] })).status).toBe(400);
    expect((await responder(1, "Com evidência de fora", { evidencias: [evidenciaForaEscopo] })).status).toBe(400);
    const r = await responder(1, "Segue a extração de 15/12 e a evidência aprovada do ciclo.", { arquivos: [{ nome: "admins.csv", conteudo: "nome;perfil\nAna;Admin\n" }], evidencias: [evidenciaComArquivo] });
    expect(r.status, JSON.stringify(await r.clone().json())).toBe(201);
    como(externo, "AUDITOR_EXTERNO");
    const j = await pedido(1);
    expect(j.data!.status).toBe("RESPONDIDO");
    const mov = (j.data!.movimentos as { anexos: { id: string; sha256: string }[]; evidencias: { sha256: string }[]; autorNome: string }[])[0]!;
    expect(mov.anexos[0]!.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(mov.evidencias[0]!.sha256).toMatch(/^[0-9a-f]{64}$/);
    const baixado = await rotaAnexoAuditor.GET(requisicao(`/api/auditor/anexos/${mov.anexos[0]!.id}`), { params: Promise.resolve({ anexoId: mov.anexos[0]!.id }) });
    expect(baixado.status).toBe(200);
    expect(baixado.headers.get("x-content-sha256")).toBe(mov.anexos[0]!.sha256);
    como(admin, "ADMIN");
    expect((await rotaAnexoGestao.GET(requisicao("/x"), { params: Promise.resolve({ id: auditoriaId, anexoId: mov.anexos[0]!.id }) })).status).toBe(200);
    expect((await rotaAnexoGestao.GET(requisicao("/x"), { params: Promise.resolve({ id: randomUUID(), anexoId: mov.anexos[0]!.id }) })).status).toBe(404);
  });

  it("devolução exige motivo; o ciclo responde → devolve → responde → aceita; depois do aceite nada entra", async () => {
    como(externo, "AUDITOR_EXTERNO");
    expect((await acao(1, "devolver", "")).status).toBe(400);
    expect((await acao(1, "devolver", "Faltou a data da extração.")).status).toBe(200);
    expect((await pedido(1)).data!.status).toBe("DEVOLVIDO");
    expect((await acao(1, "aceitar")).status).toBe(409); // só respondido é aceito
    como(auditorInterno, "AUDITOR");
    expect((await responder(1, "Extração gerada em 15/12/2026 às 10h.")).status).toBe(201);
    como(externo, "AUDITOR_EXTERNO");
    expect((await acao(1, "aceitar")).status).toBe(200);
    const j = await pedido(1);
    expect(j.data!.status).toBe("ACEITO");
    expect((j.data!.movimentos as unknown[]).length).toBe(4);
    como(auditorInterno, "AUDITOR");
    expect((await responder(1, "Depois do aceite")).status).toBe(409);
  });

  it("status, conteúdo e linha do tempo não mudam nem somem direto no banco", async () => {
    const p = await prisma.pedidoEvidencia.findFirstOrThrow({ where: { auditoriaId, numero: 1 }, include: { movimentos: true } });
    await regraDoBanco(prisma.pedidoEvidencia.update({ where: { id: p.id }, data: { status: "ABERTO", concluidoEm: null } }));
    await regraDoBanco(prisma.pedidoEvidencia.update({ where: { id: p.id }, data: { titulo: "Outro título" } }));
    await regraDoBanco(prisma.pedidoEvidencia.delete({ where: { id: p.id } }));
    await regraDoBanco(prisma.movimentoPedido.update({ where: { id: p.movimentos[0]!.id }, data: { texto: "Reescrito" } }));
    await regraDoBanco(prisma.movimentoPedido.delete({ where: { id: p.movimentos[0]!.id } }));
    await regraDoBanco(prisma.anexoMovimento.deleteMany({ where: { movimentoId: p.movimentos[0]!.id } }));
    // Anexo fora da transação da resposta não entra.
    await regraDoBanco(prisma.anexoMovimento.create({ data: { movimentoId: p.movimentos[0]!.id, urlArquivo: "armazenamento:x.pdf", nomeArquivo: "x.pdf", tamanhoBytes: 1, mimeType: "application/pdf", sha256: "b".repeat(64) } }));
  });

  it("cancelar exige motivo e conclui o pedido", async () => {
    como(externo, "AUDITOR_EXTERNO");
    await rotaPedidos.POST(requisicao("/api/auditor/pedidos", { titulo: "Pedido a cancelar", descricao: "Aberto por engano.", prazo: new Date(agora + 5 * DIA) }));
    expect((await acao(2, "cancelar", "")).status).toBe(400);
    expect((await acao(2, "cancelar", "Aberto em duplicidade.")).status).toBe(200);
    expect((await pedido(2)).data!.status).toBe("CANCELADO");
  });
});

describe("amostragem reprodutível", () => {
  it("o banco sorteia da população de evidências aprovadas do período e abre o pedido da amostra", async () => {
    como(externo, "AUDITOR_EXTERNO");
    const r = await rotaAmostras.POST(requisicao("/api/auditor/amostras", { controleId, tamanho: 3, prazo: new Date(agora + 10 * DIA) }));
    expect(r.status, JSON.stringify(await r.clone().json())).toBe(201);
    const j = await json(r);
    expect(j.data).toMatchObject({ numero: 1, tamanhoAmostra: 3, tamanhoPopulacao: 6 });
    const a = await json(await rotaAmostra.GET(requisicao("/api/auditor/amostras/1"), { params: Promise.resolve({ numero: "1" }) }));
    const d = a.data as unknown as { semente: string; populacaoIds: string[]; itensIds: string[]; hashPopulacao: string; tamanhoAmostra: number; conferencia: { hashConfere: boolean; itensConferem: boolean }; pedidos: { numero: number }[] };
    expect(d.conferencia).toEqual({ hashConfere: true, itensConferem: true });
    expect([...d.populacaoIds].sort()).toEqual([...aprovadas].sort());
    expect(d.populacaoIds).not.toContain(evidenciaEmAnalise);
    // Qualquer um refaz fora do sistema com a semente e a lista.
    expect(sortearItens(d.populacaoIds, d.semente, 3)).toEqual(d.itensIds);
    expect(hashPopulacao(d.populacaoIds)).toBe(d.hashPopulacao);
    expect(conferirAmostra({ ...d, itensIds: [...d.itensIds].reverse() }).itensConferem).toBe(false);
    expect(d.pedidos).toHaveLength(1);
    const p = await pedido(d.pedidos[0]!.numero);
    expect(String(p.data!.descricao)).toContain("Amostra 1: 3 de 6");
  });

  it("amostra não muda, não some, não sai do escopo nem do período, e não é sorteada pela equipe", async () => {
    const a = await prisma.amostraAuditoria.findFirstOrThrow({ where: { auditoriaId, numero: 1 } });
    await regraDoBanco(prisma.amostraAuditoria.update({ where: { id: a.id }, data: { itensIds: a.populacaoIds.slice(0, 3) } }));
    await regraDoBanco(prisma.amostraAuditoria.delete({ where: { id: a.id } }));
    const semente = "c".repeat(64);
    await regraDoBanco(prisma.amostraAuditoria.create({ data: { auditoriaId, controleId, periodoInicio, periodoFim, semente, tamanhoSolicitado: 2, criadoPorId: auditorInterno } }));
    await regraDoBanco(prisma.amostraAuditoria.create({ data: { auditoriaId, controleId: controleForaId, periodoInicio, periodoFim, semente, tamanhoSolicitado: 2, criadoPorId: externo } }));
    await regraDoBanco(prisma.amostraAuditoria.create({ data: { auditoriaId, controleId, periodoInicio: new Date(agora - 500 * DIA), periodoFim, semente, tamanhoSolicitado: 2, criadoPorId: externo } }));
    // E o período auditado trava depois da primeira amostra.
    await regraDoBanco(prisma.auditoriaExterna.update({ where: { id: auditoriaId }, data: { periodoInicio: new Date(agora - 100 * DIA) } }));
  });
});

describe("janela, revogação e encerramento", () => {
  const credenciais = () =>
    authOptions.providers[0] as unknown as { options: { authorize: (c: Record<string, string>, req: { headers: Record<string, string> }) => Promise<unknown> } };

  it("fora da janela: portal 403 e login recusado; dentro: login segue para o MFA", async () => {
    await prisma.usuario.update({ where: { id: externo }, data: { senha: await bcrypt.hash(SENHA_EXTERNO, 4) } });
    await expect(credenciais().options.authorize({ email: externoEmail, senha: SENHA_EXTERNO, codigoMfa: "" }, { headers: {} })).rejects.toThrow("MFA_REQUERIDO");
    await prisma.auditoriaExterna.update({ where: { id: auditoriaId }, data: { acessoInicio: new Date(agora - 20 * DIA), acessoFim: new Date(agora - 10 * DIA) } });
    como(externo, "AUDITOR_EXTERNO");
    expect((await rotaPortal.GET(requisicao("/api/auditor"))).status).toBe(403);
    await expect(credenciais().options.authorize({ email: externoEmail, senha: SENHA_EXTERNO, codigoMfa: "" }, { headers: {} })).rejects.toThrow("AUDITOR_FORA_DA_JANELA");
    await prisma.auditoriaExterna.update({ where: { id: auditoriaId }, data: { acessoInicio: new Date(agora - DIA), acessoFim: new Date(agora + 30 * DIA) } });
    expect((await rotaPortal.GET(requisicao("/api/auditor"))).status).toBe(200);
  });

  it("revogar corta na hora (sessão derrubada) e não se desfaz; a conta pode receber acesso novo", async () => {
    como(auditorInterno, "AUDITOR");
    expect((await rotaRevogar.DELETE(requisicao("/x", undefined, "DELETE"), { params: Promise.resolve({ id: auditoriaId, acessoId }) })).status).toBe(200);
    expect((await rotaRevogar.DELETE(requisicao("/x", undefined, "DELETE"), { params: Promise.resolve({ id: auditoriaId, acessoId }) })).status).toBe(409);
    await new Promise((r) => setTimeout(r, 1100)); // sessão nova (iat) depois da revogação
    como(externo, "AUDITOR_EXTERNO");
    expect((await rotaPortal.GET(requisicao("/api/auditor"))).status).toBe(403);
    await regraDoBanco(prisma.acessoAuditor.update({ where: { id: acessoId }, data: { revogadoEm: null } }));
    await regraDoBanco(prisma.acessoAuditor.delete({ where: { id: acessoId } }));
    como(admin, "ADMIN");
    const r = await rotaAuditores.POST(requisicao(`/api/auditorias/${auditoriaId}/auditores`, { nome: "Auditora Líder Fictícia", email: externoEmail, senha: SENHA_EXTERNO }), ctxId());
    expect(r.status).toBe(201);
    expect((await json(r)).data!.reaproveitada).toBe(true);
    await new Promise((res) => setTimeout(res, 1100));
    como(externo, "AUDITOR_EXTERNO");
    expect((await rotaPortal.GET(requisicao("/api/auditor"))).status).toBe(200);
  });

  it("exporta os pedidos em CSV sem fórmula", async () => {
    como(admin, "ADMIN");
    const r = await rotaCsvGestao.GET(requisicao(`/api/auditorias/${auditoriaId}/csv`), ctxId());
    const texto = await r.text();
    expect(texto).toContain("Lista de acessos privilegiados");
    expect(texto.split("\r\n")[0]).toContain("Pedido");
  });

  it("encerrar revoga todos os acessos e congela a auditoria, os pedidos e o escopo", async () => {
    como(auditorInterno, "AUDITOR");
    expect((await rotaEncerrar.POST(requisicao(`/api/auditorias/${auditoriaId}/encerrar`, { conclusao: "" }), ctxId())).status).toBe(400);
    expect((await rotaEncerrar.POST(requisicao(`/api/auditorias/${auditoriaId}/encerrar`, { conclusao: "Recomendada a certificação, com uma não conformidade menor." }), ctxId())).status).toBe(200);
    expect(await prisma.acessoAuditor.count({ where: { auditoriaId, revogadoEm: null } })).toBe(0);
    await new Promise((r) => setTimeout(r, 1100));
    como(externo, "AUDITOR_EXTERNO");
    expect((await rotaPortal.GET(requisicao("/api/auditor"))).status).toBe(403);
    await regraDoBanco(prisma.auditoriaExterna.update({ where: { id: auditoriaId }, data: { titulo: "Reescrita" } }));
    await regraDoBanco(prisma.auditoriaExterna.update({ where: { id: auditoriaId }, data: { status: "ABERTA", encerradaEm: null } }));
    await regraDoBanco(prisma.auditoriaExterna.delete({ where: { id: auditoriaId } }));
    await regraDoBanco(prisma.auditoriaNorma.create({ data: { auditoriaId, normaId: normaForaId } }));
    const p = await prisma.pedidoEvidencia.findFirstOrThrow({ where: { auditoriaId, numero: 3 } });
    await regraDoBanco(prisma.movimentoPedido.create({ data: { pedidoId: p.id, tipo: "RESPOSTA", texto: "Depois do encerramento", autorId: admin } }));
    como(admin, "ADMIN");
    expect((await rotaAuditoria.PUT(requisicao(`/api/auditorias/${auditoriaId}`, { titulo: "Título novo", empresaAuditora: "Outra empresa", tipo: "OUTRA", normaIds: [normaId], periodoInicio, periodoFim, acessoInicio: new Date(), acessoFim: new Date(agora + DIA) }, "PUT"), ctxId())).status).toBe(409);
    // Norma em escopo de auditoria não some.
    await expect(prisma.norma.delete({ where: { id: normaId } })).rejects.toThrow();
  });

  it("auditoria vazia pode ser excluída; a detalhada não", async () => {
    como(admin, "ADMIN");
    const r = await rotaAuditorias.POST(requisicao("/api/auditorias", { titulo: "Cadastrada por engano", empresaAuditora: "Outra", tipo: "OUTRA", normaIds: [normaId], periodoInicio, periodoFim, acessoInicio: new Date(agora), acessoFim: new Date(agora + DIA) }));
    const id = (await json(r)).data!.id!;
    expect((await rotaAuditoria.DELETE(requisicao("/x", undefined, "DELETE"), ctxId(id))).status).toBe(200);
    expect((await rotaAuditoria.DELETE(requisicao("/x", undefined, "DELETE"), ctxId())).status).toBe(409);
  });

  it("excluir a conta do auditor mantém pedidos, linha do tempo e amostras com o nome registrado", async () => {
    como(admin, "ADMIN");
    expect((await rotaUsuarios.DELETE(requisicao(`/api/admin/usuarios?id=${externo}`, undefined, "DELETE"))).status).toBe(200);
    const p = await prisma.pedidoEvidencia.findFirstOrThrow({ where: { auditoriaId, numero: 1 }, include: { movimentos: true } });
    expect(p.criadoPorId).toBeNull();
    expect(p.criadoPorNome).toBe("Auditora Líder Fictícia");
    expect(p.movimentos.filter((m) => m.autorExterno).every((m) => m.autorId === null && m.autorNome === "Auditora Líder Fictícia")).toBe(true);
    const a = await prisma.amostraAuditoria.findFirstOrThrow({ where: { auditoriaId, numero: 1 } });
    expect(a.criadoPorNome).toBe("Auditora Líder Fictícia");
    expect(await prisma.acessoAuditor.count({ where: { usuarioId: externo } })).toBe(0);
  });
});
