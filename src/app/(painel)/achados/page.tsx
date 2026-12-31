// src/app/(painel)/achados/page.tsx
//
// Achados e planos de ação (CAPA): lista com filtros, registro manual, plano de ação com
// conclusão pelo responsável e encerramento com verificação de eficácia por AUDITOR ou ADMIN.
"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useDialogo } from "@/components/Dialogo";
import { CampoBusca, Paginacao, usePaginacao } from "@/components/Paginacao";
import { bloqueioEncerramento, SEVERIDADES, TIPOS_ACAO, PRAZO_PADRAO_DIAS, type Severidade } from "@/lib/achados";
import { mensagemDeErro } from "@/lib/erro";

type Acao = {
  id: string;
  tipo: string;
  descricao: string;
  responsavelEmail: string;
  prazo: string;
  concluidaEm: string | null;
  observacao: string | null;
  concluidaPor: { nome: string } | null;
};

type Achado = {
  id: string;
  titulo: string;
  descricao: string | null;
  severidade: string;
  origem: string;
  status: string;
  causaRaiz: string | null;
  responsavelEmail: string;
  prazo: string;
  conclusao: string | null;
  encerradoEm: string | null;
  criadoEm: string;
  controle: { id: string; nome: string } | null;
  risco: { id: string; titulo: string } | null;
  criadoPor: { nome: string } | null;
  encerradoPor: { nome: string } | null;
  acoes: Acao[];
};

type Opcao = { id: string; nome: string };

const ROTULO_SEVERIDADE: Record<string, string> = { BAIXA: "Baixa", MEDIA: "Média", ALTA: "Alta", CRITICA: "Crítica" };
const COR_SEVERIDADE: Record<string, string> = {
  BAIXA: "bg-slate-800 text-slate-300 border-slate-700",
  MEDIA: "bg-amber-950/60 text-amber-300 border-amber-800/60",
  ALTA: "bg-orange-950/60 text-orange-300 border-orange-800/60",
  CRITICA: "bg-red-950/60 text-red-300 border-red-800/60",
};
const ROTULO_ORIGEM: Record<string, string> = { TESTE: "Teste reprovado", VENCIMENTO: "Controle vencido", MANUAL: "Manual", METRICA: "Métrica do GovernorWeb" };
const ROTULO_STATUS: Record<string, string> = { ABERTO: "Aberto", EM_TRATAMENTO: "Em tratamento", ENCERRADO: "Encerrado" };
const ROTULO_TIPO: Record<string, string> = { CORRETIVA: "Corretiva", PREVENTIVA: "Preventiva" };

const campo = "w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-amber-600";
const rotulo = "block text-xs font-medium text-slate-400 mb-1";
const data = (s: string) => new Date(s).toLocaleDateString("pt-BR");
const hojeMais = (dias: number) => new Date(Date.now() + dias * 86_400_000).toISOString().slice(0, 10);

function BadgeSeveridade({ valor }: { valor: string }) {
  return <span className={`inline-block rounded border px-2 py-0.5 text-[11px] font-semibold ${COR_SEVERIDADE[valor]}`}>{ROTULO_SEVERIDADE[valor] ?? valor}</span>;
}

export default function AchadosPage() {
  return (
    <Suspense fallback={<main className="max-w-6xl mx-auto px-6 py-10 text-sm text-slate-500">Carregando...</main>}>
      <Achados />
    </Suspense>
  );
}

