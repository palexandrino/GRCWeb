// src/app/(painel)/auditor/amostras/[numero]/page.tsx
//
// Amostra sorteada, visão do auditor externo: semente, hash e lista da população, itens sorteados e a
// conferência refeita pelo servidor. A população pode ser baixada para refazer o sorteio fora do sistema.
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { mensagemDeErro } from "@/lib/erro";

type Amostra = {
  numero: number; controleNome: string; periodoInicio: string; periodoFim: string; metodo: string; semente: string; tamanhoSolicitado: number;
  tamanhoPopulacao: number; tamanhoAmostra: number; hashPopulacao: string; populacaoIds: string[]; itensIds: string[]; criadoPorNome: string; criadoEm: string;
  pedidos: { numero: number; status: string }[];
  conferencia: { hashConfere: boolean; itensConferem: boolean };
  itens: { id: string; evidencia: { nomeArquivo: string; dataUpload: string; periodoReferencia: string | null } | null }[];
};

const data = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");

export default function AmostraAuditorPage() {
  const { numero } = useParams<{ numero: string }>();
  const [a, setA] = useState<Amostra | null>(null);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    let ativo = true;
    fetch(`/api/auditor/amostras/${numero}`).then((r) => r.json()).then((j) => {
      if (!ativo) return;
      if (!j.success) setErro(j.message);
      else setA(j.data);
    }).catch((e) => { if (ativo) setErro(mensagemDeErro(e, "Erro ao carregar a amostra.")); });
    return () => { ativo = false; };
  }, [numero]);

  function baixarPopulacao() {
    if (!a) return;
    const blob = new Blob([a.populacaoIds.join("\n")], { type: "text/plain;charset=utf-8" }); // igual ao que entra no hash
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `amostra-${a.numero}-populacao.txt`;
    link.click();
    URL.revokeObjectURL(url);
  }

  if (erro) return <main className="mx-auto max-w-5xl p-6 text-sm text-red-300">{erro}</main>;
  if (!a) return <main className="mx-auto max-w-5xl p-6 text-sm text-slate-400">Carregando...</main>;
  const confere = a.conferencia.hashConfere && a.conferencia.itensConferem;

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <div>
        <p className="text-xs text-slate-400"><Link href="/auditor" className="hover:text-indigo-300">Área do auditor</Link> · amostra {a.numero}</p>
        <h1 className="text-2xl font-semibold text-white">Amostra {a.numero} — {a.controleNome}</h1>
        <p className="text-sm text-slate-400">{a.tamanhoAmostra} de {a.tamanhoPopulacao} evidência(s) aprovada(s) entre {data(a.periodoInicio)} e {data(a.periodoFim)} · sorteada por {a.criadoPorNome} em {new Date(a.criadoEm).toLocaleString("pt-BR")}{a.pedidos[0] && <> · <Link href={`/auditor/pedidos/${a.pedidos[0].numero}`} className="text-indigo-300 hover:text-indigo-200">pedido {a.pedidos[0].numero}</Link></>}</p>
      </div>

      <section className={`rounded-xl border p-4 text-sm ${confere ? "border-emerald-900 bg-emerald-950/20 text-emerald-200" : "border-red-900 bg-red-950/20 text-red-200"}`}>
        {confere ? "Conferida: o hash da população e os itens batem com o algoritmo." : "Atenção: a conferência não bateu."}
        <p className="mt-2 text-xs text-slate-400">Como refazer fora do sistema: para cada id da população, calcule SHA-256 de &quot;semente:id&quot; (texto UTF-8, em hexadecimal); ordene do menor para o maior e pegue os {a.tamanhoAmostra} primeiros. O hash da população é o SHA-256 dos ids ordenados, um por linha, sem quebra no fim.</p>
      </section>

      <section className="grid gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-xs md:grid-cols-2">
        <div><p className="text-slate-500">Método</p><p className="font-mono text-slate-200">{a.metodo}</p></div>
        <div><p className="text-slate-500">Semente</p><p className="break-all font-mono text-slate-200">{a.semente}</p></div>
        <div className="md:col-span-2"><p className="text-slate-500">Hash da população (SHA-256)</p><p className="break-all font-mono text-slate-200">{a.hashPopulacao}</p></div>
        <div><button onClick={baixarPopulacao} className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800">Baixar a lista da população ({a.tamanhoPopulacao})</button></div>
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <h2 className="text-sm font-medium text-white">Itens sorteados</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm">
          {a.itens.map((i) => (
            <li key={i.id} className="text-slate-200">
              {i.evidencia ? <a href={`/api/auditor/evidencias/${i.id}/arquivo`} target="_blank" rel="noopener noreferrer" className="text-indigo-300 hover:text-indigo-200">{i.evidencia.nomeArquivo}</a> : <span className="text-slate-500">evidência removida do repositório</span>}
              <span className="text-xs text-slate-500"> · {i.evidencia && `enviada em ${data(i.evidencia.dataUpload)}`}{i.evidencia?.periodoReferencia && ` · ${i.evidencia.periodoReferencia}`} · <code>{i.id}</code></span>
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
