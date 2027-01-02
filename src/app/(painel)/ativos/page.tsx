// src/app/(painel)/ativos/page.tsx
//
// Inventário de ativos: dono, classificação, dados pessoais, criticidade pela BIA (RTO, RPO e
// impactos) e BIA vencida. Todos leem; ADMIN e AUDITOR cadastram.
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useDialogo } from "@/components/Dialogo";
import { Paginacao, usePaginacao } from "@/components/Paginacao";
import { mensagemDeErro } from "@/lib/erro";
import { CLASSIFICACOES, ROTULO_CLASSIFICACAO, ROTULO_CRITICIDADE_ATIVO, ROTULO_TIPO_ATIVO, TIPOS_ATIVO, type Classificacao, type CriticidadeAtivo, type TipoAtivo } from "@/lib/ativos";

type Linha = {
  id: string; codigo: string; nome: string; tipo: TipoAtivo; donoEmail: string; classificacao: Classificacao; dadosPessoais: boolean; ativo: boolean;
  rtoHoras: number | null; rpoHoras: number | null; criticidade: CriticidadeAtivo | null; biaVencida: boolean; fornecedor?: { id: string; nome: string } | null;
  _count: { riscos: number; controles: number; incidentes?: number };
};

const COR_CRIT: Record<CriticidadeAtivo, string> = { BAIXA: "text-slate-300", MEDIA: "text-amber-200", ALTA: "text-orange-300", CRITICA: "text-red-300" };
const FORM_VAZIO = { codigo: "", nome: "", tipo: "SISTEMA" as TipoAtivo, donoEmail: "", classificacao: "INTERNA" as Classificacao, dadosPessoais: false, comBia: false, rtoHoras: 24, rpoHoras: 4, impactoFinanceiro: 3, impactoOperacional: 3, impactoLegal: 3, impactoReputacional: 3 };
const IMPACTOS = [["impactoFinanceiro", "Financeiro"], ["impactoOperacional", "Operacional"], ["impactoLegal", "Legal/regulatório"], ["impactoReputacional", "Reputacional"]] as const;

