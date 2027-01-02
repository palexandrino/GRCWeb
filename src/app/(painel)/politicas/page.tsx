// src/app/(painel)/politicas/page.tsx
//
// Políticas: versão vigente, próxima revisão, adesão ("li e concordo") e a ciência de quem está
// vendo. ADMIN e AUDITOR criam políticas (começam como rascunho).
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useDialogo } from "@/components/Dialogo";
import { Paginacao, usePaginacao } from "@/components/Paginacao";
import { mensagemDeErro } from "@/lib/erro";

type Linha = {
  id: string;
  codigo: string;
  titulo: string;
  vigente: { numero: number; aprovadoEm: string; proximaRevisao: string | null; revisaoVencida: boolean; ciencias: number; adesao: number | null; minhaCiencia: string | null } | null;
  rascunho?: { numero: number } | null;
};

const data = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");
const FORM_VAZIO = { codigo: "", titulo: "", periodicidadeRevisaoDias: 365, conteudo: "" };

export default function PoliticasPage() {
  const { data: session } = useSession();
  const { avisar } = useDialogo();
  const router = useRouter();
  const gestao = session?.user?.role === "ADMIN" || session?.user?.role === "AUDITOR";
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);
  const [form, setForm] = useState(FORM_VAZIO);
  const [salvando, setSalvando] = useState(false);

  const buscar = useCallback(async (): Promise<Linha[]> => {
    const j = await (await fetch("/api/politicas")).json();
    if (!j.success) throw new Error(j.message);
    return j.data;
  }, []);

  useEffect(() => {
    let ativo = true;
    buscar()
      .then((d) => { if (ativo) { setLinhas(d); setCarregando(false); } })
      .catch((e) => { if (ativo) { setErro(mensagemDeErro(e, "Erro ao carregar as políticas.")); setCarregando(false); } });
    return () => { ativo = false; };
  }, [buscar]);

  const { termo, setTermo, pagina, setPagina, totalPaginas, itensDaPagina } = usePaginacao(linhas, (l) => [l.codigo, l.titulo], 20);
  const pendentes = linhas.filter((l) => l.vigente && !l.vigente.minhaCiencia).length;

  async function criar() {
    setSalvando(true);
    try {
      const r = await fetch("/api/politicas", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(form) });
      const j = await r.json();
      if (!j.success) throw new Error(j.message);
      avisar(`Política ${j.data.codigo} criada como rascunho. Outro administrador aprova a publicação.`, "sucesso");
      router.push(`/politicas/${j.data.id}`);
    } catch (e) {
      avisar(mensagemDeErro(e, "Erro ao criar a política."), "erro");
    } finally {
      setSalvando(false);
    }
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-white">Políticas</h1>
          <p className="text-sm text-slate-400">Versões aprovadas com segregação de funções, texto imutável com hash e o “li e concordo” de cada pessoa.</p>
        </div>
        {gestao && !criando && <button onClick={() => setCriando(true)} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500">Nova política</button>}
      </div>

      {pendentes > 0 && (
        <div className="rounded-xl border border-amber-800/50 bg-amber-950/20 px-4 py-3 text-sm text-amber-200">
          {pendentes === 1 ? "Uma política aguarda" : `${pendentes} políticas aguardam`} a sua leitura e ciência.
        </div>
      )}

      {criando && (
        <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <h2 className="text-sm font-medium text-white">Nova política (começa como rascunho da versão 1)</h2>
          <div className="grid gap-3 md:grid-cols-4">
            <label className="text-xs text-slate-400">Código<input value={form.codigo} onChange={(e) => setForm({ ...form, codigo: e.target.value })} placeholder="POL-SI-001" className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200" /></label>
            <label className="text-xs text-slate-400 md:col-span-2">Título<input value={form.titulo} onChange={(e) => setForm({ ...form, titulo: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200" /></label>
            <label className="text-xs text-slate-400">Revisão a cada (dias)<input type="number" min={30} max={1095} value={form.periodicidadeRevisaoDias} onChange={(e) => setForm({ ...form, periodicidadeRevisaoDias: Number(e.target.value) })} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200" /></label>
          </div>
          <label className="block text-xs text-slate-400">Texto da política<textarea value={form.conteudo} onChange={(e) => setForm({ ...form, conteudo: e.target.value })} rows={10} maxLength={100_000} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 font-mono text-sm text-slate-200" /></label>
          <div className="flex justify-end gap-2">
            <button onClick={() => { setCriando(false); setForm(FORM_VAZIO); }} className="rounded-lg px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800">Cancelar</button>
            <button onClick={() => void criar()} disabled={salvando || form.conteudo.trim().length < 20 || form.titulo.trim().length < 3} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40">{salvando ? "Criando..." : "Criar rascunho"}</button>
          </div>
        </section>
      )}

      <section className="rounded-xl border border-slate-800 bg-slate-900/60">
        <div className="border-b border-slate-800 p-4"><input value={termo} onChange={(e) => setTermo(e.target.value)} placeholder="Buscar por código ou título" className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200" /></div>
        {carregando ? <p className="p-4 text-sm text-slate-400">Carregando...</p> : erro ? <p className="p-4 text-sm text-red-300">{erro}</p> : linhas.length === 0 ? <p className="p-4 text-sm text-slate-500">Nenhuma política cadastrada.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500">
                  <th className="px-4 py-2 font-normal">Código</th>
                  <th className="px-4 py-2 font-normal">Política</th>
                  <th className="px-4 py-2 font-normal">Vigente</th>
                  <th className="px-4 py-2 font-normal">Próxima revisão</th>
                  <th className="px-4 py-2 font-normal">Adesão</th>
                  <th className="px-4 py-2 font-normal">Sua ciência</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {itensDaPagina.map((l) => (
                  <tr key={l.id}>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-300">{l.codigo}</td>
                    <td className="px-4 py-3"><Link href={`/politicas/${l.id}`} className="text-slate-100 hover:text-indigo-300">{l.titulo}</Link>{l.rascunho && <span className="ml-2 rounded-full border border-indigo-800/60 px-2 py-0.5 text-[11px] text-indigo-300">rascunho v{l.rascunho.numero}</span>}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-300">{l.vigente ? `v${l.vigente.numero} · ${data(l.vigente.aprovadoEm)}` : <span className="text-slate-500">não publicada</span>}</td>
                    <td className={`whitespace-nowrap px-4 py-3 ${l.vigente?.revisaoVencida ? "text-red-300" : "text-slate-300"}`}>{l.vigente?.proximaRevisao ? `${data(l.vigente.proximaRevisao)}${l.vigente.revisaoVencida ? " (vencida)" : ""}` : "—"}</td>
                    <td className="px-4 py-3">
                      {l.vigente?.adesao !== null && l.vigente?.adesao !== undefined ? (
                        <div className="flex items-center gap-2"><div className="h-1.5 w-20 rounded bg-slate-800"><div className="h-1.5 rounded bg-emerald-500" style={{ width: `${l.vigente.adesao}%` }} /></div><span className="text-xs tabular-nums text-slate-300">{l.vigente.adesao}%</span></div>
                      ) : <span className="text-slate-500">—</span>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {!l.vigente ? <span className="text-slate-500">—</span> : l.vigente.minhaCiencia ? <span className="text-xs text-emerald-300">Ciente em {data(l.vigente.minhaCiencia)}</span> : <Link href={`/politicas/${l.id}`} className="rounded-full border border-amber-800/60 px-2 py-0.5 text-xs text-amber-300 hover:bg-amber-950/40">Ler e dar ciência</Link>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="p-4"><Paginacao pagina={pagina} totalPaginas={totalPaginas} aoMudar={setPagina} /></div>
      </section>
    </main>
  );
}
