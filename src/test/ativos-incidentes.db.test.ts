/**
 * Inventário de ativos com BIA e registro de incidentes (v0.13.0), contra PostgreSQL real: BIA
 * completa com quem revisou, criticidade derivada, fornecedor oculto para USER; incidente registrado
 * por qualquer usuário com código sequencial, relator vê só o andamento e só o próprio, status que só
 * avança, prazo da LGPD que não muda, comunicações que não se desfazem, linha do tempo só de
 * acréscimos, encerramento com segregação e completude, e incidente que nunca se apaga.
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
const { codigoRegraGrc } = await import("@/lib/fornecedores-servidor");
const rotaAtivos = await import("@/app/api/ativos/route");
const rotaAtivo = await import("@/app/api/ativos/[id]/route");
const rotaIncidentes = await import("@/app/api/incidentes/route");
const rotaIncidente = await import("@/app/api/incidentes/[id]/route");
const rotaNotas = await import("@/app/api/incidentes/[id]/notas/route");
const rotaEncerrar = await import("@/app/api/incidentes/[id]/encerrar/route");
const { criarControle, criarUsuario, requisicao } = await import("./apoio-db");

let admin = "";
let auditor = "";
let usuario = "";
let outroUsuario = "";
let ativoId = "";
let incidenteId = "";
let controleId = "";

const como = (id: string) => (sessaoAtual.id = id);
const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const putIncidente = (corpo: unknown) => rotaIncidente.PUT(requisicao(`/api/incidentes/${incidenteId}`, corpo, "PUT"), ctx(incidenteId));
const encerrar = (corpo: unknown = {}) => rotaEncerrar.POST(requisicao(`/api/incidentes/${incidenteId}/encerrar`, corpo), ctx(incidenteId));
const detalheIncidente = async () => (await (await rotaIncidente.GET(requisicao(`/api/incidentes/${incidenteId}`), ctx(incidenteId))).json()).data;
const horasAtras = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();

beforeAll(async () => {
  admin = (await criarUsuario("ADMIN")).id;
  auditor = (await criarUsuario("AUDITOR")).id;
  usuario = (await criarUsuario("USER")).id;
  outroUsuario = (await criarUsuario("USER")).id;
  controleId = (await criarControle(90)).id;
});
beforeEach(() => {
  sessaoAtual.id = undefined;
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe("inventário de ativos", () => {
  it("cadastro com BIA: criticidade derivada, quem revisou, BIA incompleta recusada pelo banco", async () => {
    const f = await prisma.fornecedor.create({ data: { nome: "Nuvem Demo", servico: "IaaS", criticidade: "ALTA", responsavelEmail: "x@exemplo.test" } });
    const codigo = `SIS-${randomUUID().slice(0, 6)}`;
    const corpo = { codigo, nome: "Portal de clientes", tipo: "SISTEMA", donoEmail: "ti@exemplo.test", classificacao: "CONFIDENCIAL", dadosPessoais: true, fornecedorId: f.id, controlesIds: [controleId], bia: { rtoHoras: 4, rpoHoras: 1, impactoFinanceiro: 3, impactoOperacional: 4, impactoLegal: 3, impactoReputacional: 3 } };
    como(usuario);
    expect((await rotaAtivos.POST(requisicao("/api/ativos", corpo))).status).toBe(403);
    como(auditor);
    expect((await rotaAtivos.POST(requisicao("/api/ativos", { ...corpo, bia: { ...corpo.bia, impactoLegal: 9 } }))).status).toBe(400);
    const r = await rotaAtivos.POST(requisicao("/api/ativos", corpo));
    expect(r.status).toBe(201);
    ativoId = (await r.json()).data.id;
    expect((await rotaAtivos.POST(requisicao("/api/ativos", corpo))).status).toBe(409);
    const d = (await (await rotaAtivo.GET(requisicao(`/api/ativos/${ativoId}`), ctx(ativoId))).json()).data;
    expect(d).toMatchObject({ criticidade: "ALTA", biaVencida: false, biaRevisadaPor: expect.any(String), fornecedor: { nome: "Nuvem Demo" } });
    // USER lê o inventário, mas não vê o fornecedor nem os incidentes.
    como(usuario);
    const vistaUser = (await (await rotaAtivo.GET(requisicao(`/api/ativos/${ativoId}`), ctx(ativoId))).json()).data;
    expect(vistaUser.fornecedor).toBeUndefined();
    expect(vistaUser.incidentes).toBeUndefined();
    expect(JSON.stringify((await (await rotaAtivos.GET(requisicao("/api/ativos"))).json()).data)).not.toContain("Nuvem Demo");
    await expect(prisma.ativo.update({ where: { id: ativoId }, data: { impactoLegal: null } })).rejects.toThrow();
  });

  it("revisão da BIA: guarda antes e depois no log e recalcula a criticidade", async () => {
    como(admin);
    expect((await rotaAtivo.PUT(requisicao(`/api/ativos/${ativoId}`, { bia: { rtoHoras: 24, rpoHoras: 4, impactoFinanceiro: 5, impactoOperacional: 4, impactoLegal: 4, impactoReputacional: 5 } }, "PUT"), ctx(ativoId))).status).toBe(200);
    const log = await prisma.logAtividade.findFirst({ where: { acao: "ATIVO_BIA_REVISADA", usuarioId: admin }, orderBy: { id: "desc" } });
    expect(log?.detalhes).toMatch(/BIA de \(RTO 4 h, RPO 1 h, impactos 3\/4\/3\/3\) para \(RTO 24 h/);
    const d = (await (await rotaAtivo.GET(requisicao(`/api/ativos/${ativoId}`), ctx(ativoId))).json()).data;
    expect(d.criticidade).toBe("CRITICA");
  });
});

describe("registro de incidentes", () => {
  it("qualquer usuário registra; código sequencial; relator vê só o andamento e só o próprio", async () => {
    como(usuario);
    expect((await rotaIncidentes.POST(requisicao("/api/incidentes", { titulo: "x", descricao: "curta", categoria: "PHISHING", detectadoEm: horasAtras(1) }))).status).toBe(400);
    expect((await rotaIncidentes.POST(requisicao("/api/incidentes", { titulo: "E-mail suspeito", descricao: "Recebi e-mail pedindo a senha do portal.", categoria: "PHISHING", detectadoEm: new Date(Date.now() + 86_400_000).toISOString() }))).status).toBe(400);
    const r = await rotaIncidentes.POST(requisicao("/api/incidentes", { titulo: "E-mail suspeito com link para o portal", descricao: "Recebi e-mail pedindo a senha do portal; cliquei no link antes de perceber.", categoria: "PHISHING", severidade: "ALTA", detectadoEm: horasAtras(30), ocorridoEm: horasAtras(31), dadosPessoais: true }));
    expect(r.status).toBe(201);
    const criado = (await r.json()).data;
    incidenteId = criado.id;
    // Quem não é da gestão não recebe o código sequencial.
    expect(criado.codigo).toBeNull();
    // Relato de USER não inicia o prazo da LGPD: a suspeita fica gravada (e exigirá decisão).
    const i = await prisma.incidente.findUniqueOrThrow({ where: { id: incidenteId }, include: { registros: true } });
    expect(i.codigo).toMatch(/^INC-\d{4}-\d{4}$/);
    expect(i).toMatchObject({ dadosPessoais: false, dadosPessoaisDesde: null, dadosPessoaisRelatados: true });
    expect(i.registros[0]!.texto).toMatch(/possível envolvimento de dados pessoais/);
    const visao = await detalheIncidente();
    expect(visao).toMatchObject({ relator: true, codigo: null });
    expect(visao.registros).toBeUndefined();
    expect(visao.prazos).toBeUndefined();
    como(outroUsuario);
    expect((await rotaIncidente.GET(requisicao(`/api/incidentes/${incidenteId}`), ctx(incidenteId))).status).toBe(404);
    expect((await (await rotaIncidentes.GET(requisicao("/api/incidentes"))).json()).data).toHaveLength(0);
    expect((await putIncidente({ status: "CONTIDO" })).status).toBe(403);
    const segundo = await rotaIncidentes.POST(requisicao("/api/incidentes", { titulo: "Notebook esquecido no táxi", descricao: "Notebook corporativo com disco criptografado esquecido no táxi.", categoria: "PERDA_EQUIPAMENTO", detectadoEm: horasAtras(2) }));
    const n1 = Number(i.codigo.split("-")[2]);
    const cod2 = (await prisma.incidente.findUniqueOrThrow({ where: { id: (await segundo.json()).data.id } })).codigo;
    expect(Number(cod2.split("-")[2])).toBe(n1 + 1);
    // Limite de registros por pessoa (o registro não se apaga).
    const inundador = (await criarUsuario("USER")).id;
    como(inundador);
    const respostas = [];
    for (let k = 0; k < 11; k++) respostas.push((await rotaIncidentes.POST(requisicao("/api/incidentes", { titulo: `Teste de volume ${k}`, descricao: "Registro repetido para testar o limite.", categoria: "OUTRO", detectadoEm: horasAtras(1) }))).status);
    expect(respostas.slice(0, 10).every((s) => s === 201)).toBe(true);
    expect(respostas[10]).toBe(429);
  });

  it("gestão registra com dado pessoal e informa desde quando sabe; relato original não muda", async () => {
    como(auditor);
    const r = await rotaIncidentes.POST(requisicao("/api/incidentes", { titulo: "Backup exposto em bucket público", descricao: "Cópia do banco de clientes ficou pública por 2 dias no armazenamento de objetos.", categoria: "VAZAMENTO", severidade: "CRITICA", detectadoEm: horasAtras(72), dadosPessoais: true, dadosPessoaisDesde: horasAtras(70) }));
    expect(r.status).toBe(201);
    const j = await prisma.incidente.findUniqueOrThrow({ where: { id: (await r.json()).data.id } });
    expect(Math.abs(j.dadosPessoaisDesde!.getTime() - (Date.now() - 70 * 3_600_000))).toBeLessThan(120_000);
    const sem = await rotaIncidentes.POST(requisicao("/api/incidentes", { titulo: "Planilha enviada ao e-mail errado", descricao: "Planilha de clientes enviada a destinatário externo.", categoria: "VAZAMENTO", detectadoEm: horasAtras(50), dadosPessoais: true }));
    const k = await prisma.incidente.findUniqueOrThrow({ where: { id: (await sem.json()).data.id } });
    // Sem a data informada, vale a detecção (escolha conservadora).
    expect(k.dadosPessoaisDesde!.getTime()).toBe(k.detectadoEm.getTime());
    expect((await rotaIncidente.PUT(requisicao(`/api/incidentes/${j.id}`, { descricao: "Relato reescrito" }, "PUT"), ctx(j.id))).status).toBe(400);
    await expect(prisma.incidente.update({ where: { id: j.id }, data: { descricao: "Relato reescrito direto no banco." } })).rejects.toThrow();
  });

  it("tratamento: status avança com datas, LGPD confirmada inicia o prazo, tudo na linha do tempo", async () => {
    como(auditor);
    expect((await putIncidente({ analise: "Investigação interna: o link levava a domínio registrado na véspera." })).status).toBe(200);
    como(usuario);
    expect(JSON.stringify(await detalheIncidente())).not.toContain("Investigação interna");
    como(auditor);
    expect((await putIncidente({ status: "CONTIDO", ativosIds: [ativoId], controlesIds: [controleId], dadosPessoais: true, dadosPessoaisDesde: horasAtras(26) })).status).toBe(200);
    const d = await detalheIncidente();
    expect(d).toMatchObject({ status: "CONTIDO", relator: false, prazos: { aplicavel: true, anpd: { situacao: expect.stringMatching(/EM_AVALIACAO|ATRASADO/) } } });
    expect(d.contidoEm).not.toBeNull();
    expect(d.ativos[0].id).toBe(ativoId);
    expect(d.registros.map((r: { tipo: string }) => r.tipo)).toEqual(expect.arrayContaining(["ABERTURA", "STATUS", "LGPD", "VINCULOS"]));
    // Status não volta; o início do prazo não muda; dado pessoal não se desmarca.
    expect((await putIncidente({ status: "ABERTO" })).status).toBe(409);
    expect((await putIncidente({ dadosPessoaisDesde: horasAtras(1) })).status).toBe(409);
    expect((await putIncidente({ dadosPessoais: false })).status).toBe(409);
    // Comunicação sem risco relevante avaliado: recusada pelo banco com mensagem clara.
    const r = await putIncidente({ comunicadoAnpdEm: horasAtras(1) });
    expect(r.status).toBe(400);
    expect((await r.json()).message).toMatch(/LGPD/);
    expect((await putIncidente({ riscoRelevante: true, justificativaRisco: "Credenciais de acesso a dados de clientes expostas.", comunicadoAnpdEm: horasAtras(2), protocoloAnpd: "ANPD-2027-000123" })).status).toBe(200);
    expect((await putIncidente({ comunicadoAnpdEm: horasAtras(1) })).status).toBe(409);
    expect((await rotaNotas.POST(requisicao(`/api/incidentes/${incidenteId}/notas`, { texto: "Senha do usuário redefinida e sessões revogadas." }), ctx(incidenteId))).status).toBe(201);
  });

  it("encerramento: só resolvido, completo e por quem não registrou; depois, imutável", async () => {
    como(auditor);
    expect((await encerrar({ causaRaiz: "Ausência de MFA resistente a phishing no portal.", licoesAprendidas: "Ativar FIDO2 para o portal e treinar sobre links." })).status).toBe(409);
    expect((await putIncidente({ status: "RESOLVIDO" })).status).toBe(200);
    const faltando = await encerrar({ causaRaiz: "Ausência de MFA resistente a phishing no portal.", licoesAprendidas: "Ativar FIDO2 para o portal e treinar sobre links." });
    expect(faltando.status).toBe(400);
    expect((await faltando.json()).message).toMatch(/comunicação aos titulares/);
    expect((await putIncidente({ comunicadoTitularesEm: horasAtras(1) })).status).toBe(200);
    // Quem registrou (usuario, USER) nem tem acesso; um ADMIN que registra também não encerraria.
    expect((await prisma.logAtividade.findFirst({ where: { acao: "INCIDENTE_ATUALIZADO", usuarioId: auditor }, orderBy: { id: "desc" } }))?.detalhes).not.toMatch(/ANPD-2027|Credenciais/);
    const ok = await encerrar({ causaRaiz: "Ausência de MFA resistente a phishing no portal.", licoesAprendidas: "Ativar FIDO2 para o portal e treinar sobre links." });
    expect(ok.status).toBe(200);
    const d = await detalheIncidente();
    expect(d).toMatchObject({ status: "ENCERRADO", encerradoPor: expect.any(String), prazos: { anpd: { situacao: expect.stringMatching(/^CUMPRIDO/) } } });
    expect(d.registros.at(-1).tipo).toBe("ENCERRAMENTO");
    expect((await putIncidente({ titulo: "Título trocado depois" })).status).toBe(409);
    expect((await rotaNotas.POST(requisicao(`/api/incidentes/${incidenteId}/notas`, { texto: "Nota depois do encerramento." }), ctx(incidenteId))).status).toBe(409);
    // Ativo e controle ligados a incidente não se excluem (409, não 500).
    como(admin);
    expect((await rotaAtivo.DELETE(requisicao(`/api/ativos/${ativoId}`, undefined, "DELETE"), ctx(ativoId))).status).toBe(409);
    const rotaControle = await import("@/app/api/controles/[id]/route");
    expect((await rotaControle.DELETE(requisicao(`/api/controles/${controleId}`, undefined, "DELETE"), ctx(controleId))).status).toBe(409);
  });

  it("suspeita de dado pessoal relatada exige confirmação ou descarte antes de encerrar", async () => {
    como(usuario);
    const r = await rotaIncidentes.POST(requisicao("/api/incidentes", { titulo: "Pen drive perdido", descricao: "Perdi um pen drive que pode ter arquivos de clientes.", categoria: "PERDA_EQUIPAMENTO", detectadoEm: horasAtras(5), dadosPessoais: true }));
    const id = (await r.json()).data.id as string;
    como(auditor);
    expect((await rotaIncidente.PUT(requisicao(`/api/incidentes/${id}`, { status: "RESOLVIDO" }, "PUT"), ctx(id))).status).toBe(200);
    const enc = (corpo: unknown) => rotaEncerrar.POST(requisicao(`/api/incidentes/${id}/encerrar`, corpo), ctx(id));
    const recusado = await enc({ causaRaiz: "Pen drive sem criptografia usado fora da política.", licoesAprendidas: "Bloquear mídia removível nos notebooks." });
    expect(recusado.status).toBe(400);
    expect((await recusado.json()).message).toMatch(/dado pessoal indicado no relato/);
    expect((await rotaIncidente.PUT(requisicao(`/api/incidentes/${id}`, { descarteDadosPessoais: "Inventário do pen drive: só apresentações públicas, sem dado pessoal." }, "PUT"), ctx(id))).status).toBe(200);
    expect((await enc({ causaRaiz: "Pen drive sem criptografia usado fora da política.", licoesAprendidas: "Bloquear mídia removível nos notebooks." })).status).toBe(200);
  });

  it("o banco guarda o registro: sem apagar, sem alterar o encerrado, segregação e linha do tempo imutável", async () => {
    await expect(prisma.incidente.delete({ where: { id: incidenteId } })).rejects.toThrow(/cinco anos/);
    await expect(prisma.$executeRawUnsafe('TRUNCATE "Incidente" CASCADE')).rejects.toThrow();
    await expect(prisma.incidente.update({ where: { id: incidenteId }, data: { licoesAprendidas: "Reescrita depois." } })).rejects.toThrow();
    const reg = await prisma.registroIncidente.findFirstOrThrow({ where: { incidenteId } });
    await expect(prisma.registroIncidente.update({ where: { id: reg.id }, data: { texto: "alterado" } })).rejects.toThrow();
    await expect(prisma.registroIncidente.delete({ where: { id: reg.id } })).rejects.toThrow();
    await expect(prisma.incidenteAtivo.deleteMany({ where: { incidenteId } })).rejects.toThrow();
    // Um só registro de encerramento.
    await expect(prisma.registroIncidente.create({ data: { incidenteId, tipo: "ENCERRAMENTO", texto: "segundo encerramento", usuarioId: admin, usuarioNome: "x" } })).rejects.toThrow();
    // Aberto não vai direto para encerrado.
    const aberto = await prisma.incidente.create({ data: { codigo: `INC-2097-${String(Math.floor(Math.random() * 9000) + 1000)}`, titulo: "Teste aberto", descricao: "Incidente aberto para testar o salto.", categoria: "OUTRO", severidade: "BAIXA", responsavelEmail: "x@exemplo.test", detectadoEm: new Date(Date.now() - 3_600_000), causaRaiz: "Causa raiz de teste.", licoesAprendidas: "Lições de teste aqui.", criadoPorId: auditor } });
    await expect(prisma.incidente.update({ where: { id: aberto.id }, data: { status: "ENCERRADO", contidoEm: new Date(), resolvidoEm: new Date(), encerradoPorId: admin } })).rejects.toThrow();
    // Encerramento por quem registrou, direto no banco: recusado.
    const i = await prisma.incidente.create({ data: { codigo: `INC-2099-${String(Math.floor(Math.random() * 9000) + 1000)}`, titulo: "Teste direto", descricao: "Incidente de teste direto no banco.", categoria: "OUTRO", severidade: "BAIXA", responsavelEmail: "x@exemplo.test", detectadoEm: new Date(Date.now() - 3_600_000), status: "RESOLVIDO", contidoEm: new Date(), resolvidoEm: new Date(), causaRaiz: "Causa raiz de teste.", licoesAprendidas: "Lições de teste aqui.", criadoPorId: auditor } });
    const erro = await prisma.incidente.update({ where: { id: i.id }, data: { status: "ENCERRADO", encerradoPorId: auditor } }).catch((e: unknown) => e);
    expect(codigoRegraGrc(erro)).toBe("GR002");
    const ok = await prisma.incidente.update({ where: { id: i.id }, data: { status: "ENCERRADO", encerradoPorId: admin, encerradoEm: new Date("2000-01-01"), autoaprovacao: true } });
    expect(ok.encerradoEm!.getTime()).toBeGreaterThan(Date.now() - 60_000);
    // A marca de autoaprovação não fica quando quem encerra não é quem registrou.
    expect(ok.autoaprovacao).toBe(false);
    // Excluir o usuário que registrou só tira a referência (SET NULL), mesmo no encerrado.
    const temp = await criarUsuario("AUDITOR");
    const j = await prisma.incidente.create({ data: { codigo: `INC-2098-${String(Math.floor(Math.random() * 9000) + 1000)}`, titulo: "Teste exclusão", descricao: "Incidente para testar exclusão de usuário.", categoria: "OUTRO", severidade: "BAIXA", responsavelEmail: "x@exemplo.test", detectadoEm: new Date(Date.now() - 3_600_000), criadoPorId: temp.id } });
    await prisma.registroIncidente.create({ data: { incidenteId: j.id, tipo: "NOTA", texto: "nota", usuarioId: temp.id, usuarioNome: "x" } });
    await prisma.usuario.delete({ where: { id: temp.id } });
    expect((await prisma.incidente.findUniqueOrThrow({ where: { id: j.id } })).criadoPorId).toBeNull();
  });
});
