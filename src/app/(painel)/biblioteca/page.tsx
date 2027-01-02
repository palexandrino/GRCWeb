// src/app/(painel)/biblioteca/page.tsx
//
// Biblioteca de frameworks (v0.16.0), ADMIN e AUDITOR: normas regulatórias prontas. Nada entra no
// ambiente sozinho: o ADMIN adiciona a que se aplica e, quando sai redação nova, atualiza vendo a
// diferença. O texto dos requisitos adicionados fica travado (banco, GR005).
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useDialogo } from "@/components/Dialogo";
import { CampoBusca, Paginacao, usePaginacao } from "@/components/Paginacao";
import { mensagemDeErro } from "@/lib/erro";

type Situacao = "DISPONIVEL" | "ADICIONADA" | "ATUALIZACAO" | "CONFLITO_NOME";
type Diferenca = { novos: string[]; alterados: string[]; revogados: string[]; restaurados: string[] };
type Item = {
  id: string; nome: string; titulo: string; orgao: string; versao: string; alteradoPor: string[]; aplicabilidade: string; observacoes: string[];
  fonteOficial: string; totalRequisitos: number; hash: string; situacao: Situacao;
  norma: { id: string; versao: string; vigentes: number; revogados: number } | null; diferenca: Diferenca | null;
};
type RequisitoCatalogo = { chave: string; codigo: string; descricao: string; tema: string; origem?: { tipo: "INCLUIDO" | "ALTERADO"; por: string } };

const dataBr = (iso: string) => iso.split("-").reverse().join("/");
const botao = "rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40";
const botaoSec = "rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:border-slate-500";
const SITUACAO: Record<Situacao, { texto: string; cor: string }> = {
  DISPONIVEL: { texto: "Disponível", cor: "text-slate-300 bg-slate-800 border-slate-700" },
  ADICIONADA: { texto: "Adicionada · em dia", cor: "text-emerald-300 bg-emerald-950/50 border-emerald-900/50" },
  ATUALIZACAO: { texto: "Atualização disponível", cor: "text-amber-300 bg-amber-950/50 border-amber-900/50" },
  CONFLITO_NOME: { texto: "Nome em uso", cor: "text-red-300 bg-red-950/50 border-red-900/50" },
};

function ListaRequisitos({ id }: { id: string }) {
  const [reqs, setReqs] = useState<RequisitoCatalogo[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    let ativo = true;
    fetch(`/api/biblioteca/${id}`)
      .then((r) => r.json())
      .then((j) => { if (ativo) { if (j.success) setReqs(j.data.requisitos); else setErro(j.message); } })
      .catch((e) => { if (ativo) setErro(mensagemDeErro(e, "Erro ao carregar os requisitos.")); });
    return () => { ativo = false; };
  }, [id]);
  const { termo, setTermo, pagina, setPagina, totalPaginas, itensDaPagina, totalFiltrado } = usePaginacao(reqs ?? [], (r) => [r.codigo, r.descricao, r.tema], 15);
  if (erro) return <p className="text-sm text-red-300">{erro}</p>;
  if (!reqs) return <p className="text-sm text-slate-500">Carregando requisitos…</p>;
  return (
    <div className="rounded-lg border border-slate-800 bg-slate-950/50">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-slate-800">
        <span className="text-xs text-slate-500">{totalFiltrado} de {reqs.length} requisitos</span>
        <CampoBusca valor={termo} aoMudar={setTermo} placeholder="Buscar por artigo, tema ou texto" />
      </div>
      <ul className="divide-y divide-slate-800/60">
        {itensDaPagina.map((r) => (
          <li key={r.chave} className="px-4 py-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs text-violet-300 bg-violet-950/40 border border-violet-800/40 px-2 py-0.5 rounded">{r.codigo}</span>
              <span className="text-[11px] text-slate-500">{r.tema}</span>
              {r.origem && (
                <span className="text-[10px] uppercase tracking-wider text-sky-300 bg-sky-950/40 border border-sky-900/50 px-1.5 py-0.5 rounded">
                  {r.origem.tipo === "INCLUIDO" ? "Incluído" : "Alterado"} · {r.origem.por}
                </span>
              )}
            </div>
            <p className="mt-1.5 text-slate-300 leading-relaxed">{r.descricao}</p>
          </li>
        ))}
      </ul>
      <Paginacao pagina={pagina} totalPaginas={totalPaginas} aoMudar={setPagina} />
    </div>
  );
}

