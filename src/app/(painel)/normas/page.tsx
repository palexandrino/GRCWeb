// src/app/(painel)/normas/page.tsx
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSession } from "next-auth/react";
import { useDialogo } from "@/components/Dialogo";

// ------------------------------------------------------------
// TIPOS
// ------------------------------------------------------------
type Norma = {
  id: string;
  nome: string;
  descricao: string | null;
  criadoEm: string;
  origemBiblioteca: string | null;
  versaoBiblioteca: string | null;
  _count?: { requisitos: number };
};

type FormState = { nome: string; descricao: string };
const FORM_VAZIO: FormState = { nome: "", descricao: "" };

// ------------------------------------------------------------
// COMPONENTE PRINCIPAL
// ------------------------------------------------------------
export default function NormasPage() {
  const { data: session } = useSession();
  const { confirmar } = useDialogo();
  const [normas, setNormas] = useState<Norma[]>([]);
  const [form, setForm] = useState<FormState>(FORM_VAZIO);
  const [editando, setEditando] = useState<Norma | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [excluindoId, setExcluindoId] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);

  // Identifica o nível de privilégio do usuário autenticado
  const eAdmin = session?.user?.role === "ADMIN";

  // --- Busca todas as Normas ao montar a página ---
  useEffect(() => {
    buscarNormas();
  }, []);

  // Limpa mensagens de feedback após 4 segundos
  useEffect(() => {
    if (!erro && !sucesso) return;
    const timer = setTimeout(() => {
      setErro(null);
      setSucesso(null);
    }, 4000);
    return () => clearTimeout(timer);
  }, [erro, sucesso]);

  // ------------------------------------------------------------
  // FUNÇÕES DE API
  // ------------------------------------------------------------
  async function buscarNormas() {
    setCarregando(true);
    try {
      const res = await fetch("/api/normas");
      const json = await res.json();
      if (json.success) setNormas(json.data);
    } catch {
      setErro("Não foi possível carregar as normas.");
    } finally {
      setCarregando(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!eAdmin || !form.nome.trim()) return;

    setSalvando(true);
    setErro(null);

    try {
      const url = editando ? `/api/normas/${editando.id}` : "/api/normas";
      const method = editando ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });

      const json = await res.json();

      if (!res.ok) {
        setErro(json.message ?? "Erro ao salvar norma.");
        return;
      }

      setSucesso(editando ? "Norma atualizada com sucesso!" : "Norma criada com sucesso!");
      setForm(FORM_VAZIO);
      setEditando(null);
      await buscarNormas();
    } catch {
      setErro("Erro de conexão. Tente novamente.");
    } finally {
      setSalvando(false);
    }
  }

  async function handleExcluir(norma: Norma) {
    if (!eAdmin) return;
    if (!(await confirmar({ titulo: `Excluir "${norma.nome}"?`, mensagem: "Todos os requisitos desta norma também serão removidos.", textoConfirmar: "Excluir", perigo: true }))) return;

    setExcluindoId(norma.id);
    try {
      const res = await fetch(`/api/normas/${norma.id}`, { method: "DELETE" });

      if (res.status === 204) {
        setSucesso("Norma excluída com sucesso.");
        await buscarNormas();
      } else {
        const json = await res.json();
        setErro(json.message ?? "Erro ao excluir norma.");
      }
    } catch {
      setErro("Erro de conexão. Tente novamente.");
    } finally {
      setExcluindoId(null);
    }
  }

  function handleIniciarEdicao(norma: Norma) {
    if (!eAdmin) return;
    setEditando(norma);
    setForm({ nome: norma.nome, descricao: norma.descricao ?? "" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handleCancelarEdicao() {
    setEditando(null);
    setForm(FORM_VAZIO);
  }

  return (
    <main className="max-w-5xl mx-auto px-6 py-10 space-y-10">
      
      {/* ── FEEDBACK (Erro / Sucesso) ── */}
      {(erro || sucesso) && (
        <div className={`rounded-lg border px-4 py-3 text-sm font-medium flex items-center gap-2 transition-all ${
          erro ? "bg-red-950/40 border-red-800/60 text-red-300" : "bg-emerald-950/40 border-emerald-800/60 text-emerald-300"
        }`}>
          <span>{erro ? "✕" : "✓"}</span>
          {erro ?? sucesso}
        </div>
      )}

      {/* ── BIBLIOTECA ── */}
      {(session?.user?.role === "ADMIN" || session?.user?.role === "AUDITOR") && (
        <Link href="/biblioteca" className="flex items-center justify-between gap-4 rounded-xl border border-indigo-900/50 bg-indigo-950/20 px-5 py-4 hover:border-indigo-700 transition-colors">
          <div>
            <p className="text-sm font-semibold text-indigo-200">📦 Biblioteca de frameworks</p>
            <p className="text-xs text-slate-400 mt-0.5">Resoluções CMN nº 4.893/2021 e BCB nº 85/2021 prontas, com os requisitos já cadastrados. Adicione as que se aplicam à sua instituição.</p>
          </div>
          <span className="text-xs text-indigo-300 shrink-0">Abrir →</span>
        </Link>
      )}

      {/* ── FORMULÁRIO (EXCLUSIVO PARA ADMIN) ── */}
      {eAdmin && (
        <section>
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-lg font-semibold text-white">
                {editando ? "Editar Norma" : "Nova Norma"}
              </h2>
              <p className="text-sm text-slate-500 mt-0.5">
                {editando ? `Editando: ${editando.nome}` : "Cadastre um framework ou regulatório (ex: ISO 27001, LGPD)"}
              </p>
            </div>
            {editando && (
              <button onClick={handleCancelarEdicao} className="text-xs text-slate-400 hover:text-white border border-slate-700 hover:border-slate-500 px-3 py-1.5 rounded-md transition-colors">
                Cancelar edição
              </button>
            )}
          </div>

          <form onSubmit={handleSubmit} className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="md:col-span-1">
                <label className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wider">Nome *</label>
                <input
                  type="text"
                  value={form.nome}
                  onChange={(e) => setForm({ ...form, nome: e.target.value })}
                  placeholder="ex: ISO/IEC 27001:2022"
                  required
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wider">Descrição</label>
                <input
                  type="text"
                  value={form.descricao}
                  onChange={(e) => setForm({ ...form, descricao: e.target.value })}
                  placeholder="ex: Gestão de Segurança da Informação"
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all"
                />
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button type="submit" disabled={salvando || !form.nome.trim()} className="bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium px-5 py-2.5 rounded-lg transition-colors">
                {salvando ? "Salvando..." : editando ? "Salvar alterações" : "Cadastrar Norma"}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* ── LISTAGEM ── */}
      <section>
        <div className="flex items-center justify-between mb-5">
          <div>
            <h2 className="text-lg font-semibold text-white">Normas Cadastradas</h2>
            <p className="text-sm text-slate-500 mt-0.5">
              {carregando ? "Carregando..." : `${normas.length} normas encontradas`}
            </p>
          </div>
        </div>

        {carregando ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => <div key={i} className="bg-slate-900 border border-slate-800 rounded-xl h-20 animate-pulse" />)}
          </div>
        ) : normas.length === 0 ? (
          <div className="bg-slate-900 border border-dashed border-slate-700 rounded-xl py-16 text-center text-slate-500 text-sm">
            Nenhuma norma cadastrada ainda.
          </div>
        ) : (
          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-slate-500 text-xs text-left uppercase tracking-wider">
                  <th className="px-6 py-3">Nome</th>
                  <th className="px-6 py-3 hidden md:table-cell">Descrição</th>
                  <th className="px-6 py-3 text-center hidden sm:table-cell">Requisitos</th>
                  {/* AJUSTE: O cabeçalho 'Ações' agora também segue a trava condicional */}
                  {eAdmin && <th className="px-6 py-3 text-right">Ações</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {normas.map((norma) => (
                  <tr key={norma.id} className="hover:bg-slate-800/30 transition-colors group">
                    <td className="px-6 py-4">
                      <span className="font-medium text-white">{norma.nome}</span>
                      {norma.origemBiblioteca && (
                        <span className="ml-2 text-[10px] uppercase tracking-wider text-indigo-300 bg-indigo-950/60 border border-indigo-900/50 px-1.5 py-0.5 rounded" title="Adicionada pela biblioteca: o texto dos requisitos é travado">
                          Biblioteca · {norma.versaoBiblioteca?.split("-").reverse().join("/")}
                        </span>
                      )}
                      <Link href={`/normas/${norma.id}/soa`} className="mt-0.5 block text-xs text-indigo-300 hover:text-indigo-200">Declaração de Aplicabilidade →</Link>
                    </td>
                    <td className="px-6 py-4 hidden md:table-cell">
                      <span className="text-slate-400">{norma.descricao ?? <span className="text-slate-600 italic">Sem descrição</span>}</span>
                    </td>
                    <td className="px-6 py-4 text-center hidden sm:table-cell">
                      <span className="text-slate-400 bg-slate-800 border border-slate-700 px-2 py-0.5 rounded-full text-xs">{norma._count?.requisitos ?? 0}</span>
                    </td>
                    {eAdmin && (
                      <td className="px-6 py-4 text-right">
                        <div className="flex items-center justify-end gap-2">
                          {!norma.origemBiblioteca && <button onClick={() => handleIniciarEdicao(norma)} className="text-xs text-slate-400 hover:text-indigo-400 px-2 py-1 rounded-md transition-colors">Editar</button>}
                          <button onClick={() => handleExcluir(norma)} disabled={excluindoId === norma.id} className="text-xs text-slate-400 hover:text-red-400 px-2 py-1 rounded-md transition-colors">
                            {excluindoId === norma.id ? "Excluindo..." : "Excluir"}
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  );
}