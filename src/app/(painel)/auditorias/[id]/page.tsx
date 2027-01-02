// src/app/(painel)/auditorias/[id]/page.tsx
//
// Auditoria externa (v0.14.0), visão da equipe interna: escopo e janela (editáveis enquanto aberta),
// auditores com acesso (ADMIN concede, a gestão revoga), pedidos com prazo e situação, amostras
// sorteadas, exportação em CSV e encerramento (revoga tudo e congela a auditoria).
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useDialogo } from "@/components/Dialogo";
import { mensagemDeErro } from "@/lib/erro";
import { COR_STATUS_PEDIDO, ROTULO_STATUS_PEDIDO, ROTULO_TIPO_AUDITORIA, situacaoJanela, TIPOS_AUDITORIA, type StatusPedido, type TipoAuditoria } from "@/lib/auditoria-externa";

type Acesso = { id: string; concedidoEm: string; revogadoEm: string | null; usuario: { id: string; nome: string; email: string; mfaAtivo: boolean }; concedidoPor: { nome: string } | null; revogadoPor: { nome: string } | null };
type Pedido = { id: string; numero: number; titulo: string; controleNome: string | null; prazo: string; status: StatusPedido; criadoPorNome: string; criadoEm: string; atrasado: boolean; amostra: { numero: number } | null; _count: { movimentos: number } };
type Amostra = { id: string; numero: number; controleNome: string; periodoInicio: string; periodoFim: string; tamanhoPopulacao: number; tamanhoAmostra: number; hashPopulacao: string; criadoPorNome: string; criadoEm: string };
type Auditoria = {
  id: string; codigo: string; titulo: string; empresaAuditora: string; tipo: TipoAuditoria; status: string; observacoes: string | null; conclusao: string | null;
  periodoInicio: string; periodoFim: string; acessoInicio: string; acessoFim: string; criadoEm: string; encerradaEm: string | null;
  criadoPor: { nome: string } | null; encerradaPor: { nome: string } | null; normas: { id: string; nome: string }[];
  acessos: Acesso[]; pedidos: Pedido[]; amostras: Amostra[];
};

