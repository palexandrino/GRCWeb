/**
 * Riscos de fornecedores (v0.13.0), contra PostgreSQL real: cadastro com CNPJ (numérico e
 * alfanumérico), questionário com perguntas aplicáveis pelo perfil, envio com conteúdo congelado e
 * hash, segregação (quem preenche não conclui, na aplicação e no banco), resultado nunca melhor que o
 * calculado, reavaliação pela criticidade, devolução, anexos só no rascunho com SHA-256, download
 * restrito ao fornecedor e imutabilidade da avaliação concluída.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest } from "next/server";

const sessaoAtual: { id?: string } = {};
vi.mock("next-auth/jwt", () => ({
  getToken: async () => (sessaoAtual.id ? { id: sessaoAtual.id, iat: Math.floor(Date.now() / 1000) } : null),
}));

process.env.NEXTAUTH_SECRET ??= "teste-somente-local-nao-usar-em-producao-000";
process.env.APP_ENCRYPTION_KEY ??= Buffer.alloc(32, 9).toString("base64");

const { prisma } = await import("@/lib/prisma");
const { DIRETORIO_UPLOADS } = await import("@/lib/storage");
const { codigoRegraGrc } = await import("@/lib/fornecedores-servidor");
const rotaLista = await import("@/app/api/fornecedores/route");
const rotaDetalhe = await import("@/app/api/fornecedores/[id]/route");
const rotaAvaliacao = await import("@/app/api/fornecedores/[id]/avaliacao/route");
const rotaAcao = await import("@/app/api/fornecedores/[id]/avaliacao/[acao]/route");
const rotaAnexos = await import("@/app/api/fornecedores/[id]/avaliacao/anexos/route");
const rotaAnexo = await import("@/app/api/fornecedores/[id]/anexos/[anexoId]/route");
const rotaAvaliacaoNumero = await import("@/app/api/fornecedores/[id]/avaliacoes/[numero]/route");
const { criarControle, criarUsuario, requisicao } = await import("./apoio-db");

let admin = "";
let admin2 = "";
let auditor = "";
let usuario = "";
let fornecedorId = "";
let outroFornecedorId = "";
let anexoId = "";

const como = (id: string) => (sessaoAtual.id = id);
const ctx = (id = fornecedorId) => ({ params: Promise.resolve({ id }) });
const acao = (nome: string, corpo?: unknown, id = fornecedorId) => rotaAcao.POST(requisicao(`/api/fornecedores/${id}/avaliacao/${nome}`, corpo ?? {}), { params: Promise.resolve({ id, acao: nome }) });
const detalhe = async (id = fornecedorId) => (await (await rotaDetalhe.GET(requisicao(`/api/fornecedores/${id}`), ctx(id))).json()).data;
const putRespostas = (respostas: unknown) => rotaAvaliacao.PUT(requisicao(`/api/fornecedores/${fornecedorId}/avaliacao`, { respostas }, "PUT"), ctx());

function upload(nome: string, conteudo: Buffer | string, id = fornecedorId) {
  const form = new FormData();
  form.append("arquivo", new File([typeof conteudo === "string" ? conteudo : new Uint8Array(conteudo)], nome));
  form.append("descricao", "Relatório SOC 2 Tipo II de 2026");
  return rotaAnexos.POST(new NextRequest(`http://localhost/api/fornecedores/${id}/avaliacao/anexos`, { method: "POST", body: form }), ctx(id));
}

// Respostas completas para um fornecedor com acesso a sistemas e dados pessoais (sem sensíveis nem cartão).
const TODAS_SIM = Object.fromEntries(["G1", "G2", "G3", "C1", "C2", "A1", "A2", "P1", "P2", "P3", "P4", "L1", "L2"].map((k) => [k, { resposta: "SIM" }]));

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

describe("riscos de fornecedores", () => {
  it("cadastro: só ADMIN e AUDITOR, CNPJ conferido (numérico e alfanumérico), único, e sensível exige pessoal", async () => {
    const controle = await criarControle(365);
    const corpo = { nome: "Nuvem Exemplo Ltda", servico: "Hospedagem do portal de clientes", criticidade: "ALTA", acessoSistemas: true, dadosPessoais: true, responsavelEmail: "compras@exemplo.test", controlesIds: [controle.id] };
    como(usuario);
    expect((await rotaLista.POST(requisicao("/api/fornecedores", corpo))).status).toBe(403);
    expect((await rotaLista.GET(requisicao("/api/fornecedores"))).status).toBe(403);
    como(auditor);
    expect((await rotaLista.POST(requisicao("/api/fornecedores", { ...corpo, documento: "11.222.333/0001-80" }))).status).toBe(400);
    expect((await rotaLista.POST(requisicao("/api/fornecedores", { ...corpo, dadosPessoais: false, dadosSensiveis: true }))).status).toBe(400);
    const r = await rotaLista.POST(requisicao("/api/fornecedores", { ...corpo, documento: "12.abc.345/01de-35" }));
    expect(r.status).toBe(201);
    fornecedorId = (await r.json()).data.id;
    expect((await prisma.fornecedor.findUniqueOrThrow({ where: { id: fornecedorId } })).documento).toBe("12ABC34501DE35");
    expect((await rotaLista.POST(requisicao("/api/fornecedores", { ...corpo, documento: "12ABC34501DE35" }))).status).toBe(409);
    const outro = await rotaLista.POST(requisicao("/api/fornecedores", { ...corpo, nome: "Outro Fornecedor SA", documento: "11.222.333/0001-81" }));
    expect(outro.status).toBe(201);
    outroFornecedorId = (await outro.json()).data.id;
    const lista = (await (await rotaLista.GET(requisicao("/api/fornecedores"))).json()).data;
    expect(lista.find((f: { id: string }) => f.id === fornecedorId)).toMatchObject({ reavaliacaoVencida: true, ultima: null });
  });

  it("rascunho: perguntas pelo perfil, pergunta desconhecida recusada, envio exige tudo respondido", async () => {
    como(auditor);
    expect((await rotaAvaliacao.POST(requisicao(`/api/fornecedores/${fornecedorId}/avaliacao`, {}), ctx())).status).toBe(201);
    expect((await rotaAvaliacao.POST(requisicao(`/api/fornecedores/${fornecedorId}/avaliacao`, {}), ctx())).status).toBe(409);
    const d = await detalhe();
    const ids = d.aberta.perguntas.map((p: { id: string }) => p.id);
    expect(ids).toContain("A1");
    expect(ids).toContain("L1");
    expect(ids).not.toContain("L3");
    expect(ids).not.toContain("K1");
    expect((await putRespostas({ Z9: { resposta: "SIM" } })).status).toBe(400);
    // Pergunta crítica não aceita "Não se aplica"; "Não" exige observação.
    expect((await putRespostas({ ...TODAS_SIM, C1: { resposta: "NA", observacao: "Sem contrato formal" }, P4: { resposta: "NAO" } })).status).toBe(200);
    const r = await acao("enviar");
    expect(r.status).toBe(400);
    expect((await r.json()).message).toMatch(/C1, P4/);
  });

  it("anexos: só no rascunho, com SHA-256; quem anexa vira autor", async () => {
    como(admin);
    const r = await upload("soc2.pdf", Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.from(randomUUID())]));
    expect(r.status).toBe(201);
    anexoId = (await r.json()).data.id;
    expect((await upload("falso.pdf", "isto não é um pdf")).status).toBe(400);
    const a = await prisma.avaliacaoFornecedor.findFirstOrThrow({ where: { fornecedorId, status: "RASCUNHO" } });
    expect(a.autoresIds).toEqual([auditor, admin]);
    // Download só pelo fornecedor dono da avaliação.
    expect((await rotaAnexo.GET(requisicao(`/api/fornecedores/${outroFornecedorId}/anexos/${anexoId}`), { params: Promise.resolve({ id: outroFornecedorId, anexoId }) })).status).toBe(404);
    const baixado = await rotaAnexo.GET(requisicao(`/api/fornecedores/${fornecedorId}/anexos/${anexoId}`), { params: Promise.resolve({ id: fornecedorId, anexoId }) });
    expect(baixado.status).toBe(200);
    expect(baixado.headers.get("content-type")).toBe("application/pdf");
  });

  it("envio congela o conteúdo com hash; em análise nada muda; autor não conclui; resultado não melhora o calculado", async () => {
    como(auditor);
    expect((await putRespostas({ ...TODAS_SIM, P4: { resposta: "PARCIAL", observacao: "Sem avaliação formal dos subcontratados" } })).status).toBe(200);
    const r = await acao("enviar");
    expect(r.status).toBe(200);
    const enviado = (await r.json()).data;
    expect(enviado).toMatchObject({ status: "EM_ANALISE", sugestao: "APTO" });
    expect(enviado.pontuacao).toBeGreaterThanOrEqual(95);
    const d = await detalhe();
    expect(d.aberta).toMatchObject({ status: "EM_ANALISE", hashConfere: true, hash: enviado.hash });
    expect(d.aberta.conteudo.anexos[0]).toMatchObject({ nomeArquivo: "soc2.pdf" });
    expect((await putRespostas(TODAS_SIM)).status).toBe(409);
    expect((await upload("outro.pdf", Buffer.from("%PDF-1.4\nx"))).status).toBe(409);
    // No banco: em análise, as respostas não mudam.
    const a = await prisma.avaliacaoFornecedor.findFirstOrThrow({ where: { fornecedorId, status: "EM_ANALISE" } });
    await expect(prisma.avaliacaoFornecedor.update({ where: { id: a.id }, data: { respostas: {} } })).rejects.toThrow();
    // Autores (auditor preencheu, admin anexou) não concluem.
    expect((await acao("concluir", { hash: enviado.hash, resultado: "APTO", parecer: "Controles adequados ao serviço." })).status).toBe(403);
    como(admin);
    expect((await acao("concluir", { hash: enviado.hash, resultado: "APTO", parecer: "Controles adequados ao serviço." })).status).toBe(403);
    como(admin2);
    expect((await acao("concluir", { hash: "0".repeat(64), resultado: "APTO", parecer: "Controles adequados ao serviço." })).status).toBe(409);
    const ok = await acao("concluir", { hash: enviado.hash, resultado: "APTO_COM_RESSALVAS", parecer: "Apto, com a ressalva de formalizar a avaliação dos subcontratados." });
    expect(ok.status).toBe(200);
    const concluida = (await ok.json()).data;
    // Criticidade ALTA com ressalvas: no máximo 180 dias.
    const dias = Math.round((new Date(concluida.proximaAvaliacao).getTime() - new Date(concluida.concluidoEm).getTime()) / 86_400_000);
    expect(dias).toBe(180);
    const lista = (await (await rotaLista.GET(requisicao("/api/fornecedores"))).json()).data;
    expect(lista.find((f: { id: string }) => f.id === fornecedorId)).toMatchObject({ reavaliacaoVencida: false, ultima: { resultado: "APTO_COM_RESSALVAS" }, aberta: null });
    const vista = (await (await rotaAvaliacaoNumero.GET(requisicao(`/api/fornecedores/${fornecedorId}/avaliacoes/1`), { params: Promise.resolve({ id: fornecedorId, numero: "1" }) })).json()).data;
    expect(vista).toMatchObject({ resultado: "APTO_COM_RESSALVAS", hashConfere: true, concluidoPor: expect.any(String) });
  });

  it("reavaliação: copia as respostas, devolução volta ao rascunho sem o conteúdo, não apto limita a 90 dias", async () => {
    como(admin);
    expect((await rotaAvaliacao.POST(requisicao(`/api/fornecedores/${fornecedorId}/avaliacao`, {}), ctx())).status).toBe(201);
    const d = await detalhe();
    expect(d.aberta.respostas.P4.resposta).toBe("PARCIAL");
    expect((await putRespostas({ ...TODAS_SIM, C2: { resposta: "NAO", observacao: "Contrato sem prazo de comunicação de incidentes" } })).status).toBe(200);
    const enviado = (await (await acao("enviar")).json()).data;
    expect(enviado.sugestao).toBe("NAO_APTO");
    como(auditor);
    expect((await acao("devolver", { motivo: "curto" })).status).toBe(400);
    expect((await acao("devolver", { motivo: "Falta anexar o contrato vigente." })).status).toBe(200);
    const a = await prisma.avaliacaoFornecedor.findFirstOrThrow({ where: { fornecedorId, status: "RASCUNHO" } });
    expect(a).toMatchObject({ conteudo: null, hash: null, sugestao: null });
    como(admin);
    const reenviado = (await (await acao("enviar")).json()).data;
    como(auditor);
    // admin é autor desta; o auditor não preencheu nada nela.
    expect((await acao("concluir", { hash: reenviado.hash, resultado: "APTO", parecer: "Tentativa de aprovar melhor que o calculado." })).status).toBe(400);
    const ok = await acao("concluir", { hash: reenviado.hash, resultado: "NAO_APTO", parecer: "Contrato precisa de aditivo com prazo de comunicação de incidentes." });
    expect(ok.status).toBe(200);
    const c = (await ok.json()).data;
    expect(Math.round((new Date(c.proximaAvaliacao).getTime() - new Date(c.concluidoEm).getTime()) / 86_400_000)).toBe(90);
  });

  it("achado da revisão: quem muda o perfil com avaliação aberta vira autor; em análise, o perfil não muda; quem envia não conclui", async () => {
    como(auditor);
    const r = await rotaLista.POST(requisicao("/api/fornecedores", { nome: "Gateway Cartões Demo", servico: "Captura de pagamentos com cartão", criticidade: "CRITICA", dadosCartao: true, responsavelEmail: "pagamentos@exemplo.test" }));
    const fid = (await r.json()).data.id as string;
    const todas = Object.fromEntries(["G1", "G2", "G3", "C1", "C2", "P1", "P2", "P3", "P4"].map((k) => [k, { resposta: "SIM" }]));
    expect((await rotaAvaliacao.POST(requisicao(`/api/fornecedores/${fid}/avaliacao`, {}), ctx(fid))).status).toBe(201);
    expect((await rotaAvaliacao.PUT(requisicao(`/api/fornecedores/${fid}/avaliacao`, { respostas: { ...todas, K1: { resposta: "NAO", observacao: "Sem AOC PCI DSS vigente" } } }, "PUT"), ctx(fid))).status).toBe(200);
    // ADMIN que não preencheu tira "dados de cartão" do perfil (a pergunta crítica K1 sairia da conta)...
    como(admin);
    expect((await rotaDetalhe.PUT(requisicao(`/api/fornecedores/${fid}`, { dadosCartao: false, criticidade: "BAIXA" }, "PUT"), ctx(fid))).status).toBe(200);
    // ...e vira autor: não conclui. O K1 fica no conteúdo, como resposta fora do perfil.
    const enviado = (await (await acao("enviar", {}, fid)).json()).data;
    expect(enviado.sugestao).toBe("APTO");
    const a = await prisma.avaliacaoFornecedor.findFirstOrThrow({ where: { fornecedorId: fid } });
    expect(a.autoresIds).toEqual([auditor, admin]);
    expect((a.conteudo as { foraDoPerfil: { id: string; resposta: string }[] }).foraDoPerfil).toEqual([{ id: "K1", resposta: "NAO", observacao: "Sem AOC PCI DSS vigente" }]);
    expect((await acao("concluir", { hash: enviado.hash, resultado: "APTO", parecer: "Tentativa de aprovar depois de mudar o perfil." }, fid)).status).toBe(403);
    // Em análise, o perfil não muda (nem por outro ADMIN).
    como(admin2);
    expect((await rotaDetalhe.PUT(requisicao(`/api/fornecedores/${fid}`, { dadosCartao: true }, "PUT"), ctx(fid))).status).toBe(409);
    // Devolvida, a avaliação enviada não se descarta (o número e o hash ficam no registro).
    expect((await acao("devolver", { motivo: "Perfil alterado durante o preenchimento: revisar K1." }, fid)).status).toBe(200);
    expect((await prisma.avaliacaoFornecedor.findFirstOrThrow({ where: { fornecedorId: fid } })).motivoDevolucao).toMatch(/revisar K1/);
    expect((await prisma.logAtividade.findFirst({ where: { acao: "FORNECEDOR_AVALIACAO_DEVOLVIDA", usuarioId: admin2 }, orderBy: { id: "desc" } }))?.detalhes).not.toMatch(/revisar K1/);
    expect((await rotaAvaliacao.DELETE(requisicao(`/api/fornecedores/${fid}/avaliacao`, undefined, "DELETE"), ctx(fid))).status).toBe(409);
    // Quem reenvia vira autor: admin2 envia e não conclui; auditor e admin também não.
    expect((await acao("enviar", {}, fid)).status).toBe(200);
    const h = (await prisma.avaliacaoFornecedor.findFirstOrThrow({ where: { fornecedorId: fid } })).hash!;
    expect((await acao("concluir", { hash: h, resultado: "APTO", parecer: "Quem enviou tentando concluir." }, fid)).status).toBe(403);
  });

  it("o banco impõe segregação, resultado e imutabilidade, mesmo com escrita direta", async () => {
    const f = await prisma.fornecedor.create({ data: { nome: "Fornecedor do banco", servico: "Teste direto", criticidade: "MEDIA", responsavelEmail: "x@exemplo.test" } });
    const a = await prisma.avaliacaoFornecedor.create({ data: { fornecedorId: f.id, numero: 1, questionario: "tprm-v1", autoresIds: [auditor] } });
    await expect(prisma.avaliacaoFornecedor.update({ where: { id: a.id }, data: { autoresIds: [] } })).rejects.toThrow();
    // Quem envia precisa estar entre os autores.
    await expect(prisma.avaliacaoFornecedor.update({ where: { id: a.id }, data: { status: "EM_ANALISE", conteudo: { x: 1 }, hash: "a".repeat(64), pontuacao: 50, sugestao: "NAO_APTO", enviadoPorId: admin2 } })).rejects.toThrow();
    await prisma.avaliacaoFornecedor.update({ where: { id: a.id }, data: { status: "EM_ANALISE", conteudo: { x: 1 }, hash: "a".repeat(64), pontuacao: 50, sugestao: "NAO_APTO", enviadoPorId: auditor } });
    // Em análise, nada muda (nem quem enviou, nem a marca de autoaprovação).
    await expect(prisma.avaliacaoFornecedor.update({ where: { id: a.id }, data: { autoaprovacao: true } })).rejects.toThrow();
    await expect(prisma.avaliacaoFornecedor.update({ where: { id: a.id }, data: { enviadoPorId: admin } })).rejects.toThrow();
    const futuro = new Date(Date.now() + 90 * 86_400_000);
    const erro = await prisma.avaliacaoFornecedor.update({ where: { id: a.id }, data: { status: "CONCLUIDA", resultado: "NAO_APTO", parecer: "Parecer do próprio autor.", proximaAvaliacao: futuro, concluidoPorId: auditor } }).catch((e: unknown) => e);
    expect(codigoRegraGrc(erro)).toBe("GR001");
    await expect(prisma.avaliacaoFornecedor.update({ where: { id: a.id }, data: { status: "CONCLUIDA", resultado: "APTO", parecer: "Melhor que o calculado.", proximaAvaliacao: futuro, concluidoPorId: admin } })).rejects.toThrow();
    await expect(prisma.avaliacaoFornecedor.update({ where: { id: a.id }, data: { status: "CONCLUIDA", resultado: "NAO_APTO", parecer: "Próxima no passado.", proximaAvaliacao: new Date("2000-01-01"), concluidoPorId: admin } })).rejects.toThrow();
    const c = await prisma.avaliacaoFornecedor.update({ where: { id: a.id }, data: { status: "CONCLUIDA", resultado: "NAO_APTO", parecer: "Parecer de quem não preencheu.", proximaAvaliacao: futuro, concluidoPorId: admin, concluidoEm: new Date("2000-01-01") } });
    expect(c.concluidoEm!.getTime()).toBeGreaterThan(Date.now() - 60_000);
    await expect(prisma.avaliacaoFornecedor.update({ where: { id: a.id }, data: { parecer: "Parecer trocado depois." } })).rejects.toThrow();
    await expect(prisma.avaliacaoFornecedor.delete({ where: { id: a.id } })).rejects.toThrow();
    // Rascunho que já foi enviado uma vez não se apaga.
    const b = await prisma.avaliacaoFornecedor.create({ data: { fornecedorId: f.id, numero: 2, questionario: "tprm-v1", autoresIds: [auditor] } });
    await prisma.avaliacaoFornecedor.update({ where: { id: b.id }, data: { status: "EM_ANALISE", conteudo: { y: 1 }, hash: "c".repeat(64), pontuacao: 10, sugestao: "NAO_APTO", enviadoPorId: auditor } });
    await prisma.avaliacaoFornecedor.update({ where: { id: b.id }, data: { status: "RASCUNHO", motivoDevolucao: "Faltou o contrato vigente." } });
    await expect(prisma.avaliacaoFornecedor.delete({ where: { id: b.id } })).rejects.toThrow();
    await expect(prisma.$executeRawUnsafe('TRUNCATE "AvaliacaoFornecedor" CASCADE')).rejects.toThrow(/truncad/);
    // Anexo de avaliação concluída não entra nem sai.
    await expect(prisma.anexoAvaliacao.create({ data: { avaliacaoId: a.id, urlArquivo: "armazenamento:x.pdf", nomeArquivo: "x.pdf", tamanhoBytes: 1, mimeType: "application/pdf", sha256: "b".repeat(64) } })).rejects.toThrow();
    const anexoConcluido = await prisma.anexoAvaliacao.findUniqueOrThrow({ where: { id: anexoId } });
    await expect(prisma.anexoAvaliacao.delete({ where: { id: anexoConcluido.id } })).rejects.toThrow();
  });

  it("arquivo adulterado no armazenamento não sai; fornecedor avaliado não se exclui", async () => {
    const anexo = await prisma.anexoAvaliacao.findUniqueOrThrow({ where: { id: anexoId } });
    await writeFile(path.join(DIRETORIO_UPLOADS, anexo.urlArquivo.replace("armazenamento:", "")), "%PDF-1.7\nadulterado");
    como(auditor);
    expect((await rotaAnexo.GET(requisicao(`/api/fornecedores/${fornecedorId}/anexos/${anexoId}`), { params: Promise.resolve({ id: fornecedorId, anexoId }) })).status).toBe(409);
    como(admin);
    expect((await rotaDetalhe.DELETE(requisicao(`/api/fornecedores/${fornecedorId}`, undefined, "DELETE"), ctx())).status).toBe(409);
    expect((await rotaDetalhe.DELETE(requisicao(`/api/fornecedores/${outroFornecedorId}`, undefined, "DELETE"), ctx(outroFornecedorId))).status).toBe(204);
    // Encerrar: o log guarda o que mudou e o fornecedor sai da reavaliação.
    expect((await rotaDetalhe.PUT(requisicao(`/api/fornecedores/${fornecedorId}`, { ativo: false, criticidade: "CRITICA" }, "PUT"), ctx())).status).toBe(200);
    expect((await prisma.logAtividade.findFirst({ where: { acao: "FORNECEDOR_ATUALIZADO", usuarioId: admin }, orderBy: { id: "desc" } }))?.detalhes).toMatch(/criticidade de "ALTA" para "CRITICA"; encerrado/);
    expect((await rotaAvaliacao.POST(requisicao(`/api/fornecedores/${fornecedorId}/avaliacao`, {}), ctx())).status).toBe(409);
  });
});
