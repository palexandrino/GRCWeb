"use client";
// src/components/Dialogo.tsx
//
// Modais de confirmação e avisos (toasts) no lugar de confirm(), prompt() e alert() do navegador.
// Uso: const { confirmar, avisar } = useDialogo();
//      if (!(await confirmar({ titulo: "Excluir?", mensagem: "...", perigo: true }))) return;

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";

type OpcoesConfirmacao = {
  titulo: string;
  mensagem?: string;
  textoConfirmar?: string;
  perigo?: boolean;
  // Exige digitar este texto exato para liberar o botão (ações irreversíveis)
  exigirTexto?: string;
};
type TipoAviso = "sucesso" | "erro" | "info";
type Aviso = { id: number; texto: string; tipo: TipoAviso };

type ContextoDialogo = {
  confirmar: (opcoes: OpcoesConfirmacao) => Promise<boolean>;
  avisar: (texto: string, tipo?: TipoAviso) => void;
};

const Contexto = createContext<ContextoDialogo | null>(null);

export function useDialogo(): ContextoDialogo {
  const ctx = useContext(Contexto);
  if (!ctx) throw new Error("useDialogo precisa estar dentro de <DialogoProvider>.");
  return ctx;
}

export function DialogoProvider({ children }: { children: React.ReactNode }) {
  const [pedido, setPedido] = useState<(OpcoesConfirmacao & { resolver: (ok: boolean) => void }) | null>(null);
  const [digitado, setDigitado] = useState("");
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const proximoId = useRef(1);

  const confirmar = useCallback(
    (opcoes: OpcoesConfirmacao) =>
      new Promise<boolean>((resolver) => {
        setDigitado("");
        setPedido({ ...opcoes, resolver });
      }),
    []
  );

  const avisar = useCallback((texto: string, tipo: TipoAviso = "info") => {
    const id = proximoId.current++;
    setAvisos((lista) => [...lista, { id, texto, tipo }]);
    setTimeout(() => setAvisos((lista) => lista.filter((a) => a.id !== id)), 5000);
  }, []);

  const fechar = useCallback(
    (ok: boolean) => {
      pedido?.resolver(ok);
      setPedido(null);
    },
    [pedido]
  );

  // Esc cancela
  useEffect(() => {
    if (!pedido) return;
    const aoTeclar = (e: KeyboardEvent) => e.key === "Escape" && fechar(false);
    window.addEventListener("keydown", aoTeclar);
    return () => window.removeEventListener("keydown", aoTeclar);
  }, [pedido, fechar]);

  const liberado = !pedido?.exigirTexto || digitado.trim() === pedido.exigirTexto;
  const cores: Record<TipoAviso, string> = {
    sucesso: "border-emerald-700 bg-emerald-950/90 text-emerald-200",
    erro: "border-red-700 bg-red-950/90 text-red-200",
    info: "border-slate-700 bg-slate-900/95 text-slate-200",
  };

  return (
    <Contexto.Provider value={{ confirmar, avisar }}>
      {children}

      {pedido && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4" role="presentation" onClick={() => fechar(false)}>
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="dialogo-titulo"
            className="w-full max-w-md rounded-xl border border-slate-800 bg-slate-900 p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="dialogo-titulo" className={`text-base font-semibold ${pedido.perigo ? "text-red-300" : "text-white"}`}>
              {pedido.titulo}
            </h2>
            {pedido.mensagem && <p className="text-sm text-slate-400 whitespace-pre-line">{pedido.mensagem}</p>}
            {pedido.exigirTexto && (
              <div className="space-y-1">
                <label className="text-xs text-slate-400">
                  Para confirmar, digite <span className="font-mono text-slate-200">{pedido.exigirTexto}</span>
                </label>
                <input
                  autoFocus
                  value={digitado}
                  onChange={(e) => setDigitado(e.target.value)}
                  className="w-full rounded-lg border border-slate-800 bg-slate-950 px-3 py-2 text-sm text-slate-100 focus:border-red-600 focus:outline-none"
                />
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                autoFocus={!pedido.exigirTexto}
                onClick={() => fechar(false)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-sm text-slate-300 hover:border-slate-500 cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!liberado}
                onClick={() => fechar(true)}
                className={`rounded-lg px-4 py-2 text-sm font-medium text-white disabled:opacity-40 cursor-pointer ${
                  pedido.perigo ? "bg-red-600 hover:bg-red-500" : "bg-indigo-600 hover:bg-indigo-500"
                }`}
              >
                {pedido.textoConfirmar ?? "Confirmar"}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="fixed bottom-4 right-4 z-50 flex w-80 flex-col gap-2" aria-live="polite">
        {avisos.map((a) => (
          <div key={a.id} className={`rounded-lg border px-4 py-3 text-sm shadow-lg ${cores[a.tipo]}`}>
            {a.texto}
          </div>
        ))}
      </div>
    </Contexto.Provider>
  );
}
