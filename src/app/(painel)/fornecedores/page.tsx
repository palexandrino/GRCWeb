// src/app/(painel)/fornecedores/page.tsx
//
// Riscos de fornecedores (TPRM): criticidade, dados tratados, última avaliação e reavaliação vencida.
// Só ADMIN e AUDITOR (a API recusa os demais).
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useDialogo } from "@/components/Dialogo";
import { Paginacao, usePaginacao } from "@/components/Paginacao";
import { mensagemDeErro } from "@/lib/erro";
import { COR_CRITICIDADE, COR_RESULTADO, CRITICIDADES, formatarCnpj, ROTULO_CRITICIDADE, ROTULO_RESULTADO, type Criticidade, type Resultado } from "@/lib/fornecedores";

type Linha = {
  id: string;
  nome: string;
  documento: string | null;
  servico: string;
  criticidade: Criticidade;
  ativo: boolean;
  dadosPessoais: boolean;
  dadosSensiveis: boolean;
  dadosCartao: boolean;
  acessoSistemas: boolean;
  ultima: { numero: number; resultado: Resultado; pontuacao: number; concluidoEm: string; proximaAvaliacao: string } | null;
  aberta: { numero: number; status: string } | null;
  reavaliacaoVencida: boolean;
};

const data = (iso: string) => new Date(iso).toLocaleDateString("pt-BR");
const FORM_VAZIO = { nome: "", documento: "", servico: "", criticidade: "MEDIA" as Criticidade, responsavelEmail: "", acessoSistemas: false, dadosPessoais: false, dadosSensiveis: false, dadosCartao: false };

