// src/components/IndicadoresGovernorWeb.tsx
//
// Indicadores do GovernorWeb no controle: métricas mapeadas, limiar, última leitura (valor, data do
// dado e hash do snapshot) e a divergência com o último teste. AUDITOR e ADMIN mapeiam e removem.
// Desde a v0.10.0, sugere as métricas cujas referências normativas batem com os requisitos do
// controle (src/lib/governorweb-sugestoes.ts), para mapear com um clique e o limiar do catálogo.
"use client";

import { useEffect, useState } from "react";
import { useDialogo } from "@/components/Dialogo";
import { sugerirMetricas, type RequisitoDoControle } from "@/lib/governorweb-sugestoes";

export type Indicador = {
  id: string;
  codigo: string;
  operador: "MENOR_OU_IGUAL" | "MAIOR_OU_IGUAL" | "IGUAL";
  limiar: number;
  severidadeDesvio: string;
  desatualizada: boolean;
  ultimaLeitura: { valor: number; unidade: string; conforme: boolean; indeterminado: boolean; coletadoEm: string | null; lidoEm: string; hashSnapshot: string; versaoCatalogo: string } | null;
};

type Definicao = { codigo: string; titulo: string; unidade: string; limiarSugerido: { operador: "<=" | ">=" | "="; valor: number } | null; referencias: { norma: string; item: string }[] };

const SIMBOLO = { MENOR_OU_IGUAL: "≤", MAIOR_OU_IGUAL: "≥", IGUAL: "=" } as const;
const DO_CATALOGO = { "<=": "MENOR_OU_IGUAL", ">=": "MAIOR_OU_IGUAL", "=": "IGUAL" } as const;
const campo = "bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-teal-600";

