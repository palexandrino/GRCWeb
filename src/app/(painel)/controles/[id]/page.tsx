// src/app/(painel)/controles/[id]/page.tsx
//
// Detalhe do controle: situação, último teste, achados abertos, riscos que mitiga e linha do tempo
// com tudo o que aconteceu (evidências, testes, achados, ações). AUDITOR e ADMIN registram testes.
"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useSession } from "next-auth/react";
import { useDialogo } from "@/components/Dialogo";
import { METODOS_TESTE, SEVERIDADES, type EventoLinhaDoTempo } from "@/lib/achados";
import { mensagemDeErro } from "@/lib/erro";
import IndicadoresGovernorWeb, { type Indicador } from "@/components/IndicadoresGovernorWeb";

type Teste = {
  id: string;
  resultado: string;
  metodo: string;
  periodoInicio: string;
  periodoFim: string;
  procedimento: string;
  amostra: string | null;
  conclusao: string;
  criadoEm: string;
  executadoPor: { nome: string } | null;
  evidencia: { id: string; nomeArquivo: string } | null;
};

type Detalhe = {
  controle: {
    id: string;
    nome: string;
    descricao: string | null;
    responsavelEmail: string;
    periodicidadeDias: number;
    proximaRevisao: string;
    controlesRequisitos: { requisito: { id: string; codigo: string; norma: { nome: string } } }[];
  };
  ultimoTeste: Teste | null;
  testes: Teste[];
  achadosAbertos: { id: string; titulo: string; severidade: string; prazo: string; status: string }[];
  evidenciasAprovadas: { id: string; nomeArquivo: string; status: string }[];
  riscos: { id: string; titulo: string }[];
  indicadores: Indicador[];
  divergencia: boolean;
  eventos: EventoLinhaDoTempo[];
};

const ROTULO_RESULTADO: Record<string, string> = { PASSOU: "Passou", FALHOU: "Falhou", NAO_TESTADO: "Não testado" };
const COR_RESULTADO: Record<string, string> = {
  PASSOU: "bg-emerald-950/60 text-emerald-300 border-emerald-800/60",
  FALHOU: "bg-red-950/60 text-red-300 border-red-800/60",
  NAO_TESTADO: "bg-amber-950/60 text-amber-300 border-amber-800/60",
};
const ROTULO_METODO: Record<string, string> = { INSPECAO: "Inspeção", OBSERVACAO: "Observação", REEXECUCAO: "Reexecução", INDAGACAO: "Indagação" };
const ROTULO_SEVERIDADE: Record<string, string> = { BAIXA: "Baixa", MEDIA: "Média", ALTA: "Alta", CRITICA: "Crítica" };
const COR_TOM: Record<EventoLinhaDoTempo["tom"], string> = {
  neutro: "bg-slate-500",
  sucesso: "bg-emerald-500",
  alerta: "bg-amber-500",
  erro: "bg-red-500",
};

const data = (s: string) => new Date(s).toLocaleDateString("pt-BR");
const dataHora = (s: string) => new Date(s).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const hojeMenos = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString().slice(0, 10);

const campo = "w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-teal-600";
const rotulo = "block text-xs font-medium text-slate-400 mb-1";

const FORM_TESTE = {
  resultado: "PASSOU",
  metodo: "INSPECAO",
  periodoInicio: hojeMenos(90),
  periodoFim: hojeMenos(0),
  procedimento: "",
  amostra: "",
  conclusao: "",
  evidenciaId: "",
  severidadeAchado: "MEDIA",
};