export default function FornecedoresPage() {
  const { avisar } = useDialogo();
  const router = useRouter();
  const [linhas, setLinhas] = useState<Linha[]>([]);
  const [carregando, setCarregando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const [criando, setCriando] = useState(false);
  const [form, setForm] = useState(FORM_VAZIO);
  const [salvando, setSalvando] = useState(false);

  const buscar = useCallback(async (): Promise<Linha[]> => {
    const j = await (await fetch("/api/fornecedores")).json();
    if (!j.success) throw new Error(j.message);
    return j.data;
  }, []);

  useEffect(() => {
    let ativo = true;
    buscar()
      .then((d) => { if (ativo) { setLinhas(d); setCarregando(false); } })
      .catch((e) => { if (ativo) { setErro(mensagemDeErro(e, "Erro ao carregar os fornecedores.")); setCarregando(false); } });
    return () => { ativo = false; };
  }, [buscar]);

  const { termo, setTermo, pagina, setPagina, totalPaginas, itensDaPagina } = usePaginacao(linhas, (l) => [l.nome, l.documento, l.servico], 20);
  const vencidas = linhas.filter((l) => l.reavaliacaoVencida).length;

  async function criar() {
    setSalvando(true);
    try {
      const r = await fetch("/api/fornecedores", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...form, documento: form.documento || null }) });
      const j = await r.json();
      if (!j.success) throw new Error(j.message);
      avisar(`Fornecedor ${j.data.nome} cadastrado. Abra a primeira avaliação.`, "sucesso");
      router.push(`/fornecedores/${j.data.id}`);
    } catch (e) {
      avisar(mensagemDeErro(e, "Erro ao cadastrar o fornecedor."), "erro");
    } finally {
      setSalvando(false);
    }
  }

  const caixa = (campo: "acessoSistemas" | "dadosPessoais" | "dadosSensiveis" | "dadosCartao", rotulo: string) => (
    <label className="flex items-center gap-2 text-xs text-slate-300">
      <input type="checkbox" checked={form[campo]} onChange={(e) => setForm({ ...form, [campo]: e.target.checked, ...(campo === "dadosSensiveis" && e.target.checked && { dadosPessoais: true }), ...(campo === "dadosPessoais" && !e.target.checked && { dadosSensiveis: false }) })} />
      {rotulo}
    </label>
  );

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-white">Fornecedores</h1>
          <p className="text-sm text-slate-400">Riscos de terceiros: questionário pelo perfil do fornecedor, evidências, avaliação concluída por quem não a preencheu e reavaliação pela criticidade.</p>
        </div>
        {!criando && <button onClick={() => setCriando(true)} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500">Novo fornecedor</button>}
      </div>

      {vencidas > 0 && (
        <div className="rounded-xl border border-red-900/50 bg-red-950/20 px-4 py-3 text-sm text-red-200">
          {vencidas === 1 ? "Um fornecedor ativo está" : `${vencidas} fornecedores ativos estão`} sem avaliação concluída ou com a reavaliação vencida.
        </div>
      )}

      {criando && (
        <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-900/60 p-4">
          <h2 className="text-sm font-medium text-white">Novo fornecedor</h2>
          <div className="grid gap-3 md:grid-cols-4">
            <label className="text-xs text-slate-400 md:col-span-2">Nome<input value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200" /></label>
            <label className="text-xs text-slate-400">CNPJ (opcional, aceita o alfanumérico)<input value={form.documento} onChange={(e) => setForm({ ...form, documento: e.target.value })} placeholder="12.ABC.345/01DE-35" className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 font-mono text-sm text-slate-200" /></label>
            <label className="text-xs text-slate-400">Criticidade
              <select value={form.criticidade} onChange={(e) => setForm({ ...form, criticidade: e.target.value as Criticidade })} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200">
                {CRITICIDADES.map((c) => <option key={c} value={c}>{ROTULO_CRITICIDADE[c]}</option>)}
              </select>
            </label>
            <label className="text-xs text-slate-400 md:col-span-3">Serviço prestado<input value={form.servico} onChange={(e) => setForm({ ...form, servico: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200" /></label>
            <label className="text-xs text-slate-400">Responsável interno (e-mail)<input type="email" value={form.responsavelEmail} onChange={(e) => setForm({ ...form, responsavelEmail: e.target.value })} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200" /></label>
          </div>
          <div className="flex flex-wrap gap-4">
            {caixa("acessoSistemas", "Acessa os nossos sistemas")}
            {caixa("dadosPessoais", "Trata dados pessoais")}
            {caixa("dadosSensiveis", "Trata dados pessoais sensíveis")}
            {caixa("dadosCartao", "Trata dados de cartão (PCI DSS)")}
          </div>
          <p className="text-xs text-slate-500">O perfil decide as perguntas do questionário. Reavaliação: crítica a cada 180 dias, alta 365, média 730 e baixa 1095 (menos, se houver ressalvas ou inaptidão).</p>
          <div className="flex justify-end gap-2">
            <button onClick={() => { setCriando(false); setForm(FORM_VAZIO); }} className="rounded-lg px-3 py-1.5 text-sm text-slate-300 hover:bg-slate-800">Cancelar</button>
            <button onClick={() => void criar()} disabled={salvando || form.nome.trim().length < 2 || form.servico.trim().length < 3 || !form.responsavelEmail.includes("@")} className="rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-40">{salvando ? "Salvando..." : "Cadastrar"}</button>
          </div>
        </section>
      )}

      <section className="rounded-xl border border-slate-800 bg-slate-900/60">
        <div className="border-b border-slate-800 p-4"><input value={termo} onChange={(e) => setTermo(e.target.value)} placeholder="Buscar por nome, CNPJ ou serviço" className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-slate-200" /></div>
        {carregando ? <p className="p-4 text-sm text-slate-400">Carregando...</p> : erro ? <p className="p-4 text-sm text-red-300">{erro}</p> : linhas.length === 0 ? <p className="p-4 text-sm text-slate-500">Nenhum fornecedor cadastrado.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500">
                  <th className="px-4 py-2 font-normal">Fornecedor</th>
                  <th className="px-4 py-2 font-normal">Criticidade</th>
                  <th className="px-4 py-2 font-normal">Perfil</th>
                  <th className="px-4 py-2 font-normal">Última avaliação</th>
                  <th className="px-4 py-2 font-normal">Próxima</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {itensDaPagina.map((l) => (
                  <tr key={l.id} className={l.ativo ? "" : "opacity-50"}>
                    <td className="px-4 py-3">
                      <Link href={`/fornecedores/${l.id}`} className="text-slate-100 hover:text-indigo-300">{l.nome}</Link>
                      {!l.ativo && <span className="ml-2 text-[11px] text-slate-500">encerrado</span>}
                      {l.aberta && <span className="ml-2 rounded-full border border-indigo-800/60 px-2 py-0.5 text-[11px] text-indigo-300">avaliação {l.aberta.numero} {l.aberta.status === "EM_ANALISE" ? "em análise" : "em rascunho"}</span>}
                      <div className="text-xs text-slate-500">{l.documento ? <span className="font-mono">{formatarCnpj(l.documento)} · </span> : null}{l.servico}</div>
                    </td>
                    <td className={`whitespace-nowrap px-4 py-3 ${COR_CRITICIDADE[l.criticidade]}`}>{ROTULO_CRITICIDADE[l.criticidade]}</td>
                    <td className="px-4 py-3 text-xs text-slate-400">{[l.acessoSistemas && "acesso", l.dadosPessoais && (l.dadosSensiveis ? "dados sensíveis" : "dados pessoais"), l.dadosCartao && "cartão"].filter(Boolean).join(" · ") || "—"}</td>
                    <td className="whitespace-nowrap px-4 py-3">{l.ultima ? <span className={COR_RESULTADO[l.ultima.resultado]}>{ROTULO_RESULTADO[l.ultima.resultado]} · {l.ultima.pontuacao} pts · {data(l.ultima.concluidoEm)}</span> : <span className="text-slate-500">nunca avaliado</span>}</td>
                    <td className={`whitespace-nowrap px-4 py-3 ${l.reavaliacaoVencida ? "text-red-300" : "text-slate-300"}`}>{l.ultima ? `${data(l.ultima.proximaAvaliacao)}${l.reavaliacaoVencida ? " (vencida)" : ""}` : l.ativo ? "pendente" : "—"}</td>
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
