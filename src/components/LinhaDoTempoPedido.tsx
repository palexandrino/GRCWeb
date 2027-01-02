// src/components/LinhaDoTempoPedido.tsx
//
// Linha do tempo de um pedido de auditoria externa (v0.14.0), usada pela equipe interna e pelo auditor.
// Cada item mostra quem, quando, o texto, os anexos (com SHA-256) e as evidências do repositório citadas.
"use client";

import { ROTULO_MOVIMENTO } from "@/lib/auditoria-externa";

export type MovimentoTela = {
  id: string;
  tipo: string;
  texto: string;
  autorNome: string;
  autorExterno: boolean;
  criadoEm: string;
  anexos: { id: string; nomeArquivo: string; tamanhoBytes: number; sha256: string }[];
  evidencias: { id: string; evidenciaId: string | null; nomeArquivo: string; controleNome: string; sha256: string }[];
};

const COR: Record<string, string> = {
  RESPOSTA: "border-sky-800 bg-sky-950/30",
  DEVOLUCAO: "border-orange-800 bg-orange-950/30",
  ACEITE: "border-emerald-800 bg-emerald-950/30",
  CANCELAMENTO: "border-slate-700 bg-slate-900/60",
};

const dataHora = (iso: string) => new Date(iso).toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" });
const tamanho = (b: number) => (b < 1024 ? `${b} B` : b < 1024 * 1024 ? `${(b / 1024).toFixed(0)} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`);

export default function LinhaDoTempoPedido({
  movimentos,
  urlAnexo,
  urlEvidencia,
}: {
  movimentos: MovimentoTela[];
  urlAnexo: (anexoId: string) => string;
  urlEvidencia?: (evidenciaId: string) => string;
}) {
  if (movimentos.length === 0) return <p className="text-sm text-slate-500">Ainda sem resposta.</p>;
  return (
    <ol className="space-y-3">
      {movimentos.map((m) => (
        <li key={m.id} className={`rounded-xl border p-4 ${COR[m.tipo] ?? "border-slate-800"}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-100">
              {ROTULO_MOVIMENTO[m.tipo] ?? m.tipo} · {m.autorNome}
              <span className="ml-1 text-slate-400">({m.autorExterno ? "auditor externo" : "equipe interna"})</span>
            </span>
            <span className="text-slate-400">{dataHora(m.criadoEm)}</span>
          </div>
          {m.texto && <p className="mt-2 whitespace-pre-wrap text-sm text-slate-200">{m.texto}</p>}
          {(m.anexos.length > 0 || m.evidencias.length > 0) && (
            <ul className="mt-3 space-y-1 text-xs">
              {m.anexos.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-2">
                  <a href={urlAnexo(a.id)} target="_blank" rel="noopener noreferrer" className="text-indigo-300 hover:text-indigo-200">📎 {a.nomeArquivo}</a>
                  <span className="text-slate-500">{tamanho(a.tamanhoBytes)}</span>
                  <code className="break-all text-[10px] text-slate-500" title="SHA-256 registrado no envio">{a.sha256}</code>
                </li>
              ))}
              {m.evidencias.map((e) => (
                <li key={e.id} className="flex flex-wrap items-center gap-2">
                  {e.evidenciaId && urlEvidencia ? (
                    <a href={urlEvidencia(e.evidenciaId)} target="_blank" rel="noopener noreferrer" className="text-teal-300 hover:text-teal-200">🗂️ {e.nomeArquivo}</a>
                  ) : (
                    <span className="text-teal-300">🗂️ {e.nomeArquivo}{e.evidenciaId ? "" : " (apagada do repositório)"}</span>
                  )}
                  <span className="text-slate-500">evidência do repositório · {e.controleNome}</span>
                  <code className="break-all text-[10px] text-slate-500" title="SHA-256 do arquivo quando foi citado">{e.sha256}</code>
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ol>
  );
}
