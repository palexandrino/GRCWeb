// src/app/api/politicas/[id]/ciencias/route.ts
//
// GET: lista de ciência da versão vigente em CSV para o Excel (ADMIN e AUDITOR): cada usuário,
// ciente ou pendente, com data, IP e o hash do texto lido. Evidência para a auditoria.
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { exigirSessao, GESTAO, erroInterno } from "@/lib/sessao";
import { idSchema } from "@/lib/validacao";
import { campoCsv } from "@/lib/soa";
import { agoraDoBanco } from "@/lib/politicas-servidor";
import { obterIp } from "@/lib/ip";

type Contexto = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, GESTAO);
  if (!sessao.ok) return sessao.resposta;
  const id = idSchema.safeParse((await params).id);
  if (!id.success) return NextResponse.json({ success: false, message: "Política não encontrada." }, { status: 404 });
  try {
    const vigente = await prisma.versaoPolitica.findFirst({
      where: { politicaId: id.data, status: "VIGENTE" },
      select: { id: true, numero: true, hash: true, titulo: true, politica: { select: { codigo: true } }, ciencias: { orderBy: { criadoEm: "asc" }, select: { usuarioId: true, usuarioNome: true, usuarioEmail: true, criadoEm: true, ip: true, hash: true } } },
    });
    if (!vigente) return NextResponse.json({ success: false, message: "Esta política ainda não tem versão publicada." }, { status: 404 });
    const usuarios = await prisma.usuario.findMany({ where: { role: { not: "AUDITOR_EXTERNO" } }, orderBy: { nome: "asc" }, select: { id: true, nome: true, email: true, role: true } });
    const porUsuario = new Map(vigente.ciencias.map((c) => [c.usuarioId, c]));
    const linhas: string[][] = [["Nome", "E-mail", "Perfil", "Situação", "Ciência em", "IP", "SHA-256 do texto lido"]];
    for (const u of usuarios) {
      const c = porUsuario.get(u.id);
      linhas.push([u.nome, u.email, u.role, c ? "Ciente" : "Pendente", c ? c.criadoEm.toISOString() : "", c?.ip ?? "", c?.hash ?? ""]);
    }
    // Ciências de usuários já excluídos continuam na lista (nome e e-mail guardados na ciência).
    for (const c of vigente.ciencias.filter((x) => x.usuarioId === null)) linhas.push([c.usuarioNome, c.usuarioEmail, "(excluído)", "Ciente", c.criadoEm.toISOString(), c.ip ?? "", c.hash]);
    linhas.push([], [`${vigente.politica.codigo} — ${vigente.titulo} — versão ${vigente.numero} (SHA-256 ${vigente.hash})`], [`Gerado em ${(await agoraDoBanco(prisma)).toISOString()}`]);
    const csv = `\uFEFF${linhas.map((l) => l.map(campoCsv).join(";")).join("\r\n")}\r\n`;
    await prisma.logAtividade.create({ data: { usuarioId: sessao.usuario.id, acao: "POLITICA_CIENCIAS_EXPORTADAS", detalhes: `Exportou a lista de ciência da versão ${vigente.numero} da política ${vigente.politica.codigo}.`, ip: obterIp(req) } });
    const nome = `Ciencia-${vigente.politica.codigo.replace(/[^A-Za-z0-9._-]/g, "-")}-v${vigente.numero}.csv`;
    return new NextResponse(csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${nome}"`, "cache-control": "no-store", "x-content-type-options": "nosniff" } });
  } catch (erro) {
    return erroInterno("GET /api/politicas/:id/ciencias", erro, "Erro ao exportar a lista de ciência.");
  }
}
