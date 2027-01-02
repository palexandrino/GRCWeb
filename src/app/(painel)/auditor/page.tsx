// src/app/(painel)/auditor/page.tsx
//
// Portal do auditor externo (v0.14.0): a auditoria dele, com os controles do escopo, os pedidos de
// evidência e as amostras. Só isso: o resto do GRCWeb não aparece para este perfil.
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useDialogo } from "@/components/Dialogo";
import { mensagemDeErro } from "@/lib/erro";
import { COR_STATUS_PEDIDO, ROTULO_STATUS_PEDIDO, ROTULO_TIPO_AUDITORIA, type StatusPedido, type TipoAuditoria } from "@/lib/auditoria-externa";

type Controle = { id: string; nome: string; periodicidadeDias: number; requisitos: string[]; evidenciasNoPeriodo: number; tamanhoSugerido: number };
type Pedido = { numero: number; titulo: string; controleNome: string | null; prazo: string; status: StatusPedido; atrasado: boolean; criadoEm: string; amostra: { numero: number } | null; _count: { movimentos: number } };
type Amostra = { numero: number; controleNome: string; periodoInicio: string; periodoFim: string; tamanhoPopulacao: number; tamanhoAmostra: number; criadoPorNome: string; criadoEm: string };
type Portal = {
  usuario: { nome: string; email: string };
  auditoria: { codigo: string; titulo: string; empresaAuditora: string; tipo: TipoAuditoria; periodoInicio: string; periodoFim: string; acessoInicio: string; acessoFim: string; normas: { id: string; nome: string }[] };
  controles: Controle[];
  pedidos: Pedido[];
  amostras: Amostra[];
  agora: string; // relógio do servidor (o cálculo do prazo não usa o relógio do navegador)
};

