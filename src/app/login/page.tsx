// src/app/login/page.tsx
"use client";

import { getProviders, signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useState, useEffect } from "react";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  
  // Estados para gerenciar a interceptação em duas etapas (MFA)
  const [requerMfa, setRequerMfa] = useState(false);
  const [codigoMfa, setCodigoMfa] = useState("");

  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  // Login corporativo: botões só para os provedores configurados no servidor
  const [provedoresSso, setProvedoresSso] = useState<{ id: string; nome: string }[]>([]);

  useEffect(() => {
    let ativo = true;
    getProviders()
      .then((lista) => {
        if (!ativo || !lista) return;
        const nomes: Record<string, string> = { "azure-ad": "Microsoft", google: "Google" };
        setProvedoresSso(Object.values(lista).filter((p) => p.id in nomes).map((p) => ({ id: p.id, nome: nomes[p.id] })));
      })
      .catch(() => {});
    // Erro devolvido pelo NextAuth no retorno do provedor (ex.: AccessDenied)
    const erroUrl = new URLSearchParams(window.location.search).get("error");
    if (erroUrl) {
      const mensagens: Record<string, string> = {
        AccessDenied: "Acesso negado pelo login corporativo. Verifique se a sua conta está no grupo ou domínio liberado.",
        OAuthCallback: "Não foi possível concluir o login corporativo. Tente novamente.",
      };
      // Fora do corpo do efeito: a mensagem aparece logo depois da montagem
      queueMicrotask(() => setErro(mensagens[erroUrl] ?? "Não foi possível concluir o login. Tente novamente."));
    }
    return () => { ativo = false; };
  }, []);

  function entrarComSso(id: string) {
    const destino = new URLSearchParams(window.location.search).get("callbackUrl") || "/";
    signIn(id, { callbackUrl: destino.startsWith("/") && !destino.startsWith("//") ? destino : "/" });
  }

  // Busca o branding corporativo para injetar dinamicamente no título da guia
  useEffect(() => {
    let ativo = true;
    document.title = "Acessar Plataforma · GRCWeb";

    async function carregarTituloBranding() {
      try {
        const res = await fetch("/api/admin/config");
        if (!res.ok) return;
        const json = await res.json();
        if (ativo && json && json.success && json.data?.nomeEmpresa) {
          document.title = `GRCWeb · ${json.data.nomeEmpresa}`;
        }
      } catch {
        document.title = "Acessar Plataforma · GRCWeb";
      }
    }

    carregarTituloBranding();
    return () => { ativo = false; };
  }, []);

  // Mensagens por código de erro devolvido pelo NextAuth (ver src/lib/auth.ts)
  const MENSAGENS: Record<string, string> = {
    CREDENCIAIS_INVALIDAS: "E-mail ou senha incorretos. Tente novamente.",
    MFA_INVALIDO: "Código incorreto, expirado ou já utilizado. Verifique o app ou o kit de emergência.",
    MUITAS_TENTATIVAS: "Muitas tentativas. Aguarde alguns minutos e tente novamente.",
    USE_SSO: "Esta conta usa o login corporativo. Entre com o botão da Microsoft ou do Google.",
    AUDITOR_FORA_DA_JANELA: "Seu acesso de auditor externo não está ativo agora (fora da janela da auditoria ou já encerrado). Fale com quem convidou você.",
  };

  async function handleLogin(e: React.FormEvent) {
    e.preventDefault();

    if (requerMfa && codigoMfa.trim().length < 6) {
      setErro("Insira o código de 6 dígitos ou um código de recuperação (XXXX-XXXX).");
      return;
    }

    setCarregando(true);
    setErro(null);

    const resultado = await signIn("credentials", {
      email: email.trim().toLowerCase(),
      senha,
      codigoMfa: requerMfa ? codigoMfa.trim() : "",
      redirect: false,
    });

    setCarregando(false);

    if (!resultado?.error) {
      // Só redireciona para caminhos internos, nunca para outro domínio
      const destino = new URLSearchParams(window.location.search).get("callbackUrl") || "/";
      router.push(destino.startsWith("/") && !destino.startsWith("//") ? destino : "/");
      router.refresh();
      return;
    }

    if (resultado.error === "MFA_REQUERIDO") {
      setRequerMfa(true);
      return;
    }

    setErro(MENSAGENS[resultado.error] ?? MENSAGENS.CREDENCIAIS_INVALIDAS);
  }

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center px-4 font-sans">
      <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-xl p-8 space-y-6 shadow-2xl">
        
        {/* Cabeçalho Condicional Dinâmico */}
        <div className="text-center space-y-2">
          <div className={`mx-auto w-12 h-12 rounded-xl flex items-center justify-center shadow-lg transition-all duration-300 ${
            requerMfa ? "bg-emerald-600 shadow-emerald-500/20" : "bg-indigo-600 shadow-indigo-500/20"
          }`}>
            {requerMfa ? (
              <svg className="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
              </svg>
            ) : (
              <svg className="w-6 h-6 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
              </svg>
            )}
          </div>
          <h1 className="text-2xl font-bold text-white tracking-tight">
            {requerMfa ? "Segurança Ativa" : "Sistema GRCWeb"}
          </h1>
          <p className="text-sm text-slate-400">
            {requerMfa ? "Digite o token de 6 dígitos do celular ou seu código de backup" : "Entre com as suas credenciais de auditoria"}
          </p>
        </div>

        {/* Mensagem de Erro */}
        {erro && (
          <div className="bg-red-950/50 border border-red-800/60 rounded-lg px-4 py-3 text-sm text-red-400 flex items-center gap-2">
            <svg className="w-5 h-5 flex-shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <span>{erro}</span>
          </div>
        )}

        {/* Formulário Inteligente */}
        <form onSubmit={handleLogin} className="space-y-4">
          
          {!requerMfa ? (
            // ETAPA 1: Credenciais Básicas (E-mail e Senha)
            <>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">E-mail Corporativo</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="seu-email@empresa.com"
                  className="w-full px-4 py-3 bg-slate-950 border border-slate-800 rounded-lg text-slate-100 placeholder-slate-600 focus:outline-none focus:border-indigo-500 transition-colors text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Senha de Acesso</label>
                <input
                  type="password"
                  required
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-4 py-3 bg-slate-950 border border-slate-800 rounded-lg text-slate-100 placeholder-slate-600 focus:outline-none focus:border-indigo-500 transition-colors text-sm"
                />
              </div>
            </>
          ) : (
            // ETAPA 2: Validador do Token / Código de Backup
            <div className="space-y-2 text-center">
              <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider text-left mb-1">
                Código Verificador ou Kit de Emergência
              </label>
              <input
                type="text"
                required
                maxLength={9} 
                autoFocus
                value={codigoMfa}
                onChange={(e) => setCodigoMfa(e.target.value.replace(/[^A-Za-z0-9-]/g, ""))}
                placeholder="000000 ou XXXX-XXXX"
                className="w-full px-4 py-3 bg-slate-950 border border-emerald-800 text-center text-xl font-mono tracking-[0.2em] text-emerald-400 placeholder-slate-800 focus:outline-none focus:border-emerald-500 rounded-lg"
              />
              <button
                type="button"
                onClick={() => { setRequerMfa(false); setCodigoMfa(""); setErro(null); }}
                className="text-[11px] text-slate-500 hover:text-slate-300 transition-colors mt-3 underline block mx-auto cursor-pointer"
              >
                Voltar para e-mail e senha
              </button>
            </div>
          )}

          {/* Botão Adaptável */}
          <button
            type="submit"
            disabled={carregando}
            className={`w-full py-3 px-4 text-white font-medium rounded-lg text-sm transition-all shadow-lg flex items-center justify-center gap-2 cursor-pointer ${
              requerMfa 
                ? "bg-emerald-600 hover:bg-emerald-500 disabled:bg-emerald-800 shadow-emerald-600/10" 
                : "bg-indigo-600 hover:bg-indigo-500 disabled:bg-indigo-800 shadow-indigo-600/10"
            }`}
          >
            {carregando ? (
              <span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
            ) : requerMfa ? (
              "Confirmar Acesso"
            ) : (
              "Acessar Plataforma"
            )}
          </button>
        </form>

        {!requerMfa && provedoresSso.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center gap-3 text-[11px] uppercase tracking-wider text-slate-600">
              <span className="h-px flex-1 bg-slate-800" />ou<span className="h-px flex-1 bg-slate-800" />
            </div>
            {provedoresSso.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => entrarComSso(p.id)}
                className="w-full py-3 px-4 rounded-lg text-sm font-medium border border-slate-700 bg-slate-950 text-slate-200 hover:border-slate-500 transition-colors cursor-pointer"
              >
                Entrar com {p.nome}
              </button>
            ))}
          </div>
        )}

      </div>
    </div>
  );
}