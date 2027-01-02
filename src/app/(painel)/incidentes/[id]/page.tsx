// src/app/(painel)/incidentes/[id]/page.tsx
//
// Incidente. ADMIN e AUDITOR tratam: status e datas, LGPD (desde quando se sabe de dado pessoal
// afetado, avaliação do risco relevante, comunicações com os prazos), causa raiz, lições aprendidas,
// vínculos, notas na linha do tempo e o encerramento (por quem não registrou). Quem registrou, sem ser
// da gestão, vê só o andamento.
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useDialogo } from "@/components/Dialogo";
import { mensagemDeErro } from "@/lib/erro";
import { CATEGORIAS_INCIDENTE, ROTULO_CATEGORIA, ROTULO_STATUS_INCIDENTE, SEVERIDADES, type CategoriaIncidente, type PrazosLgpd, type SituacaoPrazo, type StatusIncidente } from "@/lib/incidentes";

type Base = { id: string; codigo: string | null; titulo: string; descricao: string; categoria: CategoriaIncidente; severidade: string; status: StatusIncidente; detectadoEm: string; ocorridoEm: string | null; criadoEm: string; encerradoEm: string | null };
type Gestao = Base & {
  relator: false; souCriador: boolean; responsavelEmail: string; contidoEm: string | null; resolvidoEm: string | null;
  analise: string | null; dadosPessoaisRelatados: boolean; descarteDadosPessoais: string | null;
  dadosPessoais: boolean; dadosPessoaisDesde: string | null; riscoRelevante: boolean | null; justificativaRisco: string | null; prazoEmDobro: boolean;
  comunicadoAnpdEm: string | null; protocoloAnpd: string | null; comunicadoTitularesEm: string | null; causaRaiz: string | null; licoesAprendidas: string | null;
  criadoPor: string | null; encerradoPor: string | null; autoaprovacao: boolean; prazos: PrazosLgpd;
  ativos: { id: string; codigo: string; nome: string }[]; riscos: { id: string; titulo: string }[]; controles: { id: string; nome: string }[];
  registros: { id: string; tipo: string; texto: string; usuarioNome: string; criadoEm: string }[];
};
type Dados = (Base & { relator: true }) | Gestao;
type Opcao = { id: string; rotulo: string };

