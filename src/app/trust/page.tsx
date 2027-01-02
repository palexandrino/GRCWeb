// src/app/trust/page.tsx
//
// Trust Center (v0.15.0), página PÚBLICA: certificações, resumo de conformidade, subprocessadores,
// documentos públicos e pedido de acesso aos documentos sob NDA. Sem login e sem dado interno.
"use client";

import { useEffect, useState } from "react";
import { ROTULO_CATEGORIA, type CategoriaDocumento } from "@/lib/trust";

type Pagina = {
  empresa: string; titulo: string; apresentacao: string; contatoSeguranca: string | null; atualizadoEm: string;
  certificacoes: { id: string; nome: string; emissor: string; escopo: string | null; emitidaEm: string; validaAte: string; documentoPublicoId: string | null; documentoSobNdaId: string | null }[];
  conformidade: { norma: string; requisitos: number; aplicaveis: number; implementados: number; parciais: number; percentual: number | null; soaAprovadaEm: string | null; soaVersao: number | null }[];
  subprocessadores: { nome: string; finalidade: string; localizacao: string }[];
  documentosPublicos: { id: string; titulo: string; descricao: string | null; categoria: CategoriaDocumento; tamanhoBytes: number; atualizadoEm: string }[];
  documentosSobNda: { id: string; titulo: string; descricao: string | null; categoria: CategoriaDocumento }[];
  termo: { id: string; numero: number; texto: string; hash: string } | null;
};

const data = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");
const tamanho = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

