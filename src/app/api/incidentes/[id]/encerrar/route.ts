// src/app/api/incidentes/[id]/encerrar/route.ts
//
// POST: encerra o incidente resolvido (ADMIN e AUDITOR), com causa raiz e lições aprendidas e, se
// houve dado pessoal, o risco relevante avaliado e as comunicações à ANPD e aos titulares feitas.
// Quem registrou não encerra (segregação; autoaprovação só com EVIDENCIA_AUTOAPROVACAO=true,
// registrada). Depois disso, o incidente fica imutável.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { idSchema, primeiraMensagem } from "@/lib/validacao";
import { encerrarSchema } from "@/lib/incidentes";
import { codigoRegraGrc } from "@/lib/fornecedores-servidor";
import { mensagemRestricao, travarIncidente } from "@/lib/incidentes-servidor";
import { permitirAutoaprovacao } from "@/lib/env";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };

class Recusa extends Error {
  constructor(readonly status: number, mensagem: string) {
    super(mensagem);
  }
}

export async function POST(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ success: false, message: "Incidente não encontrado." }, { status: 404 });
  const v = encerrarSchema.safeParse((await lerJson(req)) ?? {});
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  try {
    const r = await prisma.$transaction(async (tx) => {
      if (!(await travarIncidente(tx, id.data))) throw new Recusa(404, "Incidente não encontrado.");
      const i = await tx.incidente.findUniqueOrThrow({ where: { id: id.data } });
      if (i.status === "ENCERRADO") throw new Recusa(409, "O incidente já está encerrado.");
      if (i.status !== "RESOLVIDO") throw new Recusa(409, "Só incidente resolvido se encerra: registre a contenção e a resolução antes.");
      const propria = i.criadoPorId === sessao.usuario.id;
      if (propria && !permitirAutoaprovacao()) throw new Recusa(403, "Segregação de funções: quem registrou o incidente não o encerra.");
      const causaRaiz = v.data.causaRaiz ?? i.causaRaiz;
      const licoes = v.data.licoesAprendidas ?? i.licoesAprendidas;
      const faltas = [
        (causaRaiz ?? "").trim().length < 10 && "a causa raiz",
        (licoes ?? "").trim().length < 10 && "as lições aprendidas",
        i.dadosPessoaisRelatados && !i.dadosPessoais && !i.descarteDadosPessoais && "a confirmação ou o descarte (com justificativa) do dado pessoal indicado no relato",
        i.dadosPessoais && i.riscoRelevante === null && "a avaliação do risco relevante aos titulares",
        i.riscoRelevante === true && !i.comunicadoAnpdEm && "a comunicação à ANPD",
        i.riscoRelevante === true && !i.comunicadoTitularesEm && "a comunicação aos titulares",
      ].filter(Boolean);
      if (faltas.length) throw new Recusa(400, `Para encerrar, registre ${faltas.join(", ")}.`);
      const encerrado = await tx.incidente.update({
        where: { id: id.data },
        data: { status: "ENCERRADO", causaRaiz, licoesAprendidas: licoes, encerradoPorId: sessao.usuario.id, autoaprovacao: propria },
        select: { id: true, codigo: true, status: true, encerradoEm: true },
      });
      await tx.registroIncidente.create({ data: { incidenteId: id.data, tipo: "ENCERRAMENTO", texto: `Incidente encerrado${propria ? " por quem o registrou (autoaprovação habilitada)" : ""}. Causa raiz: ${causaRaiz}. Lições aprendidas: ${licoes}`.slice(0, 8000), usuarioId: sessao.usuario.id, usuarioNome: sessao.usuario.nome } });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: propria ? "AUTOAPROVACAO_INCIDENTE" : "INCIDENTE_ENCERRADO", detalhes: `Encerrou o incidente ${encerrado.codigo}.`, ip: obterIp(req) } });
      return encerrado;
    });
    return NextResponse.json({ success: true, data: r });
  } catch (erro: unknown) {
    if (erro instanceof Recusa) return NextResponse.json({ success: false, message: erro.message }, { status: erro.status });
    const msg = mensagemRestricao(erro);
    if (msg) return erroValidacao(msg);
    if (codigoRegraGrc(erro)) return NextResponse.json({ success: false, message: "O encerramento foi recusado pelas regras do registro de incidentes." }, { status: 409 });
    return erroInterno("POST /api/incidentes/:id/encerrar", erro, "Erro ao encerrar o incidente.");
  }
}
