// src/app/api/incidentes/route.ts
//
// Registro de incidentes. POST: qualquer usuário registra (o que aconteceu e quando percebeu); quem
// não é ADMIN nem AUDITOR fica como responsável provisório e acompanha só o andamento. GET: ADMIN e
// AUDITOR veem todos, com os prazos da LGPD; os demais, só os que registraram.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, LEITURA, erroInterno, erroValidacao, lerJson } from "@/lib/sessao";
import { primeiraMensagem } from "@/lib/validacao";
import { incidenteCriarSchema, ROTULO_CATEGORIA } from "@/lib/incidentes";
import { agoraDoBanco, mensagemRestricao, proximoCodigo, visaoDaGestao, visaoDoRelator } from "@/lib/incidentes-servidor";
import { consumir } from "@/lib/rate-limit";
import { obterIp } from "@/lib/ip";

const incluir = { criadoPor: { select: { nome: true } }, encerradoPor: { select: { nome: true } } } as const;

export async function GET(req: NextRequest) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;
  const gestao = GESTAO.includes(sessao.usuario.role);
  try {
    const [lista, agora] = await Promise.all([
      prisma.incidente.findMany({ where: gestao ? {} : { criadoPorId: sessao.usuario.id }, orderBy: { detectadoEm: "desc" }, include: incluir }),
      agoraDoBanco(prisma),
    ]);
    return NextResponse.json({ success: true, data: lista.map((i) => (gestao ? visaoDaGestao(i, agora) : visaoDoRelator(i))) });
  } catch (erro) {
    return erroInterno("GET /api/incidentes", erro, "Erro ao listar os incidentes.");
  }
}

export async function POST(req: NextRequest) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;
  const gestao = GESTAO.includes(sessao.usuario.role);
  // O registro não se apaga (cinco anos): limite por pessoa contra inundação.
  const limite = await consumir(`incidente:${sessao.usuario.id}`, gestao ? 60 : 10, 60 * 60_000);
  if (!limite.permitido) return NextResponse.json({ success: false, message: "Muitos registros em sequência. Se é um incidente grave em andamento, acione a equipe de segurança diretamente." }, { status: 429 });
  const v = incidenteCriarSchema.safeParse(await lerJson(req));
  if (!v.success) return erroValidacao(primeiraMensagem(v.error));
  const d = v.data;
  try {
    const criado = await prisma.$transaction(async (tx) => {
      const agora = await agoraDoBanco(tx);
      const futuro = (x: Date | null) => !!x && x.getTime() > agora.getTime() + 5 * 60_000;
      if (futuro(d.detectadoEm) || futuro(d.ocorridoEm) || futuro(d.dadosPessoaisDesde)) throw Object.assign(new Error("futuro"), { code: "FUTURO" });
      const codigo = await proximoCodigo(tx, agora);
      // Quem não é da gestão indica a suspeita de dado pessoal (gravada: o encerramento exige confirmar ou
      // descartar); a gestão, ao registrar com dado pessoal, informa desde quando sabe (padrão: a detecção,
      // a escolha conservadora: o prazo nunca sai mais longo que o legal). O início não muda depois.
      const lgpdConfirmada = gestao && d.dadosPessoais;
      const desde = lgpdConfirmada ? (d.dadosPessoaisDesde ?? d.detectadoEm) : null;
      const i = await tx.incidente.create({
        data: {
          codigo, titulo: d.titulo, descricao: d.descricao, categoria: d.categoria, severidade: d.severidade, detectadoEm: d.detectadoEm, ocorridoEm: d.ocorridoEm,
          responsavelEmail: gestao ? (d.responsavelEmail ?? sessao.usuario.email) : sessao.usuario.email,
          dadosPessoais: lgpdConfirmada, dadosPessoaisDesde: desde, dadosPessoaisRelatados: !gestao && d.dadosPessoais,
          criadoPorId: sessao.usuario.id,
        },
        select: { id: true, codigo: true },
      });
      const extras = [!gestao && d.dadosPessoais && "O relator indicou possível envolvimento de dados pessoais: confirme (inicia o prazo da LGPD) ou descarte com justificativa.", lgpdConfirmada && "Dados pessoais afetados: o prazo de comunicação (Resolução CD/ANPD 15/2024) corre desde a ciência informada."].filter(Boolean);
      await tx.registroIncidente.create({ data: { incidenteId: i.id, tipo: "ABERTURA", texto: `Incidente registrado (${ROTULO_CATEGORIA[d.categoria]}, severidade ${d.severidade}).${extras.length ? ` ${extras.join(" ")}` : ""}`, usuarioId: sessao.usuario.id, usuarioNome: sessao.usuario.nome } });
      await tx.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "INCIDENTE_REGISTRADO", detalhes: `Registrou o incidente ${i.codigo} (${d.categoria}, ${d.severidade}).`, ip: obterIp(req) } });
      return i;
    });
    // Quem não é da gestão não recebe o código sequencial (revelaria o volume de incidentes do ano).
    return NextResponse.json({ success: true, data: gestao ? criado : { id: criado.id, codigo: null } }, { status: 201 });
  } catch (erro: unknown) {
    if ((erro as { code?: string })?.code === "FUTURO") return erroValidacao("A detecção e a ocorrência não podem estar no futuro.");
    const msg = mensagemRestricao(erro);
    if (msg) return erroValidacao(msg);
    return erroInterno("POST /api/incidentes", erro, "Erro ao registrar o incidente.");
  }
}
