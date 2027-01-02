// src/app/trust/acesso/page.tsx
//
// Trust Center (v0.15.0), página PÚBLICA do link de acesso sob NDA. O token vem no fragmento da URL
// (#...), que o navegador não manda ao servidor; a página o tira da barra de endereço, guarda só em
// memória e o envia no cabeçalho x-token-acesso. O download é um POST, então o token nunca vai na URL.
"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ROTULO_CATEGORIA, type CategoriaDocumento } from "@/lib/trust";

type Acesso = { nome: string; empresa: string; expiraEm: string; downloadsRestantes: number; documentos: { id: string; titulo: string; descricao: string | null; categoria: CategoriaDocumento; tamanhoBytes: number }[] };

const tamanho = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

function nomeDoArquivo(cabecalho: string | null, padrao: string): string {
  const m = cabecalho?.match(/filename\*=UTF-8''([^;]+)/);
  try {
    return m?.[1] ? decodeURIComponent(m[1]) : padrao;
  } catch {
    return padrao;
  }
}

export default function AcessoTrustPage() {
  const [token, setToken] = useState<string | null>(null);
  const [a, setA] = useState<Acesso | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [baixando, setBaixando] = useState<string | null>(null);
  // O token é lido uma única vez: o efeito pode rodar de novo (modo estrito) depois de a URL ser limpa.
  const lido = useRef<string | null>(null);

  const carregar = useCallback(async (t: string) => {
    const j = await (await fetch("/api/trust/acesso", { headers: { "x-token-acesso": t }, cache: "no-store" })).json();
    if (!j.success) throw new Error(j.message);
    return j.data as Acesso;
  }, []);

  useEffect(() => {
    if (lido.current === null) {
      lido.current = window.location.hash.replace(/^#/, "");
      // Tira o token da barra de endereço (e do histórico desta entrada).
      window.history.replaceState(null, "", window.location.pathname);
    }
    const t = lido.current;
    let ativo = true;
    Promise.resolve().then(async () => {
      if (!t) throw new Error("Link incompleto. Abra o link exatamente como veio no e-mail.");
      if (ativo) setToken(t);
      const d = await carregar(t);
      if (ativo) setA(d);
    }).catch((e: unknown) => { if (ativo) setErro(e instanceof Error ? e.message : "Link inválido."); });
    return () => { ativo = false; };
  }, [carregar]);

  async function baixar(id: string, titulo: string) {
    if (!token) return;
    setBaixando(id);
    try {
      const r = await fetch(`/api/trust/acesso/documentos/${id}`, { method: "POST", headers: { "x-token-acesso": token } });
      if (!r.ok) {
        const j = await r.json().catch(() => ({ message: "Não foi possível baixar." }));
        throw new Error(j.message);
      }
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = nomeDoArquivo(r.headers.get("content-disposition"), `${titulo}.pdf`);
      link.click();
      URL.revokeObjectURL(url);
      setA(await carregar(token).catch(() => null));
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não foi possível baixar.");
    } finally {
      setBaixando(null);
    }
  }

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto max-w-3xl space-y-6 px-6 py-12">
        <h1 className="text-2xl font-semibold text-white">Documentos sob confidencialidade</h1>
        {erro && <p className="rounded-lg border border-amber-900 bg-amber-950/30 p-4 text-sm text-amber-200">{erro}</p>}
        {!a && !erro && <p className="text-sm text-slate-500">Conferindo o link...</p>}
        {a && (
          <>
            <p className="text-sm text-slate-300">Acesso de {a.nome} ({a.empresa}). Vale até {new Date(a.expiraEm).toLocaleString("pt-BR")} · {a.downloadsRestantes} download(s) restante(s). O uso segue o termo de confidencialidade que você aceitou.</p>
            {a.documentos.length === 0 ? <p className="text-sm text-slate-500">Nenhum documento disponível neste link.</p> : (
              <ul className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-900/40">
                {a.documentos.map((d) => (
                  <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                    <div><p className="text-slate-100">{d.titulo}</p><p className="text-xs text-slate-400">{ROTULO_CATEGORIA[d.categoria]}{d.descricao && ` · ${d.descricao}`} · {tamanho(d.tamanhoBytes)}</p></div>
                    <button onClick={() => void baixar(d.id, d.titulo)} disabled={baixando !== null || a.downloadsRestantes < 1} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40">{baixando === d.id ? "Baixando..." : "Baixar"}</button>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </main>
  );
}
