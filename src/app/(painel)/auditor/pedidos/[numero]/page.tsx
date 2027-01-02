// src/app/(painel)/auditor/pedidos/[numero]/page.tsx
//
// Pedido de evidência, visão do auditor externo: linha do tempo com as respostas da equipe e as ações
// de aceitar, devolver (com motivo) ou cancelar (com motivo).
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useDialogo } from "@/components/Dialogo";
import LinhaDoTempoPedido, { type MovimentoTela } from "@/components/LinhaDoTempoPedido";
import { mensagemDeErro } from "@/lib/erro";
import { COR_STATUS_PEDIDO, pedidoEmAberto, ROTULO_STATUS_PEDIDO, type StatusPedido } from "@/lib/auditoria-externa";

type Pedido = { numero: number; titulo: string; descricao: string; controleNome: string | null; prazo: string; status: StatusPedido; atrasado: boolean; criadoPorNome: string; criadoEm: string; amostra: { numero: number } | null; movimentos: MovimentoTela[] };

const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

export default function PedidoAuditorPage() {
  const { numero } = useParams<{ numero: string }>();
  const { avisar, confirmar } = useDialogo();
  const [p, setP] = useState<Pedido | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [texto, setTexto] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    const j = await (await fetch(`/api/auditor/pedidos/${numero}`)).json();
    if (!j.success) throw new Error(j.message);
    return j.data as Pedido;
  }, [numero]);

  useEffect(() => {
    let ativo = true;
    carregar().then((d) => { if (ativo) setP(d); }).catch((e) => { if (ativo) setErro(mensagemDeErro(e, "Erro ao carregar o pedido.")); });
    return () => { ativo = false; };
  }, [carregar]);

  async function agir(acao: "aceitar" | "devolver" | "cancelar") {
    if (acao === "cancelar" && !(await confirmar({ titulo: "Cancelar o pedido?", mensagem: "O pedido fica registrado como cancelado, com o motivo.", perigo: true }))) return;
    setOcupado(true);
    try {
      const j = await (await fetch(`/api/auditor/pedidos/${numero}/${acao}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ texto }) })).json();
      if (!j.success) throw new Error(j.message);
      avisar(acao === "aceitar" ? "Resposta aceita." : acao === "devolver" ? "Pedido devolvido para a equipe." : "Pedido cancelado.", "sucesso");
      setTexto("");
      setP(await carregar());
    } catch (e) {
      avisar(mensagemDeErro(e, "Não foi possível registrar."), "erro");
    } finally {
      setOcupado(false);
    }
  }

  if (erro) return <main className="mx-auto max-w-5xl p-6 text-sm text-red-300">{erro}</main>;
  if (!p) return <main className="mx-auto max-w-5xl p-6 text-sm text-slate-400">Carregando...</main>;
  const respondido = p.status === "RESPONDIDO";

  return (
    <main className="mx-auto max-w-5xl space-y-6 p-6">
      <div>
        <p className="text-xs text-slate-400"><Link href="/auditor" className="hover:text-indigo-300">Área do auditor</Link> · pedido {p.numero}</p>
        <h1 className="text-2xl font-semibold text-white">{p.titulo}</h1>
        <p className="text-sm text-slate-400"><span className={COR_STATUS_PEDIDO[p.status]}>{ROTULO_STATUS_PEDIDO[p.status]}</span> · prazo <span className={p.atrasado ? "text-red-300" : ""}>{dataHora(p.prazo)}{p.atrasado && " (atrasado)"}</span>{p.controleNome && ` · ${p.controleNome}`}{p.amostra && <> · <Link href={`/auditor/amostras/${p.amostra.numero}`} className="text-teal-300 hover:text-teal-200">amostra {p.amostra.numero}</Link></>}</p>
      </div>
      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4"><h2 className="text-xs font-medium uppercase tracking-wide text-slate-500">Pedido</h2><p className="mt-2 whitespace-pre-wrap text-sm text-slate-200">{p.descricao}</p><p className="mt-2 text-xs text-slate-500">Aberto por {p.criadoPorNome} em {dataHora(p.criadoEm)}</p></section>
      <section className="space-y-2"><h2 className="text-sm font-medium text-white">Linha do tempo</h2><LinhaDoTempoPedido movimentos={p.movimentos} urlAnexo={(a) => `/api/auditor/anexos/${a}`} urlEvidencia={(e) => `/api/auditor/evidencias/${e}/arquivo`} /></section>
      {pedidoEmAberto(p.status) && (
        <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <h2 className="text-sm font-medium text-white">{respondido ? "Avaliar a resposta" : "Aguardando a equipe"}</h2>
          <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={3} maxLength={4000} placeholder={respondido ? "Comentário do aceite (opcional) ou motivo da devolução" : "Motivo do cancelamento"} className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200" />
          <div className="flex flex-wrap justify-end gap-2">
            <button onClick={() => void agir("cancelar")} disabled={ocupado || texto.trim().length < 3} className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800 disabled:opacity-40">Cancelar pedido</button>
            {respondido && <button onClick={() => void agir("devolver")} disabled={ocupado || texto.trim().length < 3} className="rounded-lg bg-orange-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-orange-600 disabled:opacity-40">Devolver</button>}
            {respondido && <button onClick={() => void agir("aceitar")} disabled={ocupado} className="rounded-lg bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-600 disabled:opacity-40">Aceitar</button>}
          </div>
        </section>
      )}
    </main>
  );
}
