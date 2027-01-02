// src/lib/biblioteca/diff.ts
//
// Compara a versão do catálogo com os requisitos que a norma tem no banco, pela chave estável.
import type { RequisitoBiblioteca } from "./tipos";

export interface RequisitoNoBanco {
  id: string;
  chave: string;
  codigo: string;
  descricao: string;
  revogadoEm: Date | null;
}

export interface DiferencaBiblioteca {
  novos: RequisitoBiblioteca[];
  alterados: { atual: RequisitoNoBanco; novo: RequisitoBiblioteca }[];
  /** Existem no banco (vigentes) e saíram do catálogo: viram revogados. */
  revogados: RequisitoNoBanco[];
  /** Estavam revogados e voltaram ao catálogo. */
  restaurados: { atual: RequisitoNoBanco; novo: RequisitoBiblioteca }[];
  iguais: number;
}

export function compararComBanco(catalogo: readonly RequisitoBiblioteca[], banco: readonly RequisitoNoBanco[]): DiferencaBiblioteca {
  const noBanco = new Map(banco.map((r) => [r.chave, r]));
  const noCatalogo = new Set(catalogo.map((r) => r.chave));
  const d: DiferencaBiblioteca = { novos: [], alterados: [], revogados: [], restaurados: [], iguais: 0 };
  for (const novo of catalogo) {
    const atual = noBanco.get(novo.chave);
    if (!atual) d.novos.push(novo);
    else if (atual.revogadoEm) d.restaurados.push({ atual, novo });
    else if (atual.codigo !== novo.codigo || atual.descricao !== novo.descricao) d.alterados.push({ atual, novo });
    else d.iguais++;
  }
  for (const r of banco) if (!noCatalogo.has(r.chave) && !r.revogadoEm) d.revogados.push(r);
  return d;
}

export const temMudanca = (d: DiferencaBiblioteca) => d.novos.length + d.alterados.length + d.revogados.length + d.restaurados.length > 0;