const ROTULO_SEV: Record<string, string> = { BAIXA: "Baixa", MEDIA: "Média", ALTA: "Alta", CRITICA: "Crítica" };
const dataHora = (iso: string | null) => (iso ? new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }) : "—");
const paraLocal = (iso: string | null) => { if (!iso) return ""; const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const deLocal = (v: string) => (v ? new Date(v).toISOString() : null);
const ROTULO_SITUACAO: Record<SituacaoPrazo, { texto: string; cor: string }> = {
  NAO_SE_APLICA: { texto: "não se aplica (sem risco relevante)", cor: "text-slate-400" },
  EM_AVALIACAO: { texto: "risco relevante em avaliação — o prazo já corre", cor: "text-amber-300" },
  NO_PRAZO: { texto: "pendente, no prazo", cor: "text-amber-300" },
  ATRASADO: { texto: "ATRASADO", cor: "text-red-300" },
  CUMPRIDO: { texto: "cumprido", cor: "text-emerald-300" },
  CUMPRIDO_COM_ATRASO: { texto: "cumprido com atraso", cor: "text-orange-300" },
};

type Form = {
  status: StatusIncidente; severidade: string; categoria: CategoriaIncidente; responsavelEmail: string; contidoEm: string; resolvidoEm: string;
  dadosPessoais: boolean; dadosPessoaisDesde: string; riscoRelevante: "" | "sim" | "nao"; justificativaRisco: string; prazoEmDobro: boolean;
  comunicadoAnpdEm: string; protocoloAnpd: string; comunicadoTitularesEm: string; causaRaiz: string; licoesAprendidas: string;
  analise: string; descarteDadosPessoais: string;
};

function formDe(i: Gestao): Form {
  return {
    status: i.status, severidade: i.severidade, categoria: i.categoria, responsavelEmail: i.responsavelEmail, contidoEm: paraLocal(i.contidoEm), resolvidoEm: paraLocal(i.resolvidoEm),
    dadosPessoais: i.dadosPessoais, dadosPessoaisDesde: paraLocal(i.dadosPessoaisDesde), riscoRelevante: i.riscoRelevante === null ? "" : i.riscoRelevante ? "sim" : "nao",
    justificativaRisco: i.justificativaRisco ?? "", prazoEmDobro: i.prazoEmDobro, comunicadoAnpdEm: paraLocal(i.comunicadoAnpdEm), protocoloAnpd: i.protocoloAnpd ?? "",
    comunicadoTitularesEm: paraLocal(i.comunicadoTitularesEm), causaRaiz: i.causaRaiz ?? "", licoesAprendidas: i.licoesAprendidas ?? "",
    analise: i.analise ?? "", descarteDadosPessoais: i.descarteDadosPessoais ?? "",
  };
}

/** Só os campos que mudaram, no formato da API. */
function diferenca(antes: Form, depois: Form): Record<string, unknown> {
  const saida: Record<string, unknown> = {};
  const datas = ["contidoEm", "resolvidoEm", "dadosPessoaisDesde", "comunicadoAnpdEm", "comunicadoTitularesEm"] as const;
  const textos = ["justificativaRisco", "protocoloAnpd", "causaRaiz", "licoesAprendidas", "analise", "descarteDadosPessoais"] as const;
  for (const k of ["status", "severidade", "categoria", "responsavelEmail", "dadosPessoais", "prazoEmDobro"] as const) if (antes[k] !== depois[k]) saida[k] = depois[k];
  for (const k of datas) if (antes[k] !== depois[k]) saida[k] = deLocal(depois[k]);
  for (const k of textos) if (antes[k] !== depois[k]) saida[k] = depois[k].trim() || null;
  if (antes.riscoRelevante !== depois.riscoRelevante) saida.riscoRelevante = depois.riscoRelevante === "" ? null : depois.riscoRelevante === "sim";
  return saida;
}

export default function IncidentePage() {
  const { id } = useParams<{ id: string }>();
  const { avisar, confirmar } = useDialogo();
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [nota, setNota] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [opcoes, setOpcoes] = useState<{ ativos: Opcao[]; riscos: Opcao[]; controles: Opcao[] } | null>(null);
  const [selecao, setSelecao] = useState<{ ativos: string[]; riscos: string[]; controles: string[] }>({ ativos: [], riscos: [], controles: [] });

  const carregar = useCallback(async () => {
    const j = await (await fetch(`/api/incidentes/${id}`)).json();
    if (!j.success) throw new Error(j.message);
    return j.data as Dados;
  }, [id]);

  const aplicar = useCallback((novo: Dados) => {
    setD(novo);
    if (!novo.relator) setForm(formDe(novo));
  }, []);

  useEffect(() => {
    let ativo = true;
    carregar().then((novo) => { if (ativo) aplicar(novo); }).catch((e) => { if (ativo) setErro(mensagemDeErro(e, "Erro ao carregar o incidente.")); });
    return () => { ativo = false; };
  }, [carregar, aplicar]);

  async function enviar(url: string, metodo: string, corpo: unknown, sucesso: string): Promise<boolean> {
    setOcupado(true);
    try {
      const j = await (await fetch(url, { method: metodo, headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) })).json();
      if (!j.success) throw new Error(j.message);
      avisar(sucesso, "sucesso");
      aplicar(await carregar());
      return true;
    } catch (e) {
      avisar(mensagemDeErro(e, "Não foi possível salvar."), "erro");
      return false;
    } finally {
      setOcupado(false);
    }
  }

  async function abrirVinculos(i: Gestao) {
    try {
      const [a, r, c] = await Promise.all([fetch("/api/ativos").then((x) => x.json()), fetch("/api/riscos").then((x) => x.json()), fetch("/api/controles").then((x) => x.json())]);
      setOpcoes({
        ativos: (a.data ?? []).map((x: { id: string; codigo: string; nome: string }) => ({ id: x.id, rotulo: `${x.codigo} · ${x.nome}` })),
        riscos: (r.data ?? []).map((x: { id: string; titulo: string }) => ({ id: x.id, rotulo: x.titulo })),
        controles: (c.data ?? []).map((x: { id: string; nome: string }) => ({ id: x.id, rotulo: x.nome })),
      });
      setSelecao({ ativos: i.ativos.map((x) => x.id), riscos: i.riscos.map((x) => x.id), controles: i.controles.map((x) => x.id) });
    } catch (e) {
      avisar(mensagemDeErro(e, "Erro ao carregar as opções."), "erro");
    }
  }

  if (erro) return <main className="mx-auto max-w-6xl p-6 text-sm text-red-300">{erro}</main>;
  if (!d) return <main className="mx-auto max-w-6xl p-6 text-sm text-slate-400">Carregando...</main>;

  const cabecalho = (
    <div>
      <Link href="/incidentes" className="text-xs text-slate-400 hover:text-indigo-300">← Incidentes</Link>
      <h1 className="mt-1 text-2xl font-semibold text-white">{d.codigo && <span className="font-mono text-base text-slate-400">{d.codigo} </span>}{d.titulo}</h1>
      <p className="text-sm text-slate-400">{ROTULO_CATEGORIA[d.categoria]} · severidade {ROTULO_SEV[d.severidade]} · <b className="text-slate-200">{ROTULO_STATUS_INCIDENTE[d.status]}</b> · detectado em {dataHora(d.detectadoEm)}{d.ocorridoEm && ` · ocorrido em ${dataHora(d.ocorridoEm)}`}</p>
      <p className="mt-2 text-xs text-slate-500">Relato original (não se altera):</p>
      <p className="whitespace-pre-wrap text-sm text-slate-300">{d.descricao}</p>
    </div>
  );

  if (d.relator) {
    return (
      <main className="mx-auto max-w-6xl space-y-6 p-6">
        {cabecalho}
        <p className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm text-slate-400">Obrigado pelo registro. A equipe de segurança trata o incidente; aqui você acompanha o status{d.encerradoEm && ` (encerrado em ${dataHora(d.encerradoEm)})`}.</p>
      </main>
    );
  }

  const i = d;
  const encerrado = i.status === "ENCERRADO";
  const campo = "mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200 disabled:opacity-50";
  const mudancas = form ? diferenca(formDe(i), form) : {};
  const alternar = (lista: "ativos" | "riscos" | "controles", x: string) => setSelecao({ ...selecao, [lista]: selecao[lista].includes(x) ? selecao[lista].filter((y) => y !== x) : [...selecao[lista], x] });

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      {cabecalho}
      <p className="text-xs text-slate-500">Registrado por {i.criadoPor ?? "usuário removido"} em {dataHora(i.criadoEm)} · responsável {i.responsavelEmail}{encerrado && ` · encerrado em ${dataHora(i.encerradoEm)} por ${i.encerradoPor ?? "usuário removido"}${i.autoaprovacao ? " (autoaprovação)" : ""}`}</p>

      {i.prazos.aplicavel && (
        <section className="grid gap-4 md:grid-cols-3">
          {([["Comunicação à ANPD", i.prazos.anpd], ["Comunicação aos titulares", i.prazos.titulares]] as const).map(([rotulo, p]) => p && (
            <div key={rotulo} className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
              <p className="text-xs text-slate-400">{rotulo}</p>
              <p className="mt-1 text-lg font-semibold text-white">até {dataHora(p.prazo)}</p>
              <p className={`text-xs ${ROTULO_SITUACAO[p.situacao].cor}`}>{ROTULO_SITUACAO[p.situacao].texto}</p>
            </div>
          ))}
          <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <p className="text-xs text-slate-400">Complemento à ANPD</p>
            <p className="mt-1 text-lg font-semibold text-white">{i.prazos.complemento ? `até ${dataHora(i.prazos.complemento.prazo)}` : "após a comunicação"}</p>
            <p className="text-xs text-slate-500">{i.prazoEmDobro ? "Prazos em dobro (agente de pequeno porte)." : "3 dias úteis para comunicar, 20 para complementar."} Feriados não prorrogam o prazo calculado.</p>
          </div>
        </section>
      )}

      {form && !encerrado && (
        <section className="space-y-4 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-medium text-white">Tratamento</h2>
            <button onClick={() => void enviar(`/api/incidentes/${id}`, "PUT", mudancas, "Incidente atualizado.")} disabled={ocupado || Object.keys(mudancas).length === 0} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40">Salvar alterações</button>
          </div>
          <div className="grid gap-3 md:grid-cols-4">
            <label className="text-xs text-slate-400">Status
              <select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as StatusIncidente })} className={campo}>
                {(["ABERTO", "CONTIDO", "RESOLVIDO"] as const).filter((s) => ["ABERTO", "CONTIDO", "RESOLVIDO"].indexOf(s) >= ["ABERTO", "CONTIDO", "RESOLVIDO"].indexOf(i.status)).map((s) => <option key={s} value={s}>{ROTULO_STATUS_INCIDENTE[s]}</option>)}
              </select>
            </label>
            <label className="text-xs text-slate-400">Severidade<select value={form.severidade} onChange={(e) => setForm({ ...form, severidade: e.target.value })} className={campo}>{SEVERIDADES.map((s) => <option key={s} value={s}>{ROTULO_SEV[s]}</option>)}</select></label>
            <label className="text-xs text-slate-400">Categoria<select value={form.categoria} onChange={(e) => setForm({ ...form, categoria: e.target.value as CategoriaIncidente })} className={campo}>{CATEGORIAS_INCIDENTE.map((c) => <option key={c} value={c}>{ROTULO_CATEGORIA[c]}</option>)}</select></label>
            <label className="text-xs text-slate-400">Responsável (e-mail)<input type="email" value={form.responsavelEmail} onChange={(e) => setForm({ ...form, responsavelEmail: e.target.value })} className={campo} /></label>
            <label className="text-xs text-slate-400">Contido em<input type="datetime-local" value={form.contidoEm} onChange={(e) => setForm({ ...form, contidoEm: e.target.value })} className={campo} /></label>
            <label className="text-xs text-slate-400">Resolvido em<input type="datetime-local" value={form.resolvidoEm} onChange={(e) => setForm({ ...form, resolvidoEm: e.target.value })} className={campo} /></label>
          </div>

          <div className="rounded-lg border border-slate-800 p-3">
            <h3 className="text-xs font-medium uppercase tracking-wide text-slate-500">LGPD (Resolução CD/ANPD 15/2024)</h3>
            <div className="mt-2 grid gap-3 md:grid-cols-4">
              <label className="mt-5 flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" disabled={i.dadosPessoais} checked={form.dadosPessoais} onChange={(e) => setForm({ ...form, dadosPessoais: e.target.checked })} />Dados pessoais afetados</label>
              <label className="text-xs text-slate-400">Sabe-se desde (início do prazo)<input type="datetime-local" disabled={i.dadosPessoais || !form.dadosPessoais} value={form.dadosPessoaisDesde} onChange={(e) => setForm({ ...form, dadosPessoaisDesde: e.target.value })} className={campo} /></label>
              <label className="text-xs text-slate-400">Risco ou dano relevante aos titulares
                <select disabled={!form.dadosPessoais} value={form.riscoRelevante} onChange={(e) => setForm({ ...form, riscoRelevante: e.target.value as Form["riscoRelevante"] })} className={campo}>
                  <option value="">Em avaliação</option><option value="sim">Sim: comunicar</option><option value="nao">Não: registrar a justificativa</option>
                </select>
              </label>
              <label className="mt-5 flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={form.prazoEmDobro} onChange={(e) => setForm({ ...form, prazoEmDobro: e.target.checked })} />Agente de pequeno porte (prazo em dobro)</label>
              {i.dadosPessoaisRelatados && !i.dadosPessoais && !form.dadosPessoais && (
                <label className="text-xs text-amber-300 md:col-span-4">Quem registrou indicou possível dado pessoal: confirme acima (inicia o prazo) ou descarte com a justificativa
                  <textarea value={form.descarteDadosPessoais} onChange={(e) => setForm({ ...form, descarteDadosPessoais: e.target.value })} rows={2} maxLength={4000} placeholder="Por que nenhum dado pessoal foi afetado" className={campo} />
                </label>
              )}
              {form.riscoRelevante !== "" && <label className="text-xs text-slate-400 md:col-span-4">Justificativa da avaliação de risco<textarea value={form.justificativaRisco} onChange={(e) => setForm({ ...form, justificativaRisco: e.target.value })} rows={2} maxLength={4000} className={campo} /></label>}
              {form.riscoRelevante === "sim" && <>
                <label className="text-xs text-slate-400">Comunicado à ANPD em<input type="datetime-local" disabled={!!i.comunicadoAnpdEm} value={form.comunicadoAnpdEm} onChange={(e) => setForm({ ...form, comunicadoAnpdEm: e.target.value })} className={campo} /></label>
                <label className="text-xs text-slate-400">Protocolo na ANPD<input value={form.protocoloAnpd} onChange={(e) => setForm({ ...form, protocoloAnpd: e.target.value })} maxLength={100} className={campo} /></label>
                <label className="text-xs text-slate-400">Comunicado aos titulares em<input type="datetime-local" disabled={!!i.comunicadoTitularesEm} value={form.comunicadoTitularesEm} onChange={(e) => setForm({ ...form, comunicadoTitularesEm: e.target.value })} className={campo} /></label>
              </>}
            </div>
            <p className="mt-2 text-[11px] text-slate-500">O início do prazo e as comunicações registradas não mudam depois de salvos.</p>
          </div>

          <label className="block text-xs text-slate-400">Análise da equipe (o que se apurou; o relato original fica como foi registrado)<textarea value={form.analise} onChange={(e) => setForm({ ...form, analise: e.target.value })} rows={3} maxLength={8000} className={campo} /></label>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-xs text-slate-400">Causa raiz<textarea value={form.causaRaiz} onChange={(e) => setForm({ ...form, causaRaiz: e.target.value })} rows={3} maxLength={4000} className={campo} /></label>
            <label className="text-xs text-slate-400">Lições aprendidas<textarea value={form.licoesAprendidas} onChange={(e) => setForm({ ...form, licoesAprendidas: e.target.value })} rows={3} maxLength={4000} className={campo} /></label>
          </div>
        </section>
      )}

      {encerrado && (
        <section className="grid gap-4 rounded-xl border border-slate-800 bg-slate-900/60 p-4 md:grid-cols-2">
          <div><p className="text-xs text-slate-400">Causa raiz</p><p className="mt-1 whitespace-pre-wrap text-sm text-slate-200">{i.causaRaiz}</p></div>
          <div><p className="text-xs text-slate-400">Lições aprendidas</p><p className="mt-1 whitespace-pre-wrap text-sm text-slate-200">{i.licoesAprendidas}</p></div>
        </section>
      )}

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium text-white">Ativos afetados, riscos e controles que falharam</h2>
          {!encerrado && !opcoes && <button onClick={() => void abrirVinculos(i)} className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800">Editar vínculos</button>}
        </div>
        {!opcoes ? (
          <div className="mt-2 flex flex-wrap gap-1 text-[11px]">
            {i.ativos.map((a) => <Link key={a.id} href={`/ativos/${a.id}`} className="rounded border border-slate-700 px-1.5 py-0.5 text-slate-300 hover:text-indigo-300">{a.codigo} · {a.nome}</Link>)}
            {i.riscos.map((r) => <Link key={r.id} href="/riscos" className="rounded border border-slate-700 px-1.5 py-0.5 text-slate-300 hover:text-indigo-300">Risco: {r.titulo}</Link>)}
            {i.controles.map((c) => <Link key={c.id} href={`/controles/${c.id}`} className="rounded border border-red-900/60 px-1.5 py-0.5 text-red-200 hover:text-indigo-300">Falhou: {c.nome}</Link>)}
            {i.ativos.length + i.riscos.length + i.controles.length === 0 && <span className="text-xs text-slate-500">Nenhum vínculo.</span>}
          </div>
        ) : (
          <div className="mt-3 grid gap-4 md:grid-cols-3">
            {(["ativos", "riscos", "controles"] as const).map((lista) => (
              <div key={lista}>
                <p className="text-xs text-slate-400">{lista === "ativos" ? "Ativos afetados" : lista === "riscos" ? "Riscos materializados" : "Controles que falharam"}</p>
                <div className="mt-1 max-h-48 space-y-1 overflow-y-auto rounded-lg border border-slate-800 p-2">
                  {opcoes[lista].map((o) => <label key={o.id} className="flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={selecao[lista].includes(o.id)} onChange={() => alternar(lista, o.id)} />{o.rotulo}</label>)}
                </div>
              </div>
            ))}
            <div className="flex justify-end gap-2 md:col-span-3">
              <button onClick={() => setOpcoes(null)} className="rounded-lg px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800">Cancelar</button>
              <button onClick={async () => { if (await enviar(`/api/incidentes/${id}`, "PUT", { ativosIds: selecao.ativos, riscosIds: selecao.riscos, controlesIds: selecao.controles }, "Vínculos salvos.")) setOpcoes(null); }} disabled={ocupado} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500">Salvar vínculos</button>
            </div>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <h2 className="text-sm font-medium text-white">Linha do tempo</h2>
        <ol className="mt-3 space-y-3 border-l border-slate-800 pl-4">
          {i.registros.map((r) => (
            <li key={r.id}>
              <p className="text-xs text-slate-500">{dataHora(r.criadoEm)} · {r.usuarioNome} · <span className="uppercase tracking-wide">{r.tipo}</span></p>
              <p className="whitespace-pre-wrap text-sm text-slate-300">{r.texto}</p>
            </li>
          ))}
        </ol>
        {!encerrado && (
          <div className="mt-4 flex gap-2">
            <input value={nota} onChange={(e) => setNota(e.target.value)} maxLength={8000} placeholder="Nota: o que foi feito, quem foi acionado" className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200" />
            <button onClick={async () => { if (await enviar(`/api/incidentes/${id}/notas`, "POST", { texto: nota }, "Nota registrada.")) setNota(""); }} disabled={ocupado || nota.trim().length < 3} className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800 disabled:opacity-40">Registrar nota</button>
          </div>
        )}
        {!encerrado && (
          <div className="mt-4 flex justify-end">
            <button onClick={async () => {
              if (await confirmar({ titulo: `Encerrar ${i.codigo}?`, mensagem: "Depois de encerrado, o incidente fica imutável e guardado por no mínimo cinco anos. São exigidas a causa raiz, as lições aprendidas e, se houve dado pessoal, a avaliação de risco e as comunicações.", exigirTexto: i.codigo ?? undefined })) {
                await enviar(`/api/incidentes/${id}/encerrar`, "POST", {}, "Incidente encerrado.");
              }
            }} disabled={ocupado || i.status !== "RESOLVIDO" || i.souCriador || Object.keys(mudancas).length > 0} title={i.souCriador ? "Você registrou este incidente: outra pessoa o encerra" : i.status !== "RESOLVIDO" ? "Registre a resolução antes" : Object.keys(mudancas).length > 0 ? "Salve as alterações antes" : undefined} className="rounded-lg bg-slate-200 px-3 py-1.5 text-sm font-medium text-slate-900 hover:bg-white disabled:opacity-40">Encerrar incidente</button>
          </div>
        )}
      </section>
    </main>
  );
}
