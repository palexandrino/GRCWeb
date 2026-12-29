// src/app/(painel)/configuracoes/seguranca/page.tsx
"use client";

import { useState, useEffect, useRef } from "react";
import { signOut, useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { mensagemDeErro } from "@/lib/erro";
import { useDialogo } from "@/components/Dialogo";

export default function SegurancaPage() {
  const { update } = useSession();
  const { avisar } = useDialogo();
  const router = useRouter();
  const [senhaAtual, setSenhaAtual] = useState("");
  const [novaSenha, setNovaSenha] = useState("");
  const [confirmarSenha, setConfirmarSenha] = useState("");
  
  const [mfaAtivo, setMfaAtivo] = useState(false);
  const [mfaAtivoAoCarregar, setMfaAtivoAoCarregar] = useState(false);
  // Conta do login corporativo (ENTRA ou GOOGLE): a senha é gerida no provedor
  const [origemConta, setOrigemConta] = useState<string | null>(null);
  const [mfaQrCode, setMfaQrCode] = useState<string | null>(null);
  const [mfaSecretText, setMfaSecretText] = useState<string | null>(null);
  const [codigoMfaInput, setCodigoMfaInput] = useState("");
  
  // 🚀 Novo estado para gerenciar a exibição do Kit de Emergência recebido do Back-end
  const [codigosBackupGerados, setCodigosBackupGerados] = useState<string[] | null>(null);

  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);

  useEffect(() => {
    async function checarStatusMFA() {
      try {
        const res = await fetch("/api/usuario/mfa");
        if (res.status === 404) return;
        
        const contentType = res.headers.get("content-type");
        if (!contentType || !contentType.includes("application/json")) return;

        if (res.status === 400) {
          setMfaAtivo(true);
          return;
        }
        const json = await res.json();
        if (json.success && json.origem && json.origem !== "LOCAL") setOrigemConta(json.origem);
        if (json.success && json.mfaAtivo) {
          setMfaAtivo(true);
          setMfaAtivoAoCarregar(true);
        }
      } catch {
        console.log("Erro ao inicializar checagem de segundo fator.");
      }
    }
    checarStatusMFA();
  }, []);

  // Sessão emitida antes do MFA obrigatório, de quem já tinha MFA: atualiza o token (relido do banco)
  // e volta ao painel. Roda uma vez só.
  const sincronizado = useRef(false);
  useEffect(() => {
    if (!mfaAtivoAoCarregar || sincronizado.current) return;
    sincronizado.current = true;
    update().then(() => {
      if (window.location.search.includes("mfa=obrigatorio")) router.replace("/");
    });
  }, [mfaAtivoAoCarregar, update, router]);

  useEffect(() => {
    if (!erro && !sucesso) return;
    const t = setTimeout(() => { setErro(null); setSucesso(null); }, 6000);
    return () => clearTimeout(t);
  }, [erro, sucesso]);

  async function handleTrocarSenha(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setSucesso(null);

    if (novaSenha !== confirmarSenha) {
      setErro("A nova senha e a confirmação não conferem.");
      return;
    }

    if (novaSenha.length < 12) {
      setErro("A nova senha deve ter pelo menos 12 caracteres.");
      return;
    }

    setCarregando(true);

    try {
      const res = await fetch("/api/usuario/alterar-senha", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ senhaAtual, novaSenha }),
      });

      const contentType = res.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) {
        throw new Error("Resposta inválida do servidor de autenticação.");
      }

      const json = await res.json();

      if (!res.ok) {
        setErro(json.message || "Erro ao tentar alterar a senha.");
        return;
      }

      setSucesso("Senha alterada. Por segurança, entre novamente.");
      setTimeout(() => signOut({ callbackUrl: "/login" }), 2000);
      setSenhaAtual("");
      setNovaSenha("");
      setConfirmarSenha("");
    } catch (err) {
      setErro(mensagemDeErro(err, "Erro de conexão com o servidor."));
    } finally {
      setCarregando(false);
    }
  }

  async function handleIniciarSetupMFA() {
    setCarregando(true);
    setErro(null);
    setCodigosBackupGerados(null); // Reseta kits de ativações passadas
    try {
      const res = await fetch("/api/usuario/mfa");
      
      const contentType = res.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) {
        throw new Error("Erro de mapeamento na API. Verifique se o arquivo está em src/app/api/usuario/mfa/route.ts");
      }

      const json = await res.json();
      if (!res.ok) throw new Error(json.message || "Falha ao gerar chaves de segurança.");
      
      setMfaQrCode(json.qrCode);
      setMfaSecretText(json.secret);
      setSucesso("Segredo gerado! Abra o aplicativo autenticador no celular para escanear.");
    } catch (err) {
      setErro(mensagemDeErro(err));
    } finally {
      setCarregando(false);
    }
  }

  async function handleConfirmarMFA(e: React.FormEvent, modo: "ATIVAR") {
    e.preventDefault();
    if (!codigoMfaInput || codigoMfaInput.length !== 6) {
      setErro("Insira o token numérico completo de 6 dígitos.");
      return;
    }

    setCarregando(true);
    setErro(null);
    try {
      const res = await fetch("/api/usuario/mfa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ codigo: codigoMfaInput, acao: modo })
      });
      
      const contentType = res.headers.get("content-type");
      if (!contentType || !contentType.includes("application/json")) {
        throw new Error("Resposta corrompida do servidor.");
      }

      const json = await res.json();
      if (!res.ok) throw new Error(json.message || "Token inválido.");

      setSucesso(json.message);
      setMfaAtivo(modo === "ATIVAR");
      if (json.reautenticar) setTimeout(() => signOut({ callbackUrl: "/login" }), 2000);
      // Atualiza a sessão para liberar o restante do painel (o servidor relê o MFA no banco)
      if (modo === "ATIVAR") await update();
      setMfaQrCode(null);
      setMfaSecretText(null);
      setCodigoMfaInput("");

      // 🚀 Captura o Kit de Códigos gerados e injeta na tela de visualização
      if (modo === "ATIVAR" && json.codigosBackup) {
        setCodigosBackupGerados(json.codigosBackup);
      }
    } catch (err) {
      setErro(mensagemDeErro(err));
    } finally {
      setCarregando(false);
    }
  }

  // Função auxiliar para copiar todos os códigos de backup de uma vez
  function handleCopiarCodigosBackup() {
    if (!codigosBackupGerados) return;
    const blocoTexto = codigosBackupGerados.join("\n");
    navigator.clipboard
      .writeText(blocoTexto)
      .then(() => avisar("Códigos copiados. Guarde-os num local seguro antes de sair.", "sucesso"))
      .catch(() => avisar("Não foi possível copiar. Selecione e copie os códigos manualmente.", "erro"));
  }

  return (
    <main className="max-w-2xl mx-auto px-6 py-12 space-y-6">
      <div>
        <h2 className="text-xl font-bold text-white">Configurações de Segurança</h2>
        <p className="text-sm text-slate-500 mt-1">Mantenha sua conta protegida atualizando sua credencial e ativando fatores múltiplos de autenticação.</p>
      </div>

      {!mfaAtivo && (
        <div className="rounded-lg border border-amber-800/60 bg-amber-950/30 px-4 py-3 text-sm text-amber-200">
          <strong>O MFA é obrigatório.</strong> Vincule um aplicativo autenticador abaixo para liberar o acesso ao painel.
        </div>
      )}

      {(erro || sucesso) && (
        <div className={`rounded-lg border px-4 py-3 text-sm font-medium flex items-center gap-2 ${
          erro ? "bg-red-950/40 border-red-800/60 text-red-300" : "bg-emerald-950/40 border-emerald-800/60 text-emerald-300"
        }`}>
          <span>{erro ? "✕" : "✓"}</span>
          {erro ?? sucesso}
        </div>
      )}

      {/* 🚀 EXIBIÇÃO DO KIT DE EMERGÊNCIA (CÓDIGOS DE RECOVERY) */}
      {codigosBackupGerados && (
        <div className="bg-violet-950/20 border border-violet-800/60 rounded-xl p-6 space-y-4 animate-fade-in">
          <div className="flex items-start gap-3">
            <span className="text-2xl">💾</span>
            <div>
              <h4 className="text-sm font-bold text-violet-400 uppercase tracking-wide">Guarde o seu Kit de Recuperação de Emergência</h4>
              <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">
                Se você perder ou trocar de smartphone, use um destes códigos de uso único para efetuar login na plataforma. Eles não serão exibidos novamente!
              </p>
            </div>
          </div>
          
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-950/80 p-4 rounded-xl border border-slate-800">
            {codigosBackupGerados.map((cod, idx) => (
              <code key={idx} className="bg-slate-900 border border-slate-800/80 px-2 py-1.5 rounded text-center text-xs font-mono font-bold text-violet-300 select-all">
                {cod}
              </code>
            ))}
          </div>

          <div className="flex gap-2 justify-end pt-1">
            <button 
              type="button" 
              onClick={handleCopiarCodigosBackup}
              className="text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white px-4 py-2 rounded-lg transition-colors cursor-pointer"
            >
              📋 Copiar Códigos
            </button>
            <button 
              type="button" 
              onClick={() => { setCodigosBackupGerados(null); router.push("/"); }}
              className="text-xs font-semibold text-slate-400 hover:text-white px-3 py-2 border border-slate-800 hover:border-slate-700 rounded-lg transition-colors cursor-pointer"
            >
              Guardei os códigos, ir para o painel
            </button>
          </div>
        </div>
      )}

      {origemConta ? (
        <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-2">
          <h3 className="text-sm font-semibold text-white border-b border-slate-800 pb-2">Credencial de Acesso</h3>
          <p className="text-sm text-slate-400">
            Esta conta entra pelo login corporativo ({origemConta === "ENTRA" ? "Microsoft Entra ID" : "Google Workspace"}). A senha e o
            desligamento são geridos no provedor de identidade.
          </p>
        </div>
      ) : (
      <form onSubmit={handleTrocarSenha} className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
        <h3 className="text-sm font-semibold text-white border-b border-slate-800 pb-2">Credencial de Acesso</h3>
        <div>
          <label className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wider">Senha Atual</label>
          <input type="password" value={senhaAtual} onChange={(e) => setSenhaAtual(e.target.value)} required className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wider">Nova Senha</label>
          <input type="password" value={novaSenha} onChange={(e) => setNovaSenha(e.target.value)} required className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all" />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-400 mb-1.5 uppercase tracking-wider">Confirmar Nova Senha</label>
          <input type="password" value={confirmarSenha} onChange={(e) => setConfirmarSenha(e.target.value)} required className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500 transition-all" />
        </div>
        <div className="flex justify-end pt-2 border-t border-slate-800/60">
          <button type="submit" disabled={carregando} className="bg-indigo-600 hover:bg-indigo-500 disabled:bg-indigo-800 text-white text-sm font-medium px-5 py-2.5 rounded-lg transition-colors cursor-pointer">
            {carregando ? "Atualizando..." : "Alterar Senha"}
          </button>
        </div>
      </form>
      )}

      <div className="bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
        <h3 className="text-sm font-semibold text-white border-b border-slate-800 pb-2">🔒 Autenticação de Dois Fatores (MFA)</h3>
        
        {mfaAtivo ? (
          <div className="space-y-4">
            <div className="bg-emerald-950/30 border border-emerald-800/40 rounded-lg p-4 flex items-start gap-3">
              <span className="text-xl">🛡️</span>
              <div>
                <p className="text-xs font-bold text-emerald-400 uppercase">Segurança Ativa</p>
                <p className="text-xs text-slate-400 mt-0.5">Sua conta de auditoria está protegida por dois fatores.</p>
              </div>
            </div>
            <p className="text-xs text-slate-400 border-t border-slate-800/60 pt-4">
              O MFA é obrigatório e não pode ser desativado. Se trocar ou perder o aparelho, use um código de recuperação
              para entrar e peça ao administrador para redefinir o seu MFA.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {!mfaQrCode ? (
              <div className="space-y-3">
                <p className="text-xs text-slate-400 leading-relaxed">A autenticação de dois fatores adiciona um token cíclico gerado no seu celular.</p>
                <button type="button" onClick={handleIniciarSetupMFA} disabled={carregando} className="bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 text-xs font-semibold px-4 py-2.5 rounded-lg transition-colors cursor-pointer">
                  {carregando ? "Gerando chaves..." : "Vincular Aplicativo de Autenticação"}
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 bg-slate-950/40 border border-slate-800/80 p-5 rounded-xl items-center animate-fade-in">
                <div className="md:col-span-1 bg-white p-2 rounded-lg w-fit mx-auto shadow-inner">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={mfaQrCode} alt="QR Code" className="w-32 h-32 select-none" />
                </div>
                <form onSubmit={(e) => handleConfirmarMFA(e, "ATIVAR")} className="md:col-span-2 space-y-3 text-left">
                  <div>
                    <p className="text-xs font-bold text-white">1. Vincule o dispositivo</p>
                    <code className="block w-fit bg-slate-900 border border-slate-800 text-[11px] font-mono px-2 py-0.5 rounded text-violet-400 mt-1 select-all select-none">{mfaSecretText}</code>
                  </div>
                  <div className="space-y-1.5 pt-2">
                    <p className="text-xs font-bold text-white">2. Autentique para concluir</p>
                    <div className="flex gap-2">
                      <input type="text" maxLength={6} required value={codigoMfaInput} onChange={(e) => setCodigoMfaInput(e.target.value.replace(/\D/g, ""))} placeholder="000000" className="bg-slate-900 border border-slate-700 px-3 py-2 text-center text-sm font-mono tracking-widest text-white focus:outline-none w-28 rounded-lg" />
                      <button type="submit" disabled={carregando} className="bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-4 py-2 rounded-lg transition-colors cursor-pointer">
                        Habilitar MFA
                      </button>
                    </div>
                  </div>
                </form>
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}