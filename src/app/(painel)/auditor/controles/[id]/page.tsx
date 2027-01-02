// src/app/(painel)/auditor/controles/[id]/page.tsx
//
// Controle do escopo, visão do auditor externo: requisitos com a decisão da SoA, evidências aprovadas do
// período (download com SHA-256), testes do período e políticas vigentes.
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { mensagemDeErro } from "@/lib/erro";

type Controle = {
  id: string; nome: string; descricao: string | null; periodicidadeDias: number; tamanhoSugerido: number;
  requisitos: { id: string; codigo: string; descricao: string; norma: string; aplicabilidade: { aplicavel: boolean; justificativa: string } | null }[];
  evidencias: { id: string; nomeArquivo: string; descricao: string | null; periodoReferencia: string | null; dataUpload: string; revisadoEm: string | null; parecer: string | null; revisadoPor: { nome: string } | null }[];
  testes: { id: string; resultado: string; metodo: string; periodoInicio: string; periodoFim: string; procedimento: string; amostra: string | null; conclusao: string; executadoPor: { nome: string } | null }[];
  politicas: { id: string; codigo: string; numero: number; titulo: string | null; hash: string; aprovadoEm: string | null }[];
};

const data = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");
const COR_RESULTADO: Record<string, string> = { EFETIVO: "text-emerald-300", PARCIALMENTE_EFETIVO: "text-amber-300", INEFETIVO: "text-red-300" };

export default function ControleAuditorPage() {
  const { id } = useParams<{ id: string }>();
  const [c, setC] = useState<Controle | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [politica, setPolitica] = useState<{ codigo: string; numero: number; titulo: string | null; conteudo: string; hash: string } | null>(null);

  useEffect(() => {
    let ativo = true;
    fetch(`/api/auditor/controles/${id}`).then((r) => r.json()).then((j) => {
      if (!ativo) return;
      if (!j.success) setErro(j.message);
      else setC(j.data);
    }).catch((e) => { if (ativo) setErro(mensagemDeErro(e, "Erro ao carregar o controle.")); });
    return () => { ativo = false; };
  }, [id]);

  async function lerPolitica(versaoId: string) {
    const j = await (await fetch(`/api/auditor/politicas/${versaoId}`)).json();
    if (j.success) setPolitica(j.data);
  }

  if (erro) return <main className="mx-auto max-w-5xl p-6 text-sm text-red-300">{erro}</main>;
  if (!c) return <main className="mx-auto max-w-5xl p-6 text-sm text-slate-400">Carregando...</main>;

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <div>
        <p className="text-xs text-slate-400"><Link href="/auditor" className="hover:text-indigo-300">Área do auditor</Link> · controle</p>
        <h1 className="text-2xl font-semibold text-white">{c.nome}</h1>
        {c.descricao && <p className="mt-1 text-sm text-slate-300">{c.descricao}</p>}
        <p className="mt-1 text-xs text-slate-500">Revisão a cada {c.periodicidadeDias} dia(s) · amostra sugerida: {c.tamanhoSugerido}</p>
      </div>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <h2 className="text-sm font-medium text-white">Requisitos atendidos e Declaração de Aplicabilidade</h2>
        <ul className="mt-2 space-y-2 text-sm">
          {c.requisitos.map((r) => (
            <li key={r.id}>
              <span className="font-mono text-xs text-indigo-300">{r.norma} {r.codigo}</span> <span className="text-slate-200">{r.descricao}</span>
              <div className="text-xs text-slate-400">{r.aplicabilidade ? `${r.aplicabilidade.aplicavel ? "Aplicável" : "Não aplicável"}: ${r.aplicabilidade.justificativa}` : "Sem decisão na SoA"}</div>
            </li>
          ))}
        </ul>
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <h2 className="text-sm font-medium text-white">Evidências aprovadas no período auditado ({c.evidencias.length})</h2>
        {c.evidencias.length === 0 ? <p className="mt-2 text-sm text-slate-500">Nenhuma no período.</p> : (
          <ul className="mt-2 divide-y divide-slate-800 text-sm">
            {c.evidencias.map((e) => (
              <li key={e.id} className="py-2">
                <a href={`/api/auditor/evidencias/${e.id}/arquivo`} target="_blank" rel="noopener noreferrer" className="text-indigo-300 hover:text-indigo-200">{e.nomeArquivo}</a>
                <div className="text-xs text-slate-400">{e.descricao}{e.periodoReferencia && ` · período ${e.periodoReferencia}`} · enviada em {data(e.dataUpload)}{e.revisadoEm && ` · aprovada em ${data(e.revisadoEm)} por ${e.revisadoPor?.nome ?? "—"}`}</div>
                {e.parecer && <div className="text-xs text-slate-500">Parecer: {e.parecer}</div>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <h2 className="text-sm font-medium text-white">Testes de controle do período ({c.testes.length})</h2>
        {c.testes.length === 0 ? <p className="mt-2 text-sm text-slate-500">Nenhum teste registrado no período.</p> : (
          <ul className="mt-2 divide-y divide-slate-800 text-sm">
            {c.testes.map((t) => (
              <li key={t.id} className="py-2">
                <span className={COR_RESULTADO[t.resultado] ?? "text-slate-200"}>{t.resultado.replace(/_/g, " ").toLowerCase()}</span> <span className="text-xs text-slate-400">· {t.metodo.toLowerCase()} · {data(t.periodoInicio)} a {data(t.periodoFim)} · por {t.executadoPor?.nome ?? "—"}</span>
                <div className="text-xs text-slate-300">{t.procedimento}</div>
                {t.amostra && <div className="text-xs text-slate-500">Amostra: {t.amostra}</div>}
                <div className="text-xs text-slate-400">Conclusão: {t.conclusao}</div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <h2 className="text-sm font-medium text-white">Políticas vigentes</h2>
        {c.politicas.length === 0 ? <p className="mt-2 text-sm text-slate-500">Nenhuma política ligada.</p> : (
          <ul className="mt-2 space-y-1 text-sm">
            {c.politicas.map((p) => (
              <li key={p.id}><button onClick={() => void lerPolitica(p.id)} className="text-indigo-300 hover:text-indigo-200">{p.codigo} — {p.titulo} (versão {p.numero})</button> <code className="break-all text-[10px] text-slate-500">{p.hash}</code></li>
            ))}
          </ul>
        )}
        {politica && (
          <article className="mt-3 rounded-lg border border-slate-800 bg-slate-950 p-4">
            <p className="text-xs text-slate-400">{politica.codigo} · versão {politica.numero} · SHA-256 {politica.hash}</p>
            <p className="mt-2 whitespace-pre-wrap text-sm text-slate-200">{politica.conteudo}</p>
          </article>
        )}
      </section>
    </main>
  );
}
