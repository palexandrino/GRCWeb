// src/app/(painel)/incidentes/page.tsx
//
// Registro de incidentes: qualquer pessoa registra o que aconteceu; ADMIN e AUDITOR veem todos, com os
// prazos de comunicação da LGPD; os demais acompanham os que registraram.
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useDialogo } from "@/components/Dialogo";
import { Paginacao, usePaginacao } from "@/components/Paginacao";
import { mensagemDeErro } from "@/lib/erro";
import { CATEGORIAS_INCIDENTE, ROTULO_CATEGORIA, ROTULO_STATUS_INCIDENTE, rotuloPrazo, SEVERIDADES, type CategoriaIncidente, type PrazosLgpd, type StatusIncidente } from "@/lib/incidentes";

type Linha = { id: string; codigo: string | null; titulo: string; categoria: CategoriaIncidente; severidade: string; status: StatusIncidente; detectadoEm: string; dadosPessoais?: boolean; prazos?: PrazosLgpd };

const ROTULO_SEV: Record<string, string> = { BAIXA: "Baixa", MEDIA: "Média", ALTA: "Alta", CRITICA: "Crítica" };
const COR_SEV: Record<string, string> = { BAIXA: "text-slate-300", MEDIA: "text-amber-200", ALTA: "text-orange-300", CRITICA: "text-red-300" };
const COR_STATUS: Record<StatusIncidente, string> = { ABERTO: "text-red-300", CONTIDO: "text-amber-300", RESOLVIDO: "text-sky-300", ENCERRADO: "text-slate-400" };
const agoraLocal = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

