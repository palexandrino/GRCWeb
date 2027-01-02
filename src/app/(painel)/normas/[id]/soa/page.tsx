// src/app/(painel)/normas/[id]/soa/page.tsx
//
// Declaração de Aplicabilidade (SoA) da norma: decisão por requisito (aplicável ou excluído, com
// justificativa), situação calculada pelos controles mapeados e lacunas (análise de gap), versões
// aprovadas com hash e exportação em PDF e CSV. ADMIN e AUDITOR decidem; ADMIN aprova, e quem
// alterou decisões desde a última versão não aprova a nova.
"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useSession } from "next-auth/react";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { useDialogo } from "@/components/Dialogo";
import { Paginacao, usePaginacao } from "@/components/Paginacao";
import { mensagemDeErro } from "@/lib/erro";
import { ROTULO_SITUACAO, SITUACOES_SOA, type ConteudoSoa, type ItemVersaoSoa, type ResumoSoa, type SituacaoSoa } from "@/lib/soa";

type Item = {
  requisitoId: string;
  codigo: string;
  descricao: string;
  decisao: { aplicavel: boolean; justificativa: string; atualizadoEm: string; atualizadoPor: string | null } | null;
  situacao: SituacaoSoa;
  motivos: string[];
  controles: { id: string; nome: string; efetivo: boolean }[];
};
type Dados = {
  norma: { id: string; nome: string };
  itens: Item[];
  resumo: ResumoSoa;
  ultimaVersao: { numero: number; hash: string; aprovadoEm: string; aprovadoPor: string | null } | null;
  alteradosDesdeVersao: number;
  assinatura: string;
};
type Versao = { numero: number; hash: string; observacao: string | null; aprovadoEm: string; aprovadoPor: string | null };

const COR_SITUACAO: Record<SituacaoSoa, string> = {
  IMPLEMENTADO: "bg-emerald-950/60 text-emerald-300 border-emerald-800/60",
  PARCIAL: "bg-amber-950/60 text-amber-300 border-amber-800/60",
  NAO_IMPLEMENTADO: "bg-red-950/60 text-red-300 border-red-800/60",
  EXCLUIDO: "bg-slate-800 text-slate-400 border-slate-700",
  SEM_DECISAO: "bg-indigo-950/60 text-indigo-300 border-indigo-800/60",
};
const RGB_SITUACAO: Record<SituacaoSoa, [number, number, number]> = {
  IMPLEMENTADO: [16, 185, 129],
  PARCIAL: [245, 158, 11],
  NAO_IMPLEMENTADO: [239, 68, 68],
  EXCLUIDO: [100, 116, 139],
  SEM_DECISAO: [99, 102, 241],
};

const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });

/** PDF da declaração (rascunho atual ou versão aprovada), gerado no navegador. */
function gerarPdf(norma: string, itens: ItemVersaoSoa[], resumo: ResumoSoa, rodape: string, arquivo: string) {
  const doc = new jsPDF("l", "mm", "a4");
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, 297, 30, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("DECLARAÇÃO DE APLICABILIDADE", 12, 14);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(norma, 12, 22);
  doc.setTextColor(15, 23, 42);
  doc.setFontSize(9);
  const pct = resumo.percentualImplementado === null ? "—" : `${resumo.percentualImplementado}%`;
  doc.text(
    `Requisitos: ${resumo.total}  ·  Aplicáveis: ${resumo.aplicaveis}  ·  Implementados: ${resumo.IMPLEMENTADO} (${pct})  ·  Parciais: ${resumo.PARCIAL}  ·  Não implementados: ${resumo.NAO_IMPLEMENTADO}  ·  Excluídos: ${resumo.EXCLUIDO}  ·  Sem decisão: ${resumo.SEM_DECISAO}`,
    12,
    38,
  );
  autoTable(doc, {
    startY: 43,
    head: [["Código", "Requisito", "Aplicável", "Justificativa", "Situação", "Controles", "Lacunas"]],
    body: itens.map((i) => [i.codigo, i.descricao, i.situacao === "SEM_DECISAO" ? "—" : i.aplicavel ? "Sim" : "Não", i.justificativa, ROTULO_SITUACAO[i.situacao], i.controles.join("\n"), i.motivos.join("\n")]),
    styles: { fontSize: 7, cellPadding: 1.5, valign: "top" },
    headStyles: { fillColor: [30, 41, 59] },
    columnStyles: { 0: { cellWidth: 16 }, 1: { cellWidth: 52 }, 2: { cellWidth: 16 }, 3: { cellWidth: 60 }, 4: { cellWidth: 24 }, 5: { cellWidth: 45 } },
    didParseCell: (c) => {
      if (c.section === "body" && c.column.index === 4) {
        const situacao = itens.at(c.row.index)?.situacao;
        if (situacao) c.cell.styles.textColor = RGB_SITUACAO[situacao];
      }
    },
    didDrawPage: () => {
      doc.setFontSize(7);
      doc.setTextColor(100, 116, 139);
      doc.text(rodape, 12, 203);
    },
  });
  doc.save(arquivo);
}

