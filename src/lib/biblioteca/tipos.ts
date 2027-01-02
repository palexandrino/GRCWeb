// src/lib/biblioteca/tipos.ts
//
// Biblioteca de frameworks (v0.16.0): normas prontas que vêm com o GRCWeb e só entram no banco quando
// um ADMIN adiciona. Cada requisito tem uma chave estável: é por ela que uma nova versão do framework
// é comparada com o que já está no banco (entrou, mudou ou saiu).

export type TemaRequisito = "Política e governança" | "Controles de segurança" | "Pix, STR e RSFN" | "Incidentes e continuidade" | "Nuvem e terceiros" | "Relatórios e registros";

export interface RequisitoBiblioteca {
  /** Chave estável entre versões (não muda quando o texto muda). */
  chave: string;
  /** Dispositivo: "Art. 3º, § 2º, I". Vira o código do requisito. */
  codigo: string;
  /** Resumo fiel do dispositivo, em linguagem direta. Não substitui o texto oficial. */
  descricao: string;
  tema: TemaRequisito;
  /** Dispositivo incluído ou com redação alterada por norma posterior. */
  origem?: { tipo: "INCLUIDO" | "ALTERADO"; por: string };
}

export interface FrameworkBiblioteca {
  /** Identificador estável do framework (vai para o banco). */
  id: string;
  /** Nome da norma no GRCWeb (único). */
  nome: string;
  titulo: string;
  orgao: "CMN" | "BCB";
  /** Data da última norma incorporada ao texto (AAAA-MM-DD). É a versão do framework. */
  versao: string;
  /** Normas que alteraram o texto e já estão incorporadas. */
  alteradoPor: string[];
  /** A quem se aplica. */
  aplicabilidade: string;
  /** Observações de vigência e prazos. */
  observacoes: string[];
  fonteOficial: string;
  requisitos: RequisitoBiblioteca[];
}
