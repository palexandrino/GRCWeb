// src/app/api/auditor/evidencias/[id]/arquivo/route.ts
//
// GET: arquivo de uma evidência para o auditor externo. Só evidência aprovada de controle do escopo,
// enviada no período auditado ou citada numa resposta desta auditoria. Se foi citada, o arquivo precisa
// conferir com o SHA-256 registrado na citação (senão 409). O hash vai no cabeçalho X-Content-SHA256 e
// o acesso fica na trilha. Fora dessas condições: 404, sem revelar que existe.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { erroInterno } from "@/lib/sessao";
import { idSchema } from "@/lib/validacao";
import { lerArquivo } from "@/lib/storage";
import { cabecalhosArquivo, evidenciaAprovadaNoEscopo, exigirAuditorExterno, sha256 } from "@/lib/auditoria-externa-servidor";
import { obterIp } from "@/lib/ip";

export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };
const naoEncontrada = () => NextResponse.json({ success: false, message: "Evidência não encontrada." }, { status: 404 });

export async function GET(req: NextRequest, { params }: Contexto) {
  const ctx = await exigirAuditorExterno(req);
  if (!ctx.ok) return ctx.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrada();
  const { auditoria } = ctx;
  try {
    const evidencia = await prisma.evidencia.findFirst({
      where: { id: id.data, ...evidenciaAprovadaNoEscopo(auditoria.normas.map((n) => n.id)) },
      select: {
        urlArquivo: true, nomeArquivo: true, dataUpload: true, controle: { select: { nome: true } },
        citacoesAuditoria: { where: { movimento: { pedido: { auditoriaId: auditoria.id } } }, select: { sha256: true } },
      },
    });
    if (!evidencia) return naoEncontrada();
    const noPeriodo = evidencia.dataUpload >= auditoria.periodoInicio && evidencia.dataUpload <= auditoria.periodoFim;
    if (!noPeriodo && evidencia.citacoesAuditoria.length === 0) return naoEncontrada();
    const arquivo = await lerArquivo(evidencia.urlArquivo);
    if (!arquivo) return naoEncontrada();
    const hash = sha256(arquivo.dados);
    if (evidencia.citacoesAuditoria.some((c) => c.sha256 !== hash)) {
      return NextResponse.json({ success: false, message: "O arquivo mudou desde que foi citado na resposta: o SHA-256 não confere." }, { status: 409 });
    }
    await prisma.logAtividade.create({
      data: { usuarioId: ctx.usuario.id, acao: "AUDITOR_EVIDENCIA_ACESSADA", detalhes: `Auditor externo (${auditoria.codigo}) acessou "${evidencia.nomeArquivo}" do controle "${evidencia.controle.nome}" (SHA-256 ${hash}).`, ip: obterIp(req) },
    });
    return new NextResponse(new Uint8Array(arquivo.dados), { headers: cabecalhosArquivo(arquivo.tipo, evidencia.nomeArquivo, arquivo.dados.length, hash) });
  } catch (erro) {
    return erroInterno("GET /api/auditor/evidencias/:id/arquivo", erro, "Erro ao abrir a evidência.");
  }
}