function ListaCodigos({ rotulo, codigos, cor }: { rotulo: string; codigos: string[]; cor: string }) {
  if (codigos.length === 0) return null;
  return (
    <div>
      <p className={`text-xs font-semibold ${cor}`}>{rotulo} ({codigos.length})</p>
      <p className="mt-1 text-xs text-slate-400 leading-relaxed">{codigos.join(" · ")}</p>
    </div>
  );
}

export default function BibliotecaPage() {
  const { data: session } = useSession();
  const admin = session?.user?.role === "ADMIN";
  const { avisar, confirmar } = useDialogo();
  const [itens, setItens] = useState<Item[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aberto, setAberto] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    const j = await (await fetch("/api/biblioteca")).json();
    if (!j.success) throw new Error(j.message);
    return j.data as Item[];
  }, []);

  useEffect(() => {
    let ativo = true;
    carregar().then((x) => { if (ativo) setItens(x); }).catch((e) => { if (ativo) setErro(mensagemDeErro(e, "Erro ao carregar a biblioteca.")); });
    return () => { ativo = false; };
  }, [carregar]);

  async function aplicar(item: Item, acao: "adicionar" | "atualizar") {
    const ok = await confirmar(
      acao === "adicionar"
        ? { titulo: `Adicionar ${item.nome}?`, mensagem: `Cria a norma com ${item.totalRequisitos} requisitos na versão de ${dataBr(item.versao)}. O texto dos requisitos fica travado; a decisão de aplicabilidade e o mapeamento de controles continuam com você.`, textoConfirmar: "Adicionar" }
        : { titulo: `Atualizar ${item.nome}?`, mensagem: "Requisitos com texto alterado perdem a decisão da Declaração de Aplicabilidade e precisam ser decididos de novo. Requisitos que saíram da norma ficam como revogados, com os mapeamentos preservados.", textoConfirmar: "Atualizar", perigo: true },
    );
    if (!ok) return;
    setOcupado(item.id);
    try {
      const r = await fetch(`/api/biblioteca/${item.id}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ acao }) });
      const j = await r.json();
      if (!j.success) throw new Error(j.message);
      avisar(acao === "adicionar" ? `${item.nome} adicionada com ${j.data.requisitos} requisitos.` : `${item.nome} atualizada para a versão de ${dataBr(item.versao)}.`, "sucesso");
      setItens(await carregar());
    } catch (e) {
      avisar(mensagemDeErro(e, "Não foi possível concluir."), "erro");
    } finally {
      setOcupado(null);
    }
  }

  return (
    <main className="max-w-5xl mx-auto px-6 py-10 space-y-6">
      <header>
        <h1 className="text-xl font-semibold text-white">Biblioteca de frameworks</h1>
        <p className="mt-1 text-sm text-slate-400 max-w-3xl">
          Normas regulatórias prontas, com os requisitos cadastrados a partir do texto oficial compilado. Nada entra no ambiente sem que um administrador adicione.
          Cada requisito traz o dispositivo e um resumo fiel: confira sempre a fonte oficial. Normas com direitos reservados (ISO/IEC 27001, PCI DSS) continuam pela importação de planilha.
        </p>
      </header>

      {erro && <p className="rounded-lg border border-red-800/60 bg-red-950/40 px-4 py-3 text-sm text-red-300">{erro}</p>}
      {!itens && !erro && <div className="h-40 rounded-xl border border-slate-800 bg-slate-900 animate-pulse" />}

      {itens?.map((item) => (
        <section key={item.id} className="rounded-xl border border-slate-800 bg-slate-900 p-6 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-lg font-semibold text-white">{item.nome}</h2>
                <span className={`shrink-0 text-[11px] px-2 py-0.5 rounded border ${SITUACAO[item.situacao].cor}`}>{SITUACAO[item.situacao].texto}</span>
              </div>
              <p className="mt-1 text-sm text-slate-400">{item.titulo}</p>
            </div>
            <div className="flex shrink-0 gap-2">
              <button className={botaoSec} onClick={() => setAberto(aberto === item.id ? null : item.id)}>{aberto === item.id ? "Ocultar requisitos" : "Ver requisitos"}</button>
              {admin && item.situacao === "DISPONIVEL" && <button className={botao} disabled={ocupado !== null} onClick={() => aplicar(item, "adicionar")}>{ocupado === item.id ? "Adicionando…" : "Adicionar"}</button>}
              {admin && item.situacao === "ATUALIZACAO" && <button className={botao} disabled={ocupado !== null} onClick={() => aplicar(item, "atualizar")}>{ocupado === item.id ? "Atualizando…" : "Atualizar"}</button>}
            </div>
          </div>

          <dl className="grid gap-3 text-sm sm:grid-cols-3">
            <div><dt className="text-xs uppercase tracking-wider text-slate-500">Órgão</dt><dd className="mt-0.5 text-slate-200">{item.orgao === "CMN" ? "Conselho Monetário Nacional" : "Banco Central do Brasil"}</dd></div>
            <div><dt className="text-xs uppercase tracking-wider text-slate-500">Redação</dt><dd className="mt-0.5 text-slate-200">Compilada até {dataBr(item.versao)}</dd></div>
            <div><dt className="text-xs uppercase tracking-wider text-slate-500">Requisitos</dt><dd className="mt-0.5 text-slate-200">{item.totalRequisitos}</dd></div>
            <div className="sm:col-span-3"><dt className="text-xs uppercase tracking-wider text-slate-500">Alterada por</dt><dd className="mt-0.5 text-slate-300">{item.alteradoPor.join(" · ")}</dd></div>
            <div className="sm:col-span-3"><dt className="text-xs uppercase tracking-wider text-slate-500">A quem se aplica</dt><dd className="mt-0.5 text-slate-300">{item.aplicabilidade}</dd></div>
          </dl>
          <ul className="list-disc pl-5 space-y-1 text-xs text-slate-400">
            {item.observacoes.map((o) => <li key={o}>{o}</li>)}
          </ul>
          <a href={item.fonteOficial} target="_blank" rel="noopener noreferrer" className="inline-block text-xs text-indigo-300 hover:text-indigo-200">Texto oficial no site do Banco Central ↗</a>

          {item.situacao === "CONFLITO_NOME" && (
            <p className="rounded-lg border border-red-900/50 bg-red-950/30 px-4 py-3 text-sm text-red-200">
              Já existe uma norma cadastrada à mão com o nome “{item.nome}”. Para usar a versão da biblioteca, renomeie ou exclua essa norma em Frameworks.
            </p>
          )}
          {item.norma && (
            <div className="flex flex-wrap items-center gap-4 rounded-lg border border-slate-800 bg-slate-950/40 px-4 py-3 text-sm">
              <span className="text-slate-300">No ambiente: versão de {dataBr(item.norma.versao)}, {item.norma.vigentes} requisitos vigentes{item.norma.revogados > 0 ? `, ${item.norma.revogados} revogado(s)` : ""}.</span>
              <Link href={`/normas/${item.norma.id}/soa`} className="text-indigo-300 hover:text-indigo-200">Declaração de Aplicabilidade →</Link>
            </div>
          )}
          {item.diferenca && (
            <div className="space-y-3 rounded-lg border border-amber-900/50 bg-amber-950/20 px-4 py-3">
              <p className="text-sm text-amber-200">A biblioteca tem a redação de {dataBr(item.versao)}. O que muda ao atualizar:</p>
              <ListaCodigos rotulo="Novos" codigos={item.diferenca.novos} cor="text-emerald-300" />
              <ListaCodigos rotulo="Texto alterado (perdem a decisão da SoA)" codigos={item.diferenca.alterados} cor="text-amber-300" />
              <ListaCodigos rotulo="Revogados (saem da SoA, mapeamentos preservados)" codigos={item.diferenca.revogados} cor="text-red-300" />
              <ListaCodigos rotulo="Restaurados" codigos={item.diferenca.restaurados} cor="text-sky-300" />
            </div>
          )}

          {aberto === item.id && <ListaRequisitos id={item.id} />}
        </section>
      ))}
    </main>
  );
}
