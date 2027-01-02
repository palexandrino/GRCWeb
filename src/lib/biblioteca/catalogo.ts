// src/lib/biblioteca/catalogo.ts
//
// Frameworks disponíveis na biblioteca. Só os de texto público (atos oficiais não têm proteção de
// direito autoral: Lei nº 9.610/1998, art. 8º, IV). Normas com direitos reservados (ISO/IEC 27001,
// PCI DSS) continuam entrando pela importação de CSV, por quem tem a licença.
//
// Para publicar uma nova redação: atualize os requisitos, a versão e a lista `alteradoPor`. A chave de
// um requisito nunca muda; requisito que deixou de existir sai da lista (no banco vira "revogado").
import { createHash } from "node:crypto";
import type { FrameworkBiblioteca } from "./tipos";
import { requisitosSegurancaCibernetica } from "./seguranca-cibernetica";

const CMN_4893: FrameworkBiblioteca = {
  id: "cmn-4893",
  nome: "Resolução CMN nº 4.893/2021",
  titulo: "Política de segurança cibernética e contratação de processamento, armazenamento de dados e computação em nuvem",
  orgao: "CMN",
  versao: "2025-12-18",
  alteradoPor: ["Resolução CMN nº 5.117/2024", "Resolução CMN nº 5.274/2025"],
  aplicabilidade:
    "Instituições financeiras e demais instituições autorizadas a funcionar pelo Banco Central do Brasil, exceto as que têm regulamentação própria do BCB sobre o tema (como instituições de pagamento, corretoras e distribuidoras de títulos e valores mobiliários e corretoras de câmbio, sujeitas à Resolução BCB nº 85/2021).",
  observacoes: [
    "Texto compilado com as alterações da Resolução CMN nº 5.274, de 18/12/2025, que detalhou os controles mínimos, criou requisitos para Pix, STR e RSFN e passou a exigir teste de intrusão anual independente. O prazo de adequação a essas alterações terminou em 1º/3/2026.",
    "Cada requisito traz o dispositivo e um resumo fiel. Não substitui o texto oficial: confira sempre a fonte.",
  ],
  fonteOficial: "https://www.bcb.gov.br/estabilidadefinanceira/exibenormativo?tipo=Resolu%C3%A7%C3%A3o%20CMN&numero=4893",
  requisitos: requisitosSegurancaCibernetica({
    alteracao2025: "Resolução CMN nº 5.274/2025",
    politicaUnica:
      "Se a instituição adotar a política única do conglomerado prudencial ou do sistema cooperativo de crédito em vez de política própria, formalizar a opção em reunião do conselho de administração ou, se não houver, da diretoria.",
  }),
};

const BCB_85: FrameworkBiblioteca = {
  id: "bcb-85",
  nome: "Resolução BCB nº 85/2021",
  titulo: "Política de segurança cibernética e contratação de processamento, armazenamento de dados e computação em nuvem (instituições de pagamento e outras)",
  orgao: "BCB",
  versao: "2026-03-03",
  alteradoPor: ["Resolução BCB nº 368/2024", "Resolução BCB nº 538/2025", "Resolução BCB nº 552/2026"],
  aplicabilidade:
    "Instituições de pagamento, sociedades corretoras e distribuidoras de títulos e valores mobiliários, sociedades corretoras de câmbio e prestadoras de serviços de ativos virtuais autorizadas a funcionar pelo Banco Central do Brasil.",
  observacoes: [
    "Texto compilado com as alterações da Resolução BCB nº 538, de 18/12/2025 (controles mínimos, Pix, STR e RSFN, teste de intrusão anual independente), e da Resolução BCB nº 552, de 3/3/2026, que incluiu as prestadoras de serviços de ativos virtuais. O prazo de adequação às alterações de 2025 terminou em 1º/3/2026.",
    "Cada requisito traz o dispositivo e um resumo fiel. Não substitui o texto oficial: confira sempre a fonte.",
  ],
  fonteOficial: "https://www.bcb.gov.br/estabilidadefinanceira/exibenormativo?tipo=Resolu%C3%A7%C3%A3o%20BCB&numero=85",
  requisitos: requisitosSegurancaCibernetica({
    alteracao2025: "Resolução BCB nº 538/2025",
    politicaUnica:
      "Se a instituição integrante de conglomerado prudencial adotar a política única do conglomerado em vez de política própria, formalizar a opção em reunião do conselho de administração ou, se não houver, da diretoria.",
  }),
};

export const FRAMEWORKS: readonly FrameworkBiblioteca[] = [CMN_4893, BCB_85];

export function obterFramework(id: string): FrameworkBiblioteca | null {
  return FRAMEWORKS.find((f) => f.id === id) ?? null;
}

/**
 * Hash do conteúdo que vai para o banco (chave, código e texto de cada requisito, em ordem). Serve para
 * saber se a norma no banco está na versão do catálogo e fica registrado junto da norma.
 */
export function hashFramework(f: FrameworkBiblioteca): string {
  const conteudo = JSON.stringify({ id: f.id, versao: f.versao, requisitos: f.requisitos.map((r) => [r.chave, r.codigo, r.descricao]) });
  return createHash("sha256").update(conteudo, "utf8").digest("hex");
}
