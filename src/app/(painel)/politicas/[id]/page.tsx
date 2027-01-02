// src/app/(painel)/politicas/[id]/page.tsx
//
// Detalhe da política: texto vigente (texto puro, sem marcação), "li e concordo", adesão, versões e
// controles. ADMIN e AUDITOR mantêm o rascunho; ADMIN aprova, e quem escreveu ou editou o rascunho
// não o aprova. Aprovação e ciência levam o hash do texto que está na tela.
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useDialogo } from "@/components/Dialogo";
import { mensagemDeErro } from "@/lib/erro";
import { ROTULO_STATUS_VERSAO, type StatusVersao } from "@/lib/politicas";

type Detalhe = {
  politica: { id: string; codigo: string; titulo: string; descricao: string | null; periodicidadeRevisaoDias: number };
  controles: { id: string; nome: string }[];
  vigente: { numero: number; conteudo: string; hash: string; resumoMudancas: string | null; aprovadoEm: string; aprovadoPor: string | null; autoaprovacao: boolean; proximaRevisao: string; revisaoVencida: boolean; ciencias: number; cienciasExcluidos: number; usuarios: number; adesao: number | null; minhaCiencia: string | null } | null;
  rascunho?: { numero: number; conteudo: string; hash: string; resumoMudancas: string | null; titulo: string; periodicidadeRevisaoDias: number; hashRevisao: string; autores: string[]; souAutor: boolean } | null;
  versoes: { numero: number; status: StatusVersao; titulo: string | null; hash: string; resumoMudancas: string | null; aprovadoEm: string; aprovadoPor: string | null; autoaprovacao: boolean; substituidaEm: string | null; ciencias: number }[];
};

const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const data = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