export default function TrustPage() {
  const [p, setP] = useState<Pagina | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [escolhidos, setEscolhidos] = useState<string[]>([]);
  const [form, setForm] = useState({ nome: "", email: "", empresa: "", motivo: "", site: "" });
  const [aceite, setAceite] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const [resultado, setResultado] = useState<{ ok: boolean; texto: string } | null>(null);

  useEffect(() => {
    let ativo = true;
    fetch("/api/trust").then((r) => r.json()).then((j) => {
      if (!ativo) return;
      if (!j.success) setErro(j.message ?? "Página indisponível.");
      else setP(j.data);
    }).catch(() => { if (ativo) setErro("Página indisponível."); });
    return () => { ativo = false; };
  }, []);

  useEffect(() => { if (p) document.title = `${p.titulo} · ${p.empresa}`; }, [p]);

  async function pedir() {
    if (!p?.termo) return;
    setEnviando(true);
    setResultado(null);
    try {
      const r = await fetch("/api/trust/solicitacoes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...form, documentoIds: escolhidos, termoId: p.termo.id, aceite }) });
      const j = await r.json();
      setResultado({ ok: j.success, texto: j.message });
      if (j.success) { setEscolhidos([]); setAceite(false); setForm({ nome: "", email: "", empresa: "", motivo: "", site: "" }); }
    } catch {
      setResultado({ ok: false, texto: "Não foi possível enviar. Tente de novo." });
    } finally {
      setEnviando(false);
    }
  }

  if (erro) return <main className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-sm text-slate-400">{erro}</main>;
  if (!p) return <main className="flex min-h-screen items-center justify-center bg-slate-950 p-6 text-sm text-slate-500">Carregando...</main>;
  const campo = "mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-slate-100";

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-5xl space-y-10 px-6 py-12">
        <header className="space-y-3">
          <p className="text-sm font-medium text-indigo-300">{p.empresa}</p>
          <h1 className="text-3xl font-semibold text-white">{p.titulo}</h1>
          {p.apresentacao && <p className="max-w-3xl whitespace-pre-wrap text-slate-300">{p.apresentacao}</p>}
          {p.contatoSeguranca && <p className="text-sm text-slate-400">Contato de segurança: <a href={`mailto:${p.contatoSeguranca}`} className="text-indigo-300 hover:text-indigo-200">{p.contatoSeguranca}</a></p>}
        </header>

        {p.certificacoes.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white">Certificações</h2>
            <div className="grid gap-3 md:grid-cols-2">
              {p.certificacoes.map((c) => (
                <div key={c.id} className="rounded-xl border border-emerald-900/60 bg-emerald-950/20 p-5">
                  <p className="text-xs font-medium uppercase tracking-wide text-emerald-300">Válida até {data(c.validaAte)}</p>
                  <p className="mt-1 text-lg font-semibold text-white">{c.nome}</p>
                  <p className="text-sm text-slate-300">Emitida por {c.emissor} em {data(c.emitidaEm)}</p>
                  {c.escopo && <p className="mt-2 text-xs text-slate-400">Escopo: {c.escopo}</p>}
                  {c.documentoPublicoId && <a href={`/api/trust/documentos/${c.documentoPublicoId}`} className="mt-3 inline-block text-sm text-indigo-300 hover:text-indigo-200">Baixar o certificado</a>}
                  {c.documentoSobNdaId && <p className="mt-3 text-xs text-slate-400">Certificado disponível sob NDA (peça abaixo).</p>}
                </div>
              ))}
            </div>
          </section>
        )}

        {p.conformidade.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white">Conformidade</h2>
            <p className="text-sm text-slate-400">Situação dos requisitos aplicáveis, a partir da nossa Declaração de Aplicabilidade e das evidências vigentes (requisito parcial conta como metade).</p>
            <div className="grid gap-3 md:grid-cols-2">
              {p.conformidade.map((c) => (
                <div key={c.norma} className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
                  <div className="flex items-baseline justify-between gap-2"><p className="font-medium text-white">{c.norma}</p><p className="text-2xl font-semibold text-indigo-300">{c.percentual === null ? "—" : `${c.percentual}%`}</p></div>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-800"><div className="h-full rounded-full bg-indigo-500" style={{ width: `${c.percentual ?? 0}%` }} /></div>
                  <p className="mt-2 text-xs text-slate-400">{c.implementados} implementado(s) e {c.parciais} parcial(is) de {c.aplicaveis} requisito(s) aplicável(is)</p>
                  {c.soaAprovadaEm && <p className="text-xs text-slate-500">Declaração de Aplicabilidade versão {c.soaVersao}, aprovada em {data(c.soaAprovadaEm)}</p>}
                </div>
              ))}
            </div>
          </section>
        )}

        {p.subprocessadores.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white">Subprocessadores</h2>
            <div className="overflow-hidden rounded-xl border border-slate-800">
              <table className="w-full text-sm">
                <thead className="bg-slate-900 text-left text-xs text-slate-400"><tr><th className="px-4 py-2 font-normal">Empresa</th><th className="px-4 py-2 font-normal">Finalidade</th><th className="px-4 py-2 font-normal">Localização</th></tr></thead>
                <tbody className="divide-y divide-slate-800">{p.subprocessadores.map((s) => <tr key={s.nome}><td className="px-4 py-2 text-slate-100">{s.nome}</td><td className="px-4 py-2 text-slate-300">{s.finalidade}</td><td className="px-4 py-2 text-slate-300">{s.localizacao}</td></tr>)}</tbody>
              </table>
            </div>
          </section>
        )}

        {p.documentosPublicos.length > 0 && (
          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-white">Documentos</h2>
            <ul className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-900/40">
              {p.documentosPublicos.map((d) => (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div><p className="text-slate-100">{d.titulo}</p><p className="text-xs text-slate-400">{ROTULO_CATEGORIA[d.categoria]}{d.descricao && ` · ${d.descricao}`} · {tamanho(d.tamanhoBytes)}</p></div>
                  <a href={`/api/trust/documentos/${d.id}`} className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800">Baixar</a>
                </li>
              ))}
            </ul>
          </section>
        )}

        {p.documentosSobNda.length > 0 && p.termo && (
          <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-6">
            <div>
              <h2 className="text-lg font-semibold text-white">Documentos sob confidencialidade</h2>
              <p className="text-sm text-slate-400">Escolha os documentos, informe seus dados e aceite o termo. Se o pedido for aprovado, você recebe um link pessoal por e-mail, com prazo e limite de downloads.</p>
            </div>
            <ul className="space-y-2">
              {p.documentosSobNda.map((d) => (
                <li key={d.id}>
                  <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-800 p-3 hover:border-slate-700">
                    <input type="checkbox" checked={escolhidos.includes(d.id)} onChange={() => setEscolhidos(escolhidos.includes(d.id) ? escolhidos.filter((x) => x !== d.id) : [...escolhidos, d.id])} className="mt-1" />
                    <span><span className="text-slate-100">{d.titulo}</span><span className="block text-xs text-slate-400">{ROTULO_CATEGORIA[d.categoria]}{d.descricao && ` · ${d.descricao}`}</span></span>
                  </label>
                </li>
              ))}
            </ul>
            <div className="grid gap-3 md:grid-cols-3">
              <label className="text-xs text-slate-400">Nome<input value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} autoComplete="name" className={campo} /></label>
              <label className="text-xs text-slate-400">E-mail corporativo<input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} autoComplete="email" className={campo} /></label>
              <label className="text-xs text-slate-400">Empresa<input value={form.empresa} onChange={(e) => setForm({ ...form, empresa: e.target.value })} autoComplete="organization" className={campo} /></label>
            </div>
            <label className="block text-xs text-slate-400">Para que você precisa (opcional)<textarea value={form.motivo} onChange={(e) => setForm({ ...form, motivo: e.target.value })} rows={2} maxLength={1000} className={campo} /></label>
            {/* Campo armadilha: escondido de pessoas; robôs costumam preencher. */}
            <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
              <label>Site<input tabIndex={-1} autoComplete="off" value={form.site} onChange={(e) => setForm({ ...form, site: e.target.value })} /></label>
            </div>
            <div>
              <p className="text-xs text-slate-400">Termo de confidencialidade, versão {p.termo.numero}</p>
              <div className="mt-1 max-h-48 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs text-slate-300">{p.termo.texto}</div>
              <p className="mt-1 break-all font-mono text-[10px] text-slate-500">SHA-256 do termo: {p.termo.hash}</p>
            </div>
            <label className="flex items-start gap-2 text-sm text-slate-200"><input type="checkbox" checked={aceite} onChange={(e) => setAceite(e.target.checked)} className="mt-1" />Li e aceito o termo de confidencialidade acima. Sei que o aceite, a data e o endereço de origem ficam registrados.</label>
            {resultado && <p className={`rounded-lg p-3 text-sm ${resultado.ok ? "bg-emerald-950/40 text-emerald-200" : "bg-red-950/40 text-red-200"}`}>{resultado.texto}</p>}
            <div className="flex justify-end"><button onClick={() => void pedir()} disabled={enviando || !aceite || escolhidos.length === 0 || form.nome.trim().length < 2 || !form.email.includes("@") || form.empresa.trim().length < 2} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40">{enviando ? "Enviando..." : "Pedir acesso"}</button></div>
          </section>
        )}

        <footer className="border-t border-slate-800 pt-6 text-xs text-slate-500">Atualizado em {new Date(p.atualizadoEm).toLocaleString("pt-BR")}. Publicado com o GRCWeb.</footer>
      </div>
    </main>
  );
}
