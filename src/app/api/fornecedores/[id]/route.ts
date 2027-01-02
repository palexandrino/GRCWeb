// src/app/api/fornecedores/[id]/route.ts
//
// GET: fornecedor com riscos, controles, ativos, histórico de avaliações e a avaliação aberta (com as
// perguntas aplicáveis, as respostas, os anexos e o cálculo; em análise, o conteúdo congelado e o
// hash conferido). PUT: dados e vínculos, com o valor antigo e o novo no log. DELETE: só fornecedor
// sem nenhuma avaliação (ADMIN). Tudo só para ADMIN e AUDITOR.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, ADMIN, GESTAO, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { calcular, fornecedorAtualizarSchema, MSG_SENSIVEL, perguntasAplicaveis, type Respostas } from "@/lib/fornecedores";
import { agoraDoBanco, hashConfereOuNulo, travarAvaliacaoAberta, travarFornecedor } from "@/lib/fornecedores-servidor";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };
const naoEncontrado = () => NextResponse.json({ success: false, message: "Fornecedor não encontrado." }, { status: 404 });

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();
  try {
    const f = await prisma.fornecedor.findUnique({
      where: { id: id.data },
      include: {
        riscos: { select: { risco: { select: { id: true, titulo: true } } } },
        controles: { select: { controle: { select: { id: true, nome: true } } } },
        ativos: { select: { id: true, codigo: true, nome: true } },
        avaliacoes: {
          orderBy: { numero: "desc" },
          select: {
            id: true, numero: true, status: true, questionario: true, pontuacao: true, sugestao: true, resultado: true, parecer: true, proximaAvaliacao: true,
            autoaprovacao: true, enviadoEm: true, concluidoEm: true, hash: true, enviadaAlgumaVez: true, motivoDevolucao: true,
            concluidoPor: { select: { nome: true } },
            enviadoPor: { select: { nome: true } },
          },
        },
      },
    });
    if (!f) return naoEncontrado();
    const agora = await agoraDoBanco(prisma);
    const abertaResumo = f.avaliacoes.find((a) => a.status !== "CONCLUIDA") ?? null;
    let aberta = null;
    if (abertaResumo) {
      const a = await prisma.avaliacaoFornecedor.findUniqueOrThrow({
        where: { id: abertaResumo.id },
        select: { respostas: true, autoresIds: true, conteudo: true, hash: true, anexos: { orderBy: { criadoEm: "asc" }, select: { id: true, nomeArquivo: true, descricao: true, tamanhoBytes: true, sha256: true, criadoEm: true } } },
      });
      const autores = await prisma.usuario.findMany({ where: { id: { in: a.autoresIds } }, select: { id: true, nome: true } });
      const respostas = (a.respostas ?? {}) as Respostas;
      aberta = {
        numero: abertaResumo.numero,
        status: abertaResumo.status,
        questionario: abertaResumo.questionario,
        respostas,
        perguntas: perguntasAplicaveis(abertaResumo.questionario, f),
        calculo: calcular(abertaResumo.questionario, f, respostas),
        anexos: a.anexos,
        autores: a.autoresIds.map((x) => autores.find((u) => u.id === x)?.nome ?? "(usuário excluído)"),
        souAutor: a.autoresIds.includes(sessao.usuario.id),
        enviadaAlgumaVez: abertaResumo.enviadaAlgumaVez,
        motivoDevolucao: abertaResumo.motivoDevolucao,
        enviadoEm: abertaResumo.enviadoEm,
        enviadoPor: abertaResumo.enviadoPor?.nome ?? null,
        conteudo: a.conteudo,
        hash: a.hash,
        hashConfere: hashConfereOuNulo(a.conteudo, a.hash),
      };
    }
    const ultima = f.avaliacoes.find((a) => a.status === "CONCLUIDA") ?? null;
    const { avaliacoes, riscos, controles, ...dados } = f;
    return NextResponse.json({
      success: true,
      data: {
        fornecedor: dados,
        riscos: riscos.map((r) => r.risco),
        controles: controles.map((c) => c.controle),
        reavaliacaoVencida: f.ativo && (!ultima || (ultima.proximaAvaliacao !== null && ultima.proximaAvaliacao.getTime() < agora.getTime())),
        aberta,
        historico: avaliacoes
          .filter((x) => x.status === "CONCLUIDA")
          .map((x) => ({ numero: x.numero, pontuacao: x.pontuacao, sugestao: x.sugestao, resultado: x.resultado, parecer: x.parecer, concluidoEm: x.concluidoEm, concluidoPor: x.concluidoPor?.nome ?? null, proximaAvaliacao: x.proximaAvaliacao, autoaprovacao: x.autoaprovacao, hash: x.hash })),
      },
    });
  } catch (erro) {
    return erroInterno("GET /api/fornecedores/:id", erro, "Erro ao buscar o fornecedor.");
  }
}