export default function SoaPage() {
  const { id } = useParams<{ id: string }>();
  const { data: session } = useSession();
  const { confirmar, avisar } = useDialogo();
  const papel = session?.user?.role;
  const podeDecidir = papel === "ADMIN" || papel === "AUDITOR";
  const eAdmin = papel === "ADMIN";

  const [dados, setDados] = useState<Dados | null>(null);
  const [versoes, setVersoes] = useState<Versao[]>([]);
  const [erro, setErro] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<SituacaoSoa | "">("");
  const [editando, setEditando] = useState<Item | null>(null);
  const [form, setForm] = useState({ aplicavel: true, justificativa: "" });
  const [salvando, setSalvando] = useState(false);
  const [aprovando, setAprovando] = useState(false);

  // Busca sem mexer no estado: o efeito e as ações aplicam o resultado.
  const buscar = useCallback(async (): Promise<{ dados: Dados; versoes: Versao[] }> => {
    const [r1, r2] = await Promise.all([fetch(`/api/normas/${id}/soa`), fetch(`/api/normas/${id}/soa/versoes`)]);
    const j1 = await r1.json();
    const j2 = await r2.json();
    if (!j1.success) throw new Error(j1.message);
    return { dados: j1.data, versoes: j2.success ? j2.data : [] };
  }, [id]);

  const carregar = useCallback(async () => {
    try {
      const r = await buscar();
      setDados(r.dados);
      setVersoes(r.versoes);
    } catch (e) {
      setErro(mensagemDeErro(e, "Erro ao carregar a Declaração de Aplicabilidade."));
    }
  }, [buscar]);

  useEffect(() => {
    let ativo = true;
    buscar()
      .then((r) => { if (ativo) { setDados(r.dados); setVersoes(r.versoes); } })
      .catch((e) => { if (ativo) setErro(mensagemDeErro(e, "Erro ao carregar a Declaração de Aplicabilidade.")); });
    return () => { ativo = false; };
  }, [buscar]);

  const filtrados = useMemo(() => (dados?.itens ?? []).filter((i) => !filtro || i.situacao === filtro), [dados, filtro]);
  const { termo, setTermo, pagina, setPagina, totalPaginas, itensDaPagina, totalFiltrado } = usePaginacao(filtrados, (i) => [i.codigo, i.descricao, i.decisao?.justificativa, ...i.controles.map((c) => c.nome)], 25);

  function abrirDecisao(item: Item) {
    setEditando(item);
    setForm({ aplicavel: item.decisao?.aplicavel ?? true, justificativa: item.decisao?.justificativa ?? "" });
  }

  async function salvarDecisao() {
    if (!editando) return;
    setSalvando(true);
    try {
      const r = await fetch(`/api/normas/${id}/soa/${editando.requisitoId}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(form) });
      const j = await r.json();
      if (!j.success) throw new Error(j.message);
      setEditando(null);
      avisar(`Decisão do requisito ${editando.codigo} salva.`, "sucesso");
      await carregar();
    } catch (e) {
      avisar(mensagemDeErro(e, "Erro ao salvar a decisão."), "erro");
    } finally {
      setSalvando(false);
    }
  }

  async function aprovar() {
    if (!dados) return;
    const ok = await confirmar({
      titulo: `Aprovar a versão ${(dados.ultimaVersao?.numero ?? 0) + 1}?`,
      mensagem: "O conteúdo que está na tela fica congelado, com hash SHA-256, e não pode mais ser alterado nem apagado. Se alguém mudar a declaração antes, a aprovação é recusada. Quem alterou a declaração desde a última versão não pode aprovar.",
    });
    if (!ok) return;
    setAprovando(true);
    try {
      // A assinatura do que está na tela: se a declaração mudou desde o carregamento, o servidor recusa.
      const r = await fetch(`/api/normas/${id}/soa/versoes`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ assinatura: dados.assinatura }) });
      const j = await r.json();
      if (!j.success) {
        if (r.status === 409) await carregar();
        throw new Error(j.message);
      }
      avisar(`Versão ${j.data.numero} aprovada.`, "sucesso");
      await carregar();
    } catch (e) {
      avisar(mensagemDeErro(e, "Erro ao aprovar a versão."), "erro");
    } finally {
      setAprovando(false);
    }
  }

  function pdfRascunho() {
    if (!dados) return;
    const itens: ItemVersaoSoa[] = dados.itens.map((i) => ({ codigo: i.codigo, descricao: i.descricao, aplicavel: i.decisao?.aplicavel ?? false, justificativa: i.decisao?.justificativa ?? "", situacao: i.situacao, motivos: i.motivos, controles: i.controles.map((c) => c.nome) }));
    gerarPdf(dados.norma.nome, itens, dados.resumo, `Rascunho gerado em ${new Date().toLocaleString("pt-BR")} — não aprovado.`, "SoA-rascunho.pdf");
  }

  async function pdfVersao(numero: number) {
    try {
      const r = await fetch(`/api/normas/${id}/soa/versoes/${numero}`);
      const j = await r.json();
      if (!j.success) throw new Error(j.message);
      const c: ConteudoSoa = j.data.conteudo;
      // Versão que não confere com o hash não vira PDF com cara de íntegra.
      if (!j.data.integra) {
        avisar("O conteúdo desta versão não confere com o hash gravado. PDF não gerado.", "erro");
        return;
      }
      gerarPdf(c.norma.nome, c.itens, c.resumo, `Versão ${c.numero} aprovada em ${dataHora(c.aprovadoEm)} por ${c.aprovadoPor}. SHA-256: ${j.data.hash}`, `SoA-v${c.numero}.pdf`);
    } catch (e) {
      avisar(mensagemDeErro(e, "Erro ao gerar o PDF."), "erro");
    }
  }

  if (erro) return <main className="p-8 text-red-300">{erro}</main>;
  if (!dados) return <main className="p-8 text-slate-400">Carregando...</main>;
  const { resumo, ultimaVersao } = dados;

  const cartoes: [string, string | number, string][] = [
    ["Aplicáveis", resumo.aplicaveis, "text-slate-100"],
    ["Implementados", resumo.percentualImplementado === null ? "—" : `${resumo.IMPLEMENTADO} (${resumo.percentualImplementado}%)`, "text-emerald-300"],
    ["Parciais", resumo.PARCIAL, "text-amber-300"],
    ["Não implementados", resumo.NAO_IMPLEMENTADO, "text-red-300"],
    ["Excluídos", resumo.EXCLUIDO, "text-slate-400"],
    ["Sem decisão", resumo.SEM_DECISAO, "text-indigo-300"],
  ];

  return (
    <main className="mx-auto max-w-7xl space-y-6 p-6">
      <div>
        <Link href="/normas" className="text-xs text-slate-400 hover:text-indigo-300">← Normas</Link>
        <h1 className="mt-1 text-2xl font-semibold text-white">Declaração de Aplicabilidade</h1>
        <p className="text-sm text-slate-400">{dados.norma.nome} · {resumo.total} requisito(s). A situação sai dos controles mapeados; a decisão e a justificativa são de quem gere a norma.</p>
      </div>

      <section className="grid grid-cols-2 gap-3 md:grid-cols-6">
        {cartoes.map(([rotulo, valor, cor]) => (
          <div key={rotulo} className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
            <p className="text-xs text-slate-400">{rotulo}</p>
            <p className={`mt-1 text-xl font-semibold tabular-nums ${cor}`}>{valor}</p>
          </div>
        ))}
      </section>

      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <div className="text-sm">
          {ultimaVersao ? (
            <p className="text-slate-300">
              Versão aprovada <b className="text-white">{ultimaVersao.numero}</b> em {dataHora(ultimaVersao.aprovadoEm)} por {ultimaVersao.aprovadoPor ?? "usuário removido"} ·{" "}
              <span className="font-mono text-xs text-slate-500" title={ultimaVersao.hash}>SHA-256 {ultimaVersao.hash.slice(0, 12)}…</span>
            </p>
          ) : (
            <p className="text-slate-300">Nenhuma versão aprovada ainda.</p>
          )}
          {dados.alteradosDesdeVersao > 0 && <p className="text-xs text-amber-300">{dados.alteradosDesdeVersao} decisão(ões) alterada(s) desde a última versão.</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={pdfRascunho} className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800">PDF (atual)</button>
          <a href={`/api/normas/${id}/soa/csv`} className="rounded-lg border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:bg-slate-800">Excel/CSV (atual)</a>
          {eAdmin && (
            <button onClick={aprovar} disabled={aprovando || resumo.SEM_DECISAO > 0} title={resumo.SEM_DECISAO > 0 ? "Decida todos os requisitos antes de aprovar" : undefined} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40">
              {aprovando ? "Aprovando..." : "Aprovar nova versão"}
            </button>
          )}
        </div>
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60">
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-800 p-4">
          <input value={termo} onChange={(e) => setTermo(e.target.value)} placeholder="Buscar código, requisito, justificativa ou controle" className="min-w-64 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200" />
          <select value={filtro} onChange={(e) => { setFiltro(e.target.value as SituacaoSoa | ""); setPagina(1); }} className="rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200">
            <option value="">Todas as situações</option>
            {SITUACOES_SOA.map((s) => <option key={s} value={s}>{ROTULO_SITUACAO[s]}</option>)}
          </select>
          <span className="text-xs text-slate-500">{totalFiltrado} requisito(s)</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500">
                <th className="px-4 py-2 font-normal">Código</th>
                <th className="px-4 py-2 font-normal">Requisito</th>
                <th className="px-4 py-2 font-normal">Decisão e justificativa</th>
                <th className="px-4 py-2 font-normal">Situação</th>
                <th className="px-4 py-2 font-normal">Controles e lacunas</th>
                {podeDecidir && <th className="px-4 py-2" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {itensDaPagina.map((i) => (
                <tr key={i.requisitoId} className="align-top">
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-slate-300">{i.codigo}</td>
                  <td className="max-w-xs px-4 py-3 text-slate-200">{i.descricao}</td>
                  <td className="max-w-sm px-4 py-3">
                    {i.decisao ? (
                      <>
                        <p className={i.decisao.aplicavel ? "text-slate-200" : "text-slate-400"}>{i.decisao.aplicavel ? "Aplicável" : "Excluído"}</p>
                        <p className="mt-0.5 text-xs text-slate-400">{i.decisao.justificativa}</p>
                        <p className="mt-1 text-[11px] text-slate-600">{i.decisao.atualizadoPor ?? "usuário removido"} · {dataHora(i.decisao.atualizadoEm)}</p>
                      </>
                    ) : (
                      <span className="text-xs text-slate-500">—</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">
                    <span className={`rounded-full border px-2 py-0.5 text-xs ${COR_SITUACAO[i.situacao]}`}>{ROTULO_SITUACAO[i.situacao]}</span>
                  </td>
                  <td className="max-w-sm px-4 py-3">
                    <div className="flex flex-wrap gap-1">
                      {i.controles.map((c) => (
                        <Link key={c.id} href={`/controles/${c.id}`} className={`rounded border px-1.5 py-0.5 text-[11px] ${c.efetivo ? "border-emerald-800/60 text-emerald-300" : "border-amber-800/60 text-amber-300"}`}>{c.nome}</Link>
                      ))}
                    </div>
                    {i.motivos.length > 0 && i.situacao !== "SEM_DECISAO" && (
                      <ul className="mt-1 list-disc pl-4 text-[11px] text-slate-400">{i.motivos.map((m) => <li key={m}>{m}</li>)}</ul>
                    )}
                  </td>
                  {podeDecidir && (
                    <td className="px-4 py-3 text-right">
                      <button onClick={() => abrirDecisao(i)} className="text-xs text-indigo-300 hover:text-indigo-200">{i.decisao ? "Alterar" : "Decidir"}</button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="p-4"><Paginacao pagina={pagina} totalPaginas={totalPaginas} aoMudar={setPagina} /></div>
      </section>

      <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-4">
        <h2 className="text-sm font-medium text-white">Versões aprovadas</h2>
        {versoes.length === 0 ? (
          <p className="mt-2 text-xs text-slate-500">Nenhuma ainda. A aprovação congela o conteúdo com hash SHA-256; o banco recusa alterar ou apagar uma versão.</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-800 text-sm">
            {versoes.map((v) => (
              <li key={v.numero} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="text-slate-300">
                  Versão <b className="text-white">{v.numero}</b> · {dataHora(v.aprovadoEm)} · {v.aprovadoPor ?? "usuário removido"}
                  {v.observacao ? <span className="text-slate-500"> · {v.observacao}</span> : null}
                  <span className="ml-2 font-mono text-[11px] text-slate-600" title={v.hash}>{v.hash.slice(0, 12)}…</span>
                </span>
                <span className="flex gap-2">
                  <button onClick={() => void pdfVersao(v.numero)} className="text-xs text-indigo-300 hover:text-indigo-200">PDF</button>
                  <a href={`/api/normas/${id}/soa/csv?versao=${v.numero}`} className="text-xs text-indigo-300 hover:text-indigo-200">Excel/CSV</a>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {editando && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg rounded-xl border border-slate-700 bg-slate-900 p-5">
            <h3 className="text-base font-semibold text-white">{editando.codigo}</h3>
            <p className="mt-1 text-sm text-slate-400">{editando.descricao}</p>
            <div className="mt-4 flex gap-4 text-sm text-slate-200">
              <label className="flex items-center gap-2"><input type="radio" checked={form.aplicavel} onChange={() => setForm((f) => ({ ...f, aplicavel: true }))} /> Aplicável</label>
              <label className="flex items-center gap-2"><input type="radio" checked={!form.aplicavel} onChange={() => setForm((f) => ({ ...f, aplicavel: false }))} /> Excluído</label>
            </div>
            <label className="mt-4 block text-xs text-slate-400">
              Justificativa {form.aplicavel ? "da inclusão" : "da exclusão"} (obrigatória, 10 a 2000 caracteres)
              <textarea value={form.justificativa} onChange={(e) => setForm((f) => ({ ...f, justificativa: e.target.value }))} rows={5} maxLength={2000} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-sm text-slate-200" />
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <button onClick={() => setEditando(null)} className="rounded-lg px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800">Cancelar</button>
              <button onClick={() => void salvarDecisao()} disabled={salvando || form.justificativa.trim().length < 10} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40">{salvando ? "Salvando..." : "Salvar decisão"}</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
