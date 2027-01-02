// src/app/(painel)/fornecedores/[id]/page.tsx
//
// Fornecedor: perfil, avaliação aberta (questionário com as perguntas aplicáveis, anexos, envio),
// análise (conteúdo congelado com hash, resultado e parecer de quem não preencheu, devolução) e o
// histórico das avaliações concluídas. Só ADMIN e AUDITOR.
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useDialogo } from "@/components/Dialogo";
import { mensagemDeErro } from "@/lib/erro";
import {
  calcular, COR_CRITICIDADE, COR_RESULTADO, CRITICIDADES, formatarCnpj, RESPOSTAS, RESULTADOS, resultadoPermitido,
  ROTULO_CRITICIDADE, ROTULO_RESPOSTA, ROTULO_RESULTADO, type Criticidade, type Pergunta, type Respostas, type Resultado,
} from "@/lib/fornecedores";

type Fornecedor = {
  id: string; nome: string; documento: string | null; servico: string; categoria: string | null; criticidade: Criticidade;
  acessoSistemas: boolean; dadosPessoais: boolean; dadosSensiveis: boolean; dadosCartao: boolean;
  responsavelEmail: string; contatoNome: string | null; contatoEmail: string | null; ativo: boolean; encerradoEm: string | null;
};
type Anexo = { id: string; nomeArquivo: string; descricao: string | null; tamanhoBytes: number; sha256: string };
type PerguntaCongelada = { id: string; grupo: string; texto: string; peso: number; critica: boolean; referencias: string[]; resposta: string | null; observacao: string | null };
type Conteudo = { foraDoPerfil?: { id: string; resposta: string; observacao: string | null }[]; perguntas: PerguntaCongelada[]; anexos: { nomeArquivo: string; sha256: string; tamanhoBytes: number; descricao: string | null }[]; pontuacao: number; sugestao: Resultado; fornecedor: { criticidade: Criticidade } };
type Aberta = {
  numero: number; status: "RASCUNHO" | "EM_ANALISE"; questionario: string; respostas: Respostas; perguntas: Pergunta[]; anexos: Anexo[];
  autores: string[]; souAutor: boolean; enviadaAlgumaVez: boolean; motivoDevolucao: string | null; enviadoEm: string | null; enviadoPor: string | null; conteudo: Conteudo | null; hash: string | null; hashConfere: boolean | null;
};
type Historico = { numero: number; pontuacao: number; sugestao: Resultado; resultado: Resultado; parecer: string; concluidoEm: string; concluidoPor: string | null; proximaAvaliacao: string; autoaprovacao: boolean; hash: string };
type Dados = {
  fornecedor: Fornecedor; riscos: { id: string; titulo: string }[]; controles: { id: string; nome: string }[]; reavaliacaoVencida: boolean;
  aberta: Aberta | null; historico: Historico[];
};
type Vista = { numero: number; conteudo: Conteudo; hash: string; hashConfere: boolean; resultado: Resultado; parecer: string };

