// src/app/(painel)/controles/page.tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { Chart, registerables } from "chart.js";
import { useDialogo } from "@/components/Dialogo";
import { CampoBusca, Paginacao, usePaginacao } from "@/components/Paginacao";
import Link from "next/link";

Chart.register(...registerables);

// ------------------------------------------------------------
// TIPOS
// ------------------------------------------------------------
type Norma = { id: string; nome: string };

type Requisito = {
  id: string;
  codigo: string;
  descricao: string;
  norma: Norma;
};

type RequisitoPorNorma = {
  norma: Norma;
  requisitos: Requisito[];
};

type ControleRequisito = {
  requisito: Requisito;
};

type Controle = {
  id: string;
  nome: string;
  descricao: string | null;
  responsavelEmail: string;
  periodicidadeDias: number;
  proximaRevisao: string;
  controlesRequisitos: ControleRequisito[]; // CORRIGIDO: Alinhado com o schema do Prisma
  _count?: { evidencias: number };
};

// Campos da evidência usados no relatório PDF
type EvidenciaRelatorio = {
  controleId: string;
  status: string;
  nomeArquivo: string;
  dataUpload: string;
};

type FormState = {
  nome: string;
  descricao: string;
  responsavelEmail: string;
  periodicidadeDias: string;
  proximaRevisao: string;
  requisitoIds: string[];
};

type StatusInfo = {
  label: "Conforme" | "A Vencer" | "Vencido";
  cor: string;
  bg: string;
  dot: string;
};

const FORM_VAZIO: FormState = {
  nome: "",
  descricao: "",
  responsavelEmail: "",
  periodicidadeDias: "",
  proximaRevisao: "",
  requisitoIds: [],
};

// ------------------------------------------------------------
// UTILIDADE — Cálculo de Status
// ------------------------------------------------------------
function calcularStatus(proximaRevisaoISO: string): StatusInfo {
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);
  const revisao = new Date(proximaRevisaoISO);
  revisao.setHours(0, 0, 0, 0);
  const diffDias = Math.ceil((revisao.getTime() - hoje.getTime()) / (1000 * 60 * 60 * 24));

  if (diffDias < 0)  return { label: "Vencido",  cor: "text-red-300",   bg: "bg-red-950/40 border-red-800/50",     dot: "bg-red-400"   };
  if (diffDias <= 7) return { label: "A Vencer", cor: "text-amber-300", bg: "bg-amber-950/40 border-amber-800/50", dot: "bg-amber-400" };
  return               { label: "Conforme", cor: "text-emerald-300", bg: "bg-emerald-950/40 border-emerald-800/50", dot: "bg-emerald-400" };
}

function formatarData(iso: string): string {
  return new Date(iso).toLocaleDateString("pt-BR", {
    timeZone: "UTC", day: "2-digit", month: "2-digit", year: "numeric",
  });
}

