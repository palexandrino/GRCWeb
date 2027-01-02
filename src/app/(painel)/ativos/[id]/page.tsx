// src/app/(painel)/ativos/[id]/page.tsx
//
// Ativo: dados, BIA (RTO, RPO e impactos, com quem revisou e quando), riscos e controles ligados e,
// para ADMIN e AUDITOR, o fornecedor e os incidentes que o afetaram.
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useDialogo } from "@/components/Dialogo";
import { mensagemDeErro } from "@/lib/erro";
import { ROTULO_CLASSIFICACAO, ROTULO_CRITICIDADE_ATIVO, ROTULO_TIPO_ATIVO, type Bia, type Classificacao, type CriticidadeAtivo, type TipoAtivo } from "@/lib/ativos";
import { ROTULO_STATUS_INCIDENTE, type StatusIncidente } from "@/lib/incidentes";

type Ativo = Partial<Bia> & {
  id: string; codigo: string; nome: string; tipo: TipoAtivo; descricao: string | null; donoEmail: string; classificacao: Classificacao; dadosPessoais: boolean; ativo: boolean;
  biaRevisadaEm: string | null; biaRevisadaPor: string | null; criticidade: CriticidadeAtivo | null; biaVencida: boolean;
  riscos: { id: string; titulo: string }[]; controles: { id: string; nome: string }[];
  fornecedor?: { id: string; nome: string } | null; incidentes?: { id: string; codigo: string; titulo: string; status: StatusIncidente; severidade: string }[];
};
type Opcao = { id: string; rotulo: string };

const IMPACTOS = [["impactoFinanceiro", "Financeiro"], ["impactoOperacional", "Operacional"], ["impactoLegal", "Legal/regulatório"], ["impactoReputacional", "Reputacional"]] as const;
const BIA_PADRAO: Bia = { rtoHoras: 24, rpoHoras: 4, impactoFinanceiro: 3, impactoOperacional: 3, impactoLegal: 3, impactoReputacional: 3 };

