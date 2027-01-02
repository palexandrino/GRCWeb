// src/app/api/normas/[id]/soa/route.ts
//
// GET: Declaração de Aplicabilidade da norma (decisões, situação calculada, lacunas, resumo e a
// última versão aprovada). Qualquer perfil autenticado lê.
import { NextRequest, NextResponse } from "next/server";
import { exigirSessao, LEITURA, erroInterno } from "@/lib/sessao";
import { idSchema } from "@/lib/validacao";
import { carregarSoa } from "@/lib/soa-consulta";
import { itensParaVersao } from "@/lib/soa";
import { assinaturaDoConteudo } from "@/lib/soa-hash";

type Contexto = { params: Promise<{ id: string }> };

const naoEncontrada = () => NextResponse.json({ success: false, message: "Norma não encontrada." }, { status: 404 });

export async function GET(req: NextRequest, { params }: Contexto) {
  const sessao = await exigirSessao(req, LEITURA);
  if (!sessao.ok) return sessao.resposta;

  const id = idSchema.safeParse((await params).id);
  if (!id.success) return naoEncontrada();

  try {
    const soa = await carregarSoa(id.data);
    if (!soa) return naoEncontrada();
    const { itens, alteradosDesdeVersao, ultimaVersao, ...resto } = soa;
    return NextResponse.json({
      success: true,
      data: {
        ...resto,
        // Quem decidiu fica só como nome: o id do usuário não sai da API.
        itens: itens.map((i) => ({ requisitoId: i.requisitoId, codigo: i.codigo, descricao: i.descricao, decisao: i.decisao, situacao: i.situacao, motivos: i.motivos, controles: i.controles })),
        ultimaVersao: ultimaVersao && { numero: ultimaVersao.numero, hash: ultimaVersao.hash, aprovadoEm: ultimaVersao.aprovadoEm, aprovadoPor: ultimaVersao.aprovadoPor?.nome ?? null },
        alteradosDesdeVersao: alteradosDesdeVersao.length,
        // O aprovador devolve esta assinatura: se a declaração mudar antes da aprovação, ela é recusada.
        assinatura: assinaturaDoConteudo(itensParaVersao(itens)),
      },
    });
  } catch (erro) {
    return erroInterno("GET /api/normas/:id/soa", erro, "Erro ao montar a Declaração de Aplicabilidade.");
  }
}