export default function DetalheControlePage() {
  const { id } = useParams<{ id: string }>();
  const { data: session } = useSession();
  const { avisar } = useDialogo();
  const podeTestar = session?.user?.role === "ADMIN" || session?.user?.role === "AUDITOR";

  const [detalhe, setDetalhe] = useState<Detalhe | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [formAberto, setFormAberto] = useState(false);
  const [form, setForm] = useState(FORM_TESTE);
  const [salvando, setSalvando] = useState(false);
  const [testeAberto, setTesteAberto] = useState<Teste | null>(null);
  // Momento da última carga: comparações de prazo não chamam Date.now() durante a renderização
  const [agora, setAgora] = useState(0);

  const carregar = useCallback(async () => {
    const res = await fetch(`/api/controles/${id}/linha-do-tempo`);
    const json = await res.json();
    if (!json.success) throw new Error(json.message);
    return json.data as Detalhe;
  }, [id]);

  useEffect(() => {
    let ativo = true;
    carregar()
      .then((d) => { if (ativo) { setDetalhe(d); setAgora(Date.now()); } })
      .catch((e) => { if (ativo) setErro(mensagemDeErro(e, "Erro ao carregar o controle.")); });
    return () => { ativo = false; };
  }, [carregar]);

  async function registrarTeste(e: React.FormEvent) {
    e.preventDefault();
    setSalvando(true);
    try {
      const res = await fetch(`/api/controles/${id}/testes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          resultado: form.resultado,
          metodo: form.metodo,
          periodoInicio: form.periodoInicio,
          periodoFim: form.periodoFim,
          procedimento: form.procedimento,
          amostra: form.amostra || null,
          conclusao: form.conclusao,
          evidenciaId: form.evidenciaId || null,
          severidadeAchado: form.resultado === "FALHOU" ? form.severidadeAchado : undefined,
        }),
      });
      const json = await res.json();
      if (!json.success) throw new Error(json.message);
      setFormAberto(false);
      setDetalhe(await carregar());
      setAgora(Date.now());
      avisar(form.resultado === "FALHOU" ? "Teste registrado e achado aberto." : "Teste registrado.", "sucesso");
    } catch (err) {
      avisar(mensagemDeErro(err, "Erro ao registrar o teste."), "erro");
    } finally {
      setSalvando(false);
    }
  }

  if (erro) {
    return (
      <main className="max-w-5xl mx-auto px-6 py-10">
        <p className="text-sm text-red-400">{erro}</p>
        <Link href="/controles" className="text-sm text-teal-400 hover:underline">← Voltar para os controles</Link>
      </main>
    );
  }
  if (!detalhe) return <main className="max-w-5xl mx-auto px-6 py-10 text-sm text-slate-500">Carregando...</main>;

  const { controle, ultimoTeste, achadosAbertos, riscos, eventos } = detalhe;
  const vencido = new Date(controle.proximaRevisao).getTime() < agora;

  return (
    <main className="max-w-5xl mx-auto px-6 py-10 space-y-8">
      <div>
        <Link href="/controles" className="text-xs text-slate-500 hover:text-teal-400">← Controles</Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white">{controle.nome}</h1>
            {controle.descricao && <p className="text-sm text-slate-400 mt-1 max-w-3xl">{controle.descricao}</p>}
            <p className="text-xs text-slate-500 mt-2">
              {controle.responsavelEmail} · revisão a cada {controle.periodicidadeDias} dias ·{" "}
              <span className={vencido ? "text-red-400 font-semibold" : ""}>próxima em {data(controle.proximaRevisao)}{vencido ? " (vencido)" : ""}</span>
            </p>
            {controle.controlesRequisitos.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-3">
                {controle.controlesRequisitos.map((cr) => (
                  <span key={cr.requisito.id} className="text-[10px] px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-slate-300">
                    <span className="text-indigo-400 font-bold">{cr.requisito.norma.nome}</span> {cr.requisito.codigo}
                  </span>
                ))}
              </div>
            )}
          </div>
          {podeTestar && (
            <button onClick={() => { setForm(FORM_TESTE); setFormAberto(true); }} className="rounded-xl bg-teal-600 hover:bg-teal-500 px-4 py-2 text-sm font-semibold text-white cursor-pointer">
              + Registrar teste
            </button>
          )}
        </div>
      </div>

      {/* RESUMO */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 uppercase tracking-wider">Último teste</p>
          {ultimoTeste ? (
            <button onClick={() => setTesteAberto(ultimoTeste)} className="mt-2 text-left cursor-pointer">
              <span className={`inline-block rounded border px-2 py-0.5 text-xs font-semibold ${COR_RESULTADO[ultimoTeste.resultado]}`}>{ROTULO_RESULTADO[ultimoTeste.resultado]}</span>
              <p className="text-xs text-slate-400 mt-1">{data(ultimoTeste.criadoEm)} · {ROTULO_METODO[ultimoTeste.metodo]}</p>
            </button>
          ) : (
            <p className="text-sm text-slate-500 mt-2">Nunca testado. Ter evidência não prova que o controle funciona.</p>
          )}
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 uppercase tracking-wider">Achados abertos</p>
          {achadosAbertos.length === 0 ? (
            <p className="text-sm text-slate-500 mt-2">Nenhum.</p>
          ) : (
            <ul className="mt-2 space-y-1">
              {achadosAbertos.map((a) => (
                <li key={a.id} className="text-xs">
                  <Link href={`/achados?id=${a.id}`} className="text-amber-300 hover:underline">{a.titulo}</Link>
                  <span className={`ml-1 ${new Date(a.prazo).getTime() < agora ? "text-red-400" : "text-slate-500"}`}>
                    · {ROTULO_SEVERIDADE[a.severidade]} · prazo {data(a.prazo)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-4">
          <p className="text-xs text-slate-500 uppercase tracking-wider">Riscos que mitiga</p>
          {riscos.length === 0 ? (
            <p className="text-sm text-slate-500 mt-2">Nenhum risco vinculado.</p>
          ) : (
            <ul className="mt-2 space-y-1">
              {riscos.map((r) => (
                <li key={r.id} className="text-xs"><Link href="/riscos" className="text-rose-300 hover:underline">{r.titulo}</Link></li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* INDICADORES DO GOVERNORWEB */}
      <IndicadoresGovernorWeb requisitos={controle.controlesRequisitos.map((cr) => ({ norma: cr.requisito.norma.nome, codigo: cr.requisito.codigo }))} controleId={controle.id} indicadores={detalhe.indicadores ?? []} divergencia={detalhe.divergencia} podeEditar={podeTestar} aoAlterar={() => void carregar().then((d) => { setDetalhe(d); setAgora(Date.now()); }).catch((e) => setErro(mensagemDeErro(e, "Erro ao recarregar o controle.")))} />

      {/* HISTÓRICO DE TESTES */}
      {detalhe.testes.length > 0 && (
        <section className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          <h2 className="px-5 py-3 text-sm font-semibold text-white border-b border-slate-800">Testes por ciclo</h2>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-slate-500 text-left uppercase tracking-wider">
                <th className="px-5 py-2">Período testado</th>
                <th className="px-5 py-2">Resultado</th>
                <th className="px-5 py-2 hidden md:table-cell">Método</th>
                <th className="px-5 py-2 hidden md:table-cell">Testador</th>
                <th className="px-5 py-2" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {detalhe.testes.map((t) => (
                <tr key={t.id}>
                  <td className="px-5 py-2 text-slate-300">{data(t.periodoInicio)} a {data(t.periodoFim)}</td>
                  <td className="px-5 py-2"><span className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${COR_RESULTADO[t.resultado]}`}>{ROTULO_RESULTADO[t.resultado]}</span></td>
                  <td className="px-5 py-2 hidden md:table-cell text-slate-400 text-xs">{ROTULO_METODO[t.metodo]}</td>
                  <td className="px-5 py-2 hidden md:table-cell text-slate-400 text-xs">{t.executadoPor?.nome ?? "usuário excluído"}</td>
                  <td className="px-5 py-2 text-right"><button onClick={() => setTesteAberto(t)} className="text-xs text-teal-400 hover:text-teal-300 cursor-pointer">Ver</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {/* LINHA DO TEMPO */}
      <section>
        <h2 className="text-sm font-semibold text-white mb-4">Linha do tempo</h2>
        {eventos.length === 0 ? (
          <p className="text-sm text-slate-500">Nada registrado ainda para este controle.</p>
        ) : (
          <ol className="relative border-l border-slate-800 ml-2 space-y-5">
            {eventos.map((ev, i) => (
              <li key={`${ev.tipo}-${ev.data}-${i}`} className="ml-5">
                <span className={`absolute -left-1.5 mt-1.5 h-3 w-3 rounded-full ring-4 ring-slate-950 ${COR_TOM[ev.tom]}`} aria-hidden />
                <p className="text-[11px] text-slate-500">{dataHora(ev.data)}{ev.autor ? ` · ${ev.autor}` : ""}</p>
                <p className="text-sm text-slate-200">
                  {ev.link ? <Link href={ev.link} className="hover:underline">{ev.titulo}</Link> : ev.titulo}
                </p>
                {ev.detalhe && <p className="text-xs text-slate-400 mt-0.5 whitespace-pre-line">{ev.detalhe}</p>}
              </li>
            ))}
          </ol>
        )}
      </section>

      {/* DETALHE DE UM TESTE */}
      {testeAberto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4" role="presentation" onClick={() => setTesteAberto(null)}>
          <div onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="titulo-teste" className="w-full max-w-lg rounded-xl border border-slate-800 bg-slate-900 p-6 space-y-3 max-h-[85vh] overflow-y-auto">
            <h2 id="titulo-teste" className="text-base font-semibold text-white">
              Teste de {data(testeAberto.periodoInicio)} a {data(testeAberto.periodoFim)}{" "}
              <span className={`ml-1 rounded border px-2 py-0.5 text-[11px] font-semibold ${COR_RESULTADO[testeAberto.resultado]}`}>{ROTULO_RESULTADO[testeAberto.resultado]}</span>
            </h2>
            <p className="text-xs text-slate-500">
              {ROTULO_METODO[testeAberto.metodo]} · por {testeAberto.executadoPor?.nome ?? "usuário excluído"} em {dataHora(testeAberto.criadoEm)}
            </p>
            <div><p className={rotulo}>Procedimento</p><p className="text-sm text-slate-300 whitespace-pre-line">{testeAberto.procedimento}</p></div>
            {testeAberto.amostra && <div><p className={rotulo}>Amostra</p><p className="text-sm text-slate-300 whitespace-pre-line">{testeAberto.amostra}</p></div>}
            <div><p className={rotulo}>Conclusão</p><p className="text-sm text-slate-300 whitespace-pre-line">{testeAberto.conclusao}</p></div>
            {testeAberto.evidencia && <p className="text-xs text-slate-400">Evidência analisada: {testeAberto.evidencia.nomeArquivo}</p>}
            <p className="text-[11px] text-slate-600">Registro imutável: correções entram como um novo teste.</p>
            <div className="flex justify-end"><button onClick={() => setTesteAberto(null)} className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300 cursor-pointer">Fechar</button></div>
          </div>
        </div>
      )}

      {/* REGISTRO DE TESTE */}
      {formAberto && (
        <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/60 px-4 py-10" role="presentation" onClick={() => setFormAberto(false)}>
          <form onSubmit={registrarTeste} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-labelledby="titulo-novo-teste" className="w-full max-w-2xl rounded-xl border border-slate-800 bg-slate-900 p-6 space-y-4">
            <h2 id="titulo-novo-teste" className="text-base font-semibold text-white">Registrar teste do controle</h2>
            <p className="text-xs text-slate-400">O responsável pelo controle não pode testá-lo. Teste reprovado abre um achado para o responsável. O registro não pode ser editado depois.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={rotulo}>Resultado *</label>
                <select value={form.resultado} onChange={(e) => setForm({ ...form, resultado: e.target.value })} className={campo}>
                  {Object.entries(ROTULO_RESULTADO).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
                </select>
              </div>
              <div>
                <label className={rotulo}>Método *</label>
                <select value={form.metodo} onChange={(e) => setForm({ ...form, metodo: e.target.value })} className={campo}>
                  {METODOS_TESTE.map((m) => <option key={m} value={m}>{ROTULO_METODO[m]}</option>)}
                </select>
              </div>
              <div>
                <label className={rotulo}>Início do período testado *</label>
                <input required type="date" value={form.periodoInicio} onChange={(e) => setForm({ ...form, periodoInicio: e.target.value })} className={campo} />
              </div>
              <div>
                <label className={rotulo}>Fim do período testado *</label>
                <input required type="date" value={form.periodoFim} onChange={(e) => setForm({ ...form, periodoFim: e.target.value })} className={campo} />
              </div>
              {form.resultado === "FALHOU" && (
                <div className="sm:col-span-2">
                  <label className={rotulo}>Severidade do achado *</label>
                  <select value={form.severidadeAchado} onChange={(e) => setForm({ ...form, severidadeAchado: e.target.value })} className={campo}>
                    {SEVERIDADES.map((s) => <option key={s} value={s}>{ROTULO_SEVERIDADE[s]}</option>)}
                  </select>
                </div>
              )}
              <div className="sm:col-span-2">
                <label className={rotulo}>Procedimento *</label>
                <textarea required minLength={10} maxLength={4000} rows={3} value={form.procedimento} onChange={(e) => setForm({ ...form, procedimento: e.target.value })} placeholder="O que foi verificado e como" className={campo} />
              </div>
              <div className="sm:col-span-2">
                <label className={rotulo}>Amostra</label>
                <input maxLength={1000} value={form.amostra} onChange={(e) => setForm({ ...form, amostra: e.target.value })} placeholder="Ex.: 25 de 310 contas, seleção aleatória" className={campo} />
              </div>
              <div className="sm:col-span-2">
                <label className={rotulo}>Conclusão *</label>
                <textarea required minLength={10} maxLength={4000} rows={3} value={form.conclusao} onChange={(e) => setForm({ ...form, conclusao: e.target.value })} className={campo} />
              </div>
              <div className="sm:col-span-2">
                <label className={rotulo}>Evidência analisada (aprovada)</label>
                <select value={form.evidenciaId} onChange={(e) => setForm({ ...form, evidenciaId: e.target.value })} className={campo}>
                  <option value="">Nenhuma</option>
                  {detalhe.evidenciasAprovadas.map((ev) => <option key={ev.id} value={ev.id}>{ev.nomeArquivo}</option>)}
                </select>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setFormAberto(false)} className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300 cursor-pointer">Cancelar</button>
              <button type="submit" disabled={salvando} className="rounded-lg bg-teal-600 hover:bg-teal-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50 cursor-pointer">
                {salvando ? "Registrando..." : "Registrar"}
              </button>
            </div>
          </form>
        </div>
      )}
    </main>
  );
}