export default function AtivoPage() {
  const { id } = useParams<{ id: string }>();
  const { data: session } = useSession();
  const gestao = session?.user?.role === "ADMIN" || session?.user?.role === "AUDITOR";
  const { avisar } = useDialogo();
  const [a, setA] = useState<Ativo | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [bia, setBia] = useState<Bia | null>(null);
  const [vinculos, setVinculos] = useState<{ riscos: Opcao[]; controles: Opcao[] } | null>(null);
  const [selecao, setSelecao] = useState<{ riscos: string[]; controles: string[] }>({ riscos: [], controles: [] });
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    const j = await (await fetch(`/api/ativos/${id}`)).json();
    if (!j.success) throw new Error(j.message);
    return j.data as Ativo;
  }, [id]);

  useEffect(() => {
    let ativo = true;
    carregar().then((d) => { if (ativo) setA(d); }).catch((e) => { if (ativo) setErro(mensagemDeErro(e, "Erro ao carregar o ativo.")); });
    return () => { ativo = false; };
  }, [carregar]);

  async function salvar(corpo: unknown, sucesso: string) {
    setOcupado(true);
    try {
      const j = await (await fetch(`/api/ativos/${id}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) })).json();
      if (!j.success) throw new Error(j.message);
      avisar(sucesso, "sucesso");
      setA(await carregar());
      setBia(null);
      setVinculos(null);
    } catch (e) {
      avisar(mensagemDeErro(e, "Erro ao salvar."), "erro");
    } finally {
      setOcupado(false);
    }
  }

  async function editarVinculos() {
    if (!a) return;
    try {
      const [r, c] = await Promise.all([fetch("/api/riscos").then((x) => x.json()), fetch("/api/controles").then((x) => x.json())]);
      setVinculos({ riscos: (r.data ?? []).map((x: { id: string; titulo: string }) => ({ id: x.id, rotulo: x.titulo })), controles: (c.data ?? []).map((x: { id: string; nome: string }) => ({ id: x.id, rotulo: x.nome })) });
      setSelecao({ riscos: a.riscos.map((x) => x.id), controles: a.controles.map((x) => x.id) });
    } catch (e) {
      avisar(mensagemDeErro(e, "Erro ao carregar riscos e controles."), "erro");
    }
  }

  if (erro) return <main className="mx-auto max-w-6xl p-6 text-sm text-red-300">{erro}</main>;
  if (!a) return <main className="mx-auto max-w-6xl p-6 text-sm text-slate-400">Carregando...</main>;
  const campo = "mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200";
  const alternar = (lista: "riscos" | "controles", x: string) => setSelecao({ ...selecao, [lista]: selecao[lista].includes(x) ? selecao[lista].filter((y) => y !== x) : [...selecao[lista], x] });

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <div>
        <Link href="/ativos" className="text-xs text-slate-400 hover:text-indigo-300">← Ativos</Link>
        <h1 className="mt-1 text-2xl font-semibold text-white"><span className="font-mono text-base text-slate-400">{a.codigo}</span> {a.nome}{!a.ativo && <span className="ml-2 text-sm font-normal text-slate-500">desativado</span>}</h1>
        <p className="text-sm text-slate-400">{ROTULO_TIPO_ATIVO[a.tipo]} · {ROTULO_CLASSIFICACAO[a.classificacao]}{a.dadosPessoais && " · contém dados pessoais"} · dono {a.donoEmail}{a.fornecedor && ` · hospedado em ${a.fornecedor.nome}`}</p>
        {a.descricao && <p className="mt-1 text-sm text-slate-500">{a.descricao}</p>}
      </div>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium text-white">Análise de impacto no negócio (BIA)</h2>
          {gestao && !bia && <button onClick={() => setBia({ ...BIA_PADRAO, ...(a.biaRevisadaEm ? (a as Bia) : {}) })} className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800">{a.biaRevisadaEm ? "Revisar BIA" : "Registrar BIA"}</button>}
        </div>
        {a.biaRevisadaEm ? (
          <div className="mt-3 grid gap-3 md:grid-cols-4">
            <div><p className="text-xs text-slate-400">Criticidade</p><p className="text-xl font-semibold text-white">{a.criticidade && ROTULO_CRITICIDADE_ATIVO[a.criticidade]}</p></div>
            <div><p className="text-xs text-slate-400">RTO (parada tolerada)</p><p className="text-xl font-semibold text-white">{a.rtoHoras} h</p></div>
            <div><p className="text-xs text-slate-400">RPO (perda de dados tolerada)</p><p className="text-xl font-semibold text-white">{a.rpoHoras} h</p></div>
            <div><p className="text-xs text-slate-400">Impactos (fin./oper./legal/reput.)</p><p className="text-xl font-semibold text-white">{a.impactoFinanceiro}/{a.impactoOperacional}/{a.impactoLegal}/{a.impactoReputacional}</p></div>
            <p className={`text-xs md:col-span-4 ${a.biaVencida ? "text-amber-300" : "text-slate-500"}`}>Revisada em {new Date(a.biaRevisadaEm).toLocaleDateString("pt-BR")} por {a.biaRevisadaPor ?? "usuário removido"}{a.biaVencida ? " · vencida: revise (validade de 365 dias)." : " · vale por 365 dias."}</p>
          </div>
        ) : <p className="mt-2 text-xs text-slate-500">Sem BIA: a criticidade do ativo ainda não foi definida.</p>}
        {bia && (
          <div className="mt-3 space-y-3">
            <div className="grid gap-3 md:grid-cols-6">
              <label className="text-xs text-slate-400">RTO (horas)<input type="number" min={0} max={8760} value={bia.rtoHoras} onChange={(e) => setBia({ ...bia, rtoHoras: Number(e.target.value) })} className={campo} /></label>
              <label className="text-xs text-slate-400">RPO (horas)<input type="number" min={0} max={8760} value={bia.rpoHoras} onChange={(e) => setBia({ ...bia, rpoHoras: Number(e.target.value) })} className={campo} /></label>
              {IMPACTOS.map(([k, rotulo]) => <label key={k} className="text-xs text-slate-400">{rotulo} (1–5)<input type="number" min={1} max={5} value={bia[k]} onChange={(e) => setBia({ ...bia, [k]: Number(e.target.value) })} className={campo} /></label>)}
            </div>
            <p className="text-[11px] text-slate-500">Criticidade: o maior impacto manda (5 crítica, 4 alta, 3 média); RTO de até 4 horas sobe para pelo menos alta.</p>
            <div className="flex justify-end gap-2">
              <button onClick={() => setBia(null)} className="rounded-lg px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800">Cancelar</button>
              <button onClick={() => void salvar({ bia }, "BIA registrada.")} disabled={ocupado} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500">Salvar BIA</button>
            </div>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium text-white">Riscos e controles</h2>
          {gestao && !vinculos && <div className="flex gap-2">
            <button onClick={() => void editarVinculos()} className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800">Editar vínculos</button>
            <button onClick={() => void salvar({ ativo: !a.ativo }, a.ativo ? "Ativo desativado." : "Ativo reativado.")} disabled={ocupado} className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800">{a.ativo ? "Desativar" : "Reativar"}</button>
          </div>}
        </div>
        {!vinculos ? (
          <div className="mt-2 flex flex-wrap gap-1 text-[11px]">
            {a.riscos.map((r) => <Link key={r.id} href="/riscos" className="rounded border border-slate-700 px-1.5 py-0.5 text-slate-300 hover:text-indigo-300">Risco: {r.titulo}</Link>)}
            {a.controles.map((c) => <Link key={c.id} href={`/controles/${c.id}`} className="rounded border border-slate-700 px-1.5 py-0.5 text-slate-300 hover:text-indigo-300">{c.nome}</Link>)}
            {a.riscos.length + a.controles.length === 0 && <span className="text-xs text-slate-500">Nenhum vínculo.</span>}
          </div>
        ) : (
          <div className="mt-3 grid gap-4 md:grid-cols-2">
            {(["riscos", "controles"] as const).map((lista) => (
              <div key={lista}>
                <p className="text-xs text-slate-400">{lista === "riscos" ? "Riscos" : "Controles"}</p>
                <div className="mt-1 max-h-48 space-y-1 overflow-y-auto rounded-lg border border-slate-800 p-2">
                  {vinculos[lista].map((o) => <label key={o.id} className="flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={selecao[lista].includes(o.id)} onChange={() => alternar(lista, o.id)} />{o.rotulo}</label>)}
                </div>
              </div>
            ))}
            <div className="flex justify-end gap-2 md:col-span-2">
              <button onClick={() => setVinculos(null)} className="rounded-lg px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800">Cancelar</button>
              <button onClick={() => void salvar({ riscosIds: selecao.riscos, controlesIds: selecao.controles }, "Vínculos salvos.")} disabled={ocupado} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500">Salvar vínculos</button>
            </div>
          </div>
        )}
      </section>

      {a.incidentes && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <h2 className="text-sm font-medium text-white">Incidentes que afetaram este ativo</h2>
          {a.incidentes.length === 0 ? <p className="mt-2 text-xs text-slate-500">Nenhum.</p> : (
            <ul className="mt-2 divide-y divide-slate-800 text-sm">
              {a.incidentes.map((i) => <li key={i.id} className="py-2"><Link href={`/incidentes/${i.id}`} className="text-slate-200 hover:text-indigo-300"><span className="font-mono text-xs text-slate-500">{i.codigo}</span> {i.titulo}</Link> <span className="text-xs text-slate-500">· {ROTULO_STATUS_INCIDENTE[i.status]} · {i.severidade}</span></li>)}
            </ul>
          )}
        </section>
      )}
    </main>
  );
}