export default function IncidentesPage() {
  const { data: session } = useSession();
  const gestao = session?.user?.role === "ADMIN" || session?.user?.role === "AUDITOR";
  const { avisar } = useDialogo();
  const router = useRouter();
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);
  const [form, setForm] = useState({ titulo: "", descricao: "", categoria: "PHISHING" as CategoriaIncidente, severidade: "MEDIA", detectadoEm: agoraLocal(), ocorridoEm: "", dadosPessoais: false });
  const [salvando, setSalvando] = useState(false);

  const buscar = useCallback(async (): Promise<Linha[]> => {
    const j = await (await fetch("/api/incidentes")).json();
    if (!j.success) throw new Error(j.message);
    return j.data;
  }, []);

  useEffect(() => {
    let ativo = true;
    buscar()
      .then((d) => { if (ativo) { setLinhas(d); setCarregando(false); } })
      .catch((e) => { if (ativo) { setErro(mensagemDeErro(e, "Erro ao carregar os incidentes.")); setCarregando(false); } });
    return () => { ativo = false; };
  }, [buscar]);

  const { termo, setTermo, pagina, setPagina, totalPaginas, itensDaPagina } = usePaginacao(linhas, (l) => [l.codigo, l.titulo], 20);
  const abertos = linhas.filter((l) => l.status !== "ENCERRADO").length;

  async function registrar() {
    setSalvando(true);
    try {
      const corpo = { ...form, detectadoEm: new Date(form.detectadoEm).toISOString(), ocorridoEm: form.ocorridoEm ? new Date(form.ocorridoEm).toISOString() : null };
      const j = await (await fetch("/api/incidentes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) })).json();
      if (!j.success) throw new Error(j.message);
      avisar(`Incidente ${j.data.codigo ?? ""} registrado. A equipe de segurança foi avisada pelo painel.`.replace("  ", " "), "sucesso");
      router.push(`/incidentes/${j.data.id}`);
    } catch (e) {
      avisar(mensagemDeErro(e, "Erro ao registrar o incidente."), "erro");
    } finally {
      setSalvando(false);
    }
  }

  const campo = "mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200";

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-white">Incidentes</h1>
          <p className="text-sm text-slate-400">{gestao ? "Registro de incidentes de segurança com linha do tempo, prazos da LGPD e lições aprendidas. Guardado por no mínimo cinco anos." : "Registre aqui qualquer suspeita de incidente de segurança. Você acompanha o andamento dos que registrou."}</p>
        </div>
        {!criando && <button onClick={() => setCriando(true)} className="rounded-lg bg-red-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-600">Registrar incidente</button>}
      </div>

      {criando && (
        <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <h2 className="text-sm font-medium text-white">Registrar incidente</h2>
          <div className="grid gap-3 md:grid-cols-4">
            <label className="text-xs text-slate-400 md:col-span-2">O que aconteceu (resumo)<input value={form.titulo} onChange={(e) => setForm({ ...form, titulo: e.target.value })} className={campo} /></label>
            <label className="text-xs text-slate-400">Categoria
              <select value={form.categoria} onChange={(e) => setForm({ ...form, categoria: e.target.value as CategoriaIncidente })} className={campo}>{CATEGORIAS_INCIDENTE.map((c) => <option key={c} value={c}>{ROTULO_CATEGORIA[c]}</option>)}</select>
            </label>
            <label className="text-xs text-slate-400">Severidade percebida
              <select value={form.severidade} onChange={(e) => setForm({ ...form, severidade: e.target.value })} className={campo}>{SEVERIDADES.map((s) => <option key={s} value={s}>{ROTULO_SEV[s]}</option>)}</select>
            </label>
            <label className="text-xs text-slate-400">Quando percebeu<input type="datetime-local" value={form.detectadoEm} onChange={(e) => setForm({ ...form, detectadoEm: e.target.value })} className={campo} /></label>
            <label className="text-xs text-slate-400">Quando aconteceu (se souber)<input type="datetime-local" value={form.ocorridoEm} onChange={(e) => setForm({ ...form, ocorridoEm: e.target.value })} className={campo} /></label>
            <label className="mt-5 flex items-center gap-2 text-xs text-slate-300 md:col-span-2"><input type="checkbox" checked={form.dadosPessoais} onChange={(e) => setForm({ ...form, dadosPessoais: e.target.checked })} />{gestao ? "Dados pessoais afetados (o prazo da LGPD conta desde a detecção)" : "Pode envolver dados pessoais (de clientes, colaboradores etc.)"}</label>
          </div>
          <label className="block text-xs text-slate-400">Descrição (o que você viu, o que fez, quem mais sabe)<textarea value={form.descricao} onChange={(e) => setForm({ ...form, descricao: e.target.value })} rows={5} maxLength={8000} className={campo} /></label>
          <div className="flex justify-end gap-2">
            <button onClick={() => setCriando(false)} className="rounded-lg px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800">Cancelar</button>
            <button onClick={() => void registrar()} disabled={salvando || form.titulo.trim().length < 3 || form.descricao.trim().length < 10} className="rounded-lg bg-red-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-600 disabled:opacity-40">{salvando ? "Registrando..." : "Registrar"}</button>
          </div>
        </section>
      )}

      <section className="rounded-xl border border-slate-800 bg-slate-900/60">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 p-4">
          <input value={termo} onChange={(e) => setTermo(e.target.value)} placeholder="Buscar por código ou título" className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200" />
          <span className="text-xs text-slate-400">{abertos} em aberto</span>
        </div>
        {carregando ? <p className="p-4 text-sm text-slate-400">Carregando...</p> : erro ? <p className="p-4 text-sm text-red-300">{erro}</p> : linhas.length === 0 ? <p className="p-4 text-sm text-slate-500">{gestao ? "Nenhum incidente registrado." : "Você ainda não registrou incidentes."}</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500">
                  {gestao && <th className="px-4 py-2 font-normal">Código</th>}
                  <th className="px-4 py-2 font-normal">Incidente</th>
                  <th className="px-4 py-2 font-normal">Severidade</th>
                  <th className="px-4 py-2 font-normal">Status</th>
                  <th className="px-4 py-2 font-normal">Detectado</th>
                  {gestao && <th className="px-4 py-2 font-normal">LGPD</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {itensDaPagina.map((l) => {
                  const prazo = rotuloPrazo(l.prazos);
                  return (
                    <tr key={l.id}>
                      {gestao && <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-300">{l.codigo}</td>}
                      <td className="px-4 py-3"><Link href={`/incidentes/${l.id}`} className="text-slate-100 hover:text-indigo-300">{l.titulo}</Link><div className="text-xs text-slate-500">{ROTULO_CATEGORIA[l.categoria]}</div></td>
                      <td className={`whitespace-nowrap px-4 py-3 ${COR_SEV[l.severidade]}`}>{ROTULO_SEV[l.severidade]}</td>
                      <td className={`whitespace-nowrap px-4 py-3 ${COR_STATUS[l.status]}`}>{ROTULO_STATUS_INCIDENTE[l.status]}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-300">{dataHora(l.detectadoEm)}</td>
                      {gestao && <td className={`whitespace-nowrap px-4 py-3 text-xs ${prazo?.cor ?? "text-slate-500"}`}>{prazo?.texto ?? "—"}</td>}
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
