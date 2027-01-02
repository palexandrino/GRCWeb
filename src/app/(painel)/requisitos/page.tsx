// src/app/(painel)/requisitos/page.tsx
"use client";

import { useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { useDialogo } from "@/components/Dialogo";
import { CampoBusca, Paginacao, usePaginacao } from "@/components/Paginacao";

type Norma = {
  id: string;
  nome: string;
  origemBiblioteca?: string | null;
};

type Requisito = {
  id: string;
  codigo: string;
  descricao: string;
  normaId: string;
  norma: { id: string; nome: string };
  chaveBiblioteca?: string | null;
  revogadoEm?: string | null;
  _count?: { controles: number };
};

type FormState = {
  normaId: string;
  codigo: string;
  descricao: string;
};

const FORM_VAZIO: FormState = { normaId: "", codigo: "", descricao: "" };

export default function RequisitosPage() {
  const { data: session } = useSession();
  const { confirmar } = useDialogo();

  const [requisitos, setRequisitos] = useState<Requisito[]>([]);
  const [normas, setNormas] = useState<Norma[]>([]);
  const [form, setForm] = useState<FormState>(FORM_VAZIO);
  const [editando, setEditando] = useState<Requisito | null>(null);
  const [filtroNormaId, setFiltroNormaId] = useState<string>("");
  const listaRequisitos = usePaginacao(requisitos, (r) => [r.codigo, r.descricao, r.norma?.nome]);

  const [carregando, setCarregando] = useState(true);
  const [carregandoNormas, setCarregandoNormas] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [excluindoId, setExcluindoId] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);

  const eAdmin = session?.user?.role === "ADMIN";

  useEffect(() => {
    buscarNormas();
    buscarRequisitos();
  }, []);

  useEffect(() => {
    buscarRequisitos(filtroNormaId);
  }, [filtroNormaId]);

  useEffect(() => {
    if (!erro && !sucesso) return;
    const t = setTimeout(() => { setErro(null); setSucesso(null); }, 4000);
    return () => clearTimeout(t);
  }, [erro, sucesso]);

  async function buscarNormas() {
    setCarregandoNormas(true);
    try {
      const res = await fetch("/api/normas");
      const json = await res.json();
      if (json.success) setNormas(json.data);
    } catch {
      setErro("Não foi possível carregar as normas.");
    } finally {
      setCarregandoNormas(false);
    }
  }

  async function buscarRequisitos(normaId?: string) {
    setCarregando(true);
    try {
      const query = normaId ? `?normaId=${normaId}` : "";
      const res = await fetch(`/api/requisitos${query}`);
      const json = await res.json();
      if (json.success) setRequisitos(json.data);
    } catch {
      setErro("Não foi possível carregar os requisitos.");
    } finally {
      setCarregando(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!eAdmin || !form.normaId || !form.codigo.trim() || !form.descricao.trim()) return;

    setSalvando(true);
    setErro(null);

    try {
      const url = editando ? `/api/requisitos/${editando.id}` : "/api/requisitos";
      const method = editando ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });

      const json = await res.json();

      if (!res.ok) {
        setErro(json.message ?? "Erro ao salvar requisito.");
        return;
      }

      setSucesso(editando ? "Requisito atualizado com sucesso!" : "Requisito criado com sucesso!");
      setForm(FORM_VAZIO);
      setEditando(null);
      await buscarRequisitos(filtroNormaId);
    } catch {
      setErro("Erro de conexão. Tente novamente.");
    } finally {
      setSalvando(false);
    }
  }

  async function handleExcluir(req: Requisito) {
    if (!eAdmin) return;
    if (!(await confirmar({ titulo: `Excluir o requisito ${req.codigo}?`, mensagem: "Os vínculos com controles também serão removidos.", textoConfirmar: "Excluir", perigo: true }))) return;

    setExcluindoId(req.id);
    try {
      const res = await fetch(`/api/requisitos/${req.id}`, { method: "DELETE" });

      if (res.status === 204) {
        setSucesso("Requisito excluído com sucesso.");
        await buscarRequisitos(filtroNormaId);
      } else {
        const json = await res.json();
        setErro(json.message ?? "Erro ao excluir requisito.");
      }
    } catch {
      setErro("Erro de conexão. Tente novamente.");
    } finally {
      setExcluindoId(null);
    }
  }

  function handleIniciarEdicao(req: Requisito) {
    if (!eAdmin) return;
    setEditando(req);
    setForm({ normaId: req.normaId, codigo: req.codigo, descricao: req.descricao });
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handleCancelarEdicao() {
    setEditando(null);
    setForm(FORM_VAZIO);
  }

  return (
    <main className="max-w-5xl mx-auto px-6 py-10 space-y-10">

      {/* FEEDBACK */}
      {(erro || sucesso) && (
        <div className={`rounded-lg border px-4 py-3 text-sm font-medium flex items-center gap-2 ${
          erro
            ? "bg-red-950/40 border-red-800/60 text-red-300"
            : "bg-emerald-950/40 border-emerald-800/60 text-emerald-300"
        }`}>
          <span>{erro ? "✕" : "✓"}</span>
          {erro ?? sucesso}
        </div>
      )}

      {/* FORMULÁRIO (EXCLUSIVO ADMIN) */}
      {eAdmin && (
        <section>
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-lg font-semibold text-white">
                {editando ? "Editar Requisito" : "Novo Requisito"}
              </h2>
              <p className="text-sm text-slate-500 mt-0.5">
                {editando
                  ? `Editando: ${editando.codigo} — ${editando.norma.nome}`
                  : "Vincule um artigo ou cláusula a uma Norma existente"}
              </p>
            </div>
            {editando && (
              <button
                onClick={handleCancelarEdicao}
                className="text-xs text-slate-400 hover:text-white border border-slate-700 hover:border-slate-500 px-3 py-1.5 rounded-md transition-colors"
              >
                Cancelar edição
              </button>
            )}
          </div>

          <form
            onSubmit={handleSubmit}
            className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4"
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">

              {/* Select: Norma */}
              <div className="md:col-span-2">
                <label className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wider">
                  Norma <span className="text-violet-400">*</span>
                </label>
                <div className="relative">
                  <select
                    value={form.normaId}
                    onChange={(e) => setForm({ ...form, normaId: e.target.value })}
                    required
                    disabled={carregandoNormas}
                    className="w-full appearance-none bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent transition-all disabled:opacity-50"
                  >
                    <option value="" disabled>
                      {carregandoNormas ? "Carregando normas..." : "Selecione uma Norma"}
                    </option>
                    {normas.filter((n) => !n.origemBiblioteca).map((norma) => (
                      <option key={norma.id} value={norma.id}>{norma.nome}</option>
                    ))}
                  </select>
                  <div className="pointer-events-none absolute inset-y-0 right-3 flex items-center">
                    <svg className="w-4 h-4 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                    </svg>
                  </div>
                </div>
                {!carregandoNormas && normas.length === 0 && (
                  <p className="mt-1.5 text-xs text-amber-400">
                    Nenhuma Norma cadastrada.{" "}
                    <a href="/normas" className="underline hover:text-amber-300">Cadastre uma primeiro.</a>
                  </p>
                )}
              </div>

              {/* Input: Código */}
              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wider">
                  Código <span className="text-violet-400">*</span>
                </label>
                <input
                  type="text"
                  value={form.codigo}
                  onChange={(e) => setForm({ ...form, codigo: e.target.value })}
                  placeholder="ex: A.8.1"
                  required
                  className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent transition-all font-mono"
                />
              </div>
            </div>

            {/* Textarea: Descrição */}
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wider">
                Descrição <span className="text-violet-400">*</span>
              </label>
              <textarea
                value={form.descricao}
                onChange={(e) => setForm({ ...form, descricao: e.target.value })}
                placeholder="ex: Inventário de ativos de informação e responsabilidades associadas."
                required
                rows={2}
                className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent transition-all resize-none"
              />
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={salvando || !form.normaId || !form.codigo.trim() || !form.descricao.trim()}
                className="bg-violet-600 hover:bg-violet-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-medium px-5 py-2.5 rounded-lg transition-colors flex items-center gap-2"
              >
                {salvando ? (
                  <>
                    <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    Salvando...
                  </>
                ) : (
                  <>{editando ? "Salvar alterações" : "Cadastrar Requisito"}</>
                )}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* LISTAGEM */}
      <section>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="text-lg font-semibold text-white">Requisitos Cadastrados</h2>
            <p className="text-sm text-slate-500 mt-0.5">
              {carregando
                ? "Carregando..."
                : `${requisitos.length} requisito${requisitos.length !== 1 ? "s" : ""} encontrado${requisitos.length !== 1 ? "s" : ""}`}
            </p>
          </div>

          <CampoBusca valor={listaRequisitos.termo} aoMudar={listaRequisitos.setTermo} placeholder="Buscar código ou descrição" />
          {/* Filtro por Norma */}
          <div className="relative sm:w-64">
            <select
              value={filtroNormaId}
              onChange={(e) => setFiltroNormaId(e.target.value)}
              className="w-full appearance-none bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-sm text-slate-300 focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent transition-all"
            >
              <option value="">Todas as Normas</option>
              {normas.map((n) => (
                <option key={n.id} value={n.id}>{n.nome}</option>
              ))}
            </select>
            <div className="pointer-events-none absolute inset-y-0 right-3 flex items-center">
              <svg className="w-4 h-4 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
              </svg>
            </div>
          </div>
        </div>

        {carregando ? (
          <div className="space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="bg-slate-900 border border-slate-800 rounded-xl h-16 animate-pulse" />
            ))}
          </div>
        ) : requisitos.length === 0 ? (
          <div className="bg-slate-900 border border-dashed border-slate-700 rounded-xl py-16 text-center">
            <p className="text-slate-500 text-sm">
              {filtroNormaId ? "Nenhum requisito para esta Norma." : "Nenhum requisito cadastrado ainda."}
            </p>
          </div>
        ) : (
          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-800">
                  <th className="text-left text-xs font-medium text-slate-500 uppercase tracking-wider px-6 py-3 w-28">Código</th>
                  <th className="text-left text-xs font-medium text-slate-500 uppercase tracking-wider px-6 py-3">Descrição</th>
                  <th className="text-left text-xs font-medium text-slate-500 uppercase tracking-wider px-6 py-3 hidden md:table-cell">Norma</th>
                  <th className="text-center text-xs font-medium text-slate-500 uppercase tracking-wider px-6 py-3 hidden sm:table-cell">Controles</th>
                  {eAdmin && (
                    <th className="text-right text-xs font-medium text-slate-500 uppercase tracking-wider px-6 py-3">Ações</th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {listaRequisitos.itensDaPagina.map((req) => (
                  <tr key={req.id} className="hover:bg-slate-800/30 transition-colors">

                    {/* Código */}
                    <td className="px-6 py-4 align-top">
                      <span className="font-mono text-violet-300 bg-violet-950/40 border border-violet-800/40 px-2 py-0.5 rounded text-xs">
                        {req.codigo}
                      </span>
                      {req.revogadoEm && (
                        <span className="mt-1.5 block w-fit text-[10px] uppercase tracking-wider text-amber-300 bg-amber-950/50 border border-amber-900/50 px-1.5 py-0.5 rounded" title="Saiu da redação atual da norma: fora da Declaração de Aplicabilidade">
                          Revogado
                        </span>
                      )}
                    </td>

                    {/* ✅ CORREÇÃO: removido line-clamp-2 — descrição completa */}
                    <td className="px-6 py-4 align-top">
                      <span className="text-slate-200 leading-relaxed">
                        {req.descricao}
                      </span>
                    </td>

                    {/* Norma — whitespace-nowrap evita quebra no badge */}
                    <td className="px-6 py-4 hidden md:table-cell align-top">
                      <span className="inline-flex items-center gap-1.5 text-xs text-slate-300 bg-slate-800 border border-slate-700 px-2.5 py-1 rounded-full whitespace-nowrap">
                        <span className="w-1.5 h-1.5 rounded-full bg-violet-500 shrink-0" />
                        {req.norma.nome}
                      </span>
                    </td>

                    {/* Contagem de Controles */}
                    <td className="px-6 py-4 text-center hidden sm:table-cell align-top">
                      <span className="inline-flex items-center justify-center min-w-[2rem] px-2 py-0.5 rounded-full text-xs font-medium bg-slate-800 text-slate-400 border border-slate-700">
                        {req._count?.controles ?? 0}
                      </span>
                    </td>

                    {/* Ações (somente Admin) */}
                    {eAdmin && req.chaveBiblioteca && (
                      <td className="px-6 py-4 align-top text-right">
                        <span className="text-[11px] text-slate-500" title="Texto travado: muda pela atualização na Biblioteca">🔒 Biblioteca</span>
                      </td>
                    )}
                    {eAdmin && !req.chaveBiblioteca && (
                      <td className="px-6 py-4 align-top">
                        <div className="flex items-center justify-end gap-2">
                          <button
                            onClick={() => handleIniciarEdicao(req)}
                            className="text-xs text-slate-400 hover:text-violet-400 px-2.5 py-1.5 rounded-md hover:bg-violet-950/40 transition-colors"
                          >
                            Editar
                          </button>
                          <button
                            onClick={() => handleExcluir(req)}
                            disabled={excluindoId === req.id}
                            className="text-xs text-slate-400 hover:text-red-400 px-2.5 py-1.5 rounded-md hover:bg-red-950/40 transition-colors disabled:opacity-40"
                          >
                            {excluindoId === req.id ? (
                              <span className="flex items-center gap-1">
                                <span className="w-3 h-3 border-2 border-red-400/30 border-t-red-400 rounded-full animate-spin" />
                                Excluindo
                              </span>
                            ) : "Excluir"}
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            <Paginacao pagina={listaRequisitos.pagina} totalPaginas={listaRequisitos.totalPaginas} aoMudar={listaRequisitos.setPagina} />
          </div>
        )}
      </section>
    </main>
  );
}