const data = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");
const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const paraInput = (iso: string) => { const x = new Date(iso); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
const ROTULO_JANELA = { ENCERRADA: "Auditoria encerrada", FUTURA: "Acesso ainda não começou", VIGENTE: "Acesso vigente", EXPIRADA: "Janela de acesso terminou" };

export default function AuditoriaPage() {
  const { id } = useParams<{ id: string }>();
  const { data: session } = useSession();
  const admin = session?.user?.role === "ADMIN";
  const { avisar, confirmar } = useDialogo();
  const router = useRouter();
  const [a, setA] = useState<Auditoria | null>(null);
  const [normas, setNormas] = useState<{ id: string; nome: string }[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [editando, setEditando] = useState(false);
  const [form, setForm] = useState({ titulo: "", empresaAuditora: "", tipo: "CERTIFICACAO" as TipoAuditoria, normaIds: [] as string[], observacoes: "", periodoInicio: "", periodoFim: "", acessoInicio: "", acessoFim: "" });
  const [novoAuditor, setNovoAuditor] = useState({ nome: "", email: "", senha: "" });
  const [conclusao, setConclusao] = useState("");
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(async () => {
    const j = await (await fetch(`/api/auditorias/${id}`)).json();
    if (!j.success) throw new Error(j.message);
    return j.data as Auditoria;
  }, [id]);

  const recarregar = useCallback(() => {
    carregar().then(setA).catch((e) => setErro(mensagemDeErro(e, "Erro ao carregar a auditoria.")));
  }, [carregar]);

  useEffect(() => {
    let ativo = true;
    carregar().then((d) => { if (ativo) setA(d); }).catch((e) => { if (ativo) setErro(mensagemDeErro(e, "Erro ao carregar a auditoria.")); });
    fetch("/api/normas").then((r) => r.json()).then((j) => { if (ativo) setNormas(j.data ?? []); }).catch(() => undefined);
    return () => { ativo = false; };
  }, [carregar]);

  if (erro) return <main className="mx-auto max-w-6xl p-6 text-sm text-red-300">{erro}</main>;
  if (!a) return <main className="mx-auto max-w-6xl p-6 text-sm text-slate-400">Carregando...</main>;

  const aberta = a.status === "ABERTA";
  const janela = situacaoJanela(a);
  const ativos = a.acessos.filter((x) => !x.revogadoEm);
  const campo = "mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200";

  async function enviar(url: string, metodo: string, corpo: unknown, sucesso: string) {
    setOcupado(true);
    try {
      const j = await (await fetch(url, { method: metodo, headers: { "content-type": "application/json" }, body: corpo === undefined ? undefined : JSON.stringify(corpo) })).json();
      if (!j.success) throw new Error(j.message);
      avisar(sucesso, "sucesso");
      return true;
    } catch (e) {
      avisar(mensagemDeErro(e, "Não foi possível concluir."), "erro");
      return false;
    } finally {
      setOcupado(false);
    }
  }

  function abrirEdicao() {
    if (!a) return;
    setForm({ titulo: a.titulo, empresaAuditora: a.empresaAuditora, tipo: a.tipo, normaIds: a.normas.map((n) => n.id), observacoes: a.observacoes ?? "", periodoInicio: paraInput(a.periodoInicio), periodoFim: paraInput(a.periodoFim), acessoInicio: paraInput(a.acessoInicio), acessoFim: paraInput(a.acessoFim) });
    setEditando(true);
  }

  async function salvarEdicao() {
    const inicio = (d: string) => new Date(`${d}T00:00:00`).toISOString();
    const fim = (d: string) => new Date(`${d}T23:59:59`).toISOString();
    if (await enviar(`/api/auditorias/${id}`, "PUT", { ...form, periodoInicio: inicio(form.periodoInicio), periodoFim: fim(form.periodoFim), acessoInicio: inicio(form.acessoInicio), acessoFim: fim(form.acessoFim) }, "Auditoria atualizada.")) {
      setEditando(false);
      recarregar();
    }
  }

  async function concederAcesso() {
    if (await enviar(`/api/auditorias/${id}/auditores`, "POST", novoAuditor, `Acesso dado a ${novoAuditor.email}. Passe a senha inicial por um canal separado; o MFA é exigido no primeiro acesso.`)) {
      setNovoAuditor({ nome: "", email: "", senha: "" });
      recarregar();
    }
  }

  async function revogar(acesso: Acesso) {
    if (!(await confirmar({ titulo: "Revogar acesso?", mensagem: `${acesso.usuario.nome} perde o acesso agora e as sessões abertas caem. A revogação não se desfaz (dá para conceder de novo).`, perigo: true }))) return;
    if (await enviar(`/api/auditorias/${id}/auditores/${acesso.id}`, "DELETE", undefined, "Acesso revogado.")) recarregar();
  }

  async function encerrar() {
    if (!a) return;
    const pendentes = a.pedidos.filter((p) => ["ABERTO", "DEVOLVIDO", "RESPONDIDO"].includes(p.status)).length;
    if (!(await confirmar({ titulo: "Encerrar a auditoria?", mensagem: `Todos os acessos de auditor são revogados e a auditoria, os pedidos e as amostras ficam congelados.${pendentes ? ` ${pendentes} pedido(s) ainda em aberto ficarão sem conclusão.` : ""}`, perigo: true, exigirTexto: a.codigo }))) return;
    if (await enviar(`/api/auditorias/${id}/encerrar`, "POST", { conclusao }, "Auditoria encerrada.")) recarregar();
  }

  async function excluir() {
    if (!a || !(await confirmar({ titulo: "Excluir a auditoria?", mensagem: "Só é possível enquanto não houve acesso, pedido nem amostra.", perigo: true }))) return;
    if (await enviar(`/api/auditorias/${id}`, "DELETE", undefined, "Auditoria excluída.")) router.push("/auditorias");
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-xs text-slate-400">{a.codigo} · <Link href="/auditorias" className="hover:text-indigo-300">Auditorias externas</Link></p>
          <h1 className="text-2xl font-semibold text-white">{a.titulo}</h1>
          <p className="text-sm text-slate-400">{a.empresaAuditora} · {ROTULO_TIPO_AUDITORIA[a.tipo]} · <span className={aberta ? (janela === "VIGENTE" ? "text-emerald-300" : "text-amber-300") : "text-slate-400"}>{ROTULO_JANELA[janela]}</span></p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a href={`/api/auditorias/${id}/csv`} className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800">Exportar pedidos (CSV)</a>
          {aberta && !editando && <button onClick={abrirEdicao} className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800">Editar</button>}
          {aberta && a.acessos.length === 0 && a.pedidos.length === 0 && a.amostras.length === 0 && <button onClick={() => void excluir()} className="rounded-lg border border-red-900 px-3 py-1.5 text-sm text-red-300 hover:bg-red-950/40">Excluir</button>}
        </div>
      </div>

      {editando ? (
        <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <div className="grid gap-3 md:grid-cols-4">
            <label className="text-xs text-slate-400 md:col-span-2">Título<input value={form.titulo} onChange={(e) => setForm({ ...form, titulo: e.target.value })} className={campo} /></label>
            <label className="text-xs text-slate-400">Empresa auditora<input value={form.empresaAuditora} onChange={(e) => setForm({ ...form, empresaAuditora: e.target.value })} className={campo} /></label>
            <label className="text-xs text-slate-400">Tipo<select value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value as TipoAuditoria })} className={campo}>{TIPOS_AUDITORIA.map((t) => <option key={t} value={t}>{ROTULO_TIPO_AUDITORIA[t]}</option>)}</select></label>
            <label className="text-xs text-slate-400">Período auditado: início<input type="date" value={form.periodoInicio} onChange={(e) => setForm({ ...form, periodoInicio: e.target.value })} className={campo} /></label>
            <label className="text-xs text-slate-400">Período auditado: fim<input type="date" value={form.periodoFim} onChange={(e) => setForm({ ...form, periodoFim: e.target.value })} className={campo} /></label>
            <label className="text-xs text-slate-400">Acesso: de<input type="date" value={form.acessoInicio} onChange={(e) => setForm({ ...form, acessoInicio: e.target.value })} className={campo} /></label>
            <label className="text-xs text-slate-400">Acesso: até<input type="date" value={form.acessoFim} onChange={(e) => setForm({ ...form, acessoFim: e.target.value })} className={campo} /></label>
          </div>
          <div className="flex flex-wrap gap-2 text-xs">
            {normas.map((n) => {
              const marcada = form.normaIds.includes(n.id);
              return (
                <label key={n.id} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 ${marcada ? "border-indigo-600 bg-indigo-950/40 text-indigo-200" : "border-slate-700 text-slate-300"}`}>
                  <input type="checkbox" checked={marcada} onChange={() => setForm({ ...form, normaIds: marcada ? form.normaIds.filter((x) => x !== n.id) : [...form.normaIds, n.id] })} />{n.nome}
                </label>
              );
            })}
          </div>
          <label className="block text-xs text-slate-400">Observações internas<textarea value={form.observacoes} onChange={(e) => setForm({ ...form, observacoes: e.target.value })} rows={2} className={campo} /></label>
          <div className="flex justify-end gap-2">
            <button onClick={() => setEditando(false)} className="rounded-lg px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800">Cancelar</button>
            <button onClick={() => void salvarEdicao()} disabled={ocupado || form.normaIds.length === 0} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40">Salvar</button>
          </div>
        </section>
      ) : (
        <section className="grid gap-3 md:grid-cols-4">
          {[
            ["Escopo", a.normas.map((n) => n.nome).join(", ")],
            ["Período auditado", `${data(a.periodoInicio)} a ${data(a.periodoFim)}`],
            ["Janela de acesso", `${dataHora(a.acessoInicio)} a ${dataHora(a.acessoFim)}`],
            ["Pedidos", `${a.pedidos.filter((p) => ["ABERTO", "DEVOLVIDO", "RESPONDIDO"].includes(p.status)).length} em aberto de ${a.pedidos.length}${a.pedidos.some((p) => p.atrasado) ? ` · ${a.pedidos.filter((p) => p.atrasado).length} atrasado(s)` : ""}`],
          ].map(([rotulo, valor]) => (
            <div key={rotulo} className="rounded-xl border border-slate-800 bg-slate-900/60 p-4"><p className="text-xs text-slate-500">{rotulo}</p><p className="mt-1 text-sm text-slate-200">{valor}</p></div>
          ))}
          {a.observacoes && <p className="rounded-xl border border-slate-800 bg-slate-900/40 p-4 text-xs text-slate-400 md:col-span-4">Observações internas: {a.observacoes}</p>}
          {!aberta && <p className="rounded-xl border border-slate-700 bg-slate-900/60 p-4 text-sm text-slate-300 md:col-span-4">Encerrada em {a.encerradaEm && dataHora(a.encerradaEm)} por {a.encerradaPor?.nome ?? "usuário excluído"}. Conclusão: {a.conclusao}</p>}
        </section>
      )}

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <h2 className="text-sm font-medium text-white">Auditores externos</h2>
        <p className="text-xs text-slate-500">Conta local do auditor, com MFA obrigatório. Vale só na janela e só enquanto a auditoria estiver aberta.</p>
        <ul className="mt-3 divide-y divide-slate-800 text-sm">
          {a.acessos.length === 0 && <li className="py-2 text-slate-500">Nenhum auditor com acesso.</li>}
          {a.acessos.map((x) => (
            <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div>
                <span className="text-slate-100">{x.usuario.nome}</span> <span className="text-xs text-slate-400">{x.usuario.email}</span>
                <div className="text-xs text-slate-500">Concedido em {dataHora(x.concedidoEm)} por {x.concedidoPor?.nome ?? "—"} · MFA {x.usuario.mfaAtivo ? "ativo" : "ainda não ativado"}{x.revogadoEm && ` · revogado em ${dataHora(x.revogadoEm)} por ${x.revogadoPor?.nome ?? "—"}`}</div>
              </div>
              {!x.revogadoEm && aberta && <button onClick={() => void revogar(x)} className="rounded-lg border border-red-900 px-2.5 py-1 text-xs text-red-300 hover:bg-red-950/40">Revogar</button>}
              {x.revogadoEm && <span className="text-xs text-slate-500">Revogado</span>}
            </li>
          ))}
        </ul>
        {aberta && (admin ? (
          <div className="mt-3 grid gap-2 md:grid-cols-4">
            <input value={novoAuditor.nome} onChange={(e) => setNovoAuditor({ ...novoAuditor, nome: e.target.value })} placeholder="Nome do auditor" className={campo} />
            <input value={novoAuditor.email} onChange={(e) => setNovoAuditor({ ...novoAuditor, email: e.target.value })} placeholder="E-mail (da certificadora)" className={campo} />
            <input type="password" value={novoAuditor.senha} onChange={(e) => setNovoAuditor({ ...novoAuditor, senha: e.target.value })} placeholder="Senha inicial (12+ caracteres)" autoComplete="new-password" className={campo} />
            <button onClick={() => void concederAcesso()} disabled={ocupado || novoAuditor.nome.trim().length < 2 || !novoAuditor.email.includes("@") || novoAuditor.senha.length < 12} className="mt-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40">Dar acesso</button>
          </div>
        ) : (
          <p className="mt-3 text-xs text-slate-500">Só um administrador dá acesso a auditor externo.</p>
        ))}
        {ativos.length > 0 && janela === "FUTURA" && <p className="mt-2 text-xs text-sky-300">O acesso começa em {dataHora(a.acessoInicio)}.</p>}
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60">
        <div className="border-b border-slate-800 p-4"><h2 className="text-sm font-medium text-white">Pedidos de evidência</h2><p className="text-xs text-slate-500">Abertos pelo auditor. A equipe responde com texto, anexos ou evidências aprovadas do repositório.</p></div>
        {a.pedidos.length === 0 ? <p className="p-4 text-sm text-slate-500">O auditor ainda não abriu pedidos.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-slate-500"><th className="px-4 py-2 font-normal">Nº</th><th className="px-4 py-2 font-normal">Pedido</th><th className="px-4 py-2 font-normal">Situação</th><th className="px-4 py-2 font-normal">Prazo</th></tr></thead>
              <tbody className="divide-y divide-slate-800">
                {a.pedidos.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3 font-mono text-xs text-slate-400">{p.numero}</td>
                    <td className="px-4 py-3"><Link href={`/auditorias/${id}/pedidos/${p.numero}`} className="text-slate-100 hover:text-indigo-300">{p.titulo}</Link><div className="text-xs text-slate-500">{p.controleNome ?? "Sem controle"}{p.amostra && ` · amostra ${p.amostra.numero}`} · aberto por {p.criadoPorNome} em {dataHora(p.criadoEm)}</div></td>
                    <td className={`whitespace-nowrap px-4 py-3 ${COR_STATUS_PEDIDO[p.status]}`}>{ROTULO_STATUS_PEDIDO[p.status]}{p.status === "RESPONDIDO" && <div className="text-xs text-slate-500">com o auditor</div>}</td>
                    <td className={`whitespace-nowrap px-4 py-3 ${p.atrasado ? "text-red-300" : "text-slate-300"}`}>{data(p.prazo)}{p.atrasado && <div className="text-xs">atrasado</div>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <h2 className="text-sm font-medium text-white">Amostras sorteadas</h2>
        <p className="text-xs text-slate-500">Sorteio do banco a partir de uma semente registrada: qualquer pessoa refaz com a semente e a lista da população e chega aos mesmos itens.</p>
        {a.amostras.length === 0 ? <p className="mt-2 text-sm text-slate-500">Nenhuma amostra sorteada.</p> : (
          <ul className="mt-3 divide-y divide-slate-800 text-sm">
            {a.amostras.map((x) => (
              <li key={x.id} className="py-2">
                <span className="text-slate-100">Amostra {x.numero} — {x.controleNome}</span>
                <div className="text-xs text-slate-500">{x.tamanhoAmostra} de {x.tamanhoPopulacao} evidência(s) aprovada(s) entre {data(x.periodoInicio)} e {data(x.periodoFim)} · por {x.criadoPorNome} em {dataHora(x.criadoEm)} · hash da população <code className="break-all">{x.hashPopulacao}</code></div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {aberta && (
        <section className="space-y-2 rounded-xl border border-red-950 bg-red-950/10 p-4">
          <h2 className="text-sm font-medium text-white">Encerrar a auditoria</h2>
          <p className="text-xs text-slate-400">Revoga todos os acessos e congela pedidos, linha do tempo e amostras como registro da auditoria.</p>
          <textarea value={conclusao} onChange={(e) => setConclusao(e.target.value)} rows={2} maxLength={2000} placeholder="Conclusão (ex.: recomendada a certificação, com uma não conformidade menor)" className={campo} />
          <div className="flex justify-end"><button onClick={() => void encerrar()} disabled={ocupado || conclusao.trim().length < 3} className="rounded-lg bg-red-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-red-600 disabled:opacity-40">Encerrar auditoria</button></div>
        </section>
      )}
    </main>
  );
}
