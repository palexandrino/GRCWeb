// src/app/(painel)/evidencias/page.tsx
"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { useDialogo } from "@/components/Dialogo";
import { CampoBusca, Paginacao, usePaginacao } from "@/components/Paginacao";

// ------------------------------------------------------------
// TIPOS
// ------------------------------------------------------------
type Controle = { id: string; nome: string };

type StatusEvidencia = "EM_ANALISE" | "ATIVA" | "REJEITADA" | "SUBSTITUIDA" | "EXPIRADA";

type Pessoa = { id: string; nome: string } | null;

type Evidencia = {
  id: string;
  nomeArquivo: string;
  urlArquivo: string;
  dataUpload: string;
  status: StatusEvidencia;
  descricao: string | null;
  periodoReferencia: string | null;
  enviadoPor: Pessoa;
  revisaoImportada?: { id: string } | null; // revisão de acesso importada do GovernorWeb, em nome de quem cadastrou o token (v0.10.0)
  revisadoPor: Pessoa;
  revisadoEm: string | null;
  parecer: string | null;
  controle: { id: string; nome: string; responsavelEmail: string };
  _count?: { comentarios: number };
};

type Comentario = {
  id: string;
  tipo: "COMENTARIO" | "APROVACAO" | "REJEICAO";
  texto: string;
  criadoEm: string;
  autor: { id: string; nome: string; role: string } | null;
};

// ------------------------------------------------------------
// UTILITÁRIOS
// ------------------------------------------------------------
const STATUS_CONFIG: Record<StatusEvidencia, { label: string; cor: string }> = {
  EM_ANALISE: { label: "Em análise", cor: "text-amber-300 border-amber-700/50 bg-amber-950/30" },
  ATIVA: { label: "Aprovada", cor: "text-emerald-400 border-emerald-800/50 bg-emerald-950/20" },
  REJEITADA: { label: "Rejeitada", cor: "text-rose-400 border-rose-800/50 bg-rose-950/20" },
  SUBSTITUIDA: { label: "Substituída", cor: "text-sky-400 border-sky-800/40 bg-sky-950/20" },
  EXPIRADA: { label: "Expirada", cor: "text-slate-400 border-slate-700 bg-slate-800/40" },
};

const FILTROS: { valor: "" | StatusEvidencia; label: string }[] = [
  { valor: "", label: "Todas" },
  { valor: "EM_ANALISE", label: "Aguardando revisão" },
  { valor: "ATIVA", label: "Aprovadas" },
  { valor: "REJEITADA", label: "Rejeitadas" },
  { valor: "SUBSTITUIDA", label: "Substituídas" },
  { valor: "EXPIRADA", label: "Expiradas" },
];

const TIPO_COMENTARIO = {
  COMENTARIO: { label: "", cor: "border-slate-800 bg-slate-900" },
  APROVACAO: { label: "Aprovou", cor: "border-emerald-800/60 bg-emerald-950/20" },
  REJEICAO: { label: "Rejeitou", cor: "border-rose-800/60 bg-rose-950/20" },
} as const;

function formatarData(iso: string) {
  return new Date(iso).toLocaleDateString("pt-BR", {
    day: "2-digit", month: "2-digit", year: "numeric",
    hour: "2-digit", minute: "2-digit",
  });
}

function iniciais(nome?: string | null) {
  if (!nome) return "?";
  const partes = nome.trim().split(/\s+/);
  return ((partes[0]?.[0] ?? "") + (partes.length > 1 ? partes[partes.length - 1][0] : "")).toUpperCase();
}

function IconeArquivo({ nome }: { nome: string }) {
  const ext = nome.split(".").pop()?.toLowerCase() ?? "";
  const cores: Record<string, string> = {
    pdf: "text-red-400 bg-red-950/40 border-red-800/40",
    png: "text-purple-400 bg-purple-950/40 border-purple-800/40",
    jpg: "text-purple-400 bg-purple-950/40 border-purple-800/40",
    jpeg: "text-purple-400 bg-purple-950/40 border-purple-800/40",
    xls: "text-green-400 bg-green-950/40 border-green-800/40",
    xlsx: "text-green-400 bg-green-950/40 border-green-800/40",
    doc: "text-blue-400 bg-blue-950/40 border-blue-800/40",
    docx: "text-blue-400 bg-blue-950/40 border-blue-800/40",
  };
  const classe = cores[ext] ?? "text-slate-400 bg-slate-800 border-slate-700";
  return (
    <span className={`inline-flex shrink-0 items-center justify-center w-8 h-8 rounded-lg border text-xs font-bold font-mono uppercase ${classe}`}>
      {ext.slice(0, 3)}
    </span>
  );
}

