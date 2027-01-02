// src/app/api/incidentes/[id]/route.ts
//
// GET: ADMIN e AUDITOR veem o incidente inteiro (prazos da LGPD, vínculos, linha do tempo); quem o
// registrou vê só o andamento; os demais recebem 404. PUT: tratamento (ADMIN e AUDITOR) — status,
// datas, LGPD, causa raiz, lições e vínculos —, cada mudança registrada na linha do tempo. Não há
// DELETE: o registro é guardado por no mínimo cinco anos (e o banco recusa).
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, LEITURA, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { incidenteAtualizarSchema, ROTULO_STATUS_INCIDENTE, type StatusIncidente } from "@/lib/incidentes";
import { codigoRegraGrc } from "@/lib/fornecedores-servidor";
import { agoraDoBanco, mensagemRestricao, travarIncidente, visaoDaGestao, visaoDoRelator } from "@/lib/incidentes-servidor";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };
const naoEncontrado = () => NextResponse.json({ success: false, message: "Incidente não encontrado." }, { status: 404 });

class Recusa extends Error {
  constructor(readonly status: number, mensagem: string) {
    super(mensagem);
  }
}

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();
  const gestao = GESTAO.includes(sessao.usuario.role);
  try {
    const i = await prisma.incidente.findUnique({
      where: { id: id.data },
      include: {
        criadoPor: { select: { nome: true } },
        encerradoPor: { select: { nome: true } },
        ativos: { select: { ativo: { select: { id: true, codigo: true, nome: true } } } },
        riscos: { select: { risco: { select: { id: true, titulo: true } } } },
        controles: { select: { controle: { select: { id: true, nome: true } } } },
        registros: { orderBy: { criadoEm: "asc" }, select: { id: true, tipo: true, texto: true, usuarioNome: true, criadoEm: true } },
      },
    });
    // Sem ser da gestão nem quem registrou, o incidente não existe para esta pessoa.
    if (!i || (!gestao && i.criadoPorId !== sessao.usuario.id)) return naoEncontrado();
    if (!gestao) return NextResponse.json({ success: true, data: visaoDoRelator(i) });
    const { ativos, riscos, controles, registros, ...resto } = i;
    return NextResponse.json({
      success: true,
      data: { ...visaoDaGestao(resto, await agoraDoBanco(prisma)), souCriador: i.criadoPorId === sessao.usuario.id, ativos: ativos.map((x) => x.ativo), riscos: riscos.map((x) => x.risco), controles: controles.map((x) => x.controle), registros },
    });
  } catch (erro) {
    return erroInterno("GET /api/incidentes/:id", erro, "Erro ao buscar o incidente.");
  }
}

// Horário de Brasília (UTC−3 fixo) na linha do tempo, que é lida por pessoas.
const dataCurta = (d: Date | null | undefined) => (d ? `${new Date(d.getTime() - 3 * 3_600_000).toISOString().replace("T", " ").slice(0, 16)} (Brasília)` : "vazio");
const CAMPOS_LGPD = new Set(["dadosPessoais", "dadosPessoaisDesde", "descarteDadosPessoais", "riscoRelevante", "justificativaRisco", "prazoEmDobro", "comunicadoAnpdEm", "protocoloAnpd", "comunicadoTitularesEm"]);
const TEXTOS_LONGOS = new Set(["analise", "justificativaRisco", "descarteDadosPessoais", "causaRaiz", "licoesAprendidas"]);
const ROTULOS: Record<string, string> = {
  titulo: "título", analise: "análise da equipe", descarteDadosPessoais: "descarte do dado pessoal relatado", categoria: "categoria", severidade: "severidade", responsavelEmail: "responsável", ocorridoEm: "ocorrência", detectadoEm: "detecção",
  contidoEm: "contenção", resolvidoEm: "resolução", dadosPessoais: "dados pessoais afetados", dadosPessoaisDesde: "ciência do dado pessoal afetado (início do prazo)",
  riscoRelevante: "risco relevante aos titulares", justificativaRisco: "justificativa da avaliação de risco", prazoEmDobro: "prazo em dobro (pequeno porte)",
  comunicadoAnpdEm: "comunicação à ANPD", protocoloAnpd: "protocolo na ANPD", comunicadoTitularesEm: "comunicação aos titulares", causaRaiz: "causa raiz", licoesAprendidas: "lições aprendidas",
};

