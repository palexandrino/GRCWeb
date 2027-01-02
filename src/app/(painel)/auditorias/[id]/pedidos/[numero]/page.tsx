// src/app/(painel)/auditorias/[id]/pedidos/[numero]/page.tsx
//
// Pedido do auditor externo, visão da equipe interna: o que foi pedido, a linha do tempo e a resposta
// (texto, anexos e evidências aprovadas do repositório, do escopo da auditoria).
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useDialogo } from "@/components/Dialogo";
import LinhaDoTempoPedido, { type MovimentoTela } from "@/components/LinhaDoTempoPedido";
import { mensagemDeErro } from "@/lib/erro";
import { COR_STATUS_PEDIDO, pedidoEmAberto, ROTULO_STATUS_PEDIDO, type StatusPedido } from "@/lib/auditoria-externa";

type Pedido = {
  numero: number; titulo: string; descricao: string; controleId: string | null; controleNome: string | null; prazo: string; status: StatusPedido; atrasado: boolean;
  criadoPorNome: string; criadoEm: string; amostra: { numero: number } | null; movimentos: MovimentoTela[];
  auditoria: { codigo: string; titulo: string; status: string };
};
type Evidencia = { id: string; nomeArquivo: string; descricao: string | null; periodoReferencia: string | null; dataUpload: string; controle: { id: string; nome: string } };

const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

export default function PedidoGestaoPage() {
  const { id, numero } = useParams<{ id: string; numero: string }>();
  const { avisar } = useDialogo();
  const [p, setP] = useState<Pedido | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [evidencias, setEvidencias] = useState<Evidencia[]>([]);
  const [texto, setTexto] = useState("");
  const [arquivos, setArquivos] = useState<File[]>([]);
  const [citadas, setCitadas] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);

  const carregar = useCallback(async () => {
    const j = await (await fetch(`/api/auditorias/${id}/pedidos/${numero}`)).json();
    if (!j.success) throw new Error(j.message);
    return j.data as Pedido;
  }, [id, numero]);

  useEffect(() => {
    let ativo = true;
    carregar()
      .then(async (d) => {
        if (!ativo) return;
        setP(d);
        const q = d.controleId ? `?controleId=${encodeURIComponent(d.controleId)}` : "";
        const e = await (await fetch(`/api/auditorias/${id}/evidencias${q}`)).json();
        if (ativo && e.success) setEvidencias(e.data);
      })
      .catch((e) => { if (ativo) setErro(mensagemDeErro(e, "Erro ao carregar o pedido.")); });
    return () => { ativo = false; };
  }, [carregar, id]);

  async function responder() {
    setEnviando(true);
    try {
      const form = new FormData();
      form.append("texto", texto);
      for (const f of arquivos) form.append("arquivo", f);
      for (const e of citadas) form.append("evidenciaId", e);
      const j = await (await fetch(`/api/auditorias/${id}/pedidos/${numero}/responder`, { method: "POST", body: form })).json();
      if (!j.success) throw new Error(j.message);
      avisar("Resposta registrada. O pedido foi para o auditor.", "sucesso");
      setTexto("");
      setArquivos([]);
      setCitadas([]);
      setP(await carregar());
    } catch (e) {
      avisar(mensagemDeErro(e, "Erro ao registrar a resposta."), "erro");
    } finally {
      setEnviando(false);
    }
  }

  if (erro) return <main className="mx-auto max-w-5xl p-6 text-sm text-red-300">{erro}</main>;
  if (!p) return <main className="mx-auto max-w-5xl p-6 text-sm text-slate-400">Carregando...</main>;
  const podeResponder = p.auditoria.status === "ABERTA" && pedidoEmAberto(p.status);
  const campo = "mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200";

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <div>
        <p className="font-mono text-xs text-slate-400"><Link href={`/auditorias/${id}`} className="hover:text-indigo-300">{p.auditoria.codigo}</Link> · pedido {p.numero}</p>
        <h1 className="text-2xl font-semibold text-white">{p.titulo}</h1>
        <p className="text-sm text-slate-400">
          <span className={COR_STATUS_PEDIDO[p.status]}>{ROTULO_STATUS_PEDIDO[p.status]}</span> · prazo <span className={p.atrasado ? "text-red-300" : ""}>{dataHora(p.prazo)}{p.atrasado && " (atrasado)"}</span> · aberto por {p.criadoPorNome} em {dataHora(p.criadoEm)}
          {p.controleNome && ` · controle ${p.controleNome}`}{p.amostra && ` · amostra ${p.amostra.numero}`}
        </p>
      </div>
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4"><h2 className="text-xs font-medium uppercase tracking-wide text-slate-500">O que o auditor pediu</h2><p className="mt-2 whitespace-pre-wrap text-sm text-slate-200">{p.descricao}</p></section>
      <section className="space-y-2"><h2 className="text-sm font-medium text-white">Linha do tempo</h2><LinhaDoTempoPedido movimentos={p.movimentos} urlAnexo={(anexoId) => `/api/auditorias/${id}/anexos/${anexoId}`} urlEvidencia={(e) => `/api/evidencias/${e}/arquivo`} /></section>
      {podeResponder ? (
        <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <h2 className="text-sm font-medium text-white">Responder</h2>
          <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={4} maxLength={4000} placeholder="Explique o que está sendo entregue e como foi gerado." className={campo} />
          <label className="block text-xs text-slate-400">Anexos (até 10, mesmos formatos das evidências; o SHA-256 fica registrado)
            <input type="file" multiple onChange={(e) => setArquivos(Array.from(e.target.files ?? []).slice(0, 10))} className="mt-1 block text-xs text-slate-300" />
          </label>
          <div className="text-xs text-slate-400">
            Evidências aprovadas do repositório {p.controleNome ? `(controle ${p.controleNome})` : "(controles do escopo)"}
            {evidencias.length === 0 ? <p className="mt-1 text-slate-500">Nenhuma evidência aprovada disponível.</p> : (
              <ul className="mt-1 max-h-56 space-y-1 overflow-y-auto rounded-lg border border-slate-800 p-2">
                {evidencias.map((e) => (
                  <li key={e.id}>
                    <label className="flex cursor-pointer items-start gap-2 text-slate-300">
                      <input type="checkbox" checked={citadas.includes(e.id)} onChange={() => setCitadas(citadas.includes(e.id) ? citadas.filter((x) => x !== e.id) : [...citadas, e.id].slice(0, 20))} className="mt-0.5" />
                      <span>{e.nomeArquivo} <span className="text-slate-500">· {e.controle.nome} · enviada em {new Date(e.dataUpload).toLocaleDateString("pt-BR")}{e.periodoReferencia && ` · ${e.periodoReferencia}`}</span></span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="flex justify-end"><button onClick={() => void responder()} disabled={enviando || texto.trim().length < 3} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40">{enviando ? "Enviando..." : "Enviar resposta"}</button></div>
        </section>
      ) : (
        <p className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 text-sm text-slate-400">{p.auditoria.status !== "ABERTA" ? "Auditoria encerrada: o pedido ficou registrado como está." : "Pedido concluído."}</p>
      )}
    </main>
  );
}