export default function AtivosPage() {
  const { data: session } = useSession();
  const gestao = session?.user?.role === "ADMIN" || session?.user?.role === "AUDITOR";
  const { avisar } = useDialogo();
  const router = useRouter();
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);
  const [form, setForm] = useState(FORM_VAZIO);
  const [salvando, setSalvando] = useState(false);

  const buscar = useCallback(async (): Promise<Linha[]> => {
    const j = await (await fetch("/api/ativos")).json();
    if (!j.success) throw new Error(j.message);
    return j.data;
  }, []);

  useEffect(() => {
    let ativo = true;
    buscar()
      .then((d) => { if (ativo) { setLinhas(d); setCarregando(false); } })
      .catch((e) => { if (ativo) { setErro(mensagemDeErro(e, "Erro ao carregar os ativos.")); setCarregando(false); } });
    return () => { ativo = false; };
  }, [buscar]);

  const { termo, setTermo, pagina, setPagina, totalPaginas, itensDaPagina } = usePaginacao(linhas, (l) => [l.codigo, l.nome, l.donoEmail], 20);
  const semBia = linhas.filter((l) => l.ativo && !l.criticidade).length;
  const biaVencida = linhas.filter((l) => l.ativo && l.biaVencida).length;

  async function criar() {
    setSalvando(true);
    try {
      const { comBia, rtoHoras, rpoHoras, impactoFinanceiro, impactoOperacional, impactoLegal, impactoReputacional, ...dados } = form;
      const corpo = { ...dados, ...(comBia && { bia: { rtoHoras, rpoHoras, impactoFinanceiro, impactoOperacional, impactoLegal, impactoReputacional } }) };
      const j = await (await fetch("/api/ativos", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) })).json();
      if (!j.success) throw new Error(j.message);
      avisar(`Ativo ${j.data.codigo} cadastrado.`, "sucesso");
      router.push(`/ativos/${j.data.id}`);
    } catch (e) {
      avisar(mensagemDeErro(e, "Erro ao cadastrar o ativo."), "erro");
    } finally {
      setSalvando(false);
    }
  }

  const campo = "mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200";

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-white">Ativos</h1>
          <p className="text-sm text-slate-400">Inventário com dono, classificação e análise de impacto no negócio (BIA): quanto tempo parado e quanta perda de dados o negócio aguenta.</p>
        </div>
        {gestao && !criando && <button onClick={() => setCriando(true)} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500">Novo ativo</button>}
      </div>

      {(semBia > 0 || biaVencida > 0) && (
        <div className="rounded-xl border border-amber-800/50 bg-amber-950/20 px-4 py-3 text-sm text-amber-200">
          {[semBia > 0 && `${semBia} ativo(s) sem BIA`, biaVencida > 0 && `${biaVencida} com a BIA vencida (mais de 365 dias)`].filter(Boolean).join(" · ")}.
        </div>
      )}

      {criando && (
        <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <h2 className="text-sm font-medium text-white">Novo ativo</h2>
          <div className="grid gap-3 md:grid-cols-4">
            <label className="text-xs text-slate-400">Código<input value={form.codigo} onChange={(e) => setForm({ ...form, codigo: e.target.value })} placeholder="SIS-001" className={campo} /></label>
            <label className="text-xs text-slate-400 md:col-span-2">Nome<input value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} className={campo} /></label>
            <label className="text-xs text-slate-400">Tipo
              <select value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value as TipoAtivo })} className={campo}>{TIPOS_ATIVO.map((t) => <option key={t} value={t}>{ROTULO_TIPO_ATIVO[t]}</option>)}</select>
            </label>
            <label className="text-xs text-slate-400 md:col-span-2">Dono (e-mail)<input type="email" value={form.donoEmail} onChange={(e) => setForm({ ...form, donoEmail: e.target.value })} className={campo} /></label>
            <label className="text-xs text-slate-400">Classificação
              <select value={form.classificacao} onChange={(e) => setForm({ ...form, classificacao: e.target.value as Classificacao })} className={campo}>{CLASSIFICACOES.map((c) => <option key={c} value={c}>{ROTULO_CLASSIFICACAO[c]}</option>)}</select>
            </label>
            <label className="mt-5 flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={form.dadosPessoais} onChange={(e) => setForm({ ...form, dadosPessoais: e.target.checked })} />Contém dados pessoais</label>
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={form.comBia} onChange={(e) => setForm({ ...form, comBia: e.target.checked })} />Registrar a BIA agora</label>
          {form.comBia && (
            <div className="grid gap-3 md:grid-cols-6">
              <label className="text-xs text-slate-400">RTO (horas)<input type="number" min={0} max={8760} value={form.rtoHoras} onChange={(e) => setForm({ ...form, rtoHoras: Number(e.target.value) })} className={campo} /></label>
              <label className="text-xs text-slate-400">RPO (horas)<input type="number" min={0} max={8760} value={form.rpoHoras} onChange={(e) => setForm({ ...form, rpoHoras: Number(e.target.value) })} className={campo} /></label>
              {IMPACTOS.map(([k, rotulo]) => (
                <label key={k} className="text-xs text-slate-400">Impacto {rotulo} (1–5)<input type="number" min={1} max={5} value={form[k]} onChange={(e) => setForm({ ...form, [k]: Number(e.target.value) })} className={campo} /></label>
              ))}
            </div>
          )}
          <div className="flex justify-end gap-2">
            <button onClick={() => { setCriando(false); setForm(FORM_VAZIO); }} className="rounded-lg px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800">Cancelar</button>
            <button onClick={() => void criar()} disabled={salvando || form.codigo.trim().length < 2 || form.nome.trim().length < 2 || !form.donoEmail.includes("@")} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40">{salvando ? "Salvando..." : "Cadastrar"}</button>
          </div>
        </section>
      )}

      <section className="rounded-xl border border-slate-800 bg-slate-900/60">
        <div className="border-b border-slate-800 p-4"><input value={termo} onChange={(e) => setTermo(e.target.value)} placeholder="Buscar por código, nome ou dono" className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200" /></div>
        {carregando ? <p className="p-4 text-sm text-slate-400">Carregando...</p> : erro ? <p className="p-4 text-sm text-red-300">{erro}</p> : linhas.length === 0 ? <p className="p-4 text-sm text-slate-500">Nenhum ativo cadastrado.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500">
                  <th className="px-4 py-2 font-normal">Código</th>
                  <th className="px-4 py-2 font-normal">Ativo</th>
                  <th className="px-4 py-2 font-normal">Classificação</th>
                  <th className="px-4 py-2 font-normal">Criticidade (BIA)</th>
                  <th className="px-4 py-2 font-normal">RTO / RPO</th>
                  <th className="px-4 py-2 font-normal">Vínculos</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {itensDaPagina.map((l) => (
                  <tr key={l.id} className={l.ativo ? "" : "opacity-50"}>
                    <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-300">{l.codigo}</td>
                    <td className="px-4 py-3">
                      <Link href={`/ativos/${l.id}`} className="text-slate-100 hover:text-indigo-300">{l.nome}</Link>
                      <div className="text-xs text-slate-500">{ROTULO_TIPO_ATIVO[l.tipo]} · {l.donoEmail}{l.fornecedor && ` · em ${l.fornecedor.nome}`}{!l.ativo && " · desativado"}</div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-300">{ROTULO_CLASSIFICACAO[l.classificacao]}{l.dadosPessoais && <span className="ml-1 text-[11px] text-sky-300">dados pessoais</span>}</td>
                    <td className="whitespace-nowrap px-4 py-3">{l.criticidade ? <span className={COR_CRIT[l.criticidade]}>{ROTULO_CRITICIDADE_ATIVO[l.criticidade]}{l.biaVencida && <span className="ml-1 text-[11px] text-amber-300">BIA vencida</span>}</span> : <span className="text-slate-500">sem BIA</span>}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-slate-300">{l.rtoHoras !== null ? `${l.rtoHoras} h / ${l.rpoHoras} h` : "—"}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-400">{l._count.riscos} risco(s) · {l._count.controles} controle(s){l._count.incidentes !== undefined && ` · ${l._count.incidentes} incidente(s)`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="p-4"><Paginacao pagina={pagina} totalPaginas={totalPaginas} aoMudar={setPagina} /></div>
      </section>
    </main>
  );
}