// ------------------------------------------------------------
// COMPONENTE: Seletor de Requisitos com BUSCA
// ------------------------------------------------------------
function SeletorRequisitos({
  grupos,
  selecionados,
  onChange,
}: {
  grupos: RequisitoPorNorma[];
  selecionados: string[];
  onChange: (ids: string[]) => void;
}) {
  const [busca, setBusca] = useState("");

  const gruposFiltrados = useMemo(() => {
    if (!busca.trim()) return grupos;
    const termo = busca.toLowerCase();
    return grupos
      .map((g) => ({
        ...g,
        requisitos: g.requisitos.filter(
          (r) =>
            r.codigo.toLowerCase().includes(termo) ||
            r.descricao.toLowerCase().includes(termo) ||
            g.norma.nome.toLowerCase().includes(termo)
        ),
      }))
      .filter((g) => g.requisitos.length > 0);
  }, [grupos, busca]);

  function toggleRequisito(id: string) {
    onChange(
      selecionados.includes(id)
        ? selecionados.filter((s) => s !== id)
        : [...selecionados, id]
    );
  }

  function toggleGrupo(requisitos: Requisito[]) {
    const ids = requisitos.map((r) => r.id);
    const todosSelecionados = ids.every((id) => selecionados.includes(id));
    if (todosSelecionados) {
      onChange(selecionados.filter((s) => !ids.includes(s)));
    } else {
      onChange([...selecionados, ...ids.filter((id) => !selecionados.includes(id))]);
    }
  }

  if (grupos.length === 0) {
    return (
      <p className="text-sm text-slate-500 italic py-3">
        Nenhum requisito cadastrado.{" "}
        <a href="/requisitos" className="text-teal-400 underline hover:text-teal-300">
          Cadastre requisitos primeiro.
        </a>
      </p>
    );
  }

  return (
    <div className="space-y-3">
      {/* Campo de busca */}
      <div className="relative">
        <svg className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500 pointer-events-none" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z" />
        </svg>
        <input
          type="text"
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar por código, descrição ou norma..."
          className="w-full bg-slate-800 border border-slate-700 rounded-lg pl-9 pr-8 py-2 text-xs text-white placeholder-slate-600 focus:outline-none focus:ring-2 focus:ring-teal-500 focus:border-transparent transition-all"
        />
        {busca && (
          <button
            type="button"
            onClick={() => setBusca("")}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300 transition-colors"
          >
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        )}
      </div>

      {/* Lista */}
      <div className="space-y-3 max-h-64 overflow-y-auto pr-1">
        {gruposFiltrados.length === 0 ? (
          <p className="text-xs text-slate-500 italic text-center py-4">
            Nenhum requisito encontrado para &ldquo;{busca}&rdquo;.
          </p>
        ) : (
          gruposFiltrados.map(({ norma, requisitos }) => {
            const ids = requisitos.map((r) => r.id);
            const selecionadosNoGrupo = ids.filter((id) => selecionados.includes(id));
            const todosSelecionados = selecionadosNoGrupo.length === ids.length && ids.length > 0;
            const parcialmenteSelecionado = selecionadosNoGrupo.length > 0 && !todosSelecionados;

            return (
              <div key={norma.id} className="bg-slate-800/50 rounded-lg border border-slate-700/60 overflow-hidden">
                {/* Cabeçalho do grupo — seleciona todos */}
                <button
                  type="button"
                  onClick={() => toggleGrupo(requisitos)}
                  className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-slate-700/40 transition-colors text-left"
                >
                  <div className="flex items-center gap-2.5">
                    <div className={`w-4 h-4 rounded border flex items-center justify-center flex-shrink-0 transition-colors ${
                      todosSelecionados         ? "bg-teal-600 border-teal-500"
                      : parcialmenteSelecionado ? "bg-teal-900 border-teal-600"
                                                : "bg-slate-700 border-slate-600"
                    }`}>
                      {todosSelecionados && (
                        <svg className="w-2.5 h-2.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                          <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                        </svg>
                      )}
                      {parcialmenteSelecionado && (
                        <div className="w-2 h-0.5 bg-teal-400 rounded" />
                      )}
                    </div>
                    <span className="text-xs font-semibold text-slate-200 uppercase tracking-wider">
                      {norma.nome}
                    </span>
                  </div>
                  <span className="text-xs text-slate-500">
                    {selecionadosNoGrupo.length}/{requisitos.length}
                  </span>
                </button>

                {/* Itens individuais */}
                <div className="divide-y divide-slate-700/40">
                  {requisitos.map((req) => {
                    const checked = selecionados.includes(req.id);
                    return (
                      <div
                        key={req.id}
                        role="checkbox"
                        aria-checked={checked}
                        tabIndex={0}
                        onClick={() => toggleRequisito(req.id)}
                        onKeyDown={(e) => {
                          if (e.key === " " || e.key === "Enter") {
                            e.preventDefault();
                            toggleRequisito(req.id);
                          }
                        }}
                        className="flex items-start gap-3 px-4 py-2.5 cursor-pointer hover:bg-slate-700/30 transition-colors select-none"
                      >
                        <div className={`mt-0.5 w-4 h-4 rounded border flex-shrink-0 flex items-center justify-center transition-colors ${
                          checked ? "bg-teal-600 border-teal-500" : "bg-slate-700 border-slate-600"
                        }`}>
                          {checked && (
                            <svg className="w-2.5 h-2.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                            </svg>
                          )}
                        </div>

                        <div className="flex-1 min-w-0">
                          <span className="font-mono text-xs text-teal-400 mr-2">{req.codigo}</span>
                          <span className="text-xs text-slate-300 leading-relaxed">{req.descricao}</span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

// ------------------------------------------------------------
// COMPONENTE PRINCIPAL
// ------------------------------------------------------------
export default function ControlesPage() {
  const { data: session } = useSession();
  const { confirmar } = useDialogo();
  const [controles, setControles] = useState<Controle[]>([]);
  const [requisitos, setRequisitos] = useState<Requisito[]>([]);
  const [normas, setNormas] = useState<Norma[]>([]);
  const [form, setForm] = useState<FormState>(FORM_VAZIO);
  const [editando, setEditando] = useState<Controle | null>(null);
  const [mostrarFormulario, setMostrarFormulario] = useState(false);
  const [filtroNormaId, setFiltroNormaId] = useState("");

  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [excluindoId, setExcluindoId] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);

  const userRole = session?.user?.role || "USER";
  const eAdmin = userRole === "ADMIN";
  const eAuditor = userRole === "AUDITOR";
  const podeModificar = eAdmin || eAuditor;

  useEffect(() => { buscarDados(); }, []);

  useEffect(() => {
    if (!erro && !sucesso) return;
    const t = setTimeout(() => { setErro(null); setSucesso(null); }, 5000);
    return () => clearTimeout(t);
  }, [erro, sucesso]);

  const requisitosPorNorma = useMemo<RequisitoPorNorma[]>(() => {
    const mapa = new Map<string, RequisitoPorNorma>();
    for (const req of requisitos) {
      if (!mapa.has(req.norma.id)) mapa.set(req.norma.id, { norma: req.norma, requisitos: [] });
      mapa.get(req.norma.id)!.requisitos.push(req);
    }
    return Array.from(mapa.values());
  }, [requisitos]);

  // CORRIGIDO: Vinculado à propriedade correta 'controlesRequisitos'
  const controlesFiltrados = useMemo(() => {
    if (!filtroNormaId) return controles;
    return controles.filter((c) =>
      c.controlesRequisitos?.some((cr) => cr.requisito.norma.id === filtroNormaId)
    );
  }, [controles, filtroNormaId]);
  // A busca por texto vale só para a lista; o relatório PDF segue o filtro de framework
  const listaControles = usePaginacao(controlesFiltrados, (c) => [c.nome, c.descricao, c.responsavelEmail]);

  async function buscarDados() {
    setCarregando(true);
    try {
      const [resC, resR, resN] = await Promise.all([
        fetch("/api/controles"),
        fetch("/api/requisitos"),
        fetch("/api/normas"),
      ]);
      const [jC, jR, jN] = await Promise.all([resC.json(), resR.json(), resN.json()]);
      if (jC.success) setControles(jC.data);
      if (jR.success) setRequisitos(jR.data);
      if (jN.success) setNormas(jN.data);
    } catch {
      setErro("Erro ao carregar dados.");
    } finally {
      setCarregando(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!podeModificar) return;

    if (!form.nome.trim() || !form.responsavelEmail.trim() || !form.periodicidadeDias || !form.proximaRevisao) {
      setErro("Preencha todos os campos obrigatórios.");
      return;
    }

    setSalvando(true);
    setErro(null);

    try {
      const url    = editando ? `/api/controles/${editando.id}` : "/api/controles";
      const method = editando ? "PUT" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ 
          nome: form.nome,
          descricao: form.descricao,
          responsavelEmail: form.responsavelEmail,
          periodicidadeDias: Number(form.periodicidadeDias),
          proximaRevisao: form.proximaRevisao,
          requisitosIds: form.requisitoIds // Envia no formato esperado pelas novas APIs
        }),
      });

      const json = await res.json();

      if (!res.ok) {
        setErro(json.message ?? "Erro ao salvar controle.");
        return;
      }

      setSucesso(editando ? "Controle atualizado com sucesso!" : "Controle criado com sucesso!");
      setForm(FORM_VAZIO);
      setEditando(null);
      setMostrarFormulario(false);
      await buscarDados();
    } catch {
      setErro("Erro de conexão. Tente novamente.");
    } finally {
      setSalvando(false);
    }
  }

  async function handleExcluir(controle: Controle) {
    if (!eAdmin) return;
    if (!(await confirmar({ titulo: `Excluir o controle "${controle.nome}"?`, mensagem: "Os vínculos com requisitos e as evidências do controle também serão removidos.", textoConfirmar: "Excluir", perigo: true }))) return;

    setExcluindoId(controle.id);
    try {
      const res = await fetch(`/api/controles/${controle.id}`, { method: "DELETE" });
      if (res.status === 204) {
        setSucesso("Controle excluído com sucesso.");
        await buscarDados();
      } else {
        const json = await res.json();
        setErro(json.message ?? "Erro ao excluir.");
      }
    } catch {
      setErro("Erro de conexão. Tente novamente.");
    } finally {
      setExcluindoId(null);
    }
  }

  // CORRIGIDO: Vinculado à propriedade correta 'controlesRequisitos'
  function handleIniciarEdicao(controle: Controle) {
    if (!podeModificar) return;
    setEditando(controle);
    setForm({
      nome: controle.nome,
      descricao: controle.descricao ?? "",
      responsavelEmail: controle.responsavelEmail,
      periodicidadeDias: String(controle.periodicidadeDias),
      proximaRevisao: controle.proximaRevisao.split("T")[0],
      requisitoIds: controle.controlesRequisitos?.map((cr) => cr.requisito.id) || [],
    });
    setMostrarFormulario(true);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function handleCancelar() {
    setEditando(null);
    setForm(FORM_VAZIO);
    setMostrarFormulario(false);
  }

  // CORRIGIDO: Vinculado à propriedade correta 'controlesRequisitos' no relatório PDF
  async function handleGerarRelatorioPDF() {
    try {
      setSucesso("Compilando dados do relatório...");

      const resEv  = await fetch("/api/evidencias");
      const jsonEv = await resEv.json();
      const evidencias: EvidenciaRelatorio[] = jsonEv.success ? jsonEv.data : [];

      const doc          = new jsPDF("p", "mm", "a4");
      const dataRelatorio = new Date().toLocaleDateString("pt-BR");

      const total    = controlesFiltrados.length;
      const conforme = controlesFiltrados.filter((c) => calcularStatus(c.proximaRevisao).label === "Conforme").length;
      const aVencer  = controlesFiltrados.filter((c) => calcularStatus(c.proximaRevisao).label === "A Vencer").length;
      const vencidos = total - conforme - aVencer;
      const aderencia = total > 0 ? ((conforme / total) * 100).toFixed(1) : "0";

      const nomeFramework = filtroNormaId
        ? normas.find((n) => n.id === filtroNormaId)?.nome || "Framework Selecionado"
        : "Todos os Frameworks";

      doc.setFillColor(15, 23, 42);
      doc.rect(0, 0, 210, 38, "F");
      doc.setTextColor(255, 255, 255);
      doc.setFontSize(20);
      doc.setFont("helvetica", "bold");
      doc.text("SISTEMA GRC", 15, 18);
      doc.setFontSize(9);
      doc.setFont("helvetica", "normal");
      doc.setFillColor(99, 102, 241);
      doc.rect(15, 22, 35, 1, "F");
      doc.text(`RELATÓRIO DE COMPLIANCE — ${nomeFramework.toUpperCase()}`, 15, 28);
      doc.text(`Emissão: ${dataRelatorio}`, 165, 28);

      doc.setTextColor(15, 23, 42);
      doc.setFontSize(12);
      doc.setFont("helvetica", "bold");
      doc.text(`Sumário Analítico (${nomeFramework})`, 15, 52);

      autoTable(doc, {
        startY: 57,
        margin: { right: 85 },
        head: [["Métrica de Governança", "Qtd", "Aderência"]],
        body: [
          ["Controles em Conformidade",        conforme, `${aderencia}%`],
          ["Controles em Alerta (Janela 7d)",  aVencer,  `${total > 0 ? ((aVencer / total) * 100).toFixed(1) : 0}%`],
          ["Controles Vencidos / Críticos",    vencidos, `${total > 0 ? ((vencidos / total) * 100).toFixed(1) : 0}%`],
          ["Total de Itens Monitorados",       total,    "100%"],
        ],
        theme: "striped",
        styles: { fontSize: 9, cellPadding: 3.5 },
        headStyles: { fillColor: [79, 70, 229], fontStyle: "bold" },
      });

      const canvas      = document.createElement("canvas");
      canvas.width      = 300;
      canvas.height     = 300;
      canvas.style.position = "fixed";
      canvas.style.left     = "-9999px";
      document.body.appendChild(canvas);

      const chart = new Chart(canvas, {
        type: "doughnut",
        data: {
          labels: ["Conforme", "Alerta", "Vencido"],
          datasets: [{ data: [conforme, aVencer, vencidos], backgroundColor: ["#10b981", "#f59e0b", "#ef4444"], borderWidth: 0 }],
        },
        options: { animation: false, plugins: { legend: { display: false } } },
      });

      await new Promise((resolve) => setTimeout(resolve, 350));
      const chartImage = canvas.toDataURL("image/png");
      chart.destroy();
      document.body.removeChild(canvas);

      doc.addImage(chartImage, "PNG", 138, 48, 55, 55);
      doc.setFontSize(8);
      doc.text("● Conforme", 142, 107);
      doc.text("● Alerta",   163, 107);
      doc.text("● Vencido",  182, 107);

      doc.setFontSize(12);
      doc.setFont("helvetica", "bold");
      doc.text("Rastreabilidade e Vínculos Normativos (Cross-Walking)", 15, 122);

      const tableRows = controlesFiltrados.map((c) => {
        const status           = calcularStatus(c.proximaRevisao);
        const mapeamentoNormas = c.controlesRequisitos?.map((cr) => `[${cr.requisito.norma.nome}] ${cr.requisito.codigo}`).join("\n") || "N/A";
        const arquivos         = evidencias.filter((e) => e.controleId === c.id && e.status === "ATIVA").map((e) => `${e.nomeArquivo} [${new Date(e.dataUpload).toLocaleDateString("pt-BR")}]`).join("\n") || "Nenhuma evidência";
        return [c.nome, mapeamentoNormas, formatarData(c.proximaRevisao), status.label, arquivos];
      });

      autoTable(doc, {
        startY: 127,
        head: [["Controle", "Framework / Requisito", "Vencimento", "Status", "Evidências e Data"]],
        body: tableRows,
        styles: { fontSize: 8, cellPadding: 3, overflow: "linebreak" },
        headStyles: { fillColor: [15, 23, 42], fontStyle: "bold" },
        columnStyles: { 0: { cellWidth: 40 }, 1: { cellWidth: 40 }, 2: { cellWidth: 20 }, 3: { cellWidth: 18 }, 4: { cellWidth: 67 } },
      });

      const paginas = doc.getNumberOfPages();
      for (let i = 1; i <= paginas; i++) {
        doc.setPage(i);
        doc.setFontSize(8);
        doc.setTextColor(148, 163, 184);
        doc.text(`Sistema GRC — Relatório de Auditoria — Página ${i} de ${paginas}`, 105, 288, { align: "center" });
      }

      doc.save(`Relatorio_GRC_${nomeFramework.replace(/\s/g, "_")}.pdf`);
      setSucesso("Relatório PDF exportado com sucesso!");
    } catch (err) {
      console.error(err);
      setErro("Falha ao processar o PDF.");
    }
  }

  return (
    <main className="max-w-6xl mx-auto px-6 py-10 space-y-10">
      {/* FEEDBACK */}
      {(erro || sucesso) && (
        <div className={`rounded-lg border px-4 py-3 text-sm font-medium flex items-center gap-2 ${
          erro ? "bg-red-950/40 border-red-800/60 text-red-300" : "bg-emerald-950/40 border-emerald-800/60 text-emerald-300"
        }`}>
          <span>{erro ? "✕" : "✓"}</span>
          {erro ?? sucesso}
        </div>
      )}

      {/* FORMULÁRIO */}
      {mostrarFormulario && podeModificar && (
        <section>
          <div className="flex items-center justify-between mb-5">
            <div>
              <h2 className="text-lg font-semibold text-white">
                {editando ? "Editar Controle" : "Novo Controle"}
              </h2>
              <p className="text-sm text-slate-500 mt-0.5">
                {editando ? `Editando: ${editando.nome}` : "Defina um controle e mapeie os requisitos que ele atende (cross-walking)"}
              </p>
            </div>
            <button
              onClick={handleCancelar}
              className="text-xs text-slate-400 hover:text-white border border-slate-700 hover:border-slate-500 px-3 py-1.5 rounded-md transition-colors"
            >
              Cancelar
            </button>
          </div>

          <form onSubmit={handleSubmit} className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-6">
            {/* Bloco 1: Identificação */}
            <div>
              <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3 flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-teal-900 text-teal-400 text-xs flex items-center justify-center font-bold">1</span>
                Identificação
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wider">Nome <span className="text-teal-400">*</span></label>
                  <input type="text" value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} placeholder="ex: Gestão de Inventário de Ativos" required className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-teal-500 transition-all" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wider">E-mail do Responsável <span className="text-teal-400">*</span></label>
                  <input type="email" value={form.responsavelEmail} onChange={(e) => setForm({ ...form, responsavelEmail: e.target.value })} placeholder="responsavel@empresa.com" required className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-teal-500 transition-all" />
                </div>
                <div className="md:col-span-2">
                  <label className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wider">Descrição</label>
                  <textarea value={form.descricao} onChange={(e) => setForm({ ...form, descricao: e.target.value })} placeholder="Descreva o procedimento..." rows={2} className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-teal-500 transition-all resize-none" />
                </div>
              </div>
            </div>

            {/* Bloco 2: Prazo */}
            <div>
              <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-3 flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-teal-900 text-teal-400 text-xs flex items-center justify-center font-bold">2</span>
                Prazo e Periodicidade
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wider">Periodicidade (dias) <span className="text-teal-400">*</span></label>
                  <input type="number" min={1} value={form.periodicidadeDias} onChange={(e) => setForm({ ...form, periodicidadeDias: e.target.value })} placeholder="ex: 90" required className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-teal-500 transition-all" />
                  <div className="flex gap-1 mt-1.5">
                    {[{ label: "30d", value: "30" }, { label: "90d", value: "90" }, { label: "180d", value: "180" }, { label: "365d", value: "365" }].map((p) => (
                      <button key={p.value} type="button" onClick={() => setForm({ ...form, periodicidadeDias: p.value })} className={`text-xs px-2 py-0.5 rounded transition-colors ${form.periodicidadeDias === p.value ? "bg-teal-700 text-teal-100" : "bg-slate-700 text-slate-400 hover:bg-slate-600"}`}>
                        {p.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wider">Próxima Revisão <span className="text-teal-400">*</span></label>
                  <input type="date" value={form.proximaRevisao} onChange={(e) => setForm({ ...form, proximaRevisao: e.target.value })} required className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-teal-500 transition-all" />
                </div>
              </div>
            </div>

            {/* Bloco 3: Cross-walking com busca */}
            <div>
              <h3 className="text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1 flex items-center gap-2">
                <span className="w-5 h-5 rounded-full bg-teal-900 text-teal-400 text-xs flex items-center justify-center font-bold">3</span>
                Cross-walking — Requisitos Atendidos
              </h3>
              <p className="text-xs text-slate-600 mb-3 ml-7">
                Selecione todos os requisitos que este controle satisfaz.
                {form.requisitoIds.length > 0 && (
                  <span className="ml-2 text-teal-500 font-medium">{form.requisitoIds.length} selecionado{form.requisitoIds.length !== 1 ? "s" : ""}</span>
                )}
              </p>
              <SeletorRequisitos
                grupos={requisitosPorNorma}
                selecionados={form.requisitoIds}
                onChange={(ids) => setForm({ ...form, requisitoIds: ids })}
              />
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-800">
              <button
                type="submit"
                disabled={salvando}
                className="bg-teal-600 hover:bg-teal-500 disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-medium px-6 py-2.5 rounded-lg transition-colors flex items-center gap-2"
              >
                {salvando ? (
                  <><span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" />Salvando...</>
                ) : (
                  <>{editando ? "Salvar alterações" : "Criar Controle"}</>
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
            <h2 className="text-lg font-semibold text-white">Controles Cadastrados</h2>
            <p className="text-sm text-slate-500 mt-0.5">
              {carregando ? "Carregando..." : `${controlesFiltrados.length} controle${controlesFiltrados.length !== 1 ? "s" : ""} exibido${controlesFiltrados.length !== 1 ? "s" : ""} — ordenados por urgência`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <CampoBusca valor={listaControles.termo} aoMudar={listaControles.setTermo} placeholder="Buscar controle ou responsável" />
            <div className="relative">
              <select
                value={filtroNormaId}
                onChange={(e) => setFiltroNormaId(e.target.value)}
                className="appearance-none bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-300 focus:outline-none transition-all cursor-pointer pr-7"
              >
                <option value="">Todos os Frameworks</option>
                {normas.map((n) => <option key={n.id} value={n.id}>{n.nome}</option>)}
              </select>
              <div className="pointer-events-none absolute inset-y-0 right-2 flex items-center">
                <svg className="w-3 h-3 text-slate-500" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" /></svg>
              </div>
            </div>

            {!carregando && controlesFiltrados.length > 0 && (
              <button onClick={handleGerarRelatorioPDF} className="flex items-center gap-2 text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-slate-300 px-4 py-2 rounded-xl border border-slate-800 transition-all">
                <svg className="w-3.5 h-3.5 text-indigo-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V16.5M16.5 12L12 16.5m0 0L7.5 12m4.5 4.5V3" />
                </svg>
                Exportar PDF
              </button>
            )}

            {podeModificar && !mostrarFormulario && (
              <button onClick={() => setMostrarFormulario(true)} className="text-xs font-semibold bg-teal-600 hover:bg-teal-500 text-white px-3 py-2 rounded-xl transition-all">
                + Novo Controle
              </button>
            )}
          </div>
        </div>

        {carregando ? (
          <div className="space-y-3">
            {[1, 2, 3].map((i) => <div key={i} className="bg-slate-900 border border-slate-800 rounded-xl h-20 animate-pulse" />)}
          </div>
        ) : controlesFiltrados.length === 0 ? (
          <div className="bg-slate-900 border border-dashed border-slate-700 rounded-xl py-16 text-center text-slate-500 text-sm">
            Nenhum controle localizado para o framework selecionado.
          </div>
        ) : (
          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-slate-500 text-xs text-left uppercase tracking-wider">
                  <th className="px-6 py-3">Controle</th>
                  <th className="px-6 py-3 hidden lg:table-cell">Responsável</th>
                  <th className="px-6 py-3 hidden md:table-cell">Próxima Revisão</th>
                  <th className="px-6 py-3 text-center">Status</th>
                  <th className="px-6 py-3 hidden sm:table-cell">Mapeamento Normativo</th>
                  {podeModificar && <th className="px-6 py-3 text-right">Ações</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {listaControles.itensDaPagina.map((controle) => {
                  const status = calcularStatus(controle.proximaRevisao);
                  return (
                    <tr key={controle.id} className="hover:bg-slate-800/30 transition-colors">
                      <td className="px-6 py-4">
                        <Link href={`/controles/${controle.id}`} className="font-medium text-white hover:text-teal-300 hover:underline">{controle.nome}</Link>
                        {controle.descricao && <p className="text-xs text-slate-500 mt-0.5 line-clamp-1">{controle.descricao}</p>}
                      </td>
                      <td className="px-6 py-4 hidden lg:table-cell">
                        <span className="text-slate-400 text-xs">{controle.responsavelEmail}</span>
                      </td>
                      <td className="px-6 py-4 hidden md:table-cell">
                        <p className="text-slate-300 text-xs">{formatarData(controle.proximaRevisao)}</p>
                        <p className="text-slate-600 text-xs mt-0.5">a cada {controle.periodicidadeDias}d</p>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex justify-center">
                          <span className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-full border ${status.bg} ${status.cor}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${status.dot}`} />
                            {status.label}
                          </span>
                        </div>
                      </td>
                      <td className="px-6 py-4 hidden sm:table-cell">
                        <div className="flex flex-wrap gap-1 max-w-xs">
                          {/* CORRIGIDO: Propriedade alterada de ControleRequisito para controlesRequisitos com proteção ?. */}
                          {controle.controlesRequisitos?.map((cr) => (
                            <span key={cr.requisito.id} className="inline-flex flex-col text-[10px] px-2 py-1 rounded-md bg-slate-800 border border-slate-700/80 text-slate-300 leading-tight">
                              <span className="text-[8px] font-bold text-indigo-400 uppercase tracking-wider">{cr.requisito.norma.nome}</span>
                              <span className="font-mono font-medium mt-0.5">{cr.requisito.codigo}</span>
                            </span>
                          ))}
                          {(!controle.controlesRequisitos || controle.controlesRequisitos.length === 0) && (
                            <span className="text-xs text-slate-600 italic">Sem vínculos</span>
                          )}
                        </div>
                      </td>
                      {podeModificar && (
                        <td className="px-6 py-4 text-right">
                          <div className="flex items-center justify-end gap-2">
                            <button onClick={() => handleIniciarEdicao(controle)} className="text-xs text-slate-400 hover:text-teal-400 px-2 py-1 rounded-md transition-colors">Editar</button>
                            {eAdmin && (
                              <button onClick={() => handleExcluir(controle)} disabled={excluindoId === controle.id} className="text-xs text-slate-400 hover:text-red-400 px-2 py-1 rounded-md transition-colors disabled:opacity-40">
                                {excluindoId === controle.id ? "Excluindo..." : "Excluir"}
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <Paginacao pagina={listaControles.pagina} totalPaginas={listaControles.totalPaginas} aoMudar={listaControles.setPagina} />
          </div>
        )}
      </section>
    </main>
  );
}