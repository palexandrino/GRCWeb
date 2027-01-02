// src/lib/biblioteca/aplicar.ts
//
// Leva um framework do catálogo para o banco (adicionar) ou aplica a nova redação (atualizar).
// As duas rotinas ligam grcweb.biblioteca = 'aplicar' só dentro da própria transação (set_config com
// is_local = true): é a única forma de o banco aceitar mudanças em requisitos da biblioteca (GR005).
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { travarNorma } from "@/lib/soa-consulta";
import { FRAMEWORKS, hashFramework } from "./catalogo";
import { compararComBanco, temMudanca, type DiferencaBiblioteca } from "./diff";
import type { FrameworkBiblioteca } from "./tipos";

type Tx = Prisma.TransactionClient;
type Cliente = Tx | typeof prisma;

export class RecusaBiblioteca extends Error {
  constructor(
    readonly status: number,
    mensagem: string,
  ) {
    super(mensagem);
  }
}

async function liberarBiblioteca(tx: Tx) {
  await tx.$executeRaw`SELECT set_config('grcweb.biblioteca', 'aplicar', true)`;
}

async function requisitosNoBanco(db: Cliente, normaId: string) {
  const linhas = await db.requisito.findMany({
    where: { normaId, chaveBiblioteca: { not: null } },
    select: { id: true, chaveBiblioteca: true, codigo: true, descricao: true, revogadoEm: true },
  });
  return linhas.map((r) => ({ id: r.id, chave: r.chaveBiblioteca!, codigo: r.codigo, descricao: r.descricao, revogadoEm: r.revogadoEm }));
}

export type SituacaoBiblioteca = "DISPONIVEL" | "ADICIONADA" | "ATUALIZACAO" | "CONFLITO_NOME";

export interface ItemBiblioteca {
  framework: FrameworkBiblioteca;
  hash: string;
  situacao: SituacaoBiblioteca;
  norma: { id: string; versao: string; vigentes: number; revogados: number } | null;
  diferenca: { novos: string[]; alterados: string[]; revogados: string[]; restaurados: string[] } | null;
}

const codigos = (d: DiferencaBiblioteca) => ({
  novos: d.novos.map((r) => r.codigo),
  alterados: d.alterados.map((a) => a.novo.codigo),
  revogados: d.revogados.map((r) => r.codigo),
  restaurados: d.restaurados.map((a) => a.novo.codigo),
});

/** Situação de cada framework do catálogo no ambiente. */
export async function situacaoBiblioteca(db: Cliente = prisma): Promise<ItemBiblioteca[]> {
  const normas = await db.norma.findMany({
    where: { OR: [{ origemBiblioteca: { in: FRAMEWORKS.map((f) => f.id) } }, { nome: { in: FRAMEWORKS.map((f) => f.nome) } }] },
    select: { id: true, nome: true, origemBiblioteca: true, versaoBiblioteca: true, hashBiblioteca: true },
  });
  const itens: ItemBiblioteca[] = [];
  for (const framework of FRAMEWORKS) {
    const hash = hashFramework(framework);
    const norma = normas.find((n) => n.origemBiblioteca === framework.id);
    if (!norma) {
      const conflito = normas.some((n) => n.nome === framework.nome);
      itens.push({ framework, hash, situacao: conflito ? "CONFLITO_NOME" : "DISPONIVEL", norma: null, diferenca: null });
      continue;
    }
    const banco = await requisitosNoBanco(db, norma.id);
    const vigentes = banco.filter((r) => !r.revogadoEm).length;
    const resumo = { id: norma.id, versao: norma.versaoBiblioteca!, vigentes, revogados: banco.length - vigentes };
    if (norma.hashBiblioteca === hash) {
      itens.push({ framework, hash, situacao: "ADICIONADA", norma: resumo, diferenca: null });
    } else {
      itens.push({ framework, hash, situacao: "ATUALIZACAO", norma: resumo, diferenca: codigos(compararComBanco(framework.requisitos, banco)) });
    }
  }
  return itens;
}

