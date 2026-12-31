// src/components/IntegracaoGovernorWeb.tsx
//
// Aba de administração: token do GovernorWeb (cifrado no servidor, nunca devolvido), situação da
// última sincronização e sincronização sob demanda. A URL vem do ambiente (GOVERNORWEB_URL).
"use client";

import { useCallback, useEffect, useState } from "react";

type Situacao = {
  url: string | null;
  erroUrl: string | null;
  tokenPrefixo: string | null;
  versaoCatalogo: string | null;
  metricasNoCatalogo: number;
  ultimaSincronizacaoEm: string | null;
  ultimoErro: string | null;
  mapeamentos: number;
};

const campo = "w-full bg-slate-950 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-teal-600";

export default function IntegracaoGovernorWeb() {
  const [s, setS] = useState<Situacao | null>(null);
  const [token, setToken] = useState("");
  const [mensagem, setMensagem] = useState<{ ok: boolean; texto: string } | null>(null);
  const [ocupado, setOcupado] = useState(false);

  const buscar = useCallback(async (): Promise<Situacao> => {
    const res = await fetch("/api/admin/governorweb");
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((json.message as string | undefined) ?? "Não foi possível carregar a integração.");
    return json.data as Situacao;
  }, []);

  const carregar = useCallback(async () => {
    try {
      setS(await buscar());
    } catch (e) {
      setMensagem({ ok: false, texto: e instanceof Error ? e.message : "Não foi possível carregar a integração." });
    }
  }, [buscar]);

  useEffect(() => {
    let ativo = true;
    buscar()
      .then((d) => { if (ativo) setS(d); })
      .catch((e: unknown) => { if (ativo) setMensagem({ ok: false, texto: e instanceof Error ? e.message : "Não foi possível carregar a integração." }); });
    return () => { ativo = false; };
  }, [buscar]);

  async function chamar(metodo: "PUT" | "DELETE" | "POST", url: string, corpo?: unknown) {
    setOcupado(true);
    setMensagem(null);
    try {
      const res = await fetch(url, { method: metodo, headers: corpo ? { "Content-Type": "application/json" } : undefined, body: corpo ? JSON.stringify(corpo) : undefined });
      const json = await res.json().catch(() => ({}));
      setMensagem({ ok: res.ok, texto: res.ok ? (json.message as string | undefined) ?? "Feito." : ((json.message as string | undefined) ?? "Não foi possível concluir.") });
      if (res.ok) setToken("");
      await carregar();
    } finally {
      setOcupado(false);
    }
  }

  if (!s) return <p className="text-sm text-slate-500">Carregando…</p>;

  return (
    <div className="space-y-5 max-w-3xl">
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3">
        <h3 className="text-sm font-semibold text-white">GovernorWeb · métricas de identidade e postura</h3>
        <p className="text-xs text-slate-400 leading-relaxed">
          O GovernorWeb mede (MFA de administradores, contas órfãs, inativas, credenciais vencidas, integridade da trilha…) e o GRCWeb julga: em cada controle, mapeie as métricas com o limiar esperado. A sincronização grava a leitura como evidência automática e abre um achado quando a métrica sai do limiar. Só agregados trafegam; nenhum dado de pessoa.
        </p>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div>
            <dt className="text-slate-500">Endereço (GOVERNORWEB_URL)</dt>
            <dd className={s.erroUrl ? "text-red-300" : "text-slate-200"}>{s.erroUrl ?? s.url ?? "não configurado no ambiente"}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Token</dt>
            <dd className="text-slate-200">{s.tokenPrefixo ? <code>{s.tokenPrefixo}…</code> : "não cadastrado"}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Última sincronização</dt>
            <dd className="text-slate-200">{s.ultimaSincronizacaoEm ? new Date(s.ultimaSincronizacaoEm).toLocaleString("pt-BR") : "nunca"}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Catálogo</dt>
            <dd className="text-slate-200">{s.versaoCatalogo ? `${s.versaoCatalogo} · ${s.metricasNoCatalogo} métricas · ${s.mapeamentos} mapeamento(s)` : "ainda não lido"}</dd>
          </div>
        </dl>
        {s.ultimoErro ? <p className="text-xs text-amber-300">⚠️ {s.ultimoErro}</p> : null}
      </div>

      <form
        className="bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void chamar("PUT", "/api/admin/governorweb", { token });
        }}
      >
        <label className="block text-xs font-medium text-slate-400">
          Token de API do GovernorWeb (Configurações → Integração com o GRCWeb, no GovernorWeb)
          <input type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} placeholder="gwm_…" className={`${campo} mt-1`} />
        </label>
        <p className="text-xs text-slate-500">Fica cifrado no banco e nunca volta para a tela. Para trocar, cadastre o novo; para parar a integração, remova.</p>
        <div className="flex flex-wrap gap-2">
          <button disabled={ocupado || !token} className="px-4 py-2 rounded-lg bg-teal-700 hover:bg-teal-600 text-white text-sm font-semibold disabled:opacity-50">Salvar token</button>
          <button type="button" disabled={ocupado || !s.tokenPrefixo || !s.url} onClick={() => void chamar("POST", "/api/admin/governorweb/sincronizar")} className="px-4 py-2 rounded-lg border border-slate-700 text-slate-200 text-sm hover:bg-slate-800 disabled:opacity-50">
            Sincronizar agora
          </button>
          {s.tokenPrefixo ? (
            <button type="button" disabled={ocupado} onClick={() => void chamar("DELETE", "/api/admin/governorweb")} className="px-4 py-2 rounded-lg border border-red-900/70 text-red-300 text-sm hover:bg-red-950/50 disabled:opacity-50">
              Remover token
            </button>
          ) : null}
        </div>
        {mensagem ? <p role="status" className={`text-xs ${mensagem.ok ? "text-emerald-300" : "text-red-300"}`}>{mensagem.texto}</p> : null}
      </form>
      <p className="text-xs text-slate-500">A sincronização automática roda pelo agendador em <code>/api/cron/sincronizar-governorweb</code> (uma vez por dia basta), com o mesmo CRON_SECRET dos alertas.</p>
    </div>
  );
}
