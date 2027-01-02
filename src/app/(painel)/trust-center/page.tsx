// src/app/(painel)/trust-center/page.tsx
//
// Trust Center (v0.15.0), gestão (ADMIN e AUDITOR): página pública, termo de NDA, documentos,
// certificações, subprocessadores e pedidos de acesso. Configuração, termo e retenção são só do ADMIN.
"use client";

import { useCallback, useEffect, useState } from "react";
import { useSession } from "next-auth/react";
import { useDialogo } from "@/components/Dialogo";
import { mensagemDeErro } from "@/lib/erro";
import { ACESSOS_DOCUMENTO, CATEGORIAS_DOCUMENTO, ROTULO_ACESSO, ROTULO_CATEGORIA, ROTULO_SOLICITACAO, type AcessoDocumento, type CategoriaDocumento } from "@/lib/trust";

type Config = { publicado: boolean; titulo: string; apresentacao: string; contatoSeguranca: string | null; mostrarSubprocessadores: boolean; validadeLinkDias: number; maxDownloads: number; atualizadoEm: string };
type Documento = { id: string; titulo: string; descricao: string | null; categoria: CategoriaDocumento; acesso: AcessoDocumento; publicado: boolean; validoAte: string | null; ordem: number; nomeArquivo: string; tamanhoBytes: number; sha256: string; criadoEm: string; criadoPor: { nome: string } | null; _count: { downloads: number; solicitacoes: number } };
type Certificacao = { id: string; nome: string; emissor: string; escopo: string | null; emitidaEm: string; validaAte: string; documentoId: string | null; publicado: boolean; ordem: number };
type Sub = { fornecedorId: string; finalidade: string; localizacao: string; publicado: boolean; fornecedor: { nome: string } };
type Termo = { id: string; numero: number; texto: string; hash: string; criadoEm: string; criadoPor: { nome: string } | null; _count: { solicitacoes: number } };
type Solicitacao = {
  id: string; nome: string; email: string; empresa: string; motivo: string | null; status: string; situacao: string; aceiteEm: string; ip: string; termoHash: string; expiraEm: string | null; downloads: number; maxDownloads: number | null;
  decididoEm: string | null; motivoDecisao: string | null; revogadoEm: string | null; criadoEm: string; termo: { numero: number }; decididoPor: { nome: string } | null; revogadoPor: { nome: string } | null; documentos: { id: string; titulo: string }[];
};
type Dados = { agora: string; config: Config; normas: { id: string; nome: string }[]; normaIds: string[]; documentos: Documento[]; certificacoes: Certificacao[]; subprocessadores: Sub[]; fornecedores: { id: string; nome: string }[]; termos: Termo[]; solicitacoes: Solicitacao[] };

const ABAS = ["solicitacoes", "pagina", "documentos", "certificacoes", "subprocessadores"] as const;
const ROTULO_ABA: Record<(typeof ABAS)[number], string> = { solicitacoes: "Pedidos de acesso", pagina: "Página e termo", documentos: "Documentos", certificacoes: "Certificações", subprocessadores: "Subprocessadores" };
const COR_SITUACAO: Record<string, string> = { PENDENTE: "text-amber-300", APROVADA: "text-emerald-300", RECUSADA: "text-slate-400", REVOGADA: "text-red-300", EXPIRADA: "text-slate-500", ESGOTADA: "text-slate-500" };
const data = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");
const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const campo = "mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200";
const botao = "rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40";