/** Cria a norma e os requisitos do framework. Recusa se já foi adicionado ou se o nome está em uso. */
export async function adicionarFramework(framework: FrameworkBiblioteca, usuarioId: string) {
  return prisma.$transaction(async (tx) => {
    await liberarBiblioteca(tx);
    if (await tx.norma.findUnique({ where: { origemBiblioteca: framework.id }, select: { id: true } })) {
      throw new RecusaBiblioteca(409, "Este framework já foi adicionado.");
    }
    if (await tx.norma.findUnique({ where: { nome: framework.nome }, select: { id: true } })) {
      throw new RecusaBiblioteca(409, `Já existe uma norma chamada "${framework.nome}" cadastrada à mão. Renomeie ou exclua essa norma antes de adicionar a da biblioteca.`);
    }
    const norma = await tx.norma.create({
      data: {
        nome: framework.nome,
        descricao: framework.titulo,
        origemBiblioteca: framework.id,
        versaoBiblioteca: framework.versao,
        hashBiblioteca: hashFramework(framework),
      },
      select: { id: true, nome: true },
    });
    const criados = await tx.requisito.createManyAndReturn({
      data: framework.requisitos.map((r) => ({ normaId: norma.id, codigo: r.codigo, descricao: r.descricao, chaveBiblioteca: r.chave, temaBiblioteca: r.tema })),
      select: { id: true, codigo: true },
    });
    await tx.historicoSoa.createMany({
      data: criados.map((r) => ({ normaId: norma.id, requisitoId: r.id, codigo: r.codigo, tipo: "REQUISITO_BIBLIOTECA", usuarioId })),
    });
    return { norma, requisitos: criados.length };
  });
}

/**
 * Aplica a redação atual do catálogo a uma norma já adicionada. Requisito alterado perde a decisão da
 * SoA (trigger de v0.11.0); requisito que saiu do catálogo fica revogado (não some: tem mapeamentos e
 * histórico); requisito que volta é restaurado. Tudo numa transação com a norma travada.
 */
export async function atualizarFramework(framework: FrameworkBiblioteca, usuarioId: string) {
  return prisma.$transaction(async (tx) => {
    await liberarBiblioteca(tx);
    const alvo = await tx.norma.findUnique({ where: { origemBiblioteca: framework.id }, select: { id: true, nome: true, hashBiblioteca: true } });
    if (!alvo || !(await travarNorma(tx, alvo.id))) throw new RecusaBiblioteca(404, "Este framework ainda não foi adicionado.");
    const hash = hashFramework(framework);
    if (alvo.hashBiblioteca === hash) throw new RecusaBiblioteca(409, "A norma já está na versão atual da biblioteca.");

    const banco = await requisitosNoBanco(tx, alvo.id);
    const d = compararComBanco(framework.requisitos, banco);
    const agora = new Date();

    // O par norma + código é único: quem muda de código passa antes por um código provisório, e um
    // revogado que use um código da versão nova ganha o sufixo "(revogado)".
    const trocas = [...d.alterados, ...d.restaurados];
    for (const { atual } of trocas) await tx.requisito.update({ where: { id: atual.id }, data: { codigo: `~${atual.chave}` } });
    const finais = new Set(framework.requisitos.map((r) => r.codigo));
    for (const r of d.revogados) {
      await tx.requisito.update({
        where: { id: r.id },
        data: { revogadoEm: agora, ...(finais.has(r.codigo) ? { codigo: `${r.codigo} (revogado)` } : {}) },
      });
    }
    for (const { atual, novo } of trocas) {
      await tx.requisito.update({ where: { id: atual.id }, data: { codigo: novo.codigo, descricao: novo.descricao, temaBiblioteca: novo.tema, revogadoEm: null } });
    }
    // Tema pode mudar sem mudar o texto.
    for (const novo of framework.requisitos) {
      await tx.requisito.updateMany({ where: { normaId: alvo.id, chaveBiblioteca: novo.chave, NOT: { temaBiblioteca: novo.tema } }, data: { temaBiblioteca: novo.tema } });
    }
    const criados = d.novos.length
      ? await tx.requisito.createManyAndReturn({
          data: d.novos.map((r) => ({ normaId: alvo.id, codigo: r.codigo, descricao: r.descricao, chaveBiblioteca: r.chave, temaBiblioteca: r.tema })),
          select: { id: true, codigo: true },
        })
      : [];

    const historico = [
      ...criados.map((r) => ({ requisitoId: r.id, codigo: r.codigo, tipo: "REQUISITO_BIBLIOTECA" })),
      ...d.alterados.map((a) => ({ requisitoId: a.atual.id, codigo: a.novo.codigo, tipo: "REQUISITO_ALTERADO" })),
      ...d.revogados.map((r) => ({ requisitoId: r.id, codigo: r.codigo, tipo: "REQUISITO_REVOGADO" })),
      ...d.restaurados.map((a) => ({ requisitoId: a.atual.id, codigo: a.novo.codigo, tipo: "REQUISITO_RESTAURADO" })),
    ];
    if (historico.length) await tx.historicoSoa.createMany({ data: historico.map((h) => ({ ...h, normaId: alvo.id, usuarioId })) });

    await tx.norma.update({ where: { id: alvo.id }, data: { versaoBiblioteca: framework.versao, hashBiblioteca: hash, descricao: framework.titulo } });
    return { norma: { id: alvo.id, nome: alvo.nome }, mudou: temMudanca(d), ...codigos(d) };
  });
}