function SeloStatus({ status }: { status: StatusEvidencia }) {
  const cfg = STATUS_CONFIG[status] ?? STATUS_CONFIG.ATIVA;
  return (
    <span className={`inline-block whitespace-nowrap text-[11px] font-semibold px-3 py-1 rounded-full border tracking-wide select-none ${cfg.cor}`}>
      ● {cfg.label}
    </span>
  );
}

function formatarTamanho(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// ------------------------------------------------------------
// COMPONENTE PRINCIPAL
// ------------------------------------------------------------
// Busca as evidências (opcionalmente de um controle). Retorna null se a API responder sem sucesso.
async function carregarEvidencias(controleId: string): Promise<Evidencia[] | null> {
  const params = new URLSearchParams();
  if (controleId) params.set("controleId", controleId);
  const res = await fetch(`/api/evidencias?${params.toString()}`);
  const json = await res.json();
  return json.success ? (json.data as Evidencia[]) : null;
}

export default function EvidenciasPage() {
  const { data: session } = useSession();
  const { confirmar } = useDialogo();
  const [evidencias, setEvidencias] = useState<Evidencia[]>([]);
  const [controles, setControles] = useState<Controle[]>([]);
  const [autoaprovacao, setAutoaprovacao] = useState(false);

  // Formulário de envio
  const [controleId, setControleId] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [descricao, setDescricao] = useState("");
  const [periodo, setPeriodo] = useState("");

  // Filtros
  const [filtroControleId, setFiltroControleId] = useState("");
  const [filtroStatus, setFiltroStatus] = useState<"" | StatusEvidencia>("");

  // Painel de detalhes
  const [selecionadaId, setSelecionadaId] = useState<string | null>(null);
  const [comentarios, setComentarios] = useState<Comentario[]>([]);
  const [carregandoComentarios, setCarregandoComentarios] = useState(false);
  const [novoComentario, setNovoComentario] = useState("");
  const [enviandoComentario, setEnviandoComentario] = useState(false);
  const [parecer, setParecer] = useState("");
  const [revisando, setRevisando] = useState<"APROVAR" | "REJEITAR" | null>(null);

  const [carregando, setCarregando] = useState(true);
  const [enviando, setEnviando] = useState(false);
  const [progresso, setProgresso] = useState(0);
  const [excluindoId, setExcluindoId] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);
  const inputFileRef = useRef<HTMLInputElement>(null);

  const usuario = session?.user as { id?: string; role?: string } | undefined;
  const userId = usuario?.id;
  const userRole = usuario?.role || "USER";
  const eAdmin = userRole === "ADMIN";
  const eRevisor = userRole === "ADMIN" || userRole === "AUDITOR";
  const podeFazerUpload = !!session?.user;

  const selecionada = useMemo(() => evidencias.find((e) => e.id === selecionadaId) ?? null, [evidencias, selecionadaId]);

  const contagem = useMemo(() => {
    const c: Record<string, number> = { "": evidencias.length };
    for (const e of evidencias) c[e.status] = (c[e.status] ?? 0) + 1;
    return c;
  }, [evidencias]);

  const visiveis = useMemo(
    () => (filtroStatus ? evidencias.filter((e) => e.status === filtroStatus) : evidencias),
    [evidencias, filtroStatus]
  );
  const listaEvidencias = usePaginacao(visiveis, (e) => [e.nomeArquivo, e.descricao, e.controle?.nome, e.enviadoPor?.nome]);

  useEffect(() => {
    // Recarrega a lista quando o filtro muda; "ativo" descarta respostas de filtros anteriores
    let ativo = true;
    carregarEvidencias(filtroControleId)
      .then((lista) => { if (ativo && lista) setEvidencias(lista); })
      .catch(() => { if (ativo) setErro("Erro ao filtrar evidências."); });
    return () => { ativo = false; };
  }, [filtroControleId]);

  useEffect(() => {
    if (!erro && !sucesso) return;
    const t = setTimeout(() => { setErro(null); setSucesso(null); }, 6000);
    return () => clearTimeout(t);
  }, [erro, sucesso]);

  useEffect(() => {
    if (!selecionadaId) return;
    const fechar = (e: KeyboardEvent) => e.key === "Escape" && setSelecionadaId(null);
    window.addEventListener("keydown", fechar);
    return () => window.removeEventListener("keydown", fechar);
  }, [selecionadaId]);

  function abrirDetalhes(id: string) {
    setSelecionadaId(id);
    setParecer("");
    setNovoComentario("");
    setComentarios([]);
    buscarComentarios(id);
  }

  // Carga inicial de evidências e controles ("carregando" já começa true)
  useEffect(() => {
    let ativo = true;
    Promise.all([fetch("/api/evidencias"), fetch("/api/controles")])
      .then(([resE, resC]) => Promise.all([resE.json(), resC.json()]))
      .then(([jsonE, jsonC]) => {
        if (!ativo) return;
        if (jsonE.success) {
          setEvidencias(jsonE.data);
          setAutoaprovacao(!!jsonE.autoaprovacao);
        }
        if (jsonC.success) setControles(jsonC.data);
      })
      .catch(() => { if (ativo) setErro("Erro ao carregar dados."); })
      .finally(() => { if (ativo) setCarregando(false); });
    return () => { ativo = false; };
  }, []);

  async function buscarEvidencias() {
    try {
      const lista = await carregarEvidencias(filtroControleId);
      if (lista) setEvidencias(lista);
    } catch {
      setErro("Erro ao filtrar evidências.");
    }
  }

  async function buscarComentarios(id: string) {
    setCarregandoComentarios(true);
    try {
      const res = await fetch(`/api/evidencias/${id}/comentarios`);
      const json = await res.json();
      setComentarios(json.success ? json.data : []);
    } catch {
      setComentarios([]);
    } finally {
      setCarregandoComentarios(false);
    }
  }

  async function handleUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!podeFazerUpload) return;
    if (!arquivo || !controleId) {
      setErro("Selecione um arquivo e um controle.");
      return;
    }
    if (descricao.trim().length < 10) {
      setErro("Descreva o que esta evidência comprova (mínimo de 10 caracteres).");
      return;
    }

    setEnviando(true);
    setProgresso(0);
    setErro(null);
    const progressTimer = setInterval(() => setProgresso((p) => (p < 85 ? p + 15 : p)), 200);

    try {
      const formData = new FormData();
      formData.append("arquivo", arquivo);
      formData.append("controleId", controleId);
      formData.append("descricao", descricao.trim());
      if (periodo.trim()) formData.append("periodoReferencia", periodo.trim());

      const res = await fetch("/api/evidencias", { method: "POST", body: formData });
      setProgresso(100);

      const json = await res.json();
      if (!res.ok) {
        setErro(json.message ?? "Erro ao fazer upload.");
        return;
      }

      setSucesso(`"${arquivo.name}" foi enviada e aguarda a revisão de um auditor.`);
      setArquivo(null);
      setControleId("");
      setDescricao("");
      setPeriodo("");
      if (inputFileRef.current) inputFileRef.current.value = "";
      await buscarEvidencias();
    } catch {
      setErro("Erro de conexão durante o upload.");
    } finally {
      clearInterval(progressTimer);
      setEnviando(false);
      setTimeout(() => setProgresso(0), 1000);
    }
  }

  async function handleVisualizarEvidencia(id: string) {
    setErro(null);
    try {
      const res = await fetch(`/api/evidencias?visualizarId=${id}`, { method: "POST" });
      const json = await res.json();
      if (json.success && json.url) {
        window.open(json.url, "_blank", "noopener,noreferrer");
      } else {
        setErro(json.message || "Erro ao tentar abrir o arquivo de evidência.");
      }
    } catch {
      setErro("Erro ao registrar acesso à evidência.");
    }
  }

  async function handleRevisar(decisao: "APROVAR" | "REJEITAR") {
    if (!selecionada) return;
    if (decisao === "REJEITAR" && parecer.trim().length < 10) {
      setErro("Explique o motivo da rejeição (mínimo de 10 caracteres).");
      return;
    }
    setRevisando(decisao);
    setErro(null);
    try {
      const res = await fetch(`/api/evidencias/${selecionada.id}/revisao`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decisao, parecer: parecer.trim() }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErro(json.message ?? "Erro ao registrar a revisão.");
        return;
      }
      setSucesso(
        decisao === "APROVAR"
          ? `Evidência aprovada. Próxima revisão do controle em ${new Date(json.data.proximaRevisao).toLocaleDateString("pt-BR")}.`
          : "Evidência rejeitada. O remetente vê o parecer no histórico."
      );
      setParecer("");
      await Promise.all([buscarEvidencias(), buscarComentarios(selecionada.id)]);
    } catch {
      setErro("Erro de conexão.");
    } finally {
      setRevisando(null);
    }
  }

  async function handleComentar(e: React.FormEvent) {
    e.preventDefault();
    if (!selecionada || !novoComentario.trim()) return;
    setEnviandoComentario(true);
    try {
      const res = await fetch(`/api/evidencias/${selecionada.id}/comentarios`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texto: novoComentario.trim() }),
      });
      const json = await res.json();
      if (!res.ok) {
        setErro(json.message ?? "Erro ao enviar o comentário.");
        return;
      }
      setComentarios((atuais) => [...atuais, json.data]);
      setNovoComentario("");
      setEvidencias((lista) =>
        lista.map((ev) => (ev.id === selecionada.id ? { ...ev, _count: { comentarios: (ev._count?.comentarios ?? 0) + 1 } } : ev))
      );
    } catch {
      setErro("Erro de conexão.");
    } finally {
      setEnviandoComentario(false);
    }
  }

  async function handleExcluir(evidencia: Evidencia) {
    if (!eAdmin) return;
    if (!(await confirmar({ titulo: `Excluir "${evidencia.nomeArquivo}"?`, mensagem: "O arquivo é removido do servidor. Não há como desfazer.", textoConfirmar: "Excluir", perigo: true }))) return;

    setExcluindoId(evidencia.id);
    try {
      const res = await fetch(`/api/evidencias?id=${evidencia.id}`, { method: "DELETE" });
      if (res.ok) {
        setSucesso("Evidência excluída e arquivo removido do servidor.");
        if (selecionadaId === evidencia.id) setSelecionadaId(null);
        await buscarEvidencias();
      } else {
        const json = await res.json();
        setErro(json.message ?? "Erro ao excluir.");
      }
    } catch {
      setErro("Erro de conexão.");
    } finally {
      setExcluindoId(null);
    }
  }

  // Quem pode revisar a evidência aberta no painel
  const enviadaPorMim = !!selecionada && !!userId && selecionada.enviadoPor?.id === userId;
  const podeRevisar =
    !!selecionada && selecionada.status === "EM_ANALISE" && eRevisor && (!enviadaPorMim || (eAdmin && autoaprovacao));

  return (
    <main className="max-w-6xl mx-auto px-6 py-10 space-y-10">
      {/* ── FEEDBACK ── */}
      {(erro || sucesso) && (
        <div
          role="status"
          className={`fixed top-20 left-1/2 -translate-x-1/2 z-[60] max-w-xl w-[calc(100%-2rem)] rounded-lg border px-4 py-3 text-sm font-medium flex items-center gap-2 shadow-xl ${
            erro ? "bg-red-950/95 border-red-800/60 text-red-200" : "bg-emerald-950/95 border-emerald-800/60 text-emerald-200"
          }`}
        >
          <span>{erro ? "✕" : "✓"}</span>
          {erro ?? sucesso}
        </div>
      )}

      {/* ── FORMULÁRIO DE ENVIO ── */}
      {podeFazerUpload && (
        <section>
          <div className="mb-5">
            <h2 className="text-lg font-semibold text-white">Enviar Evidência</h2>
            <p className="text-sm text-slate-500 mt-0.5">
              A evidência entra em análise e só passa a valer depois de aprovada por um auditor, que não pode ser quem a enviou.
            </p>
          </div>

          <form onSubmit={handleUpload} className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-5">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <div>
                <label htmlFor="controle" className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wider">Controle Vinculado *</label>
                <select
                  id="controle"
                  value={controleId}
                  onChange={(e) => setControleId(e.target.value)}
                  required
                  className="w-full appearance-none bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-sky-500 transition-all"
                >
                  <option value="" disabled>Selecione um Controle...</option>
                  {controles.map((c) => (
                    <option key={c.id} value={c.id}>{c.nome}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wider">Arquivo *</label>
                <div className={`relative border-2 border-dashed rounded-lg transition-colors ${arquivo ? "border-sky-600 bg-sky-950/20" : "border-slate-700 hover:border-slate-600 bg-slate-800/50"}`}>
                  <input
                    ref={inputFileRef}
                    type="file"
                    aria-label="Arquivo da evidência"
                    onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
                    className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                    accept=".pdf,.png,.jpg,.jpeg,.gif,.webp,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.zip"
                  />
                  <div className="px-4 py-3 text-center pointer-events-none">
                    {arquivo ? (
                      <div className="flex items-center justify-center gap-2">
                        <IconeArquivo nome={arquivo.name} />
                        <div className="text-left">
                          <p className="text-sm text-sky-300 font-medium truncate max-w-[200px]">{arquivo.name}</p>
                          <p className="text-xs text-slate-500">{formatarTamanho(arquivo.size)}</p>
                        </div>
                      </div>
                    ) : (
                      <div>
                        <p className="text-xs text-slate-500">Clique ou arraste o arquivo aqui</p>
                        <p className="text-xs text-slate-600 mt-0.5">PDF, Office, imagens, ZIP — máx. 20 MB</p>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="md:col-span-2 grid grid-cols-1 md:grid-cols-3 gap-5">
                <div className="md:col-span-2">
                  <label htmlFor="descricao" className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wider">O que este arquivo comprova? *</label>
                  <textarea
                    id="descricao"
                    value={descricao}
                    onChange={(e) => setDescricao(e.target.value)}
                    required
                    minLength={10}
                    maxLength={1000}
                    rows={3}
                    placeholder="ex.: Relatório da revisão de acessos privilegiados do Entra ID, com aprovação do gestor de cada área."
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500 transition-all resize-y"
                  />
                  <p className="text-[11px] text-slate-600 mt-1 text-right">{descricao.length}/1000</p>
                </div>
                <div>
                  <label htmlFor="periodo" className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wider">Período de referência</label>
                  <input
                    id="periodo"
                    value={periodo}
                    onChange={(e) => setPeriodo(e.target.value)}
                    maxLength={100}
                    placeholder="ex.: 3º trimestre de 2026"
                    className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-sky-500 transition-all"
                  />
                  <p className="text-[11px] text-slate-600 mt-1">Opcional. Ajuda o auditor a conferir se a evidência cobre o ciclo certo.</p>
                </div>
              </div>
            </div>

            {enviando && (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs text-slate-500">
                  <span>Enviando arquivo...</span>
                  <span>{progresso}%</span>
                </div>
                <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div className="h-full bg-sky-500 rounded-full transition-all duration-300" style={{ width: `${progresso}%` }} />
                </div>
              </div>
            )}

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={enviando || !arquivo || !controleId || descricao.trim().length < 10}
                className="bg-sky-600 hover:bg-sky-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-medium px-5 py-2.5 rounded-lg transition-colors flex items-center gap-2"
              >
                {enviando ? "Enviando..." : "Enviar para Revisão"}
              </button>
            </div>
          </form>
        </section>
      )}

      {/* ── LISTAGEM ── */}
      <section>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-4">
          <div>
            <h2 className="text-lg font-semibold text-white">Evidências Cadastradas</h2>
            <p className="text-sm text-slate-500 mt-0.5">
              {carregando ? "Carregando..." : `${visiveis.length} evidências exibidas`}
            </p>
          </div>

          <select
            aria-label="Filtrar por controle"
            value={filtroControleId}
            onChange={(e) => setFiltroControleId(e.target.value)}
            className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-300 focus:outline-none transition-all"
          >
            <option value="">Todos os Controles</option>
            {controles.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
          </select>
          <CampoBusca valor={listaEvidencias.termo} aoMudar={listaEvidencias.setTermo} placeholder="Buscar arquivo, descrição ou controle" />
        </div>

        <div className="flex flex-wrap gap-2 mb-5" role="tablist" aria-label="Filtrar por status">
          {FILTROS.map((f) => {
            const ativo = filtroStatus === f.valor;
            const destaque = f.valor === "EM_ANALISE" && (contagem.EM_ANALISE ?? 0) > 0;
            return (
              <button
                key={f.valor || "todas"}
                role="tab"
                aria-selected={ativo}
                onClick={() => setFiltroStatus(f.valor)}
                className={`text-xs font-medium px-3 py-1.5 rounded-full border transition-colors ${
                  ativo
                    ? "bg-indigo-600 border-indigo-500 text-white"
                    : destaque
                    ? "border-amber-700/60 text-amber-300 bg-amber-950/20 hover:bg-amber-950/40"
                    : "border-slate-700 text-slate-400 hover:text-white hover:border-slate-600"
                }`}
              >
                {f.label} <span className="ml-1 font-mono opacity-80">{contagem[f.valor] ?? 0}</span>
              </button>
            );
          })}
        </div>

        {carregando ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => <div key={i} className="bg-slate-900 border border-slate-800 rounded-xl h-16 animate-pulse" />)}
          </div>
        ) : visiveis.length === 0 ? (
          <div className="bg-slate-900 border border-dashed border-slate-700 rounded-xl py-16 text-center text-slate-500 text-sm">
            Nenhuma evidência encontrada.
          </div>
        ) : (
          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-slate-500 text-xs text-left uppercase tracking-wider">
                  <th className="px-6 py-3">Arquivo</th>
                  <th className="px-6 py-3 hidden md:table-cell">Controle</th>
                  <th className="px-6 py-3 hidden lg:table-cell">Envio</th>
                  <th className="px-6 py-3 text-center">Status</th>
                  <th className="px-6 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {listaEvidencias.itensDaPagina.map((ev) => (
                  <tr
                    key={ev.id}
                    onClick={() => abrirDetalhes(ev.id)}
                    className={`cursor-pointer transition-colors ${selecionadaId === ev.id ? "bg-slate-800/50" : "hover:bg-slate-800/30"}`}
                  >
                    <td className="px-6 py-4">
                      <div className="flex items-center gap-3">
                        <IconeArquivo nome={ev.nomeArquivo} />
                        <div className="min-w-0">
                          <p className="text-sm text-white font-medium truncate max-w-[220px]">{ev.nomeArquivo}</p>
                          <p className="text-xs text-slate-500 truncate max-w-[260px]">
                            {ev.descricao ?? "Sem descrição (envio anterior à versão 0.3.0)"}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-6 py-4 hidden md:table-cell">
                      <span className="inline-block max-w-[220px] truncate align-middle text-xs text-slate-300 bg-slate-800 border border-slate-700 px-2.5 py-1 rounded-full" title={ev.controle.nome}>{ev.controle.nome}</span>
                    </td>
                    <td className="px-6 py-4 hidden lg:table-cell">
                      <p className="text-xs text-slate-300">{ev.enviadoPor?.nome ?? "—"}{ev.revisaoImportada ? " · via GovernorWeb" : ""}</p>
                      <p className="text-xs text-slate-500">{formatarData(ev.dataUpload)}</p>
                    </td>
                    <td className="px-6 py-4 text-center">
                      <SeloStatus status={ev.status} />
                    </td>
                    <td className="px-6 py-4 text-right" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => abrirDetalhes(ev.id)}
                          className="whitespace-nowrap text-xs text-slate-400 hover:text-indigo-300 px-2 py-1 rounded-md transition-colors"
                          title="Detalhes, revisão e comentários"
                        >
                          {ev.status === "EM_ANALISE" && eRevisor && ev.enviadoPor?.id !== userId ? "Revisar" : "Detalhes"}
                          {(ev._count?.comentarios ?? 0) > 0 && <span className="ml-1 text-slate-500">💬{ev._count?.comentarios}</span>}
                        </button>
                        <button onClick={() => handleVisualizarEvidencia(ev.id)} className="text-xs text-slate-400 hover:text-sky-400 px-2 py-1 rounded-md transition-colors">
                          Abrir
                        </button>
                        {eAdmin && (
                          <button onClick={() => handleExcluir(ev)} disabled={excluindoId === ev.id} className="text-xs text-slate-400 hover:text-red-400 px-2 py-1 rounded-md transition-colors">
                            {excluindoId === ev.id ? "Excluindo..." : "Excluir"}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Paginacao pagina={listaEvidencias.pagina} totalPaginas={listaEvidencias.totalPaginas} aoMudar={listaEvidencias.setPagina} />
          </div>
        )}
      </section>

      {/* ── PAINEL LATERAL: DETALHES, REVISÃO E COMENTÁRIOS ── */}
      {selecionada && (
        <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-labelledby="titulo-evidencia">
          <button aria-label="Fechar painel" className="absolute inset-0 bg-slate-950/70 backdrop-blur-[1px]" onClick={() => setSelecionadaId(null)} />
          <aside className="relative w-full max-w-lg h-full overflow-y-auto bg-slate-950 border-l border-slate-800 shadow-2xl">
            <header className="sticky top-0 z-10 bg-slate-950/95 backdrop-blur border-b border-slate-800 px-6 py-4 flex items-start justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0">
                <IconeArquivo nome={selecionada.nomeArquivo} />
                <div className="min-w-0">
                  <h3 id="titulo-evidencia" className="text-sm font-semibold text-white break-all">{selecionada.nomeArquivo}</h3>
                  <p className="text-xs text-slate-500 mt-0.5">{selecionada.controle.nome}</p>
                </div>
              </div>
              <button onClick={() => setSelecionadaId(null)} className="text-slate-500 hover:text-white text-lg leading-none" aria-label="Fechar">×</button>
            </header>

            <div className="px-6 py-5 space-y-6">
              <div className="flex items-center justify-between">
                <SeloStatus status={selecionada.status} />
                <button onClick={() => handleVisualizarEvidencia(selecionada.id)} className="text-xs font-medium text-sky-400 hover:text-sky-300">
                  Abrir arquivo ↗
                </button>
              </div>

              <section className="space-y-1.5">
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">O que comprova</h4>
                <p className="text-sm text-slate-200 whitespace-pre-wrap">{selecionada.descricao ?? "Sem descrição (envio anterior à versão 0.3.0)."}</p>
              </section>

              <dl className="grid grid-cols-2 gap-4 text-xs">
                <div>
                  <dt className="text-slate-500 uppercase tracking-wider font-semibold text-[11px]">Período</dt>
                  <dd className="text-slate-200 mt-1">{selecionada.periodoReferencia ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-slate-500 uppercase tracking-wider font-semibold text-[11px]">Enviada por</dt>
                  <dd className="text-slate-200 mt-1">{selecionada.enviadoPor?.nome ?? "—"}{selecionada.revisaoImportada ? " (importada do GovernorWeb com o token dele)" : ""}</dd>
                  <dd className="text-slate-500">{formatarData(selecionada.dataUpload)}</dd>
                </div>
                <div>
                  <dt className="text-slate-500 uppercase tracking-wider font-semibold text-[11px]">Responsável do controle</dt>
                  <dd className="text-slate-200 mt-1 break-all">{selecionada.controle.responsavelEmail}</dd>
                </div>
                <div>
                  <dt className="text-slate-500 uppercase tracking-wider font-semibold text-[11px]">Revisão</dt>
                  <dd className="text-slate-200 mt-1">{selecionada.revisadoPor?.nome ?? (selecionada.status === "EM_ANALISE" ? "Pendente" : "—")}</dd>
                  {selecionada.revisadoEm && <dd className="text-slate-500">{formatarData(selecionada.revisadoEm)}</dd>}
                </div>
              </dl>

              {/* Revisão */}
              {selecionada.status === "EM_ANALISE" && (
                <section className="rounded-xl border border-amber-800/40 bg-amber-950/10 p-4 space-y-3">
                  <h4 className="text-sm font-semibold text-amber-200">Revisão da evidência</h4>
                  {podeRevisar ? (
                    <>
                      {enviadaPorMim && (
                        <p className="text-xs text-amber-300/80">
                          Você enviou esta evidência. A autoaprovação está habilitada para administradores e ficará registrada no log.
                        </p>
                      )}
                      <textarea
                        value={parecer}
                        onChange={(e) => setParecer(e.target.value)}
                        rows={3}
                        maxLength={2000}
                        aria-label="Parecer da revisão"
                        placeholder="Parecer: o que foi conferido. Obrigatório para rejeitar."
                        className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-amber-500/60 resize-y"
                      />
                      <div className="flex gap-2 justify-end">
                        <button
                          onClick={() => handleRevisar("REJEITAR")}
                          disabled={!!revisando}
                          className="text-xs font-semibold px-4 py-2 rounded-lg border border-rose-700/60 text-rose-300 hover:bg-rose-950/40 disabled:opacity-50"
                        >
                          {revisando === "REJEITAR" ? "Rejeitando..." : "Rejeitar"}
                        </button>
                        <button
                          onClick={() => handleRevisar("APROVAR")}
                          disabled={!!revisando}
                          className="text-xs font-semibold px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white disabled:opacity-50"
                        >
                          {revisando === "APROVAR" ? "Aprovando..." : "Aprovar"}
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-500">Ao aprovar, esta evidência substitui a vigente e o prazo do controle é renovado a partir de hoje.</p>
                    </>
                  ) : (
                    <p className="text-xs text-slate-400">
                      {enviadaPorMim
                        ? "Você enviou esta evidência. Pela segregação de funções, outro auditor ou administrador precisa revisá-la."
                        : "Aguardando a revisão de um auditor ou administrador."}
                    </p>
                  )}
                </section>
              )}

              {/* Comentários */}
              <section className="space-y-3">
                <h4 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Histórico e comentários</h4>
                {carregandoComentarios ? (
                  <div className="h-16 rounded-lg bg-slate-900 animate-pulse" />
                ) : comentarios.length === 0 ? (
                  <p className="text-xs text-slate-500">Nenhum comentário ainda.</p>
                ) : (
                  <ol className="space-y-3">
                    {comentarios.map((c) => {
                      const cfg = TIPO_COMENTARIO[c.tipo] ?? TIPO_COMENTARIO.COMENTARIO;
                      return (
                        <li key={c.id} className={`rounded-lg border p-3 ${cfg.cor}`}>
                          <div className="flex items-center gap-2 mb-1.5">
                            <span className="w-6 h-6 rounded-full bg-indigo-600 text-[10px] font-bold text-white flex items-center justify-center">
                              {iniciais(c.autor?.nome)}
                            </span>
                            <span className="text-xs font-medium text-slate-200">{c.autor?.nome ?? "Usuário removido"}</span>
                            {cfg.label && (
                              <span className={`text-[10px] font-semibold uppercase tracking-wide ${c.tipo === "APROVACAO" ? "text-emerald-400" : "text-rose-400"}`}>
                                {cfg.label}
                              </span>
                            )}
                            <span className="ml-auto text-[11px] text-slate-500">{formatarData(c.criadoEm)}</span>
                          </div>
                          <p className="text-sm text-slate-300 whitespace-pre-wrap break-words">{c.texto}</p>
                        </li>
                      );
                    })}
                  </ol>
                )}

                <form onSubmit={handleComentar} className="space-y-2">
                  <textarea
                    value={novoComentario}
                    onChange={(e) => setNovoComentario(e.target.value)}
                    rows={2}
                    maxLength={2000}
                    aria-label="Novo comentário"
                    placeholder="Escreva um comentário para o remetente ou o revisor..."
                    className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={enviandoComentario || !novoComentario.trim()}
                      className="text-xs font-semibold px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white disabled:opacity-40"
                    >
                      {enviandoComentario ? "Enviando..." : "Comentar"}
                    </button>
                  </div>
                </form>
              </section>
            </div>
          </aside>
        </div>
      )}
    </main>
  );
}