export default function TrustCenterPage() {
  const { data: session } = useSession();
  const admin = session?.user?.role === "ADMIN";
  const { avisar, confirmar } = useDialogo();
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aba, setAba] = useState<(typeof ABAS)[number]>("solicitacoes");
  const [ocupado, setOcupado] = useState(false);
  const [config, setConfig] = useState<(Omit<Config, "atualizadoEm" | "contatoSeguranca"> & { contatoSeguranca: string; normaIds: string[] }) | null>(null);
  const [termo, setTermo] = useState("");
  const [novoDoc, setNovoDoc] = useState<{ arquivo: File | null; titulo: string; descricao: string; categoria: CategoriaDocumento; acesso: AcessoDocumento; publicado: boolean; validoAte: string }>({ arquivo: null, titulo: "", descricao: "", categoria: "RELATORIO", acesso: "SOB_NDA", publicado: true, validoAte: "" });
  const [novaCert, setNovaCert] = useState({ nome: "", emissor: "", escopo: "", emitidaEm: "", validaAte: "", documentoId: "" });
  const [novoSub, setNovoSub] = useState({ fornecedorId: "", finalidade: "", localizacao: "" });
  const [linkExibido, setLinkExibido] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    const j = await (await fetch("/api/trust-center")).json();
    if (!j.success) throw new Error(j.message);
    return { ...j.data, agora: j.agora } as Dados; // relógio do servidor para "vencida"
  }, []);

  const aplicar = useCallback((x: Dados) => {
    setD(x);
    setConfig({ publicado: x.config.publicado, titulo: x.config.titulo, apresentacao: x.config.apresentacao, contatoSeguranca: x.config.contatoSeguranca ?? "", mostrarSubprocessadores: x.config.mostrarSubprocessadores, validadeLinkDias: x.config.validadeLinkDias, maxDownloads: x.config.maxDownloads, normaIds: x.normaIds });
  }, []);

  useEffect(() => {
    let ativo = true;
    carregar().then((x) => { if (ativo) aplicar(x); }).catch((e) => { if (ativo) setErro(mensagemDeErro(e, "Erro ao carregar.")); });
    return () => { ativo = false; };
  }, [carregar, aplicar]);

  async function chamar(url: string, metodo: string, corpo: unknown, sucesso: string) {
    setOcupado(true);
    try {
      const init: RequestInit = corpo instanceof FormData ? { method: metodo, body: corpo } : { method: metodo, headers: { "content-type": "application/json" }, body: corpo === undefined ? undefined : JSON.stringify(corpo) };
      const j = await (await fetch(url, init)).json();
      if (!j.success) throw new Error(j.message);
      if (sucesso) avisar(sucesso, "sucesso");
      aplicar(await carregar());
      return j.data ?? {};
    } catch (e) {
      avisar(mensagemDeErro(e, "Não foi possível concluir."), "erro");
      return null;
    } finally {
      setOcupado(false);
    }
  }

  if (erro) return <main className="mx-auto max-w-6xl p-6 text-sm text-red-300">{erro}</main>;
  if (!d || !config) return <main className="mx-auto max-w-6xl p-6 text-sm text-slate-400">Carregando...</main>;
  const pendentes = d.solicitacoes.filter((s) => s.status === "PENDENTE").length;
  const termoVigente = d.termos[0] ?? null;

  async function decidir(s: Solicitacao, acao: "aprovar" | "recusar" | "revogar") {
    if (acao === "revogar" && !(await confirmar({ titulo: "Revogar o link?", mensagem: `${s.nome} (${s.empresa}) perde o acesso agora. A revogação não se desfaz.`, perigo: true }))) return;
    let motivo: string | undefined;
    if (acao === "recusar") {
      const texto = (document.getElementById(`motivo-${s.id}`) as HTMLInputElement | null)?.value.trim() ?? "";
      if (texto.length < 3) { avisar("Escreva o motivo da recusa no campo do pedido.", "erro"); return; }
      motivo = texto;
    }
    const r = await chamar(`/api/trust-center/solicitacoes/${s.id}/${acao}`, "POST", { motivo }, acao === "aprovar" ? "" : acao === "recusar" ? "Pedido recusado." : "Link revogado.");
    if (r && acao === "aprovar") {
      if (r.enviado) avisar(`Aprovado. O link foi enviado para ${s.email}.`, "sucesso");
      else { setLinkExibido(String(r.link)); avisar("Aprovado. Sem e-mail configurado: copie o link abaixo agora e envie por um canal seguro (ele não aparece de novo).", "sucesso"); }
    }
  }

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-white">Trust Center</h1>
          <p className="text-sm text-slate-400">Página pública de confiança e acesso a documentos sob NDA. {config.publicado ? <span className="text-emerald-300">Publicada</span> : <span className="text-amber-300">Fora do ar</span>}{pendentes > 0 && <span className="text-amber-300"> · {pendentes} pedido(s) pendente(s)</span>}</p>
        </div>
        {config.publicado && <a href="/trust" target="_blank" rel="noopener noreferrer" className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800">Ver a página pública</a>}
      </div>

      <nav className="flex flex-wrap gap-1 rounded-lg border border-slate-800 bg-slate-900/60 p-1 text-sm">
        {ABAS.map((x) => <button key={x} onClick={() => setAba(x)} className={`rounded-md px-3 py-1.5 ${aba === x ? "bg-indigo-600 text-white" : "text-slate-300 hover:bg-slate-800"}`}>{ROTULO_ABA[x]}{x === "solicitacoes" && pendentes > 0 ? ` (${pendentes})` : ""}</button>)}
      </nav>

      {linkExibido && (
        <section className="space-y-2 rounded-xl border border-amber-900 bg-amber-950/20 p-4 text-sm">
          <p className="text-amber-200">Link de acesso (aparece só agora). Envie por um canal seguro à pessoa aprovada:</p>
          <code className="block break-all rounded bg-slate-950 p-2 text-xs text-slate-200">{linkExibido}</code>
          <div className="flex gap-2"><button onClick={() => void navigator.clipboard.writeText(linkExibido).then(() => avisar("Link copiado.", "sucesso"))} className={botao}>Copiar</button><button onClick={() => setLinkExibido(null)} className="rounded-lg px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800">Já enviei</button></div>
        </section>
      )}

      {aba === "solicitacoes" && (
        <section className="space-y-3">
          {d.solicitacoes.length === 0 ? <p className="rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm text-slate-500">Nenhum pedido ainda.</p> : d.solicitacoes.map((s) => (
            <div key={s.id} className="space-y-2 rounded-xl border border-slate-800 bg-slate-900/60 p-4 text-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-slate-100">{s.nome} <span className="text-slate-400">· {s.empresa} · {s.email}</span></p>
                  <p className="text-xs text-slate-400">Pediu {s.documentos.map((x) => x.titulo).join(", ")} em {dataHora(s.criadoEm)} · aceitou o termo v{s.termo.numero} (IP {s.ip || "não registrado"})</p>
                  {s.motivo && <p className="text-xs text-slate-300">Motivo: {s.motivo}</p>}
                </div>
                <span className={`shrink-0 text-xs ${COR_SITUACAO[s.situacao] ?? "text-slate-300"}`}>{ROTULO_SOLICITACAO[s.situacao] ?? s.situacao}</span>
              </div>
              {s.decididoEm && <p className="text-xs text-slate-500">{s.status === "RECUSADA" ? "Recusado" : "Aprovado"} por {s.decididoPor?.nome ?? "—"} em {dataHora(s.decididoEm)}{s.motivoDecisao && ` · ${s.motivoDecisao}`}{s.expiraEm && ` · link até ${dataHora(s.expiraEm)}, ${s.downloads} de ${s.maxDownloads} download(s)`}{s.revogadoEm && ` · revogado por ${s.revogadoPor?.nome ?? "—"} em ${dataHora(s.revogadoEm)}`}</p>}
              {s.status === "PENDENTE" && (
                <div className="flex flex-wrap items-center gap-2">
                  <input id={`motivo-${s.id}`} placeholder="Motivo (obrigatório para recusar)" maxLength={1000} className="min-w-64 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200" />
                  <button onClick={() => void decidir(s, "recusar")} disabled={ocupado} className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800">Recusar</button>
                  <button onClick={() => void decidir(s, "aprovar")} disabled={ocupado} className="rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-600">Aprovar ({config.validadeLinkDias} dias, {config.maxDownloads} downloads)</button>
                </div>
              )}
              {s.situacao === "APROVADA" && <button onClick={() => void decidir(s, "revogar")} disabled={ocupado} className="rounded-lg border border-red-900 px-3 py-1.5 text-xs text-red-300 hover:bg-red-950/40">Revogar o link</button>}
            </div>
          ))}
          {admin && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/40 p-4 text-xs text-slate-400">
              <span>Retenção (LGPD): apagar pedidos encerrados (recusados, revogados ou com link vencido) há mais de 180 dias, com os dados pessoais deles.</span>
              <button onClick={async () => { if (await confirmar({ titulo: "Aplicar a retenção?", mensagem: "Os pedidos encerrados há mais de 180 dias são apagados. Os registros de download ficam, sem o vínculo.", perigo: true })) void chamar("/api/trust-center/retencao", "POST", { dias: 180 }, "Retenção aplicada."); }} className="rounded-lg border border-slate-700 px-3 py-1.5 text-slate-300 hover:bg-slate-800">Aplicar retenção</button>
            </div>
          )}
        </section>
      )}

      {aba === "pagina" && (
        <section className="space-y-4">
          <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <h2 className="text-sm font-medium text-white">Página pública {!admin && <span className="text-xs font-normal text-slate-500">(só um administrador edita)</span>}</h2>
            <fieldset disabled={!admin} className="space-y-3">
              <label className="flex items-center gap-2 text-sm text-slate-200"><input type="checkbox" checked={config.publicado} onChange={(e) => setConfig({ ...config, publicado: e.target.checked })} />Publicar a página em /trust</label>
              <div className="grid gap-3 md:grid-cols-2">
                <label className="text-xs text-slate-400">Título<input value={config.titulo} onChange={(e) => setConfig({ ...config, titulo: e.target.value })} className={campo} /></label>
                <label className="text-xs text-slate-400">Contato de segurança (e-mail)<input value={config.contatoSeguranca} onChange={(e) => setConfig({ ...config, contatoSeguranca: e.target.value })} className={campo} /></label>
              </div>
              <label className="block text-xs text-slate-400">Apresentação<textarea value={config.apresentacao} onChange={(e) => setConfig({ ...config, apresentacao: e.target.value })} rows={4} maxLength={3000} className={campo} /></label>
              <div className="grid gap-3 md:grid-cols-3">
                <label className="text-xs text-slate-400">Validade do link (dias, até 30)<input type="number" min={1} max={30} value={config.validadeLinkDias} onChange={(e) => setConfig({ ...config, validadeLinkDias: Number(e.target.value) })} className={campo} /></label>
                <label className="text-xs text-slate-400">Downloads por link (até 50)<input type="number" min={1} max={50} value={config.maxDownloads} onChange={(e) => setConfig({ ...config, maxDownloads: Number(e.target.value) })} className={campo} /></label>
                <label className="mt-5 flex items-center gap-2 text-sm text-slate-200"><input type="checkbox" checked={config.mostrarSubprocessadores} onChange={(e) => setConfig({ ...config, mostrarSubprocessadores: e.target.checked })} />Mostrar subprocessadores</label>
              </div>
              <div className="text-xs text-slate-400">Resumo de conformidade (agregado da SoA) para as normas:
                <div className="mt-2 flex flex-wrap gap-2">
                  {d.normas.map((n) => { const m = config.normaIds.includes(n.id); return <label key={n.id} className={`flex cursor-pointer items-center gap-2 rounded-lg border px-2.5 py-1 ${m ? "border-indigo-600 bg-indigo-950/40 text-indigo-200" : "border-slate-700 text-slate-300"}`}><input type="checkbox" checked={m} onChange={() => setConfig({ ...config, normaIds: m ? config.normaIds.filter((x) => x !== n.id) : [...config.normaIds, n.id] })} />{n.nome}</label>; })}
                </div>
              </div>
            </fieldset>
            {admin && <div className="flex justify-end"><button onClick={() => void chamar("/api/trust-center/config", "PUT", config, "Página salva.")} disabled={ocupado} className={botao}>Salvar</button></div>}
          </div>
          <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <h2 className="text-sm font-medium text-white">Termo de confidencialidade (NDA)</h2>
            {termoVigente ? <div className="space-y-1"><p className="text-xs text-slate-400">Versão vigente: {termoVigente.numero}, publicada em {dataHora(termoVigente.criadoEm)} por {termoVigente.criadoPor?.nome ?? "—"} · {termoVigente._count.solicitacoes} aceite(s)</p><div className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-800 bg-slate-950 p-3 text-xs text-slate-300">{termoVigente.texto}</div><p className="break-all font-mono text-[10px] text-slate-500">SHA-256 {termoVigente.hash}</p></div> : <p className="text-sm text-amber-300">Sem termo publicado: os documentos sob NDA não aparecem na página até existir um.</p>}
            {admin && <><textarea value={termo} onChange={(e) => setTermo(e.target.value)} rows={5} maxLength={20000} placeholder="Texto da nova versão (a anterior fica registrada e não muda)" className={campo} /><div className="flex justify-end"><button onClick={async () => { if (await confirmar({ titulo: "Publicar nova versão do termo?", mensagem: "Pedidos novos passam a aceitar esta versão. Ela não poderá ser alterada." })) { const r = await chamar("/api/trust-center/termos", "POST", { texto: termo }, "Nova versão do termo publicada."); if (r) setTermo(""); } }} disabled={ocupado || termo.trim().length < 50} className={botao}>Publicar versão</button></div></>}
            {d.termos.length > 1 && <p className="text-xs text-slate-500">Versões anteriores: {d.termos.slice(1).map((t) => `v${t.numero} (${data(t.criadoEm)}, ${t._count.solicitacoes} aceite(s))`).join(" · ")}</p>}
          </div>
        </section>
      )}

      {aba === "documentos" && (
        <section className="space-y-3">
          <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <h2 className="text-sm font-medium text-white">Novo documento</h2>
            <div className="grid gap-3 md:grid-cols-4">
              <label className="text-xs text-slate-400 md:col-span-2">Título<input value={novoDoc.titulo} onChange={(e) => setNovoDoc({ ...novoDoc, titulo: e.target.value })} className={campo} /></label>
              <label className="text-xs text-slate-400">Categoria<select value={novoDoc.categoria} onChange={(e) => setNovoDoc({ ...novoDoc, categoria: e.target.value as CategoriaDocumento })} className={campo}>{CATEGORIAS_DOCUMENTO.map((c) => <option key={c} value={c}>{ROTULO_CATEGORIA[c]}</option>)}</select></label>
              <label className="text-xs text-slate-400">Acesso<select value={novoDoc.acesso} onChange={(e) => setNovoDoc({ ...novoDoc, acesso: e.target.value as AcessoDocumento })} className={campo}>{ACESSOS_DOCUMENTO.map((c) => <option key={c} value={c}>{ROTULO_ACESSO[c]}</option>)}</select></label>
              <label className="text-xs text-slate-400 md:col-span-2">Descrição<input value={novoDoc.descricao} onChange={(e) => setNovoDoc({ ...novoDoc, descricao: e.target.value })} className={campo} /></label>
              <label className="text-xs text-slate-400">Válido até (opcional)<input type="date" value={novoDoc.validoAte} onChange={(e) => setNovoDoc({ ...novoDoc, validoAte: e.target.value })} className={campo} /></label>
              <label className="mt-5 flex items-center gap-2 text-sm text-slate-200"><input type="checkbox" checked={novoDoc.publicado} onChange={(e) => setNovoDoc({ ...novoDoc, publicado: e.target.checked })} />Publicado</label>
            </div>
            <input type="file" onChange={(e) => setNovoDoc({ ...novoDoc, arquivo: e.target.files?.[0] ?? null })} className="block text-xs text-slate-300" />
            <div className="flex justify-end"><button disabled={ocupado || !novoDoc.arquivo || novoDoc.titulo.trim().length < 3} onClick={async () => { const f = new FormData(); f.append("arquivo", novoDoc.arquivo as File); for (const [k, v] of Object.entries({ titulo: novoDoc.titulo, descricao: novoDoc.descricao, categoria: novoDoc.categoria, acesso: novoDoc.acesso, publicado: String(novoDoc.publicado), validoAte: novoDoc.validoAte ? new Date(`${novoDoc.validoAte}T23:59:59`).toISOString() : "", ordem: "0" })) f.append(k, v); if (await chamar("/api/trust-center/documentos", "POST", f, "Documento cadastrado.")) setNovoDoc({ arquivo: null, titulo: "", descricao: "", categoria: "RELATORIO", acesso: "SOB_NDA", publicado: true, validoAte: "" }); }} className={botao}>Cadastrar</button></div>
          </div>
          <ul className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-900/60">
            {d.documentos.length === 0 && <li className="p-4 text-sm text-slate-500">Nenhum documento.</li>}
            {d.documentos.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                <div>
                  <a href={`/api/trust-center/documentos/${x.id}/arquivo`} target="_blank" rel="noopener noreferrer" className="text-slate-100 hover:text-indigo-300">{x.titulo}</a>
                  <p className="text-xs text-slate-400">{ROTULO_CATEGORIA[x.categoria]} · <span className={x.acesso === "PUBLICO" ? "text-sky-300" : "text-amber-300"}>{ROTULO_ACESSO[x.acesso]}</span> · {x.publicado ? "publicado" : "despublicado"}{x.validoAte && ` · válido até ${data(x.validoAte)}`} · {x._count.downloads} download(s){x.acesso === "SOB_NDA" && ` · ${x._count.solicitacoes} pedido(s)`}</p>
                  <p className="break-all font-mono text-[10px] text-slate-500">{x.nomeArquivo} · SHA-256 {x.sha256}</p>
                </div>
                <div className="flex gap-2">
                  <button onClick={() => void chamar(`/api/trust-center/documentos/${x.id}`, "PUT", { titulo: x.titulo, descricao: x.descricao ?? "", categoria: x.categoria, acesso: x.acesso, publicado: !x.publicado, validoAte: x.validoAte ?? "", ordem: x.ordem }, x.publicado ? "Documento despublicado." : "Documento publicado.")} disabled={ocupado} className="rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800">{x.publicado ? "Despublicar" : "Publicar"}</button>
                  {x._count.downloads === 0 && x._count.solicitacoes === 0 && <button onClick={async () => { if (await confirmar({ titulo: "Excluir o documento?", mensagem: "O arquivo é apagado.", perigo: true })) void chamar(`/api/trust-center/documentos/${x.id}`, "DELETE", undefined, "Documento excluído."); }} disabled={ocupado} className="rounded-lg border border-red-900 px-2.5 py-1 text-xs text-red-300 hover:bg-red-950/40">Excluir</button>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {aba === "certificacoes" && (
        <section className="space-y-3">
          <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <h2 className="text-sm font-medium text-white">Nova certificação</h2>
            <div className="grid gap-3 md:grid-cols-3">
              <label className="text-xs text-slate-400">Nome<input value={novaCert.nome} onChange={(e) => setNovaCert({ ...novaCert, nome: e.target.value })} placeholder="ISO/IEC 27001:2022" className={campo} /></label>
              <label className="text-xs text-slate-400">Emissor<input value={novaCert.emissor} onChange={(e) => setNovaCert({ ...novaCert, emissor: e.target.value })} className={campo} /></label>
              <label className="text-xs text-slate-400">Certificado (documento)<select value={novaCert.documentoId} onChange={(e) => setNovaCert({ ...novaCert, documentoId: e.target.value })} className={campo}><option value="">Nenhum</option>{d.documentos.map((x) => <option key={x.id} value={x.id}>{x.titulo} ({ROTULO_ACESSO[x.acesso]})</option>)}</select></label>
              <label className="text-xs text-slate-400">Emitida em<input type="date" value={novaCert.emitidaEm} onChange={(e) => setNovaCert({ ...novaCert, emitidaEm: e.target.value })} className={campo} /></label>
              <label className="text-xs text-slate-400">Válida até<input type="date" value={novaCert.validaAte} onChange={(e) => setNovaCert({ ...novaCert, validaAte: e.target.value })} className={campo} /></label>
              <label className="text-xs text-slate-400">Escopo<input value={novaCert.escopo} onChange={(e) => setNovaCert({ ...novaCert, escopo: e.target.value })} className={campo} /></label>
            </div>
            <div className="flex justify-end"><button disabled={ocupado || novaCert.nome.trim().length < 2 || novaCert.emissor.trim().length < 2 || !novaCert.emitidaEm || !novaCert.validaAte} onClick={async () => { if (await chamar("/api/trust-center/certificacoes", "POST", { ...novaCert, documentoId: novaCert.documentoId || null, emitidaEm: new Date(`${novaCert.emitidaEm}T12:00:00`).toISOString(), validaAte: new Date(`${novaCert.validaAte}T23:59:59`).toISOString() }, "Certificação cadastrada.")) setNovaCert({ nome: "", emissor: "", escopo: "", emitidaEm: "", validaAte: "", documentoId: "" }); }} className={botao}>Cadastrar</button></div>
          </div>
          <ul className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-900/60">
            {d.certificacoes.length === 0 && <li className="p-4 text-sm text-slate-500">Nenhuma certificação.</li>}
            {d.certificacoes.map((c) => {
              const valida = new Date(c.validaAte).getTime() > new Date(d.agora).getTime();
              return (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                  <div><p className="text-slate-100">{c.nome} <span className="text-slate-400">· {c.emissor}</span></p><p className="text-xs text-slate-400">{data(c.emitidaEm)} a <span className={valida ? "" : "text-red-300"}>{data(c.validaAte)}{valida ? "" : " (vencida, fora da página)"}</span>{c.escopo && ` · ${c.escopo}`}</p></div>
                  <button onClick={async () => { if (await confirmar({ titulo: "Remover a certificação?", mensagem: c.nome, perigo: true })) void chamar(`/api/trust-center/certificacoes/${c.id}`, "DELETE", undefined, "Certificação removida."); }} disabled={ocupado} className="rounded-lg border border-red-900 px-2.5 py-1 text-xs text-red-300 hover:bg-red-950/40">Remover</button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {aba === "subprocessadores" && (
        <section className="space-y-3">
          <div className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <h2 className="text-sm font-medium text-white">Publicar fornecedor como subprocessador</h2>
            <p className="text-xs text-slate-500">Na página aparecem só o nome, a finalidade e a localização. Nada da avaliação de risco.</p>
            <div className="grid gap-3 md:grid-cols-3">
              <label className="text-xs text-slate-400">Fornecedor<select value={novoSub.fornecedorId} onChange={(e) => setNovoSub({ ...novoSub, fornecedorId: e.target.value })} className={campo}><option value="">Escolha</option>{d.fornecedores.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}</select></label>
              <label className="text-xs text-slate-400">Finalidade<input value={novoSub.finalidade} onChange={(e) => setNovoSub({ ...novoSub, finalidade: e.target.value })} placeholder="Hospedagem da aplicação" className={campo} /></label>
              <label className="text-xs text-slate-400">Localização<input value={novoSub.localizacao} onChange={(e) => setNovoSub({ ...novoSub, localizacao: e.target.value })} placeholder="Brasil (São Paulo)" className={campo} /></label>
            </div>
            <div className="flex justify-end"><button disabled={ocupado || !novoSub.fornecedorId || novoSub.finalidade.trim().length < 3 || novoSub.localizacao.trim().length < 2} onClick={async () => { if (await chamar(`/api/trust-center/subprocessadores/${novoSub.fornecedorId}`, "PUT", { finalidade: novoSub.finalidade, localizacao: novoSub.localizacao, publicado: true }, "Subprocessador publicado.")) setNovoSub({ fornecedorId: "", finalidade: "", localizacao: "" }); }} className={botao}>Publicar</button></div>
          </div>
          <ul className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-slate-900/60">
            {d.subprocessadores.length === 0 && <li className="p-4 text-sm text-slate-500">Nenhum subprocessador publicado.</li>}
            {d.subprocessadores.map((s) => (
              <li key={s.fornecedorId} className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm">
                <div><p className="text-slate-100">{s.fornecedor.nome}</p><p className="text-xs text-slate-400">{s.finalidade} · {s.localizacao}</p></div>
                <button onClick={() => void chamar(`/api/trust-center/subprocessadores/${s.fornecedorId}`, "DELETE", undefined, "Removido da lista.")} disabled={ocupado} className="rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800">Tirar da lista</button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