const data = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");
const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const emDias = (dias: number) => { const d = new Date(Date.now() + dias * 86_400_000); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const frequencia = (dias: number) => (dias >= 365 ? "anual" : dias >= 180 ? "semestral" : dias >= 90 ? "trimestral" : dias >= 28 ? "mensal" : dias >= 7 ? "semanal" : "diária");

export default function PortalAuditorPage() {
  const { avisar } = useDialogo();
  const [d, setD] = useState<Portal | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aba, setAba] = useState<"controles" | "pedidos" | "amostras">("controles");
  const [novoPedido, setNovoPedido] = useState<{ aberto: boolean; titulo: string; descricao: string; controleId: string; prazo: string }>({ aberto: false, titulo: "", descricao: "", controleId: "", prazo: emDias(7) });
  const [sorteio, setSorteio] = useState<{ controleId: string; tamanho: number; prazo: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    const j = await (await fetch("/api/auditor")).json();
    if (!j.success) throw new Error(j.message);
    return { ...j.data, agora: j.agora } as Portal;
  }, []);

  useEffect(() => {
    let ativo = true;
    carregar().then((x) => { if (ativo) setD(x); }).catch((e) => { if (ativo) setErro(mensagemDeErro(e, "Erro ao carregar a auditoria.")); });
    return () => { ativo = false; };
  }, [carregar]);

  async function post(url: string, corpo: unknown) {
    setOcupado(true);
    try {
      const j = await (await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) })).json();
      if (!j.success) throw new Error(j.message);
      setD(await carregar());
      return j.data;
    } catch (e) {
      avisar(mensagemDeErro(e, "Não foi possível concluir."), "erro");
      return null;
    } finally {
      setOcupado(false);
    }
  }

  async function abrirPedido() {
    const r = await post("/api/auditor/pedidos", { titulo: novoPedido.titulo, descricao: novoPedido.descricao, controleId: novoPedido.controleId || null, prazo: new Date(`${novoPedido.prazo}T23:59:59`).toISOString() });
    if (r) {
      avisar(`Pedido ${r.numero} aberto.`, "sucesso");
      setNovoPedido({ aberto: false, titulo: "", descricao: "", controleId: "", prazo: emDias(7) });
      setAba("pedidos");
    }
  }

  async function sortear() {
    if (!sorteio) return;
    const r = await post("/api/auditor/amostras", { controleId: sorteio.controleId, tamanho: sorteio.tamanho, prazo: new Date(`${sorteio.prazo}T23:59:59`).toISOString() });
    if (r) {
      avisar(`Amostra ${r.numero}: ${r.tamanhoAmostra} de ${r.tamanhoPopulacao}. Pedido ${r.pedido} aberto para a equipe.`, "sucesso");
      setSorteio(null);
      setAba("amostras");
    }
  }

  if (erro) return <main className="mx-auto max-w-3xl p-6"><div className="rounded-xl border border-amber-900 bg-amber-950/20 p-6 text-sm text-amber-200">{erro}</div></main>;
  if (!d) return <main className="mx-auto max-w-6xl p-6 text-sm text-slate-400">Carregando...</main>;
  const { auditoria: a } = d;
  const campo = "mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200";
  const comEquipe = d.pedidos.filter((p) => p.status === "ABERTO" || p.status === "DEVOLVIDO").length;
  const paraAvaliar = d.pedidos.filter((p) => p.status === "RESPONDIDO").length;
  const diasRestantes = Math.max(0, Math.ceil((new Date(a.acessoFim).getTime() - new Date(d.agora).getTime()) / 86_400_000));

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <section className="rounded-xl border border-indigo-900/60 bg-indigo-950/20 p-5">
        <p className="font-mono text-xs text-indigo-300">{a.codigo} · área do auditor externo</p>
        <h1 className="mt-1 text-2xl font-semibold text-white">{a.titulo}</h1>
        <p className="text-sm text-slate-300">{a.empresaAuditora} · {ROTULO_TIPO_AUDITORIA[a.tipo]} · escopo: {a.normas.map((n) => n.nome).join(", ")}</p>
        <div className="mt-4 grid gap-3 text-sm sm:grid-cols-4">
          <div><p className="text-xs text-slate-400">Período auditado</p><p className="text-slate-100">{data(a.periodoInicio)} a {data(a.periodoFim)}</p></div>
          <div><p className="text-xs text-slate-400">Seu acesso vale até</p><p className="text-slate-100">{dataHora(a.acessoFim)} <span className="text-xs text-slate-400">({diasRestantes} dia(s))</span></p></div>
          <div><p className="text-xs text-slate-400">Pedidos com a equipe</p><p className="text-slate-100">{comEquipe}</p></div>
          <div><p className="text-xs text-slate-400">Respostas para avaliar</p><p className={paraAvaliar ? "text-sky-300" : "text-slate-100"}>{paraAvaliar}</p></div>
        </div>
        <p className="mt-3 text-xs text-slate-500">Seu acesso é somente leitura ao escopo desta auditoria. Cada visualização e cada download ficam registrados.</p>
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav className="flex gap-1 rounded-lg border border-slate-800 bg-slate-900/60 p-1 text-sm">
          {(["controles", "pedidos", "amostras"] as const).map((x) => (
            <button key={x} onClick={() => setAba(x)} className={`rounded-md px-3 py-1.5 ${aba === x ? "bg-indigo-600 text-white" : "text-slate-300 hover:bg-slate-800"}`}>
              {x === "controles" ? `Controles (${d.controles.length})` : x === "pedidos" ? `Pedidos (${d.pedidos.length})` : `Amostras (${d.amostras.length})`}
            </button>
          ))}
        </nav>
        <div className="flex gap-2">
          <a href="/api/auditor/csv" className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800">Exportar pedidos (CSV)</a>
          {!novoPedido.aberto && <button onClick={() => setNovoPedido({ ...novoPedido, aberto: true })} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500">Novo pedido</button>}
        </div>
      </div>

      {novoPedido.aberto && (
        <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <h2 className="text-sm font-medium text-white">Novo pedido de evidência</h2>
          <div className="grid gap-3 md:grid-cols-4">
            <label className="text-xs text-slate-400 md:col-span-2">Título<input value={novoPedido.titulo} onChange={(e) => setNovoPedido({ ...novoPedido, titulo: e.target.value })} className={campo} /></label>
            <label className="text-xs text-slate-400">Controle (opcional)
              <select value={novoPedido.controleId} onChange={(e) => setNovoPedido({ ...novoPedido, controleId: e.target.value })} className={campo}>
                <option value="">Sem controle específico</option>
                {d.controles.map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
              </select>
            </label>
            <label className="text-xs text-slate-400">Prazo<input type="date" value={novoPedido.prazo} onChange={(e) => setNovoPedido({ ...novoPedido, prazo: e.target.value })} className={campo} /></label>
          </div>
          <label className="block text-xs text-slate-400">O que precisa ser apresentado<textarea value={novoPedido.descricao} onChange={(e) => setNovoPedido({ ...novoPedido, descricao: e.target.value })} rows={4} maxLength={4000} className={campo} /></label>
          <div className="flex justify-end gap-2">
            <button onClick={() => setNovoPedido({ ...novoPedido, aberto: false })} className="rounded-lg px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800">Cancelar</button>
            <button onClick={() => void abrirPedido()} disabled={ocupado || novoPedido.titulo.trim().length < 3 || novoPedido.descricao.trim().length < 3} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40">Abrir pedido</button>
          </div>
        </section>
      )}

      {aba === "controles" && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60">
          {d.controles.length === 0 ? <p className="p-4 text-sm text-slate-500">Nenhum controle ligado às normas do escopo.</p> : (
            <ul className="divide-y divide-slate-800">
              {d.controles.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
                  <div>
                    <Link href={`/auditor/controles/${c.id}`} className="text-slate-100 hover:text-indigo-300">{c.nome}</Link>
                    <div className="text-xs text-slate-500">{c.requisitos.join(" · ")}</div>
                    <div className="text-xs text-slate-400">Execução {frequencia(c.periodicidadeDias)} · {c.evidenciasNoPeriodo} evidência(s) aprovada(s) no período · amostra sugerida: {c.tamanhoSugerido}</div>
                  </div>
                  {c.evidenciasNoPeriodo > 0 && (sorteio?.controleId === c.id ? (
                    <div className="flex flex-wrap items-end gap-2 text-xs text-slate-400">
                      <label>Itens<input type="number" min={1} max={Math.min(200, c.evidenciasNoPeriodo)} value={sorteio.tamanho} onChange={(e) => setSorteio({ ...sorteio, tamanho: Number(e.target.value) })} className="mt-1 block w-20 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-slate-200" /></label>
                      <label>Prazo do pedido<input type="date" value={sorteio.prazo} onChange={(e) => setSorteio({ ...sorteio, prazo: e.target.value })} className="mt-1 block rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-sm text-slate-200" /></label>
                      <button onClick={() => void sortear()} disabled={ocupado || sorteio.tamanho < 1} className="rounded-lg bg-teal-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-teal-600 disabled:opacity-40">Sortear</button>
                      <button onClick={() => setSorteio(null)} className="rounded-lg px-2 py-1.5 text-sm text-slate-300 hover:bg-slate-800">Cancelar</button>
                    </div>
                  ) : (
                    <button onClick={() => setSorteio({ controleId: c.id, tamanho: Math.max(1, c.tamanhoSugerido), prazo: emDias(10) })} className="rounded-lg border border-teal-800 px-3 py-1.5 text-xs text-teal-300 hover:bg-teal-950/40">Sortear amostra</button>
                  ))}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {aba === "pedidos" && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60">
          {d.pedidos.length === 0 ? <p className="p-4 text-sm text-slate-500">Nenhum pedido aberto ainda.</p> : (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-slate-500"><th className="px-4 py-2 font-normal">Nº</th><th className="px-4 py-2 font-normal">Pedido</th><th className="px-4 py-2 font-normal">Situação</th><th className="px-4 py-2 font-normal">Prazo</th></tr></thead>
              <tbody className="divide-y divide-slate-800">
                {d.pedidos.map((p) => (
                  <tr key={p.numero}>
                    <td className="px-4 py-3 font-mono text-xs text-slate-400">{p.numero}</td>
                    <td className="px-4 py-3"><Link href={`/auditor/pedidos/${p.numero}`} className="text-slate-100 hover:text-indigo-300">{p.titulo}</Link><div className="text-xs text-slate-500">{p.controleNome ?? "Sem controle"}{p.amostra && ` · amostra ${p.amostra.numero}`} · {p._count.movimentos} movimento(s)</div></td>
                    <td className={`whitespace-nowrap px-4 py-3 ${COR_STATUS_PEDIDO[p.status]}`}>{ROTULO_STATUS_PEDIDO[p.status]}{p.status === "RESPONDIDO" && <div className="text-xs text-sky-300/70">avaliar</div>}</td>
                    <td className={`whitespace-nowrap px-4 py-3 ${p.atrasado ? "text-red-300" : "text-slate-300"}`}>{data(p.prazo)}{p.atrasado && <div className="text-xs">atrasado</div>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      )}

      {aba === "amostras" && (
        <section className="rounded-xl border border-slate-800 bg-slate-900/60">
          {d.amostras.length === 0 ? <p className="p-4 text-sm text-slate-500">Nenhuma amostra sorteada. Use &quot;Sortear amostra&quot; num controle.</p> : (
            <ul className="divide-y divide-slate-800">
              {d.amostras.map((x) => (
                <li key={x.numero} className="p-4">
                  <Link href={`/auditor/amostras/${x.numero}`} className="text-slate-100 hover:text-indigo-300">Amostra {x.numero} — {x.controleNome}</Link>
                  <div className="text-xs text-slate-500">{x.tamanhoAmostra} de {x.tamanhoPopulacao} · {data(x.periodoInicio)} a {data(x.periodoFim)} · sorteada por {x.criadoPorNome} em {dataHora(x.criadoEm)}</div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </main>
  );
}