export default function IndicadoresGovernorWeb({
  controleId,
  indicadores,
  divergencia,
  podeEditar,
  aoAlterar,
  requisitos = [],
}: {
  controleId: string;
  indicadores: Indicador[];
  divergencia: boolean;
  podeEditar: boolean;
  aoAlterar: () => void;
  requisitos?: RequisitoDoControle[];
}) {
  const { confirmar } = useDialogo();
  const [catalogo, setCatalogo] = useState<Definicao[]>([]);
  const [codigo, setCodigo] = useState("");
  const [operador, setOperador] = useState<Indicador["operador"]>("IGUAL");
  const [limiar, setLimiar] = useState("0");
  const [severidade, setSeveridade] = useState("ALTA");
  const [mensagem, setMensagem] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/governorweb/catalogo")
      .then((r) => r.json())
      .then((j) => setCatalogo((j?.data?.metricas as Definicao[]) ?? []))
      .catch(() => setCatalogo([]));
  }, []);

  const titulo = (c: string) => catalogo.find((m) => m.codigo === c)?.titulo ?? c;
  const disponiveis = catalogo.filter((m) => !indicadores.some((i) => i.codigo === m.codigo));
  const sugestoes = podeEditar ? sugerirMetricas(catalogo, requisitos, new Set(indicadores.map((i) => i.codigo))) : [];

  async function mapearSugestao(s: (typeof sugestoes)[number]) {
    if (!s.limiarSugerido) return escolher(s.codigo);
    setMensagem(null);
    const res = await fetch(`/api/controles/${controleId}/metricas`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ codigo: s.codigo, operador: DO_CATALOGO[s.limiarSugerido.operador], limiar: s.limiarSugerido.valor, severidadeDesvio: "ALTA" }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return setMensagem((json.message as string | undefined) ?? "Não foi possível mapear.");
    aoAlterar();
  }

  function escolher(c: string) {
    setCodigo(c);
    const sugerido = catalogo.find((m) => m.codigo === c)?.limiarSugerido;
    if (sugerido) {
      setOperador(DO_CATALOGO[sugerido.operador]);
      setLimiar(String(sugerido.valor));
    }
  }

  async function mapear(e: React.FormEvent) {
    e.preventDefault();
    setMensagem(null);
    const res = await fetch(`/api/controles/${controleId}/metricas`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ codigo, operador, limiar: Number(limiar), severidadeDesvio: severidade }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return setMensagem((json.message as string | undefined) ?? "Não foi possível mapear.");
    setCodigo("");
    aoAlterar();
  }

  async function remover(i: Indicador) {
    if (!(await confirmar({ titulo: `Remover ${i.codigo} deste controle?`, mensagem: "As leituras anteriores continuam guardadas como histórico.", perigo: true }))) return;
    const res = await fetch(`/api/controles/${controleId}/metricas/${i.id}`, { method: "DELETE" });
    if (res.ok) aoAlterar();
    else setMensagem("Não foi possível remover.");
  }

  if (indicadores.length === 0 && !podeEditar) return null;

  return (
    <section className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
      <h2 className="px-5 py-3 text-sm font-semibold text-white border-b border-slate-800">Indicadores do GovernorWeb</h2>
      {divergencia ? (
        <p role="alert" className="mx-5 mt-4 rounded-lg border border-red-900/70 bg-red-950/40 px-3 py-2 text-xs text-red-200">
          Divergência: o último teste diz que o controle funciona, mas uma métrica do GovernorWeb não comprova isso (fora do limiar, sem dado ou desatualizada). Reavalie o teste ou trate o achado de métrica.
        </p>
      ) : null}
      {indicadores.length === 0 ? (
        <p className="px-5 py-4 text-sm text-slate-500">Nenhuma métrica mapeada. Mapeie uma métrica para este controle ser medido a cada sincronização.</p>
      ) : (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-slate-500 text-left uppercase tracking-wider">
              <th className="px-5 py-2">Métrica</th>
              <th className="px-5 py-2">Limiar</th>
              <th className="px-5 py-2">Última leitura</th>
              <th className="px-5 py-2" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/60">
            {indicadores.map((i) => (
              <tr key={i.id}>
                <td className="px-5 py-2">
                  <p className="text-slate-200">{titulo(i.codigo)}</p>
                  <code className="text-[11px] text-slate-500">{i.codigo}</code>
                </td>
                <td className="px-5 py-2 text-slate-300 text-xs">{SIMBOLO[i.operador]} {i.limiar}</td>
                <td className="px-5 py-2 text-xs">
                  {i.ultimaLeitura ? (
                    <span title={`Hash do snapshot: ${i.ultimaLeitura.hashSnapshot} · catálogo ${i.ultimaLeitura.versaoCatalogo}`}>
                      <span className={`rounded border px-2 py-0.5 font-semibold ${i.ultimaLeitura.conforme ? "bg-emerald-950/60 text-emerald-300 border-emerald-800/60" : "bg-red-950/60 text-red-300 border-red-800/60"}`}>
                        {i.ultimaLeitura.valor} {i.ultimaLeitura.unidade === "percentual" ? "%" : ""} · {i.ultimaLeitura.indeterminado ? "sem dado" : i.ultimaLeitura.conforme ? "dentro" : "fora"}
                      </span>
                      {i.desatualizada ? <span className="ml-1 rounded border border-amber-800/60 bg-amber-950/60 px-2 py-0.5 font-semibold text-amber-300">desatualizada</span> : null}
                      <span className="block text-slate-500 mt-1">
                        lido em {new Date(i.ultimaLeitura.lidoEm).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" })}
                        {i.ultimaLeitura.coletadoEm ? ` · dado de ${new Date(i.ultimaLeitura.coletadoEm).toLocaleDateString("pt-BR")}` : ""}
                      </span>
                    </span>
                  ) : (
                    <span className="text-slate-500">aguardando a próxima sincronização</span>
                  )}
                </td>
                <td className="px-5 py-2 text-right">
                  {podeEditar ? (
                    <button onClick={() => void remover(i)} className="text-xs text-red-300 hover:text-red-200 cursor-pointer">Remover</button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {sugestoes.length ? (
        <div className="px-5 py-4 border-t border-slate-800">
          <p className="text-xs font-semibold text-slate-300">Sugeridas pelas normas deste controle</p>
          <ul className="mt-2 space-y-2">
            {sugestoes.map((s) => (
              <li key={s.codigo} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2">
                <span className="min-w-0">
                  <span className="block text-sm text-slate-200">{s.titulo}</span>
                  <span className="block text-[11px] text-slate-500">
                    <code>{s.codigo}</code> · atende {s.motivos.join(", ")}
                    {s.limiarSugerido ? ` · limiar sugerido ${SIMBOLO[DO_CATALOGO[s.limiarSugerido.operador]]} ${s.limiarSugerido.valor}` : ""}
                  </span>
                </span>
                <button type="button" onClick={() => void mapearSugestao(s)} className="rounded-lg border border-teal-700 px-3 py-1 text-xs font-semibold text-teal-200 hover:bg-teal-900/40 cursor-pointer">
                  {s.limiarSugerido ? "Mapear com o limiar sugerido" : "Escolher limiar"}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {podeEditar ? (
        catalogo.length === 0 ? (
          <p className="px-5 py-3 text-xs text-slate-500 border-t border-slate-800">O catálogo aparece depois da primeira sincronização com o GovernorWeb (Administração → Integrações).</p>
        ) : (
          <form onSubmit={mapear} className="px-5 py-4 border-t border-slate-800 flex flex-wrap items-end gap-2">
            <label className="text-xs text-slate-400">
              Métrica
              <select value={codigo} onChange={(e) => escolher(e.target.value)} required className={`${campo} block mt-1 max-w-xs`}>
                <option value="">Escolha…</option>
                {disponiveis.map((m) => (
                  <option key={m.codigo} value={m.codigo}>
                    {m.titulo}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs text-slate-400">
              Condição
              <select value={operador} onChange={(e) => setOperador(e.target.value as Indicador["operador"])} className={`${campo} block mt-1`}>
                <option value="IGUAL">=</option>
                <option value="MENOR_OU_IGUAL">≤</option>
                <option value="MAIOR_OU_IGUAL">≥</option>
              </select>
            </label>
            <label className="text-xs text-slate-400">
              Limiar
              <input type="number" step="any" value={limiar} onChange={(e) => setLimiar(e.target.value)} required className={`${campo} block mt-1 w-28`} />
            </label>
            <label className="text-xs text-slate-400">
              Severidade do desvio
              <select value={severidade} onChange={(e) => setSeveridade(e.target.value)} className={`${campo} block mt-1`}>
                <option value="BAIXA">Baixa</option>
                <option value="MEDIA">Média</option>
                <option value="ALTA">Alta</option>
                <option value="CRITICA">Crítica</option>
              </select>
            </label>
            <button className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-600 text-white text-sm font-semibold">Mapear</button>
            {mensagem ? <p role="status" className="w-full text-xs text-red-300">{mensagem}</p> : null}
          </form>
        )
      ) : null}
    </section>
  );
}
