"use client";
// src/components/Paginacao.tsx
//
// Busca por texto e paginação no cliente para as listas do painel.
// const { termo, setTermo, pagina, setPagina, totalPaginas, itensDaPagina, totalFiltrado } =
//   usePaginacao(lista, (item) => [item.nome, item.descricao]);

import { useState } from "react";

// Remove acentos e caixa: "Revisão" casa com "revisao"
function normalizar(texto: string): string {
  return texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

export function usePaginacao<T>(itens: T[], campos: (item: T) => (string | null | undefined)[], tamanho = 20) {
  const [termo, setTermoInterno] = useState("");
  const [pagina, setPagina] = useState(1);

  // Listas do painel têm dezenas a poucos milhares de itens: filtrar a cada render é barato
  const busca = normalizar(termo.trim());
  const filtrados = busca ? itens.filter((item) => campos(item).some((c) => c && normalizar(c).includes(busca))) : itens;

  const totalPaginas = Math.max(1, Math.ceil(filtrados.length / tamanho));
  const paginaAtual = Math.min(pagina, totalPaginas);
  const itensDaPagina = filtrados.slice((paginaAtual - 1) * tamanho, paginaAtual * tamanho);

  return {
    termo,
    // Nova busca volta para a primeira página
    setTermo: (t: string) => {
      setTermoInterno(t);
      setPagina(1);
    },
    pagina: paginaAtual,
    setPagina,
    totalPaginas,
    itensDaPagina,
    totalFiltrado: filtrados.length,
  };
}

export function CampoBusca({ valor, aoMudar, placeholder }: { valor: string; aoMudar: (v: string) => void; placeholder: string }) {
  return (
    <input
      type="search"
      value={valor}
      onChange={(e) => aoMudar(e.target.value)}
      placeholder={placeholder}
      aria-label={placeholder}
      className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-indigo-500 w-full sm:w-64"
    />
  );
}

export function Paginacao({ pagina, totalPaginas, aoMudar }: { pagina: number; totalPaginas: number; aoMudar: (p: number) => void }) {
  if (totalPaginas <= 1) return null;
  const botao = "px-3 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 hover:border-slate-500 disabled:opacity-40 cursor-pointer";
  return (
    <nav className="flex items-center justify-end gap-2 px-4 py-3 border-t border-slate-800" aria-label="Paginação">
      <button type="button" className={botao} disabled={pagina <= 1} onClick={() => aoMudar(pagina - 1)}>
        Anterior
      </button>
      <span className="text-xs text-slate-500">
        Página {pagina} de {totalPaginas}
      </span>
      <button type="button" className={botao} disabled={pagina >= totalPaginas} onClick={() => aoMudar(pagina + 1)}>
        Próxima
      </button>
    </nav>
  );
}
