// src/lib/governorweb-sugestoes.ts
//
// Sugestão de métricas do GovernorWeb para um controle, pelas normas (v0.10.0). O catálogo do
// GovernorWeb traz, em cada métrica, as referências normativas (ex.: ISO/IEC 27001:2022 A.5.18,
// PCI DSS v4.0.1 7.2.4). O controle já tem requisitos mapeados. Quando os dois apontam para o mesmo
// item da mesma norma, a métrica é sugerida com o limiar do catálogo. Só sugere: quem mapeia é o
// AUDITOR ou o ADMIN, pela rota de sempre. Sem Prisma: roda na tela.

export type ReferenciaNorma = { norma: string; item: string };
export type DefinicaoSugerivel = {
  codigo: string;
  titulo: string;
  limiarSugerido: { operador: "<=" | ">=" | "="; valor: number } | null;
  referencias: ReferenciaNorma[];
};
export type RequisitoDoControle = { norma: string; codigo: string };
export type Sugestao = { codigo: string; titulo: string; limiarSugerido: DefinicaoSugerivel["limiarSugerido"]; motivos: string[] };

/**
 * Família e versão da norma pelo nome, tolerando as variações de escrita ("ISO 27001:2022" e
 * "ISO/IEC 27001:2022", "PCI DSS 4.0.1" e "PCI DSS v4.0.1"). A versão faz parte da chave: o A.8.2 da
 * ISO 27001:2013 (classificação) não é o A.8.2 da 2022 (acesso privilegiado). Nulo quando não
 * reconhece a norma ou a versão: sem chave, sem sugestão (melhor não sugerir do que sugerir errado).
 */
export function familiaNorma(nome: string): string | null {
  const n = nome.normalize("NFKC").toLowerCase();
  const versao = (re: RegExp) => n.match(re)?.slice(1).find((g) => g !== undefined) ?? null;
  const com = (familia: string, v: string | null) => (v ? `${familia}:${v}` : null);
  if (/27001/.test(n)) return com("iso27001", versao(/27001\D*((?:19|20)\d\d)/));
  if (/27002/.test(n)) return com("iso27002", versao(/27002\D*((?:19|20)\d\d)/));
  if (/\bpci\b/.test(n)) return com("pcidss", versao(/dss\s*v?(\d+)/));
  if (/\blgpd\b|13\.?709/.test(n)) return "lgpd";
  if (/\bnist\b/.test(n) && /\bcsf\b/.test(n)) return com("nistcsf", versao(/csf\s*v?(\d+)/));
  if (/\bcis\b/.test(n)) return com("cis", versao(/\bv(\d+)|controls\s*v?(\d+)/));
  return null;
}

/** Item normalizado para comparar: sem espaços e maiúsculas; ISO sem o "A."; LGPD sem "Art." e "º". */
export function normalizarItem(familiaComVersao: string, item: string): string {
  const familia = familiaComVersao.split(":")[0];
  let i = item.normalize("NFKC").toLowerCase().replace(/\s+/g, "").replace(/\.+$/, "");
  if (familia === "iso27001" || familia === "iso27002") i = i.replace(/^(anexo)?a\./, "");
  if (familia === "lgpd") i = i.replace(/^art(igo)?\.?/, "").replace(/[ºo°]$/, "");
  return i;
}

const chave = (norma: string, item: string): string | null => {
  const f = familiaNorma(norma);
  return f ? `${f}|${normalizarItem(f, item)}` : null;
};

export function sugerirMetricas(catalogo: readonly DefinicaoSugerivel[], requisitos: readonly RequisitoDoControle[], jaMapeadas: ReadonlySet<string>): Sugestao[] {
  const doControle = new Map<string, string>();
  for (const r of requisitos) {
    const k = chave(r.norma, r.codigo);
    if (k && !doControle.has(k)) doControle.set(k, `${r.norma} ${r.codigo}`);
  }
  if (doControle.size === 0) return [];
  const sugestoes: Sugestao[] = [];
  for (const m of catalogo) {
    if (jaMapeadas.has(m.codigo)) continue;
    const motivos = [...new Set(m.referencias.map((ref) => chave(ref.norma, ref.item)).flatMap((k) => (k && doControle.has(k) ? [doControle.get(k) as string] : [])))];
    if (motivos.length) sugestoes.push({ codigo: m.codigo, titulo: m.titulo, limiarSugerido: m.limiarSugerido, motivos });
  }
  // Mais referências em comum primeiro; empate pelo código, para a ordem não mudar a cada carga.
  return sugestoes.sort((a, b) => b.motivos.length - a.motivos.length || (a.codigo < b.codigo ? -1 : a.codigo > b.codigo ? 1 : 0));
}