function Achados() {
  const { data: session } = useSession();
  const { confirmar, avisar } = useDialogo();
  const parametros = useSearchParams();
  const papel = session?.user?.role;
  const meuEmail = (session?.user?.email ?? "").toLowerCase();
  const gestao = papel === "ADMIN" || papel === "AUDITOR";
  const eAdmin = papel === "ADMIN";

  const [achados, setAchados] = useState<Achado[]>([]);
  const [controles, setControles] = useState<Opcao[]>([]);
  const [riscos, setRiscos] = useState<Opcao[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [agora, setAgora] = useState(0);
  const [filtroStatus, setFiltroStatus] = useState("ABERTOS");
  const [filtroSeveridade, setFiltroSeveridade] = useState("");
  const [abertoId, setAbertoId] = useState<string | null>(parametros.get("id"));

  const [novoAberto, setNovoAberto] = useState(false);
  const [novo, setNovo] = useState({ titulo: "", descricao: "", severidade: "MEDIA", responsavelEmail: "", prazo: hojeMais(30), controleId: "", riscoId: "" });

  useEffect(() => {
    let ativo = true;
    Promise.all([fetch("/api/achados"), fetch("/api/controles"), fetch("/api/riscos")])
      .then(([a, c, r]) => Promise.all([a.json(), c.json(), r.json()]))
      .then(([ja, jc, jr]) => {
        if (!ativo) return;
        if (ja.success) setAchados(ja.data);
        if (jc.success) setControles((jc.data as { id: string; nome: string }[]).map((c) => ({ id: c.id, nome: c.nome })));
        if (jr.success) setRiscos((jr.data as { id: string; titulo: string }[]).map((r) => ({ id: r.id, nome: r.titulo })));
        setAgora(Date.now());
      })
      .catch(() => { if (ativo) avisar("Erro ao carregar os achados.", "erro"); })
      .finally(() => { if (ativo) setCarregando(false); });
    return () => { ativo = false; };
  }, [avisar]);

  const atrasado = (a: { prazo: string; status?: string; concluidaEm?: string | null }) =>
    agora > 0 && a.status !== "ENCERRADO" && !a.concluidaEm && new Date(a.prazo).getTime() < agora;

  const contagem = useMemo(() => {
    const abertos = achados.filter((a) => a.status !== "ENCERRADO");
    return { abertos: abertos.length, encerrados: achados.length - abertos.length };
  }, [achados]);

  const filtrados = achados.filter(
    (a) =>
      (filtroStatus === "TODOS" || (filtroStatus === "ABERTOS" ? a.status !== "ENCERRADO" : a.status === filtroStatus)) &&
      (!filtroSeveridade || a.severidade === filtroSeveridade)
  );
  const lista = usePaginacao(filtrados, (a) => [a.titulo, a.responsavelEmail, a.controle?.nome, a.descricao]);
  const aberto = achados.find((a) => a.id === abertoId) ?? null;

  function substituir(a: Achado) {
    setAchados((atual) => (atual.some((x) => x.id === a.id) ? atual.map((x) => (x.id === a.id ? a : x)) : [a, ...atual]));
    setAgora(Date.now());
  }

  async function chamar(url: string, metodo: string, corpo?: unknown): Promise<Achado | null> {
    const res = await fetch(url, { method: metodo, headers: { "Content-Type": "application/json" }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
    const json = await res.json();
    if (!json.success) throw new Error(json.message);
    return json.data ?? null;
  }

  async function criar(e: React.FormEvent) {
    e.preventDefault();
    try {
      const a = await chamar("/api/achados", "POST", { ...novo, descricao: novo.descricao || null, controleId: novo.controleId || null, riscoId: novo.riscoId || null });
      if (a) { substituir(a); setAbertoId(a.id); }
      setNovoAberto(false);
      avisar("Achado registrado.", "sucesso");
    } catch (err) {
      avisar(mensagemDeErro(err, "Erro ao registrar o achado."), "erro");
    }
  }

  async function excluir(a: Achado) {
    if (!(await confirmar({ titulo: `Excluir o achado "${a.titulo}"?`, mensagem: "O plano de ação sai junto. A exclusão fica registrada na trilha de auditoria.", textoConfirmar: "Excluir", perigo: true }))) return;
    try {
      await chamar(`/api/achados/${a.id}`, "DELETE");
      setAchados((atual) => atual.filter((x) => x.id !== a.id));
      setAbertoId(null);
      avisar("Achado excluído.", "sucesso");
    } catch (err) {
      avisar(mensagemDeErro(err, "Erro ao excluir."), "erro");
    }
  }

  return (
    <main className="max-w-6xl mx-auto px-6 py-10 space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-white">Achados e planos de ação</h1>
          <p className="text-sm text-slate-500 mt-1">Teste reprovado e controle vencido abrem achado sozinhos. Encerrar exige o plano concluído e a eficácia verificada por quem não é o responsável.</p>
        </div>
        {gestao && (
          <button
            onClick={() => { setNovo({ titulo: "", descricao: "", severidade: "MEDIA", responsavelEmail: "", prazo: hojeMais(30), controleId: "", riscoId: "" }); setNovoAberto(true); }}
            className="rounded-xl bg-amber-600 hover:bg-amber-500 px-4 py-2 text-sm font-semibold text-white cursor-pointer"
          >
            + Novo achado
          </button>
        )}
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <CampoBusca valor={lista.termo} aoMudar={lista.setTermo} placeholder="Buscar achado, controle ou responsável" />
        <select aria-label="Filtrar por status" value={filtroStatus} onChange={(e) => setFiltroStatus(e.target.value)} className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-300">
          <option value="ABERTOS">Em aberto ({contagem.abertos})</option>
          <option value="ABERTO">Abertos sem plano</option>
          <option value="EM_TRATAMENTO">Em tratamento</option>
          <option value="ENCERRADO">Encerrados ({contagem.encerrados})</option>
          <option value="TODOS">Todos</option>
        </select>
        <select aria-label="Filtrar por severidade" value={filtroSeveridade} onChange={(e) => setFiltroSeveridade(e.target.value)} className="bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-slate-300">
          <option value="">Todas as severidades</option>
          {SEVERIDADES.map((s) => <option key={s} value={s}>{ROTULO_SEVERIDADE[s]}</option>)}
        </select>
        <span className="text-xs text-slate-500 ml-auto">{lista.totalFiltrado} achado(s)</span>
      </div>

      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        {carregando ? (
          <p className="py-12 text-center text-sm text-slate-500">Carregando...</p>
        ) : lista.itensDaPagina.length === 0 ? (
          <p className="py-12 text-center text-sm text-slate-500">{achados.length === 0 ? "Nenhum achado registrado." : "Nenhum achado com esses filtros."}</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-800 text-slate-500 text-xs text-left uppercase tracking-wider">
                <th className="px-4 py-3">Achado</th>
                <th className="px-4 py-3">Severidade</th>
                <th className="px-4 py-3 hidden md:table-cell">Prazo</th>
                <th className="px-4 py-3 hidden lg:table-cell">Plano</th>
                <th className="px-4 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {lista.itensDaPagina.map((a) => {
                const feitas = a.acoes.filter((x) => x.concluidaEm).length;
                return (
                  <tr key={a.id} className="hover:bg-slate-800/30 align-top">
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-100">{a.titulo}</p>
                      <p className="text-xs text-slate-500">
                        {ROTULO_STATUS[a.status]} · {ROTULO_ORIGEM[a.origem]}
                        {a.controle && <> · <Link href={`/controles/${a.controle.id}`} className="hover:underline">{a.controle.nome}</Link></>}
                      </p>
                      <p className="text-[11px] text-slate-600">{a.responsavelEmail}</p>
                    </td>
                    <td className="px-4 py-3"><BadgeSeveridade valor={a.severidade} /></td>
                    <td className={`px-4 py-3 hidden md:table-cell text-xs ${atrasado(a) ? "text-red-400 font-semibold" : "text-slate-400"}`}>
                      {a.status === "ENCERRADO" && a.encerradoEm ? `Encerrado em ${data(a.encerradoEm)}` : `${data(a.prazo)}${atrasado(a) ? " (estourado)" : ""}`}
                    </td>
                    <td className="px-4 py-3 hidden lg:table-cell text-xs text-slate-400">{a.acoes.length === 0 ? "Sem plano" : `${feitas}/${a.acoes.length} concluídas`}</td>
                    <td className="px-4 py-3 text-right"><button onClick={() => setAbertoId(a.id)} className="text-xs text-amber-400 hover:text-amber-300 cursor-pointer">Abrir</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
        <Paginacao pagina={lista.pagina} totalPaginas={lista.totalPaginas} aoMudar={lista.setPagina} />
      </div>

      {aberto && (
        <PainelAchado
          key={aberto.id}
          achado={aberto}
          gestao={gestao}
          eAdmin={eAdmin}
          meuEmail={meuEmail}
          riscos={riscos}
          atrasado={atrasado}
          aoFechar={() => setAbertoId(null)}
          aoAtualizar={substituir}
          aoExcluir={excluir}
          chamar={chamar}
        />
      )}

      {novoAberto && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 px-4 py-10" role="presentation" onClick={() => setNovoAberto(false)}>
          <form onSubmit={criar} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="titulo-novo-achado" className="w-full max-w-xl rounded-xl border border-slate-800 bg-slate-900 p-6 space-y-3">
            <h2 id="titulo-novo-achado" className="text-base font-semibold text-white">Novo achado</h2>
            <div>
              <label className={rotulo}>Título *</label>
              <input required minLength={3} maxLength={200} value={novo.titulo} onChange={(e) => setNovo({ ...novo, titulo: e.target.value })} className={campo} />
            </div>
            <div>
              <label className={rotulo}>Descrição</label>
              <textarea maxLength={4000} rows={3} value={novo.descricao} onChange={(e) => setNovo({ ...novo, descricao: e.target.value })} className={campo} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={rotulo}>Severidade *</label>
                <select
                  value={novo.severidade}
                  onChange={(e) => setNovo({ ...novo, severidade: e.target.value, prazo: hojeMais(PRAZO_PADRAO_DIAS[e.target.value as Severidade]) })}
                  className={campo}
                >
                  {SEVERIDADES.map((s) => <option key={s} value={s}>{ROTULO_SEVERIDADE[s]} (prazo sugerido {PRAZO_PADRAO_DIAS[s]} dias)</option>)}
                </select>
              </div>
              <div>
                <label className={rotulo}>Prazo *</label>
                <input required type="date" value={novo.prazo} onChange={(e) => setNovo({ ...novo, prazo: e.target.value })} className={campo} />
              </div>
              <div className="sm:col-span-2">
                <label className={rotulo}>Responsável (e-mail) *</label>
                <input required type="email" value={novo.responsavelEmail} onChange={(e) => setNovo({ ...novo, responsavelEmail: e.target.value })} className={campo} />
              </div>
              <div>
                <label className={rotulo}>Controle</label>
                <select value={novo.controleId} onChange={(e) => setNovo({ ...novo, controleId: e.target.value })} className={campo}>
                  <option value="">Nenhum</option>
                  {controles.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
                </select>
              </div>
              <div>
                <label className={rotulo}>Risco relacionado</label>
                <select value={novo.riscoId} onChange={(e) => setNovo({ ...novo, riscoId: e.target.value })} className={campo}>
                  <option value="">Nenhum</option>
                  {riscos.map((r) => <option key={r.id} value={r.id}>{r.nome}</option>)}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setNovoAberto(false)} className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300 cursor-pointer">Cancelar</button>
              <button type="submit" className="rounded-lg bg-amber-600 hover:bg-amber-500 px-4 py-2 text-sm font-semibold text-white cursor-pointer">Registrar</button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}

// ------------------------------------------------------------
// PAINEL DO ACHADO: dados, plano de ação e encerramento
// ------------------------------------------------------------
type PropsPainel = {
  achado: Achado;
  gestao: boolean;
  eAdmin: boolean;
  meuEmail: string;
  riscos: Opcao[];
  atrasado: (a: { prazo: string; status?: string; concluidaEm?: string | null }) => boolean;
  aoFechar: () => void;
  aoAtualizar: (a: Achado) => void;
  aoExcluir: (a: Achado) => void;
  chamar: (url: string, metodo: string, corpo?: unknown) => Promise<Achado | null>;
};

function PainelAchado({ achado, gestao, eAdmin, meuEmail, riscos, atrasado, aoFechar, aoAtualizar, aoExcluir, chamar }: PropsPainel) {
  const { avisar } = useDialogo();
  const encerrado = achado.status === "ENCERRADO";
  const souResponsavel = achado.responsavelEmail.toLowerCase() === meuEmail;
  const podeIncluirAcao = !encerrado && (gestao || souResponsavel);

  const [edicao, setEdicao] = useState({
    severidade: achado.severidade,
    status: achado.status === "ENCERRADO" ? "EM_TRATAMENTO" : achado.status,
    prazo: achado.prazo.slice(0, 10),
    responsavelEmail: achado.responsavelEmail,
    causaRaiz: achado.causaRaiz ?? "",
    riscoId: achado.risco?.id ?? "",
  });
  const [novaAcao, setNovaAcao] = useState({ tipo: "CORRETIVA", descricao: "", responsavelEmail: achado.responsavelEmail, prazo: achado.prazo.slice(0, 10) });
  const [concluindo, setConcluindo] = useState<string | null>(null);
  const [observacao, setObservacao] = useState("");
  const [conclusao, setConclusao] = useState("");

  const bloqueio = bloqueioEncerramento(achado.acoes);

  async function executar(acao: () => Promise<Achado | null>, sucesso: string) {
    try {
      const a = await acao();
      if (a) aoAtualizar(a);
      avisar(sucesso, "sucesso");
      return true;
    } catch (err) {
      avisar(mensagemDeErro(err, "Não foi possível concluir a operação."), "erro");
      return false;
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60" role="presentation" onClick={aoFechar}>
      <aside onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="titulo-achado" className="h-full w-full max-w-2xl overflow-y-auto border-l border-slate-800 bg-slate-900 p-6 space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="titulo-achado" className="text-lg font-semibold text-white">{achado.titulo}</h2>
            <p className="text-xs text-slate-500 mt-1">
              {ROTULO_STATUS[achado.status]} · {ROTULO_ORIGEM[achado.origem]} · aberto em {data(achado.criadoEm)}
              {achado.criadoPor ? ` por ${achado.criadoPor.nome}` : achado.origem === "VENCIMENTO" ? " pela rotina de vencimento" : achado.origem === "METRICA" ? " pela sincronização com o GovernorWeb" : ""}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
              <BadgeSeveridade valor={achado.severidade} />
              <span className={atrasado(achado) ? "text-red-400 font-semibold" : "text-slate-400"}>Prazo {data(achado.prazo)}{atrasado(achado) ? " (estourado)" : ""}</span>
              {achado.controle && <Link href={`/controles/${achado.controle.id}`} className="text-teal-400 hover:underline">{achado.controle.nome}</Link>}
              {achado.risco && <Link href="/riscos" className="text-rose-300 hover:underline">Risco: {achado.risco.titulo}</Link>}
            </div>
          </div>
          <button onClick={aoFechar} aria-label="Fechar" className="text-slate-500 hover:text-white text-xl leading-none cursor-pointer">×</button>
        </div>

        {achado.descricao && <p className="text-sm text-slate-300 whitespace-pre-line">{achado.descricao}</p>}

        {encerrado && (
          <div className="rounded-lg border border-emerald-800/50 bg-emerald-950/20 p-4 text-sm">
            <p className="font-semibold text-emerald-300">Encerrado em {achado.encerradoEm && data(achado.encerradoEm)} por {achado.encerradoPor?.nome ?? "usuário excluído"}</p>
            <p className="text-slate-300 mt-1 whitespace-pre-line">{achado.conclusao}</p>
          </div>
        )}

        {achado.causaRaiz && !gestao && (
          <div><p className={rotulo}>Causa raiz</p><p className="text-sm text-slate-300 whitespace-pre-line">{achado.causaRaiz}</p></div>
        )}

        {/* EDIÇÃO (AUDITOR e ADMIN) */}
        {gestao && !encerrado && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              executar(
                () => chamar(`/api/achados/${achado.id}`, "PUT", { ...edicao, causaRaiz: edicao.causaRaiz || null, riscoId: edicao.riscoId || null }),
                "Achado atualizado."
              );
            }}
            className="rounded-lg border border-slate-800 p-4 space-y-3"
          >
            <p className="text-xs font-semibold text-slate-300 uppercase tracking-wider">Tratamento</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={rotulo}>Severidade</label>
                <select value={edicao.severidade} onChange={(e) => setEdicao({ ...edicao, severidade: e.target.value })} className={campo}>
                  {SEVERIDADES.map((s) => <option key={s} value={s}>{ROTULO_SEVERIDADE[s]}</option>)}
                </select>
              </div>
              <div>
                <label className={rotulo}>Status</label>
                <select value={edicao.status} onChange={(e) => setEdicao({ ...edicao, status: e.target.value })} className={campo}>
                  <option value="ABERTO">Aberto</option>
                  <option value="EM_TRATAMENTO">Em tratamento</option>
                </select>
              </div>
              <div>
                <label className={rotulo}>Prazo</label>
                <input type="date" value={edicao.prazo} onChange={(e) => setEdicao({ ...edicao, prazo: e.target.value })} className={campo} />
              </div>
              <div>
                <label className={rotulo}>Responsável</label>
                <input type="email" value={edicao.responsavelEmail} onChange={(e) => setEdicao({ ...edicao, responsavelEmail: e.target.value })} className={campo} />
              </div>
              <div className="sm:col-span-2">
                <label className={rotulo}>Risco relacionado</label>
                <select value={edicao.riscoId} onChange={(e) => setEdicao({ ...edicao, riscoId: e.target.value })} className={campo}>
                  <option value="">Nenhum</option>
                  {riscos.map((r) => <option key={r.id} value={r.id}>{r.nome}</option>)}
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className={rotulo}>Causa raiz</label>
                <textarea maxLength={4000} rows={2} value={edicao.causaRaiz} onChange={(e) => setEdicao({ ...edicao, causaRaiz: e.target.value })} className={campo} />
              </div>
            </div>
            <div className="flex justify-end">
              <button type="submit" className="rounded-lg border border-amber-700 px-3 py-1.5 text-xs font-semibold text-amber-300 hover:bg-amber-950/40 cursor-pointer">Salvar</button>
            </div>
          </form>
        )}

        {/* PLANO DE AÇÃO */}
        <section className="space-y-3">
          <p className="text-xs font-semibold text-slate-300 uppercase tracking-wider">Plano de ação</p>
          {achado.acoes.length === 0 && <p className="text-sm text-slate-500">Nenhuma ação registrada.</p>}
          <ul className="space-y-2">
            {achado.acoes.map((acao) => {
              const podeConcluir = !encerrado && !acao.concluidaEm && (gestao || acao.responsavelEmail.toLowerCase() === meuEmail);
              return (
                <li key={acao.id} className="rounded-lg border border-slate-800 p-3 text-sm">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className={acao.concluidaEm ? "text-slate-400 line-through decoration-slate-600" : "text-slate-200"}>{acao.descricao}</p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {ROTULO_TIPO[acao.tipo]} · {acao.responsavelEmail} ·{" "}
                        <span className={atrasado(acao) ? "text-red-400 font-semibold" : ""}>prazo {data(acao.prazo)}</span>
                      </p>
                      {acao.concluidaEm && (
                        <p className="text-[11px] text-emerald-400 mt-1">
                          Concluída em {data(acao.concluidaEm)} por {acao.concluidaPor?.nome ?? "usuário excluído"}: {acao.observacao}
                        </p>
                      )}
                    </div>
                    {podeConcluir && concluindo !== acao.id && (
                      <button onClick={() => { setConcluindo(acao.id); setObservacao(""); }} className="text-xs text-emerald-400 hover:text-emerald-300 whitespace-nowrap cursor-pointer">Concluir</button>
                    )}
                  </div>
                  {concluindo === acao.id && (
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (await executar(() => chamar(`/api/achados/${achado.id}/acoes/${acao.id}`, "PATCH", { observacao }), "Ação concluída.")) setConcluindo(null);
                      }}
                      className="mt-2 flex gap-2"
                    >
                      <input required minLength={5} maxLength={2000} value={observacao} onChange={(e) => setObservacao(e.target.value)} placeholder="O que foi feito?" className={campo} aria-label="O que foi feito" />
                      <button type="submit" className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-3 text-xs font-semibold text-white cursor-pointer">Salvar</button>
                      <button type="button" onClick={() => setConcluindo(null)} className="rounded-lg border border-slate-700 px-3 text-xs text-slate-300 cursor-pointer">Cancelar</button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>

          {podeIncluirAcao && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (await executar(() => chamar(`/api/achados/${achado.id}/acoes`, "POST", novaAcao), "Ação incluída no plano.")) {
                  setNovaAcao({ ...novaAcao, descricao: "" });
                }
              }}
              className="rounded-lg border border-dashed border-slate-700 p-3 space-y-2"
            >
              <p className="text-xs text-slate-400">Nova ação</p>
              <input required minLength={5} maxLength={2000} value={novaAcao.descricao} onChange={(e) => setNovaAcao({ ...novaAcao, descricao: e.target.value })} placeholder="Descrição da ação" className={campo} aria-label="Descrição da ação" />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select value={novaAcao.tipo} onChange={(e) => setNovaAcao({ ...novaAcao, tipo: e.target.value })} className={campo} aria-label="Tipo da ação">
                  {TIPOS_ACAO.map((t) => <option key={t} value={t}>{ROTULO_TIPO[t]}</option>)}
                </select>
                <input required type="email" value={novaAcao.responsavelEmail} onChange={(e) => setNovaAcao({ ...novaAcao, responsavelEmail: e.target.value })} className={campo} aria-label="Responsável pela ação" />
                <input required type="date" value={novaAcao.prazo} onChange={(e) => setNovaAcao({ ...novaAcao, prazo: e.target.value })} className={campo} aria-label="Prazo da ação" />
              </div>
              <div className="flex justify-end">
                <button type="submit" className="rounded-lg border border-slate-600 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 cursor-pointer">Incluir</button>
              </div>
            </form>
          )}
        </section>

        {/* ENCERRAMENTO */}
        {gestao && !encerrado && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              executar(() => chamar(`/api/achados/${achado.id}/encerrar`, "POST", { conclusao }), "Achado encerrado.");
            }}
            className="rounded-lg border border-emerald-900/60 p-4 space-y-2"
          >
            <p className="text-xs font-semibold text-emerald-300 uppercase tracking-wider">Encerrar</p>
            {souResponsavel ? (
              <p className="text-xs text-slate-400">Você é o responsável por este achado: o encerramento cabe a outro auditor ou administrador.</p>
            ) : bloqueio ? (
              <p className="text-xs text-slate-400">{bloqueio}</p>
            ) : (
              <>
                <textarea required minLength={20} maxLength={4000} rows={3} value={conclusao} onChange={(e) => setConclusao(e.target.value)} placeholder="Como a eficácia da correção foi verificada (ex.: reteste, nova amostra)" className={campo} aria-label="Verificação de eficácia" />
                <div className="flex justify-end">
                  <button type="submit" className="rounded-lg bg-emerald-600 hover:bg-emerald-500 px-4 py-2 text-sm font-semibold text-white cursor-pointer">Encerrar achado</button>
                </div>
              </>
            )}
          </form>
        )}

        {eAdmin && achado.origem === "MANUAL" && (
          <div className="flex justify-end">
            <button onClick={() => aoExcluir(achado)} className="text-xs text-red-400 hover:text-red-300 cursor-pointer">Excluir achado</button>
          </div>
        )}
      </aside>
    </div>
  );
}
