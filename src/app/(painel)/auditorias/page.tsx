// src/app/(painel)/auditorias/page.tsx
//
// Auditorias externas (v0.14.0), visão da equipe interna (ADMIN e AUDITOR): lista com pedidos em aberto,
// atrasados e auditores ativos, e cadastro de uma nova auditoria (escopo, período auditado e janela).
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDialogo } from "@/components/Dialogo";
import { Paginacao, usePaginacao } from "@/components/Paginacao";
import { mensagemDeErro } from "@/lib/erro";
import { ROTULO_TIPO_AUDITORIA, situacaoJanela, TIPOS_AUDITORIA, type TipoAuditoria } from "@/lib/auditoria-externa";

type Linha = {
  id: string; codigo: string; titulo: string; empresaAuditora: string; tipo: TipoAuditoria; status: string;
  periodoInicio: string; periodoFim: string; acessoInicio: string; acessoFim: string;
  normas: string[]; auditoresAtivos: number; pedidos: number; pedidosEmAberto: number; pedidosAtrasados: number; amostras: number;
};
type Norma = { id: string; nome: string };

const data = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");
const paraInput = (d: Date) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
const ROTULO_JANELA = { ENCERRADA: "Encerrada", FUTURA: "Acesso ainda não começou", VIGENTE: "Acesso vigente", EXPIRADA: "Janela terminou" };
const COR_JANELA = { ENCERRADA: "text-slate-400", FUTURA: "text-sky-300", VIGENTE: "text-emerald-300", EXPIRADA: "text-amber-300" };

