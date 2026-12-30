// src/app/(painel)/riscos/page.tsx
"use client";

import { useEffect, useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { useDialogo } from "@/components/Dialogo";
import { CampoBusca, Paginacao, usePaginacao } from "@/components/Paginacao";
import { aceiteVencido, aceiteVigente, nivelRisco, VALIDADE_MAXIMA_ACEITE_DIAS, type NivelRisco } from "@/lib/riscos";
import { mensagemDeErro } from "@/lib/erro";

// ------------------------------------------------------------
// TIPOS
// ------------------------------------------------------------
type ControleResumo = { id: string; nome: string };

type Aceite = {
  id: string;
  justificativa: string;
  validoAte: string;
  revogadoEm: string | null;
  motivoRevogacao: string | null;
  criadoEm: string;
  aprovadoPor: { nome: string } | null;
  revogadoPor: { nome: string } | null;
};

type Risco = {
  id: string;
  titulo: string;
  descricao: string | null;
  ativo: string;
  ameaca: string;
  vulnerabilidade: string | null;
  categoria: string | null;
  probabilidade: number;
  impacto: number;
  probabilidadeResidual: number | null;
  impactoResidual: number | null;
  tratamento: string;
  status: string;
  responsavelEmail: string;
  proximaRevisao: string;
  controles: { controle: ControleResumo }[];
  aceites: Aceite[];
  criadoPor: { id: string; nome: string } | null;
};

type FormRisco = {
  titulo: string;
  descricao: string;
  ativo: string;
  ameaca: string;
  vulnerabilidade: string;
  categoria: string;
  probabilidade: number;
  impacto: number;
  avaliarResidual: boolean;
  probabilidadeResidual: number;
  impactoResidual: number;
  tratamento: string;
  status: string;
  responsavelEmail: string;
  proximaRevisao: string;
  controlesIds: string[];
};

const hojeMais = (dias: number) => new Date(Date.now() + dias * 86_400_000).toISOString().slice(0, 10);

const FORM_VAZIO: FormRisco = {
  titulo: "",
  descricao: "",
  ativo: "",
  ameaca: "",
  vulnerabilidade: "",
  categoria: "",
  probabilidade: 3,
  impacto: 3,
  avaliarResidual: false,
  probabilidadeResidual: 2,
  impactoResidual: 2,
  tratamento: "MITIGAR",
  status: "ABERTO",
  responsavelEmail: "",
  proximaRevisao: hojeMais(90),
  controlesIds: [],
};

const ROTULO_NIVEL: Record<NivelRisco, string> = { BAIXO: "Baixo", MEDIO: "Médio", ALTO: "Alto", CRITICO: "Crítico" };
const COR_NIVEL: Record<NivelRisco, string> = {
  BAIXO: "bg-emerald-950/60 text-emerald-300 border-emerald-800/60",
  MEDIO: "bg-amber-950/60 text-amber-300 border-amber-800/60",
  ALTO: "bg-orange-950/60 text-orange-300 border-orange-800/60",
  CRITICO: "bg-red-950/60 text-red-300 border-red-800/60",
};
const FUNDO_CELULA: Record<NivelRisco, string> = {
  BAIXO: "bg-emerald-900/30",
  MEDIO: "bg-amber-900/30",
  ALTO: "bg-orange-900/40",
  CRITICO: "bg-red-900/40",
};
const ROTULO_TRATAMENTO: Record<string, string> = { MITIGAR: "Mitigar", ACEITAR: "Aceitar", TRANSFERIR: "Transferir", EVITAR: "Evitar" };
const ROTULO_STATUS: Record<string, string> = { ABERTO: "Aberto", EM_TRATAMENTO: "Em tratamento", ENCERRADO: "Encerrado" };
const ESCALA = [1, 2, 3, 4, 5];
const ROTULO_PROB = ["Rara", "Improvável", "Possível", "Provável", "Quase certa"];
const ROTULO_IMP = ["Insignificante", "Menor", "Moderado", "Maior", "Catastrófico"];

function BadgeNivel({ p, i }: { p: number | null; i: number | null }) {
  if (p === null || i === null) return <span className="text-xs text-slate-600">Não avaliado</span>;
  const { pontuacao, nivel } = nivelRisco(p, i);
  return (
    <span className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] font-semibold ${COR_NIVEL[nivel]}`} title={`Probabilidade ${p} × impacto ${i}`}>
      {ROTULO_NIVEL[nivel]} · {pontuacao}
    </span>
  );
}

const campo = "w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-rose-600";
const rotulo = "block text-xs font-medium text-slate-400 mb-1";

export default function RiscosPage() {
  const { data: session } = useSession();
  const { confirmar, avisar } = useDialogo();
  const papel = session?.user?.role;
  const podeGerir = papel === "ADMIN" || papel === "AUDITOR";
  const eAdmin = papel === "ADMIN";

  const [riscos, setRiscos] = useState<Risco[]>([]);
  const [controles, setControles] = useState<ControleResumo[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [visao, setVisao] = useState<"inerente" | "residual">("inerente");
  const [celula, setCelula] = useState<{ p: number; i: number } | null>(null);
  const [filtroStatus, setFiltroStatus] = useState("ATIVOS");

  const [formAberto, setFormAberto] = useState(false);
  const [editando, setEditando] = useState<Risco | null>(null);
  const [form, setForm] = useState<FormRisco>(FORM_VAZIO);
  const [buscaControle, setBuscaControle] = useState("");
  const [salvando, setSalvando] = useState(false);

  const [aceiteDe, setAceiteDe] = useState<Risco | null>(null);
  const [justificativa, setJustificativa] = useState("");
  const [validoAte, setValidoAte] = useState(hojeMais(180));
  const [revogarDe, setRevogarDe] = useState<Risco | null>(null);
  const [motivo, setMotivo] = useState("");
  const [historicoDe, setHistoricoDe] = useState<Risco | null>(null);

  useEffect(() => {
    let ativo = true;
    Promise.all([fetch("/api/riscos"), fetch("/api/controles")])
      .then(([rR, rC]) => Promise.all([rR.json(), rC.json()]))
      .then(([jR, jC]) => {
        if (!ativo) return;
        if (jR.success) setRiscos(jR.data);
        if (jC.success) setControles((jC.data as ControleResumo[]).map((c) => ({ id: c.id, nome: c.nome })));
      })
      .catch(() => { if (ativo) avisar("Erro ao carregar os riscos.", "erro"); })
      .finally(() => { if (ativo) setCarregando(false); });
    return () => { ativo = false; };
  }, [avisar]);

  // Posição no mapa conforme a visão (residual cai para o inerente quando ainda não avaliado)
  const posicao = (r: Risco) =>
    visao === "residual" && r.probabilidadeResidual !== null && r.impactoResidual !== null
      ? { p: r.probabilidadeResidual, i: r.impactoResidual }
      : { p: r.probabilidade, i: r.impacto };

  const doFiltro = useMemo(
    () => riscos.filter((r) => (filtroStatus === "ATIVOS" ? r.status !== "ENCERRADO" : filtroStatus === "TODOS" || r.status === filtroStatus)),
    [riscos, filtroStatus]
  );

  const contagem = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of doFiltro) {
      const { p, i } =
        visao === "residual" && r.probabilidadeResidual !== null && r.impactoResidual !== null
          ? { p: r.probabilidadeResidual, i: r.impactoResidual }
          : { p: r.probabilidade, i: r.impacto };
      m.set(`${p}-${i}`, (m.get(`${p}-${i}`) ?? 0) + 1);
    }
    return m;
  }, [doFiltro, visao]);

  const visiveis = celula ? doFiltro.filter((r) => { const pos = posicao(r); return pos.p === celula.p && pos.i === celula.i; }) : doFiltro;
  const lista = usePaginacao(visiveis, (r) => [r.titulo, r.ativo, r.ameaca, r.categoria, r.responsavelEmail]);

  function substituir(r: Risco) {
    setRiscos((atual) => {
      const existe = atual.some((x) => x.id === r.id);
      return existe ? atual.map((x) => (x.id === r.id ? r : x)) : [r, ...atual];
    });
  }

  function abrirNovo() {
    setEditando(null);
    setForm(FORM_VAZIO);
    setBuscaControle("");
    setFormAberto(true);
  }

  function abrirEdicao(r: Risco) {
    setEditando(r);
    setForm({
      titulo: r.titulo,
      descricao: r.descricao ?? "",
      ativo: r.ativo,
      ameaca: r.ameaca,
      vulnerabilidade: r.vulnerabilidade ?? "",
      categoria: r.categoria ?? "",
      probabilidade: r.probabilidade,
      impacto: r.impacto,
      avaliarResidual: r.probabilidadeResidual !== null,
      probabilidadeResidual: r.probabilidadeResidual ?? 1,
      impactoResidual: r.impactoResidual ?? 1,
      tratamento: r.tratamento,
      status: r.status,
      responsavelEmail: r.responsavelEmail,
      proximaRevisao: r.proximaRevisao.slice(0, 10),
      controlesIds: r.controles.map((c) => c.controle.id),
    });
    setBuscaControle("");
    setFormAberto(true);
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setSalvando(true);
    try {
      const corpo = {
        titulo: form.titulo,
        descricao: form.descricao || null,
        ativo: form.ativo,
        ameaca: form.ameaca,
        vulnerabilidade: form.vulnerabilidade || null,
        categoria: form.categoria || null,
        probabilidade: form.probabilidade,
        impacto: form.impacto,
        probabilidadeResidual: form.avaliarResidual ? form.probabilidadeResidual : null,
        impactoResidual: form.avaliarResidual ? form.impactoResidual : null,
        tratamento: form.tratamento,
        status: form.status,
        responsavelEmail: form.responsavelEmail,
        proximaRevisao: form.proximaRevisao,
        controlesIds: form.controlesIds,
      };
      const res = await fetch(editando ? `/api/riscos/${editando.id}` : "/api/riscos", {
        method: editando ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(corpo),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.message);
      substituir(json.data);
      setFormAberto(false);
      avisar(editando ? "Risco atualizado." : "Risco registrado.", "sucesso");
    } catch (err) {
      avisar(mensagemDeErro(err, "Erro ao salvar o risco."), "erro");
    } finally {
      setSalvando(false);
    }
  }

  async function excluir(r: Risco) {
    if (!(await confirmar({ titulo: `Excluir o risco "${r.titulo}"?`, mensagem: "Os vínculos com controles e o histórico de aceites também serão removidos.", textoConfirmar: "Excluir", perigo: true }))) return;
    const res = await fetch(`/api/riscos/${r.id}`, { method: "DELETE" });
    const json = await res.json();
    if (!json.success) return avisar(json.message ?? "Erro ao excluir.", "erro");
    setRiscos((atual) => atual.filter((x) => x.id !== r.id));
    avisar("Risco excluído.", "sucesso");
  }

  async function registrarAceite(e: React.FormEvent) {
    e.preventDefault();
    if (!aceiteDe) return;
    const res = await fetch(`/api/riscos/${aceiteDe.id}/aceite`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ justificativa, validoAte }),
    });
    const json = await res.json();
    if (!json.success) return avisar(json.message ?? "Erro ao registrar o aceite.", "erro");
    substituir(json.data);
    setAceiteDe(null);
    avisar("Aceite registrado.", "sucesso");
  }

  async function revogarAceite(e: React.FormEvent) {
    e.preventDefault();
    if (!revogarDe) return;
    const res = await fetch(`/api/riscos/${revogarDe.id}/aceite`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ motivo }),
    });
    const json = await res.json();
    if (!json.success) return avisar(json.message ?? "Erro ao revogar o aceite.", "erro");
    substituir(json.data);
    setRevogarDe(null);
    avisar("Aceite revogado. O risco voltou para mitigação.", "sucesso");
  }

  const controlesFiltrados = controles.filter((c) => c.nome.toLowerCase().includes(buscaControle.toLowerCase()));

  return (
    <main className="max-w-6xl mx-auto px-6 py-10 space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Registro de Riscos</h1>
          <p className="text-sm text-slate-500 mt-1">Probabilidade × impacto (1 a 5), risco inerente e residual, controles que mitigam e aceite com validade.</p>
        </div>
        {podeGerir && (
          <button onClick={abrirNovo} className="rounded-xl bg-rose-600 hover:bg-rose-500 px-4 py-2 text-sm font-semibold text-white cursor-pointer">
            + Novo risco
          </button>
        )}
      </header>

      {/* MAPA DE CALOR 5×5 */}
      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <h2 className="text-sm font-semibold text-white">Mapa de calor</h2>
          <div className="flex gap-1 rounded-lg border border-slate-800 p-1" role="tablist" aria-label="Visão do mapa">
            {(["inerente", "residual"] as const).map((v) => (
              <button
                key={v}
                role="tab"
                aria-selected={visao === v}
                onClick={() => { setVisao(v); setCelula(null); }}
                className={`px-3 py-1 rounded-md text-xs font-medium cursor-pointer ${visao === v ? "bg-slate-700 text-white" : "text-slate-400 hover:text-white"}`}
              >
                {v === "inerente" ? "Inerente" : "Residual"}
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="mx-auto border-separate border-spacing-1" aria-label={`Mapa de calor do risco ${visao}`}>
            <tbody>
              {[...ESCALA].reverse().map((p) => (
                <tr key={p}>
                  <th scope="row" className="pr-2 text-right text-[11px] font-normal text-slate-500 whitespace-nowrap">{p} · {ROTULO_PROB[p - 1]}</th>
                  {ESCALA.map((i) => {
                    const n = contagem.get(`${p}-${i}`) ?? 0;
                    const { nivel } = nivelRisco(p, i);
                    const selecionada = celula?.p === p && celula?.i === i;
                    return (
                      <td key={i}>
                        <button
                          type="button"
                          onClick={() => setCelula(selecionada ? null : { p, i })}
                          aria-label={`Probabilidade ${p}, impacto ${i}: ${n} risco(s)`}
                          className={`h-12 w-16 rounded-md text-sm font-bold cursor-pointer ${FUNDO_CELULA[nivel]} ${selecionada ? "ring-2 ring-white" : ""} ${n ? "text-white" : "text-slate-600"}`}
                        >
                          {n || "·"}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
              <tr>
                <td />
                {ESCALA.map((i) => (
                  <th key={i} scope="col" className="pt-1 text-[11px] font-normal text-slate-500 text-center">{i} · {ROTULO_IMP[i - 1]}</th>
                ))}
              </tr>
            </tbody>
          </table>
          <p className="text-center text-[11px] text-slate-500 mt-2">Linhas: probabilidade · Colunas: impacto{visao === "residual" ? " · Riscos sem avaliação residual aparecem pelo inerente" : ""}</p>
        </div>
      </section>

      {/* LISTA */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <CampoBusca valor={lista.termo} aoMudar={lista.setTermo} placeholder="Buscar risco, ativo, ameaça ou responsável" />
          <select
            aria-label="Filtrar por status"
            value={filtroStatus}
            onChange={(e) => setFiltroStatus(e.target.value)}
            className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-300 focus:outline-none"
          >
            <option value="ATIVOS">Em aberto e em tratamento</option>
            <option value="ABERTO">Abertos</option>
            <option value="EM_TRATAMENTO">Em tratamento</option>
            <option value="ENCERRADO">Encerrados</option>
            <option value="TODOS">Todos</option>
          </select>
          {celula && (
            <button onClick={() => setCelula(null)} className="text-xs text-slate-400 hover:text-white border border-slate-700 rounded-lg px-3 py-2 cursor-pointer">
              Célula {celula.p}×{celula.i} · limpar
            </button>
          )}
          <span className="text-xs text-slate-500 ml-auto">{lista.totalFiltrado} risco(s)</span>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          {carregando ? (
            <p className="py-12 text-center text-sm text-slate-500">Carregando...</p>
          ) : lista.itensDaPagina.length === 0 ? (
            <p className="py-12 text-center text-sm text-slate-500">{riscos.length === 0 ? "Nenhum risco registrado ainda." : "Nenhum risco com esses filtros."}</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-800 text-slate-500 text-xs text-left uppercase tracking-wider">
                  <th className="px-4 py-3">Risco</th>
                  <th className="px-4 py-3">Inerente</th>
                  <th className="px-4 py-3">Residual</th>
                  <th className="px-4 py-3 hidden md:table-cell">Tratamento</th>
                  <th className="px-4 py-3 hidden lg:table-cell">Controles</th>
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {lista.itensDaPagina.map((r) => {
                  const vigente = aceiteVigente(r.aceites);
                  const vencido = aceiteVencido(r.aceites);
                  return (
                    <tr key={r.id} className="hover:bg-slate-800/30 align-top">
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-100">{r.titulo}</p>
                        <p className="text-xs text-slate-500">{r.ativo} · {r.ameaca}</p>
                        <p className="text-[11px] text-slate-600 mt-1">
                          {ROTULO_STATUS[r.status] ?? r.status} · {r.responsavelEmail} · revisão {new Date(r.proximaRevisao).toLocaleDateString("pt-BR")}
                        </p>
                      </td>
                      <td className="px-4 py-3"><BadgeNivel p={r.probabilidade} i={r.impacto} /></td>
                      <td className="px-4 py-3"><BadgeNivel p={r.probabilidadeResidual} i={r.impactoResidual} /></td>
                      <td className="px-4 py-3 hidden md:table-cell text-xs">
                        <p className="text-slate-300">{ROTULO_TRATAMENTO[r.tratamento] ?? r.tratamento}</p>
                        {vigente && <p className="text-emerald-400">Aceite até {new Date(vigente.validoAte).toLocaleDateString("pt-BR")}</p>}
                        {vencido && <p className="text-red-400 font-semibold">Aceite vencido</p>}
                      </td>
                      <td className="px-4 py-3 hidden lg:table-cell text-xs text-slate-400">
                        {r.controles.length === 0 ? <span className="text-slate-600">Nenhum</span> : r.controles.map((c) => c.controle.nome).join(", ")}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap space-x-2 text-xs">
                        <button onClick={() => setHistoricoDe(r)} className="text-slate-400 hover:text-white cursor-pointer">Aceites</button>
                        {podeGerir && <button onClick={() => abrirEdicao(r)} className="text-indigo-400 hover:text-indigo-300 cursor-pointer">Editar</button>}
                        {eAdmin && !vigente && r.status !== "ENCERRADO" && (
                          <button onClick={() => { setAceiteDe(r); setJustificativa(""); setValidoAte(hojeMais(180)); }} className="text-emerald-400 hover:text-emerald-300 cursor-pointer">Aceitar</button>
                        )}
                        {eAdmin && vigente && (
                          <button onClick={() => { setRevogarDe(r); setMotivo(""); }} className="text-amber-400 hover:text-amber-300 cursor-pointer">Revogar aceite</button>
                        )}
                        {eAdmin && <button onClick={() => excluir(r)} className="text-red-400 hover:text-red-300 cursor-pointer">Excluir</button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          <Paginacao pagina={lista.pagina} totalPaginas={lista.totalPaginas} aoMudar={lista.setPagina} />
        </div>
      </section>

      {/* FORMULÁRIO DO RISCO */}
      {formAberto && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 px-4 py-10" role="presentation" onClick={() => setFormAberto(false)}>
          <form
            onSubmit={salvar}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="titulo-form-risco"
            className="w-full max-w-2xl rounded-xl border border-slate-800 bg-slate-900 p-6 space-y-4"
          >
            <h2 id="titulo-form-risco" className="text-base font-semibold text-white">{editando ? "Editar risco" : "Novo risco"}</h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className={rotulo}>Título *</label>
                <input required maxLength={200} value={form.titulo} onChange={(e) => setForm({ ...form, titulo: e.target.value })} className={campo} />
              </div>
              <div>
                <label className={rotulo}>Ativo ou processo *</label>
                <input required maxLength={200} value={form.ativo} onChange={(e) => setForm({ ...form, ativo: e.target.value })} className={campo} />
              </div>
              <div>
                <label className={rotulo}>Categoria</label>
                <input maxLength={100} value={form.categoria} onChange={(e) => setForm({ ...form, categoria: e.target.value })} placeholder="Tecnologia, Pessoas, Terceiros…" className={campo} />
              </div>
              <div>
                <label className={rotulo}>Ameaça *</label>
                <input required maxLength={500} value={form.ameaca} onChange={(e) => setForm({ ...form, ameaca: e.target.value })} className={campo} />
              </div>
              <div>
                <label className={rotulo}>Vulnerabilidade</label>
                <input maxLength={500} value={form.vulnerabilidade} onChange={(e) => setForm({ ...form, vulnerabilidade: e.target.value })} className={campo} />
              </div>
              <div className="sm:col-span-2">
                <label className={rotulo}>Descrição</label>
                <textarea maxLength={4000} rows={2} value={form.descricao} onChange={(e) => setForm({ ...form, descricao: e.target.value })} className={campo} />
              </div>
            </div>

            <fieldset className="grid grid-cols-2 gap-3 rounded-lg border border-slate-800 p-3">
              <legend className="px-1 text-xs text-slate-400">Risco inerente (sem controles) · <BadgeNivel p={form.probabilidade} i={form.impacto} /></legend>
              <div>
                <label className={rotulo}>Probabilidade</label>
                <select value={form.probabilidade} onChange={(e) => setForm({ ...form, probabilidade: Number(e.target.value) })} className={campo}>
                  {ESCALA.map((n) => <option key={n} value={n}>{n} · {ROTULO_PROB[n - 1]}</option>)}
                </select>
              </div>
              <div>
                <label className={rotulo}>Impacto</label>
                <select value={form.impacto} onChange={(e) => setForm({ ...form, impacto: Number(e.target.value) })} className={campo}>
                  {ESCALA.map((n) => <option key={n} value={n}>{n} · {ROTULO_IMP[n - 1]}</option>)}
                </select>
              </div>
            </fieldset>

            <fieldset className="grid grid-cols-2 gap-3 rounded-lg border border-slate-800 p-3">
              <legend className="px-1 text-xs text-slate-400">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={form.avaliarResidual} onChange={(e) => setForm({ ...form, avaliarResidual: e.target.checked })} />
                  Risco residual (com os controles)
                </label>
                {form.avaliarResidual && <> · <BadgeNivel p={form.probabilidadeResidual} i={form.impactoResidual} /></>}
              </legend>
              {form.avaliarResidual && (
                <>
                  <div>
                    <label className={rotulo}>Probabilidade</label>
                    <select value={form.probabilidadeResidual} onChange={(e) => setForm({ ...form, probabilidadeResidual: Number(e.target.value) })} className={campo}>
                      {ESCALA.map((n) => <option key={n} value={n}>{n} · {ROTULO_PROB[n - 1]}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={rotulo}>Impacto</label>
                    <select value={form.impactoResidual} onChange={(e) => setForm({ ...form, impactoResidual: Number(e.target.value) })} className={campo}>
                      {ESCALA.map((n) => <option key={n} value={n}>{n} · {ROTULO_IMP[n - 1]}</option>)}
                    </select>
                  </div>
                  {form.probabilidadeResidual * form.impactoResidual > form.probabilidade * form.impacto && (
                    <p className="col-span-2 text-xs text-red-400">O residual não pode ser maior que o inerente.</p>
                  )}
                </>
              )}
            </fieldset>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={rotulo}>Tratamento</label>
                <select value={form.tratamento} onChange={(e) => setForm({ ...form, tratamento: e.target.value })} className={campo}>
                  {Object.entries(ROTULO_TRATAMENTO).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                </select>
              </div>
              <div>
                <label className={rotulo}>Status</label>
                <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })} className={campo}>
                  {Object.entries(ROTULO_STATUS).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                </select>
              </div>
              <div>
                <label className={rotulo}>Responsável (e-mail) *</label>
                <input required type="email" value={form.responsavelEmail} onChange={(e) => setForm({ ...form, responsavelEmail: e.target.value })} className={campo} />
              </div>
              <div>
                <label className={rotulo}>Próxima revisão *</label>
                <input required type="date" value={form.proximaRevisao} onChange={(e) => setForm({ ...form, proximaRevisao: e.target.value })} className={campo} />
              </div>
            </div>

            <div>
              <label className={rotulo}>Controles que mitigam este risco ({form.controlesIds.length})</label>
              <input value={buscaControle} onChange={(e) => setBuscaControle(e.target.value)} placeholder="Filtrar controles" className={`${campo} mb-2`} />
              <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-800 divide-y divide-slate-800/60">
                {controlesFiltrados.length === 0 ? (
                  <p className="px-3 py-2 text-xs text-slate-500">Nenhum controle encontrado.</p>
                ) : (
                  controlesFiltrados.map((c) => (
                    <label key={c.id} className="flex items-center gap-2 px-3 py-2 text-sm text-slate-300 cursor-pointer hover:bg-slate-800/40">
                      <input
                        type="checkbox"
                        checked={form.controlesIds.includes(c.id)}
                        onChange={(e) =>
                          setForm({ ...form, controlesIds: e.target.checked ? [...form.controlesIds, c.id] : form.controlesIds.filter((x) => x !== c.id) })
                        }
                      />
                      {c.nome}
                    </label>
                  ))
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setFormAberto(false)} className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300 cursor-pointer">Cancelar</button>
              <button type="submit" disabled={salvando} className="rounded-lg bg-rose-600 hover:bg-rose-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 cursor-pointer">
                {salvando ? "Salvando..." : "Salvar"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ACEITE */}
      {aceiteDe && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4" role="presentation" onClick={() => setAceiteDe(null)}>
          <form onSubmit={registrarAceite} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="titulo-aceite" className="w-full max-w-lg rounded-xl border border-slate-800 bg-slate-900 p-6 space-y-4">
            <h2 id="titulo-aceite" className="text-base font-semibold text-white">Aceitar o risco &quot;{aceiteDe.titulo}&quot;</h2>
            <p className="text-xs text-slate-400">
              O aceite fica registrado com você como aprovador e vale até a data escolhida (no máximo {VALIDADE_MAXIMA_ACEITE_DIAS} dias). Quem registrou o risco não pode aprovar o aceite dele.
            </p>
            <div>
              <label className={rotulo}>Justificativa *</label>
              <textarea required minLength={20} maxLength={2000} rows={4} value={justificativa} onChange={(e) => setJustificativa(e.target.value)} placeholder="Por que o risco será aceito em vez de tratado?" className={campo} />
            </div>
            <div>
              <label className={rotulo}>Válido até *</label>
              <input required type="date" min={hojeMais(1)} max={hojeMais(VALIDADE_MAXIMA_ACEITE_DIAS)} value={validoAte} onChange={(e) => setValidoAte(e.target.value)} className={campo} />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAceiteDe(null)} className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300 cursor-pointer">Cancelar</button>
              <button type="submit" className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-sm font-semibold text-white cursor-pointer">Registrar aceite</button>
            </div>
          </form>
        </div>
      )}

      {/* REVOGAÇÃO */}
      {revogarDe && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4" role="presentation" onClick={() => setRevogarDe(null)}>
          <form onSubmit={revogarAceite} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="titulo-revogar" className="w-full max-w-lg rounded-xl border border-slate-800 bg-slate-900 p-6 space-y-4">
            <h2 id="titulo-revogar" className="text-base font-semibold text-amber-300">Revogar o aceite de &quot;{revogarDe.titulo}&quot;</h2>
            <p className="text-xs text-slate-400">O aceite não é apagado: fica no histórico com o motivo, e o risco volta para mitigação.</p>
            <div>
              <label className={rotulo}>Motivo *</label>
              <textarea required minLength={10} maxLength={1000} rows={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} className={campo} />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRevogarDe(null)} className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300 cursor-pointer">Cancelar</button>
              <button type="submit" className="rounded-lg bg-amber-600 hover:bg-amber-500 px-4 py-2 text-sm font-semibold text-white cursor-pointer">Revogar</button>
            </div>
          </form>
        </div>
      )}

      {/* HISTÓRICO DE ACEITES */}
      {historicoDe && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4" role="presentation" onClick={() => setHistoricoDe(null)}>
          <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="titulo-historico" className="w-full max-w-lg rounded-xl border border-slate-800 bg-slate-900 p-6 space-y-4 max-h-[80vh] overflow-y-auto">
            <h2 id="titulo-historico" className="text-base font-semibold text-white">Aceites de &quot;{historicoDe.titulo}&quot;</h2>
            {historicoDe.aceites.length === 0 ? (
              <p className="text-sm text-slate-500">Nenhum aceite registrado.</p>
            ) : (
              <ul className="space-y-3">
                {historicoDe.aceites.map((a) => {
                  const situacao = a.revogadoEm ? "Revogado" : aceiteVigente([a]) ? "Vigente" : "Vencido";
                  return (
                    <li key={a.id} className="rounded-lg border border-slate-800 p-3 text-xs space-y-1">
                      <p className="font-semibold text-slate-200">
                        {situacao} · válido até {new Date(a.validoAte).toLocaleDateString("pt-BR")}
                      </p>
                      <p className="text-slate-400">{a.justificativa}</p>
                      <p className="text-slate-500">Aprovado por {a.aprovadoPor?.nome ?? "usuário excluído"} em {new Date(a.criadoEm).toLocaleDateString("pt-BR")}</p>
                      {a.revogadoEm && (
                        <p className="text-amber-400">
                          Revogado por {a.revogadoPor?.nome ?? "usuário excluído"} em {new Date(a.revogadoEm).toLocaleDateString("pt-BR")}: {a.motivoRevogacao}
                        </p>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            <div className="flex justify-end">
              <button onClick={() => setHistoricoDe(null)} className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300 cursor-pointer">Fechar</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