const CAMPOS_PERFIL = new Set(["criticidade", "acessoSistemas", "dadosPessoais", "dadosSensiveis", "dadosCartao"]);
const CAMPOS_PESSOAIS = new Set(["contatoNome", "contatoEmail", "responsavelEmail"]);
const curto = (v: unknown) => (v === null || v === undefined || v === "" ? "vazio" : `"${String(v).replace(/\s+/g, " ").slice(0, 120)}"`);
const ROTULOS: Record<string, string> = {
  nome: "nome", documento: "CNPJ", servico: "serviço", categoria: "categoria", criticidade: "criticidade", acessoSistemas: "acesso a sistemas",
  dadosPessoais: "dados pessoais", dadosSensiveis: "dados sensíveis", dadosCartao: "dados de cartão", responsavelEmail: "responsável", contatoNome: "contato", contatoEmail: "e-mail do contato", ativo: "ativo",
};

export async function PUT(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();
  const v = fornecedorAtualizarSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  const { riscosIds, controlesIds, ativo, ...dados } = v.data;
  try {
    const r = await prisma.$transaction(async (tx) => {
      if (!(await travarFornecedor(tx, id.data))) return null;
      const antes = await tx.fornecedor.findUniqueOrThrow({ where: { id: id.data }, include: { riscos: { select: { riscoId: true } }, controles: { select: { controleId: true } } } });
      const depois = { ...antes, ...Object.fromEntries(Object.entries(dados).filter(([, x]) => x !== undefined)) };
      if (depois.dadosSensiveis && !depois.dadosPessoais) throw Object.assign(new Error("sensivel"), { code: "SENSIVEL" });
      const mudancas: string[] = [];
      const alterados: string[] = [];
      for (const [k, novo] of Object.entries(dados)) {
        if (novo === undefined) continue;
        const velho = (antes as Record<string, unknown>)[k];
        if (velho === novo) continue;
        alterados.push(k);
        // Contato e responsável são dado pessoal: o log diz só que mudou (o log não se apaga).
        mudancas.push(CAMPOS_PESSOAIS.has(k) ? `${ROTULOS[k] ?? k} alterado` : `${ROTULOS[k] ?? k} de ${curto(velho)} para ${curto(novo)}`);
      }
      // O perfil decide as perguntas e a criticidade decide a reavaliação: com avaliação aberta, quem o
      // muda vira autor do rascunho (não conclui); com a avaliação em análise, a mudança espera.
      if (alterados.some((k) => CAMPOS_PERFIL.has(k))) {
        const aberta = await travarAvaliacaoAberta(tx, id.data);
        if (aberta?.status === "EM_ANALISE") throw Object.assign(new Error("analise"), { code: "EM_ANALISE" });
        if (aberta && !aberta.autoresIds.includes(sessao.usuario.id)) {
          await tx.avaliacaoFornecedor.update({ where: { id: aberta.id }, data: { autoresIds: [...aberta.autoresIds, sessao.usuario.id] } });
          mudancas.push(`quem alterou o perfil passa a ser autor da avaliação ${aberta.numero}`);
        }
      }
      const agora = await agoraDoBanco(tx);
      if (ativo !== undefined && ativo !== antes.ativo) mudancas.push(ativo ? "reativado" : "encerrado (sem reavaliação)");
      if (riscosIds) {
        const lista = [...new Set(riscosIds)];
        if (lista.length && (await tx.risco.count({ where: { id: { in: lista } } })) !== lista.length) throw Object.assign(new Error("vinculo"), { code: "VINCULO" });
        const antigos = new Set(antes.riscos.map((x) => x.riscoId));
        if (lista.length !== antigos.size || lista.some((x) => !antigos.has(x))) mudancas.push(`riscos ligados: ${lista.length}`);
        await tx.fornecedorRisco.deleteMany({ where: { fornecedorId: id.data } });
        if (lista.length) await tx.fornecedorRisco.createMany({ data: lista.map((riscoId) => ({ fornecedorId: id.data, riscoId })) });
      }
      if (controlesIds) {
        const lista = [...new Set(controlesIds)];
        if (lista.length && (await tx.controle.count({ where: { id: { in: lista } } })) !== lista.length) throw Object.assign(new Error("vinculo"), { code: "VINCULO" });
        const antigos = new Set(antes.controles.map((x) => x.controleId));
        if (lista.length !== antigos.size || lista.some((x) => !antigos.has(x))) mudancas.push(`controles ligados: ${lista.length}`);
        await tx.fornecedorControle.deleteMany({ where: { fornecedorId: id.data } });
        if (lista.length) await tx.fornecedorControle.createMany({ data: lista.map((controleId) => ({ fornecedorId: id.data, controleId })) });
      }
      const f = await tx.fornecedor.update({
        where: { id: id.data },
        data: { ...dados, ...(ativo !== undefined && { ativo, encerradoEm: ativo ? null : (antes.encerradoEm ?? agora) }), atualizadoEm: agora },
        select: { id: true, nome: true },
      });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "FORNECEDOR_ATUALIZADO", detalhes: `Atualizou o fornecedor "${f.nome}": ${mudancas.length ? mudancas.join("; ") : "sem mudança efetiva"}.`.slice(0, 2000), ip: obterIp(req) } });
      return f;
    });
    if (!r) return naoEncontrado();
    return NextResponse.json({ success: true, data: r });
  } catch (erro: unknown) {
    const codigo = (erro as { code?: string })?.code;
    if (codigo === "P2002") return NextResponse.json({ success: false, message: "Já existe um fornecedor com esse CNPJ." }, { status: 409 });
    if (codigo === "VINCULO") return erroValidacao("Algum risco ou controle informado não existe.");
    if (codigo === "SENSIVEL") return erroValidacao(MSG_SENSIVEL);
    if (codigo === "EM_ANALISE") return NextResponse.json({ success: false, message: "Há uma avaliação em análise: o perfil e a criticidade só mudam depois que ela for concluída ou devolvida." }, { status: 409 });
    return erroInterno("PUT /api/fornecedores/:id", erro, "Erro ao atualizar o fornecedor.");
  }
}

export async function DELETE(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, ADMIN);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrado();
  try {
    const r = await prisma.$transaction(async (tx) => {
      if (!(await travarFornecedor(tx, id.data))) return null;
      const f = await tx.fornecedor.findUniqueOrThrow({ where: { id: id.data }, select: { nome: true, _count: { select: { avaliacoes: true } } } });
      if (f._count.avaliacoes > 0) throw Object.assign(new Error("avaliado"), { code: "AVALIADO" });
      await tx.fornecedor.delete({ where: { id: id.data } });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "FORNECEDOR_EXCLUIDO", detalhes: `Excluiu o fornecedor "${f.nome}" (sem avaliações).`, ip: obterIp(req) } });
      return f;
    });
    if (!r) return naoEncontrado();
    return new NextResponse(null, { status: 204 });
  } catch (erro: unknown) {
    const codigo = (erro as { code?: string })?.code;
    if (codigo === "AVALIADO" || codigo === "P2003") return NextResponse.json({ success: false, message: "Fornecedor com avaliação não pode ser excluído (descarte o rascunho ou encerre o fornecedor): as avaliações são evidência." }, { status: 409 });
    return erroInterno("DELETE /api/fornecedores/:id", erro, "Erro ao excluir o fornecedor.");
  }
}