export default function AuditoriasPage() {
  const { avisar } = useDialogo();
  const router = useRouter();
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [normas, setNormas] = useState<Norma[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const hoje = new Date();
  const [form, setForm] = useState({
    titulo: "", empresaAuditora: "", tipo: "CERTIFICACAO" as TipoAuditoria, normaIds: [] as string[], observacoes: "",
    periodoInicio: paraInput(new Date(hoje.getFullYear() - 1, hoje.getMonth(), hoje.getDate())), periodoFim: paraInput(hoje),
    acessoInicio: paraInput(hoje), acessoFim: paraInput(new Date(hoje.getTime() + 30 * 86_400_000)),
  });

  const buscar = useCallback(async () => {
    const [a, n] = await Promise.all([fetch("/api/auditorias").then((r) => r.json()), fetch("/api/normas").then((r) => r.json())]);
    if (!a.success) throw new Error(a.message);
    return { auditorias: a.data as Linha[], normas: (n.data ?? []) as Norma[] };
  }, []);

  useEffect(() => {
    let ativo = true;
    buscar()
      .then((d) => { if (ativo) { setLinhas(d.auditorias); setNormas(d.normas); setCarregando(false); } })
      .catch((e) => { if (ativo) { setErro(mensagemDeErro(e, "Erro ao carregar as auditorias.")); setCarregando(false); } });
    return () => { ativo = false; };
  }, [buscar]);

  const { termo, setTermo, pagina, setPagina, totalPaginas, itensDaPagina } = usePaginacao(linhas, (l) => [l.codigo, l.titulo, l.empresaAuditora], 20);

  async function criar() {
    setSalvando(true);
    try {
      // Datas do formulário em horário local: início às 00:00 e fim às 23:59.
      const inicio = (d: string) => new Date(`${d}T00:00:00`).toISOString();
      const fim = (d: string) => new Date(`${d}T23:59:59`).toISOString();
      const corpo = { ...form, periodoInicio: inicio(form.periodoInicio), periodoFim: fim(form.periodoFim), acessoInicio: inicio(form.acessoInicio), acessoFim: fim(form.acessoFim) };
      const j = await (await fetch("/api/auditorias", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) })).json();
      if (!j.success) throw new Error(j.message);
      avisar(`Auditoria ${j.data.codigo} criada. Agora dê acesso ao auditor externo.`, "sucesso");
      router.push(`/auditorias/${j.data.id}`);
    } catch (e) {
      avisar(mensagemDeErro(e, "Erro ao criar a auditoria."), "erro");
    } finally {
      setSalvando(false);
    }
  }

  const campo = "mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200";
  const abertas = linhas.filter((l) => l.status === "ABERTA").length;
  const atrasados = linhas.reduce((t, l) => t + (l.status === "ABERTA" ? l.pedidosAtrasados : 0), 0);

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-white">Auditorias externas</h1>
          <p className="text-sm text-slate-400">Acesso temporário do auditor de terceira parte, restrito ao escopo e ao período auditado, com pedidos de evidência, amostragem reprodutível e tudo registrado.</p>
        </div>
        {!criando && <button onClick={() => setCriando(true)} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500">Nova auditoria</button>}
      </div>

      {criando && (
        <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <h2 className="text-sm font-medium text-white">Nova auditoria externa</h2>
          <div className="grid gap-3 md:grid-cols-4">
            <label className="text-xs text-slate-400 md:col-span-2">Título<input value={form.titulo} onChange={(e) => setForm({ ...form, titulo: e.target.value })} placeholder="Ex.: Certificação ISO 27001 — 2027" className={campo} /></label>
            <label className="text-xs text-slate-400">Empresa auditora<input value={form.empresaAuditora} onChange={(e) => setForm({ ...form, empresaAuditora: e.target.value })} className={campo} /></label>
            <label className="text-xs text-slate-400">Tipo
              <select value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value as TipoAuditoria })} className={campo}>{TIPOS_AUDITORIA.map((t) => <option key={t} value={t}>{ROTULO_TIPO_AUDITORIA[t]}</option>)}</select>
            </label>
            <label className="text-xs text-slate-400">Período auditado: início<input type="date" value={form.periodoInicio} onChange={(e) => setForm({ ...form, periodoInicio: e.target.value })} className={campo} /></label>
            <label className="text-xs text-slate-400">Período auditado: fim<input type="date" value={form.periodoFim} onChange={(e) => setForm({ ...form, periodoFim: e.target.value })} className={campo} /></label>
            <label className="text-xs text-slate-400">Acesso do auditor: de<input type="date" value={form.acessoInicio} onChange={(e) => setForm({ ...form, acessoInicio: e.target.value })} className={campo} /></label>
            <label className="text-xs text-slate-400">Acesso do auditor: até (máx. 180 dias)<input type="date" value={form.acessoFim} onChange={(e) => setForm({ ...form, acessoFim: e.target.value })} className={campo} /></label>
          </div>
          <fieldset className="text-xs text-slate-400">
            <legend>Normas do escopo (o auditor só vê os controles delas)</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {normas.length === 0 && <span className="text-slate-500">Cadastre as normas primeiro.</span>}
              {normas.map((n) => {
                const marcada = form.normaIds.includes(n.id);
                return (
                  <label key={n.id} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 ${marcada ? "border-indigo-600 bg-indigo-950/40 text-indigo-200" : "border-slate-700 text-slate-300"}`}>
                    <input type="checkbox" checked={marcada} onChange={() => setForm({ ...form, normaIds: marcada ? form.normaIds.filter((x) => x !== n.id) : [...form.normaIds, n.id] })} />
                    {n.nome}
                  </label>
                );
              })}
            </div>
          </fieldset>
          <label className="block text-xs text-slate-400">Observações internas (não aparecem para o auditor)<textarea value={form.observacoes} onChange={(e) => setForm({ ...form, observacoes: e.target.value })} rows={2} maxLength={2000} className={campo} /></label>
          <div className="flex justify-end gap-2">
            <button onClick={() => setCriando(false)} className="rounded-lg px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800">Cancelar</button>
            <button onClick={() => void criar()} disabled={salvando || form.titulo.trim().length < 3 || form.empresaAuditora.trim().length < 2 || form.normaIds.length === 0} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40">{salvando ? "Criando..." : "Criar auditoria"}</button>
          </div>
        </section>
      )}

      <section className="rounded-xl border border-slate-800 bg-slate-900/60">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 p-4">
          <input value={termo} onChange={(e) => setTermo(e.target.value)} placeholder="Buscar por código, título ou empresa" className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200" />
          <span className="text-xs text-slate-400">{abertas} aberta(s){atrasados > 0 && <span className="text-red-300"> · {atrasados} pedido(s) atrasado(s)</span>}</span>
        </div>
        {carregando ? <p className="p-4 text-sm text-slate-400">Carregando...</p> : erro ? <p className="p-4 text-sm text-red-300">{erro}</p> : linhas.length === 0 ? <p className="p-4 text-sm text-slate-500">Nenhuma auditoria externa cadastrada.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500">
                  <th className="px-4 py-2 font-normal">Código</th>
                  <th className="px-4 py-2 font-normal">Auditoria</th>
                  <th className="px-4 py-2 font-normal">Período auditado</th>
                  <th className="px-4 py-2 font-normal">Acesso</th>
                  <th className="px-4 py-2 font-normal">Pedidos</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {itensDaPagina.map((l) => {
                  const j = situacaoJanela(l);
                  return (
                    <tr key={l.id}>
                      <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-300">{l.codigo}</td>
                      <td className="px-4 py-3"><Link href={`/auditorias/${l.id}`} className="text-slate-100 hover:text-indigo-300">{l.titulo}</Link><div className="text-xs text-slate-500">{l.empresaAuditora} · {ROTULO_TIPO_AUDITORIA[l.tipo]} · {l.normas.join(", ")}</div></td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-300">{data(l.periodoInicio)} a {data(l.periodoFim)}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs"><span className={COR_JANELA[j]}>{ROTULO_JANELA[j]}</span><div className="text-slate-500">{data(l.acessoInicio)} a {data(l.acessoFim)} · {l.auditoresAtivos} auditor(es)</div></td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-300">{l.pedidosEmAberto} em aberto de {l.pedidos}{l.pedidosAtrasados > 0 && l.status === "ABERTA" && <div className="text-red-300">{l.pedidosAtrasados} atrasado(s)</div>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="p-4"><Paginacao pagina={pagina} totalPaginas={totalPaginas} aoMudar={setPagina} /></div>
      </section>
    </main>
  );
}