export default function PoliticaPage() {
  const { id } = useParams<{ id: string }>();
  const { data: session } = useSession();
  const { confirmar, avisar } = useDialogo();
  const papel = session?.user?.role;
  const gestao = papel === "ADMIN" || papel === "AUDITOR";
  const eAdmin = papel === "ADMIN";
  const [d, setD] = useState<Detalhe | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [edicao, setEdicao] = useState<{ conteudo: string; resumoMudancas: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const buscar = useCallback(async (): Promise<Detalhe> => {
    const j = await (await fetch(`/api/politicas/${id}`)).json();
    if (!j.success) throw new Error(j.message);
    return j.data;
  }, [id]);
  const recarregar = useCallback(async () => {
    try { setD(await buscar()); } catch (e) { setErro(mensagemDeErro(e, "Erro ao carregar a política.")); }
  }, [buscar]);

  useEffect(() => {
    let ativo = true;
    buscar().then((x) => { if (ativo) setD(x); }).catch((e) => { if (ativo) setErro(mensagemDeErro(e, "Erro ao carregar a política.")); });
    return () => { ativo = false; };
  }, [buscar]);

  async function chamar(url: string, metodo: string, corpo: unknown, sucesso: string) {
    setOcupado(true);
    try {
      const r = await fetch(url, { method: metodo, headers: { "content-type": "application/json" }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
      const j = r.status === 204 ? { success: true } : await r.json();
      if (!j.success) {
        if (r.status === 409) await recarregar();
        throw new Error(j.message);
      }
      avisar(sucesso, "sucesso");
      await recarregar();
      return true;
    } catch (e) {
      avisar(mensagemDeErro(e, "Erro ao salvar."), "erro");
      return false;
    } finally {
      setOcupado(false);
    }
  }

  async function darCiencia() {
    if (!d?.vigente) return;
    const ok = await confirmar({ titulo: "Registrar ciência?", mensagem: `Declaro que li e concordo com a versão ${d.vigente.numero} de "${d.politica.titulo}". O registro guarda a data, o IP e o hash do texto lido, e não pode ser desfeito.` });
    if (ok) await chamar(`/api/politicas/${id}/ciencia`, "POST", { hash: d.vigente.hash }, "Ciência registrada.");
  }

  async function aprovar() {
    if (!d?.rascunho) return;
    const ok = await confirmar({ titulo: `Aprovar e publicar a versão ${d.rascunho.numero}?`, mensagem: `O texto, o resumo das mudanças, o título "${d.rascunho.titulo}" e a revisão a cada ${d.rascunho.periodicidadeRevisaoDias} dias passam a valer, ficam imutáveis e todos os usuários precisarão dar ciência de novo. Se algo mudar antes, a aprovação é recusada.` });
    if (ok) await chamar(`/api/politicas/${id}/aprovar`, "POST", { hash: d.rascunho.hashRevisao }, `Versão ${d.rascunho.numero} publicada.`);
  }

  async function salvarRascunho() {
    if (!edicao) return;
    if (await chamar(`/api/politicas/${id}/rascunho`, "PUT", { conteudo: edicao.conteudo, resumoMudancas: edicao.resumoMudancas || undefined }, "Rascunho salvo.")) setEdicao(null);
  }

  async function descartar() {
    if (await confirmar({ titulo: "Descartar o rascunho?", mensagem: "O texto do rascunho é apagado. A versão vigente continua valendo.", perigo: true })) await chamar(`/api/politicas/${id}/rascunho`, "DELETE", undefined, "Rascunho descartado.");
  }

  if (erro) return <main className="p-8 text-red-300">{erro}</main>;
  if (!d) return <main className="p-8 text-slate-400">Carregando...</main>;
  const { politica, vigente } = d;
  const rascunho = d.rascunho ?? null;

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <div>
        <Link href="/politicas" className="text-xs text-slate-400 hover:text-indigo-300">← Políticas</Link>
        <h1 className="mt-1 text-2xl font-semibold text-white"><span className="font-mono text-base text-slate-400">{politica.codigo}</span> {politica.titulo}</h1>
        {politica.descricao && <p className="text-sm text-slate-400">{politica.descricao}</p>}
        <p className="mt-1 text-xs text-slate-500">Revisão a cada {politica.periodicidadeRevisaoDias} dias.{d.controles.length > 0 && " Fundamenta:"} {d.controles.map((c) => <Link key={c.id} href={`/controles/${c.id}`} className="ml-1 rounded border border-slate-700 px-1.5 py-0.5 text-[11px] text-slate-300 hover:text-indigo-300">{c.nome}</Link>)}</p>
      </div>

      {vigente ? (
        <section className="grid gap-4 md:grid-cols-3">
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <p className="text-xs text-slate-400">Versão vigente</p>
            <p className="mt-1 text-xl font-semibold text-white">v{vigente.numero}</p>
            <p className="text-xs text-slate-500">Aprovada em {dataHora(vigente.aprovadoEm)} por {vigente.aprovadoPor ?? "usuário removido"}{vigente.autoaprovacao && " (autoaprovação)"}</p>
            <p className="mt-1 break-all font-mono text-[11px] text-slate-600" title={vigente.hash}>SHA-256 {vigente.hash.slice(0, 16)}…</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <p className="text-xs text-slate-400">Próxima revisão</p>
            <p className={`mt-1 text-xl font-semibold ${vigente.revisaoVencida ? "text-red-300" : "text-white"}`}>{data(vigente.proximaRevisao)}</p>
            <p className="text-xs text-slate-500">{vigente.revisaoVencida ? "Vencida: abra um rascunho e revise." : "No prazo."}</p>
          </div>
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <p className="text-xs text-slate-400">Adesão (li e concordo)</p>
            <p className="mt-1 text-xl font-semibold text-emerald-300">{vigente.adesao ?? 0}%</p>
            <p className="text-xs text-slate-500">{vigente.ciencias} de {vigente.usuarios} usuário(s) desta versão{vigente.cienciasExcluidos > 0 && ` (e ${vigente.cienciasExcluidos} de usuário(s) já excluído(s), fora do percentual)`}.{gestao && <> <a href={`/api/politicas/${id}/ciencias`} className="text-indigo-300 hover:text-indigo-200">Lista em Excel/CSV</a></>}</p>
          </div>
        </section>
      ) : (
        <p className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm text-slate-400">Esta política ainda não foi publicada.</p>
      )}

      {vigente && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 p-4">
            <h2 className="text-sm font-medium text-white">Texto vigente (v{vigente.numero})</h2>
            {vigente.minhaCiencia ? (
              <span className="text-xs text-emerald-300">Você registrou ciência em {dataHora(vigente.minhaCiencia)}.</span>
            ) : (
              <button onClick={() => void darCiencia()} disabled={ocupado} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-500 disabled:opacity-40">Li e concordo</button>
            )}
          </div>
          {vigente.resumoMudancas && <p className="border-b border-slate-800 px-4 py-2 text-xs text-slate-400">Mudanças desta versão: {vigente.resumoMudancas}</p>}
          <div className="max-h-[32rem] overflow-y-auto whitespace-pre-wrap p-4 text-sm leading-relaxed text-slate-200">{vigente.conteudo}</div>
        </section>
      )}

      {gestao && (
        <section className="rounded-xl border border-indigo-900/50 bg-slate-900/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-medium text-white">{rascunho ? `Rascunho da versão ${rascunho.numero}` : "Próxima versão"}</h2>
            <div className="flex flex-wrap gap-2">
              {!rascunho && vigente && <button onClick={() => void chamar(`/api/politicas/${id}/rascunho`, "POST", {}, "Rascunho aberto a partir do texto vigente.")} disabled={ocupado} className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800">Abrir rascunho a partir da vigente</button>}
              {rascunho && !edicao && <button onClick={() => setEdicao({ conteudo: rascunho.conteudo, resumoMudancas: rascunho.resumoMudancas ?? "" })} className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800">Editar</button>}
              {rascunho && !edicao && <button onClick={() => void descartar()} disabled={ocupado} className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-red-300 hover:bg-slate-800">Descartar</button>}
              {rascunho && !edicao && eAdmin && (
                <button onClick={() => void aprovar()} disabled={ocupado || rascunho.souAutor} title={rascunho.souAutor ? "Você escreveu ou editou este rascunho: outro administrador aprova" : undefined} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40">Aprovar e publicar</button>
              )}
            </div>
          </div>
          {rascunho && (
            <p className="mt-1 text-xs text-slate-500">Autores: {rascunho.autores.join(", ") || "—"}. Quem escreveu ou editou não aprova.{rascunho.souAutor && eAdmin && " Você é autor: peça a outro administrador."}</p>
          )}
          {rascunho && (
            <p className="mt-1 text-xs text-slate-500">Aprova-se junto com o texto: título “{rascunho.titulo}”, revisão a cada {rascunho.periodicidadeRevisaoDias} dias.</p>
          )}
          {rascunho && !edicao && (
            <>
              {rascunho.resumoMudancas && <p className="mt-2 text-xs text-slate-400">Mudanças: {rascunho.resumoMudancas}</p>}
              <div className="mt-3 max-h-80 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-800 bg-slate-950/60 p-3 text-sm text-slate-300">{rascunho.conteudo}</div>
            </>
          )}
          {edicao && (
            <div className="mt-3 space-y-2">
              <label className="block text-xs text-slate-400">Resumo das mudanças<input value={edicao.resumoMudancas} onChange={(e) => setEdicao({ ...edicao, resumoMudancas: e.target.value })} maxLength={1000} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200" /></label>
              <textarea value={edicao.conteudo} onChange={(e) => setEdicao({ ...edicao, conteudo: e.target.value })} rows={14} maxLength={100_000} className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2 font-mono text-sm text-slate-200" />
              <div className="flex justify-end gap-2">
                <button onClick={() => setEdicao(null)} className="rounded-lg px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800">Cancelar</button>
                <button onClick={() => void salvarRascunho()} disabled={ocupado || edicao.conteudo.trim().length < 20} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40">Salvar rascunho</button>
              </div>
            </div>
          )}
          {!rascunho && !vigente && <p className="mt-2 text-xs text-slate-500">Sem rascunho nem versão publicada.</p>}
        </section>
      )}

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <h2 className="text-sm font-medium text-white">Versões publicadas</h2>
        {d.versoes.length === 0 ? <p className="mt-2 text-xs text-slate-500">Nenhuma ainda.</p> : (
          <ul className="mt-2 divide-y divide-slate-800 text-sm">
            {d.versoes.map((v) => (
              <li key={v.numero} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="text-slate-300">
                  <b className="text-white">v{v.numero}</b> · {ROTULO_STATUS_VERSAO[v.status]} · aprovada em {data(v.aprovadoEm)} por {v.aprovadoPor ?? "usuário removido"}{v.autoaprovacao && " (autoaprovação)"}
                  {v.substituidaEm && <span className="text-slate-500"> · substituída em {data(v.substituidaEm)}</span>}
                  {v.resumoMudancas && <span className="text-slate-500"> · {v.resumoMudancas}</span>}
                </span>
                <span className="text-xs text-slate-500">{v.ciencias} ciência(s) · <span className="font-mono" title={v.hash}>{v.hash.slice(0, 12)}…</span></span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