function descrever(campo: string, velho: unknown, novo: unknown): string {
  const rotulo = ROTULOS[campo] ?? campo;
  if (TEXTOS_LONGOS.has(campo)) return `${rotulo} (texto atualizado)`;
  const fmt = (v: unknown) => (v instanceof Date ? dataCurta(v) : v === null || v === undefined ? "vazio" : typeof v === "boolean" ? (v ? "sim" : "não") : `"${String(v).slice(0, 120)}"`);
  return `${rotulo}: de ${fmt(velho)} para ${fmt(novo)}`;
}

export async function PUT(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();
  const v = incidenteAtualizarSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  const { ativosIds, riscosIds, controlesIds, ...dados } = v.data;
  try {
    const r = await prisma.$transaction(async (tx) => {
      if (!(await travarIncidente(tx, id.data))) return null;
      const antes = await tx.incidente.findUniqueOrThrow({ where: { id: id.data }, include: { ativos: true, riscos: true, controles: true } });
      if (antes.status === "ENCERRADO") throw new Recusa(409, "Incidente encerrado não pode ser alterado.");
      const agora = await agoraDoBanco(tx);
      const futuro = (d: Date | null | undefined) => !!d && d.getTime() > agora.getTime() + 5 * 60_000;
      if ([dados.ocorridoEm, dados.detectadoEm, dados.contidoEm, dados.resolvidoEm, dados.dadosPessoaisDesde, dados.comunicadoAnpdEm, dados.comunicadoTitularesEm].some(futuro)) throw new Recusa(400, "Nenhuma data do incidente pode estar no futuro.");

      // Datas padrão ao avançar o status e ao confirmar dado pessoal (relógio do banco).
      const data: Record<string, unknown> = { ...dados };
      const status = (dados.status ?? antes.status) as StatusIncidente;
      if (status !== "ABERTO" && (data.contidoEm ?? antes.contidoEm) == null) data.contidoEm = agora;
      if (status === "RESOLVIDO" && (data.resolvidoEm ?? antes.resolvidoEm) == null) data.resolvidoEm = agora;
      if (dados.dadosPessoais === true && !antes.dadosPessoais && data.dadosPessoaisDesde == null) data.dadosPessoaisDesde = agora;
      if (antes.dadosPessoais && dados.dadosPessoais === false) throw new Recusa(409, "Dado pessoal afetado não se desmarca: se não houve risco relevante, registre isso com a justificativa.");
      // Confirmar o dado pessoal invalida um descarte anterior; descartar exige não estar confirmado.
      if (dados.dadosPessoais === true) data.descarteDadosPessoais = null;
      else if (dados.descarteDadosPessoais && antes.dadosPessoais) throw new Recusa(409, "O dado pessoal já foi confirmado: não há o que descartar.");

      const registros: { tipo: "STATUS" | "LGPD" | "ATUALIZACAO" | "VINCULOS"; texto: string }[] = [];
      const lgpd: string[] = [];
      const gerais: string[] = [];
      const alterados: string[] = [];
      for (const [k, novo] of Object.entries(data)) {
        if (novo === undefined || k === "status") continue;
        const velho = (antes as Record<string, unknown>)[k];
        const igual = velho instanceof Date && novo instanceof Date ? velho.getTime() === novo.getTime() : velho === novo;
        if (igual) continue;
        (CAMPOS_LGPD.has(k) ? lgpd : gerais).push(descrever(k, velho, novo));
        alterados.push(ROTULOS[k] ?? k);
      }
      if (dados.status && dados.status !== antes.status) registros.push({ tipo: "STATUS", texto: `Status: ${ROTULO_STATUS_INCIDENTE[antes.status as StatusIncidente]} → ${ROTULO_STATUS_INCIDENTE[dados.status]}.` });
      if (lgpd.length) registros.push({ tipo: "LGPD", texto: `LGPD: ${lgpd.join("; ")}.` });
      if (gerais.length) registros.push({ tipo: "ATUALIZACAO", texto: `Atualização: ${gerais.join("; ")}.` });

      const vinculos: string[] = [];
      const substituir = async (lista: string[] | undefined, rotulo: string, contar: (ids: string[]) => Promise<number>, atuais: string[], apagar: () => Promise<unknown>, criar: (ids: string[]) => Promise<unknown>) => {
        if (!lista) return;
        const unicos = [...new Set(lista)];
        if (unicos.length && (await contar(unicos)) !== unicos.length) throw new Recusa(400, `Algum ${rotulo} informado não existe.`);
        const atuaisSet = new Set(atuais);
        if (unicos.length === atuaisSet.size && unicos.every((x) => atuaisSet.has(x))) return;
        await apagar();
        if (unicos.length) await criar(unicos);
        vinculos.push(`${rotulo}s: ${unicos.length}`);
      };
      await substituir(ativosIds, "ativo", (ids) => tx.ativo.count({ where: { id: { in: ids } } }), antes.ativos.map((x) => x.ativoId), () => tx.incidenteAtivo.deleteMany({ where: { incidenteId: id.data } }), (ids) => tx.incidenteAtivo.createMany({ data: ids.map((ativoId) => ({ incidenteId: id.data, ativoId })) }));
      await substituir(riscosIds, "risco", (ids) => tx.risco.count({ where: { id: { in: ids } } }), antes.riscos.map((x) => x.riscoId), () => tx.incidenteRisco.deleteMany({ where: { incidenteId: id.data } }), (ids) => tx.incidenteRisco.createMany({ data: ids.map((riscoId) => ({ incidenteId: id.data, riscoId })) }));
      await substituir(controlesIds, "controle", (ids) => tx.controle.count({ where: { id: { in: ids } } }), antes.controles.map((x) => x.controleId), () => tx.incidenteControle.deleteMany({ where: { incidenteId: id.data } }), (ids) => tx.incidenteControle.createMany({ data: ids.map((controleId) => ({ incidenteId: id.data, controleId })) }));
      if (vinculos.length) registros.push({ tipo: "VINCULOS", texto: `Vínculos atualizados (${vinculos.join(", ")}).` });

      const i = await tx.incidente.update({ where: { id: id.data }, data: { ...data, atualizadoEm: agora }, select: { id: true, codigo: true, status: true } });
      for (const reg of registros) await tx.registroIncidente.create({ data: { incidenteId: id.data, tipo: reg.tipo, texto: reg.texto.slice(0, 8000), usuarioId: sessao.usuario.id, usuarioNome: sessao.usuario.nome } });
      // No log (que não se apaga), só o que mudou; os valores ficam na linha do tempo do incidente.
      const campos = [...(dados.status && dados.status !== antes.status ? ["status"] : []), ...alterados, ...(vinculos.length ? ["vínculos"] : [])];
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "INCIDENTE_ATUALIZADO", detalhes: `Atualizou o incidente ${i.codigo}: ${campos.length ? campos.join(", ") : "sem mudança efetiva"}.`.slice(0, 2000), ip: obterIp(req) } });
      return i;
    });
    if (!r) return naoEncontrado();
    return NextResponse.json({ success: true, data: r });
  } catch (erro: unknown) {
    if (erro instanceof Recusa) return NextResponse.json({ success: false, message: erro.message }, { status: erro.status });
    const msg = mensagemRestricao(erro);
    if (msg) return erroValidacao(msg);
    if ((erro as { code?: string })?.code === "P2003") return erroValidacao("Algum ativo, risco ou controle informado deixou de existir. Atualize a página.");
    if (codigoRegraGrc(erro)) return NextResponse.json({ success: false, message: "A alteração foi recusada pelas regras do registro de incidentes (status não volta, comunicação registrada não muda, início do prazo da LGPD não muda)." }, { status: 409 });
    return erroInterno("PUT /api/incidentes/:id", erro, "Erro ao atualizar o incidente.");
  }
}