const data = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");
const tamanho = (b: number) => (b > 1_048_576 ? `${(b / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const COR_RESPOSTA: Record<string, string> = { SIM: "text-emerald-300", PARCIAL: "text-amber-300", NAO: "text-red-300", NA: "text-slate-400" };

function PerguntasCongeladas({ conteudo }: { conteudo: Conteudo }) {
  return (
    <ul className="mt-3 divide-y divide-slate-800 text-sm">
      {conteudo.perguntas.map((p) => (
        <li key={p.id} className="py-2">
          <div className="flex items-start justify-between gap-3">
            <span className="text-slate-300"><span className="font-mono text-xs text-slate-500">{p.id}</span> {p.texto}{p.critica && <span className="ml-1 text-[11px] text-red-300">crítica</span>}</span>
            <span className={`whitespace-nowrap text-xs ${COR_RESPOSTA[p.resposta ?? ""] ?? "text-slate-500"}`}>{p.resposta ? ROTULO_RESPOSTA[p.resposta as keyof typeof ROTULO_RESPOSTA] : "—"}</span>
          </div>
          {p.observacao && <p className="mt-1 text-xs text-slate-500">{p.observacao}</p>}
        </li>
      ))}
      {(conteudo.foraDoPerfil ?? []).length > 0 && (
        <li className="py-2 text-xs text-amber-300">
          Respostas gravadas para perguntas fora do perfil atual do fornecedor (o perfil mudou depois de respondidas):{" "}
          {conteudo.foraDoPerfil!.map((r) => `${r.id} = ${ROTULO_RESPOSTA[r.resposta as keyof typeof ROTULO_RESPOSTA] ?? r.resposta}${r.observacao ? ` (${r.observacao})` : ""}`).join("; ")}.
        </li>
      )}
    </ul>
  );
}

export default function FornecedorPage() {
  const { id } = useParams<{ id: string }>();
  const { avisar, confirmar } = useDialogo();
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [respostas, setRespostas] = useState<Respostas>({});
  const [sujo, setSujo] = useState(false);
  const [conclusao, setConclusao] = useState<{ resultado: Resultado; parecer: string }>({ resultado: "NAO_APTO", parecer: "" });
  const [vista, setVista] = useState<Vista | null>(null);
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [descricaoAnexo, setDescricaoAnexo] = useState("");

  const carregar = useCallback(async () => {
    const j = await (await fetch(`/api/fornecedores/${id}`)).json();
    if (!j.success) throw new Error(j.message);
    return j.data as Dados;
  }, [id]);

  const recarregar = useCallback(async () => {
    try {
      const novo = await carregar();
      setD(novo);
      setRespostas(novo.aberta?.respostas ?? {});
      setSujo(false);
      if (novo.aberta?.conteudo) setConclusao({ resultado: novo.aberta.conteudo.sugestao, parecer: "" });
    } catch (e) {
      setErro(mensagemDeErro(e, "Erro ao carregar o fornecedor."));
    }
  }, [carregar]);

  useEffect(() => {
    let ativo = true;
    carregar()
      .then((novo) => {
        if (!ativo) return;
        setD(novo);
        setRespostas(novo.aberta?.respostas ?? {});
        if (novo.aberta?.conteudo) setConclusao({ resultado: novo.aberta.conteudo.sugestao, parecer: "" });
      })
      .catch((e) => { if (ativo) setErro(mensagemDeErro(e, "Erro ao carregar o fornecedor.")); });
    return () => { ativo = false; };
  }, [carregar]);

  const calculo = useMemo(() => (d?.aberta?.status === "RASCUNHO" ? calcular(d.aberta.questionario, d.fornecedor, respostas) : null), [d, respostas]);

  async function chamar(url: string, metodo: string, corpo: unknown, sucesso: string): Promise<boolean> {
    setOcupado(true);
    try {
      const r = await fetch(url, { method: metodo, headers: { "content-type": "application/json" }, body: corpo === undefined ? undefined : JSON.stringify(corpo) });
      const j = r.status === 204 ? { success: true } : await r.json();
      if (!j.success) throw new Error(j.message);
      avisar(sucesso, "sucesso");
      await recarregar();
      return true;
    } catch (e) {
      avisar(mensagemDeErro(e, "Não foi possível concluir a operação."), "erro");
      return false;
    } finally {
      setOcupado(false);
    }
  }

  async function salvarRespostas(): Promise<boolean> {
    const limpas = Object.fromEntries(Object.entries(respostas).map(([k, v]) => [k, v.observacao ? v : { resposta: v.resposta }]));
    return chamar(`/api/fornecedores/${id}/avaliacao`, "PUT", { respostas: limpas }, "Respostas salvas.");
  }

  async function enviar() {
    if (sujo && !(await salvarRespostas())) return;
    if (await confirmar({ titulo: "Enviar para análise?", mensagem: "As respostas e os anexos ficam congelados com hash. Outra pessoa (que não preencheu) conclui a avaliação; se precisar mudar algo, ela devolve ao rascunho." })) {
      await chamar(`/api/fornecedores/${id}/avaliacao/enviar`, "POST", {}, "Avaliação enviada para análise.");
    }
  }

  async function anexar() {
    if (!arquivo) return;
    setOcupado(true);
    try {
      const form = new FormData();
      form.append("arquivo", arquivo);
      if (descricaoAnexo.trim()) form.append("descricao", descricaoAnexo.trim());
      const j = await (await fetch(`/api/fornecedores/${id}/avaliacao/anexos`, { method: "POST", body: form })).json();
      if (!j.success) throw new Error(j.message);
      avisar("Anexo incluído.", "sucesso");
      setArquivo(null);
      setDescricaoAnexo("");
      await recarregar();
    } catch (e) {
      avisar(mensagemDeErro(e, "Erro ao anexar."), "erro");
    } finally {
      setOcupado(false);
    }
  }

  async function verAvaliacao(numero: number) {
    try {
      const j = await (await fetch(`/api/fornecedores/${id}/avaliacoes/${numero}`)).json();
      if (!j.success) throw new Error(j.message);
      setVista(j.data);
    } catch (e) {
      avisar(mensagemDeErro(e, "Erro ao abrir a avaliação."), "erro");
    }
  }

  if (erro) return <main className="mx-auto max-w-6xl p-6 text-sm text-red-300">{erro}</main>;
  if (!d) return <main className="mx-auto max-w-6xl p-6 text-sm text-slate-400">Carregando...</main>;
  const { fornecedor: f, aberta } = d;
  const ultima = d.historico[0] ?? null;
  const grupos = aberta ? [...new Set(aberta.perguntas.map((p) => p.grupo))] : [];

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <div>
        <Link href="/fornecedores" className="text-xs text-slate-400 hover:text-indigo-300">← Fornecedores</Link>
        <h1 className="mt-1 text-2xl font-semibold text-white">{f.nome}{!f.ativo && <span className="ml-2 text-sm font-normal text-slate-500">encerrado em {data(f.encerradoEm!)}</span>}</h1>
        <p className="text-sm text-slate-400">{f.documento && <span className="font-mono">{formatarCnpj(f.documento)} · </span>}{f.servico}</p>
        <p className="mt-1 text-xs text-slate-500">
          Criticidade <span className={COR_CRITICIDADE[f.criticidade]}>{ROTULO_CRITICIDADE[f.criticidade]}</span> · {[f.acessoSistemas && "acessa os nossos sistemas", f.dadosPessoais && (f.dadosSensiveis ? "trata dados pessoais sensíveis" : "trata dados pessoais"), f.dadosCartao && "trata dados de cartão"].filter(Boolean).join(" · ") || "sem acesso nem dados"} · responsável {f.responsavelEmail}
        </p>
        {(d.riscos.length > 0 || d.controles.length > 0) && (
          <p className="mt-1 flex flex-wrap gap-1 text-[11px]">
            {d.riscos.map((r) => <Link key={r.id} href="/riscos" className="rounded border border-slate-700 px-1.5 py-0.5 text-slate-300 hover:text-indigo-300">Risco: {r.titulo}</Link>)}
            {d.controles.map((c) => <Link key={c.id} href={`/controles/${c.id}`} className="rounded border border-slate-700 px-1.5 py-0.5 text-slate-300 hover:text-indigo-300">{c.nome}</Link>)}
          </p>
        )}
      </div>

      <section className="grid gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <p className="text-xs text-slate-400">Última avaliação</p>
          {ultima ? <><p className={`mt-1 text-xl font-semibold ${COR_RESULTADO[ultima.resultado]}`}>{ROTULO_RESULTADO[ultima.resultado]}</p><p className="text-xs text-slate-500">{ultima.pontuacao} pontos · concluída em {data(ultima.concluidoEm)} por {ultima.concluidoPor ?? "usuário removido"}{ultima.autoaprovacao && " (autoconclusão)"}</p></> : <p className="mt-1 text-xl font-semibold text-slate-500">Nunca avaliado</p>}
        </div>
        <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <p className="text-xs text-slate-400">Próxima avaliação</p>
          <p className={`mt-1 text-xl font-semibold ${d.reavaliacaoVencida ? "text-red-300" : "text-white"}`}>{ultima ? data(ultima.proximaAvaliacao) : f.ativo ? "Pendente" : "—"}</p>
          <p className="text-xs text-slate-500">{d.reavaliacaoVencida ? "Vencida: abra a avaliação." : f.ativo ? "No prazo." : "Fornecedor encerrado."}</p>
        </div>
        <div className="flex flex-col justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <p className="text-xs text-slate-400">Situação do cadastro</p>
          <button onClick={() => void chamar(`/api/fornecedores/${id}`, "PUT", { ativo: !f.ativo }, f.ativo ? "Fornecedor encerrado." : "Fornecedor reativado.")} disabled={ocupado} className="self-start rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800">{f.ativo ? "Encerrar fornecedor" : "Reativar fornecedor"}</button>
          <label className="text-xs text-slate-400">Criticidade
            <select value={f.criticidade} disabled={ocupado} onChange={(e) => void chamar(`/api/fornecedores/${id}`, "PUT", { criticidade: e.target.value }, "Criticidade atualizada.")} className="ml-2 rounded border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-slate-200">
              {CRITICIDADES.map((c) => <option key={c} value={c}>{ROTULO_CRITICIDADE[c]}</option>)}
            </select>
          </label>
        </div>
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-medium text-white">{aberta ? `Avaliação ${aberta.numero} · ${aberta.status === "RASCUNHO" ? "rascunho" : "em análise"}` : "Avaliação"}</h2>
          <div className="flex gap-2">
            {!aberta && f.ativo && <button onClick={() => void chamar(`/api/fornecedores/${id}/avaliacao`, "POST", { copiarDaUltima: true }, "Avaliação aberta.")} disabled={ocupado} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500">Abrir avaliação</button>}
            {aberta?.status === "RASCUNHO" && <>
              <button onClick={() => void salvarRespostas()} disabled={ocupado || !sujo} className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800 disabled:opacity-40">Salvar respostas</button>
              {!aberta.enviadaAlgumaVez && <button onClick={async () => { if (await confirmar({ titulo: "Descartar o rascunho?", mensagem: "As respostas e os anexos deste rascunho são apagados.", perigo: true })) await chamar(`/api/fornecedores/${id}/avaliacao`, "DELETE", undefined, "Rascunho descartado."); }} disabled={ocupado} className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-red-300 hover:bg-slate-800">Descartar</button>}
              <button onClick={() => void enviar()} disabled={ocupado || (calculo?.pendentes.length ?? 1) > 0} title={calculo?.pendentes.length ? `Faltam: ${calculo.pendentes.join(", ")}` : undefined} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40">Enviar para análise</button>
            </>}
          </div>
        </div>
        {!aberta && <p className="mt-2 text-xs text-slate-500">{f.ativo ? "Nenhuma avaliação aberta. A nova avaliação começa com as respostas da última, se houver." : "Fornecedor encerrado não é avaliado."}</p>}
        {aberta && <p className="mt-1 text-xs text-slate-500">Questionário {aberta.questionario} · autores: {aberta.autores.join(", ") || "—"}. Quem preencheu, editou, anexou, enviou ou mudou o perfil do fornecedor não conclui a avaliação.</p>}
        {aberta?.status === "RASCUNHO" && aberta.motivoDevolucao && <p className="mt-2 rounded-lg border border-amber-800/50 bg-amber-950/20 px-3 py-2 text-xs text-amber-200">Devolvida ao rascunho: {aberta.motivoDevolucao}</p>}

        {aberta?.status === "RASCUNHO" && calculo && (
          <>
            <div className="mt-3 flex flex-wrap gap-4 rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2 text-xs">
              <span className="text-slate-400">Pontuação parcial <b className="text-white">{calculo.pontuacao}</b></span>
              <span className="text-slate-400">Sugestão <b className={COR_RESULTADO[calculo.sugestao]}>{ROTULO_RESULTADO[calculo.sugestao]}</b></span>
              <span className={calculo.pendentes.length ? "text-amber-300" : "text-emerald-300"}>{calculo.pendentes.length ? `${calculo.pendentes.length} pergunta(s) sem resposta válida` : "Todas respondidas"}</span>
            </div>
            {grupos.map((g) => (
              <div key={g} className="mt-4">
                <h3 className="text-xs font-medium uppercase tracking-wide text-slate-500">{g}</h3>
                <ul className="mt-1 divide-y divide-slate-800">
                  {aberta.perguntas.filter((p) => p.grupo === g).map((p) => {
                    const r = respostas[p.id];
                    return (
                      <li key={p.id} className="py-3">
                        <p className="text-sm text-slate-200"><span className="font-mono text-xs text-slate-500">{p.id}</span> {p.texto}{p.critica && <span className="ml-1 text-[11px] text-red-300">crítica</span>}</p>
                        <p className="text-[11px] text-slate-600">{p.referencias.join(" · ")} · peso {p.peso}</p>
                        <div className="mt-1 flex flex-wrap gap-3">
                          {RESPOSTAS.filter((o) => !(o === "NA" && p.critica)).map((o) => (
                            <label key={o} className="flex items-center gap-1 text-xs text-slate-300">
                              <input type="radio" name={p.id} checked={r?.resposta === o} onChange={() => { setRespostas({ ...respostas, [p.id]: { resposta: o, observacao: r?.observacao } }); setSujo(true); }} />
                              {ROTULO_RESPOSTA[o]}
                            </label>
                          ))}
                        </div>
                        {r && r.resposta !== "SIM" && (
                          <input value={r.observacao ?? ""} maxLength={2000} onChange={(e) => { setRespostas({ ...respostas, [p.id]: { ...r, observacao: e.target.value } }); setSujo(true); }} placeholder="Observação obrigatória (o que falta, a evidência, o plano)" className="mt-2 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-slate-200" />
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            <div className="mt-4 rounded-lg border border-slate-800 p-3">
              <h3 className="text-xs font-medium uppercase tracking-wide text-slate-500">Evidências do fornecedor</h3>
              <ul className="mt-2 space-y-1 text-xs">
                {aberta.anexos.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span><a href={`/api/fornecedores/${id}/anexos/${a.id}`} className="text-indigo-300 hover:text-indigo-200">{a.nomeArquivo}</a> <span className="text-slate-500">· {tamanho(a.tamanhoBytes)}{a.descricao && ` · ${a.descricao}`}</span></span>
                    <button onClick={async () => { if (await confirmar({ titulo: "Remover o anexo?", mensagem: a.nomeArquivo, perigo: true })) await chamar(`/api/fornecedores/${id}/anexos/${a.id}`, "DELETE", undefined, "Anexo removido."); }} disabled={ocupado} className="text-red-300 hover:text-red-200">remover</button>
                  </li>
                ))}
                {aberta.anexos.length === 0 && <li className="text-slate-500">Nenhum anexo (ex.: relatório SOC 2, certificado ISO 27001, AOC PCI DSS, contrato).</li>}
              </ul>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <input type="file" onChange={(e) => setArquivo(e.target.files?.[0] ?? null)} className="text-xs text-slate-300" />
                <input value={descricaoAnexo} onChange={(e) => setDescricaoAnexo(e.target.value)} maxLength={500} placeholder="Descrição (opcional)" className="flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1 text-xs text-slate-200" />
                <button onClick={() => void anexar()} disabled={ocupado || !arquivo} className="rounded-lg border border-slate-700 px-3 py-1 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40">Anexar</button>
              </div>
            </div>
          </>
        )}

        {aberta?.status === "EM_ANALISE" && aberta.conteudo && (
          <>
            <div className="mt-3 flex flex-wrap gap-4 rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2 text-xs">
              <span className="text-slate-400">Enviada em {aberta.enviadoEm && data(aberta.enviadoEm)} por {aberta.enviadoPor ?? "usuário removido"}</span>
              <span className="text-slate-400">Pontuação <b className="text-white">{aberta.conteudo.pontuacao}</b></span>
              <span className="text-slate-400">Sugestão <b className={COR_RESULTADO[aberta.conteudo.sugestao]}>{ROTULO_RESULTADO[aberta.conteudo.sugestao]}</b></span>
              <span className={aberta.hashConfere ? "font-mono text-emerald-300" : "font-mono text-red-300"} title={aberta.hash ?? ""}>SHA-256 {aberta.hash?.slice(0, 16)}… {aberta.hashConfere ? "confere" : "NÃO confere"}</span>
            </div>
            <PerguntasCongeladas conteudo={aberta.conteudo} />
            {aberta.anexos.length > 0 && (
              <ul className="mt-2 space-y-1 text-xs">
                {aberta.anexos.map((a) => <li key={a.id}><a href={`/api/fornecedores/${id}/anexos/${a.id}`} className="text-indigo-300 hover:text-indigo-200">{a.nomeArquivo}</a> <span className="font-mono text-slate-600">{a.sha256.slice(0, 12)}…</span></li>)}
              </ul>
            )}
            <div className="mt-4 space-y-2 rounded-lg border border-slate-800 p-3">
              <h3 className="text-xs font-medium uppercase tracking-wide text-slate-500">Conclusão</h3>
              <div className="flex flex-wrap gap-3">
                {RESULTADOS.filter((r) => resultadoPermitido(r, aberta.conteudo!.sugestao)).map((r) => (
                  <label key={r} className="flex items-center gap-1 text-xs text-slate-300"><input type="radio" name="resultado" checked={conclusao.resultado === r} onChange={() => setConclusao({ ...conclusao, resultado: r })} />{ROTULO_RESULTADO[r]}</label>
                ))}
              </div>
              <p className="text-[11px] text-slate-500">O resultado não pode ser melhor que o calculado pelas respostas.</p>
              <textarea value={conclusao.parecer} onChange={(e) => setConclusao({ ...conclusao, parecer: e.target.value })} rows={3} maxLength={4000} placeholder="Parecer (o que sustenta o resultado, ressalvas e o que cobrar do fornecedor) ou o motivo da devolução" className="w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-sm text-slate-200" />
              <div className="flex flex-wrap justify-end gap-2">
                <button onClick={async () => {
                  if (await confirmar({ titulo: "Devolver ao rascunho?", mensagem: `O texto do campo acima vai como motivo da devolução: "${conclusao.parecer.trim()}"` })) {
                    await chamar(`/api/fornecedores/${id}/avaliacao/devolver`, "POST", { motivo: conclusao.parecer }, "Avaliação devolvida ao rascunho.");
                  }
                }} disabled={ocupado || conclusao.parecer.trim().length < 10} title="Escreva o motivo no campo acima" className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800 disabled:opacity-40">Devolver ao rascunho</button>
                <button onClick={() => void chamar(`/api/fornecedores/${id}/avaliacao/concluir`, "POST", { hash: aberta.hash, ...conclusao }, "Avaliação concluída.")} disabled={ocupado || aberta.souAutor || conclusao.parecer.trim().length < 10 || !aberta.hashConfere} title={aberta.souAutor ? "Você preencheu esta avaliação: outra pessoa conclui" : undefined} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40">Concluir avaliação</button>
              </div>
            </div>
          </>
        )}
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <h2 className="text-sm font-medium text-white">Avaliações concluídas</h2>
        {d.historico.length === 0 ? <p className="mt-2 text-xs text-slate-500">Nenhuma ainda.</p> : (
          <ul className="mt-2 divide-y divide-slate-800 text-sm">
            {d.historico.map((h) => (
              <li key={h.numero} className="py-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-slate-300"><b className="text-white">#{h.numero}</b> · <span className={COR_RESULTADO[h.resultado]}>{ROTULO_RESULTADO[h.resultado]}</span> · {h.pontuacao} pts · {data(h.concluidoEm)} por {h.concluidoPor ?? "usuário removido"}</span>
                  <button onClick={() => void verAvaliacao(h.numero)} className="text-xs text-indigo-300 hover:text-indigo-200">Ver respostas</button>
                </div>
                <p className="mt-1 text-xs text-slate-500">{h.parecer}</p>
              </li>
            ))}
          </ul>
        )}
        {vista && (
          <div className="mt-4 rounded-lg border border-slate-800 p-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-medium uppercase tracking-wide text-slate-500">Avaliação #{vista.numero} · <span className={vista.hashConfere ? "font-mono normal-case text-emerald-300" : "font-mono normal-case text-red-300"}>SHA-256 {vista.hash.slice(0, 16)}… {vista.hashConfere ? "confere" : "NÃO confere"}</span></h3>
              <button onClick={() => setVista(null)} className="text-xs text-slate-400 hover:text-slate-200">fechar</button>
            </div>
            <PerguntasCongeladas conteudo={vista.conteudo} />
          </div>
        )}
      </section>
    </main>
  );
}
