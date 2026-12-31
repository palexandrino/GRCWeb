// src/app/(painel)/admin/page.tsx
"use client";

import { useState, useEffect } from "react";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { mensagemDeErro } from "@/lib/erro";
import { useDialogo } from "@/components/Dialogo";
import { CampoBusca, Paginacao, usePaginacao } from "@/components/Paginacao";
import IntegracaoGovernorWeb from "@/components/IntegracaoGovernorWeb";

type UsuarioLista = {
  id: string;
  nome: string;
  email: string;
  origem?: string;
  role: string;
  mfaAtivo: boolean;
  criadoEm: string;
};

type LogAtividade = {
  id: string;
  acao: string;
  detalhes: string;
  criadoEm: string;
  usuario: { nome: string; email: string } | null;
  colaborador?: string; 
};

type PreviaLinha = {
  norma: string;
  descricaoNorma: string;
  codigo: string;
  descricao: string;
};

type DestinatarioIntegrado = {
  id?: string;
  email: string;
  tipo: "RESPONSAVEL" | "ADICIONAL";
};

export default function AdminPanelPage() {
  const { data: session, status } = useSession();
  const { confirmar, avisar } = useDialogo();
  const router = useRouter();
  
  const [abaAtiva, setAbaAtiva] = useState<"usuarios" | "importar" | "branding" | "logs" | "notificacoes" | "integracoes" | "perigo">("usuarios");
  const [usuarios, setUsuarios] = useState<UsuarioLista[]>([]);
  const [logs, setLogs] = useState<LogAtividade[]>([]);
  const [integridade, setIntegridade] = useState<{ integra: boolean; total: number; ultimoHash: string | null } | null>(null);
  const listaLogs = usePaginacao(logs, (l) => [l.acao, l.detalhes, l.usuario?.nome, l.usuario?.email], 50);

  const [nome, setNome] = useState("");
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [role, setRole] = useState("USER");

  const [modalUsuario, setModalUsuario] = useState<UsuarioLista | null>(null);
  const [novaSenha, setNovaSenha] = useState("");
  const [novaRole, setNovaRole] = useState("USER");
  const [resetarMFASwitch, setResetarMFASwitch] = useState(false);

  const [nomeEmpresa, setNomeEmpresa] = useState("");
  const [dadosPrevia, setDadosPrevia] = useState<PreviaLinha[]>([]);

  // Estados específicos do novo módulo de notificações
  const [smtpServidor, setSmtpServidor] = useState("");
  const [smtpPorta, setSmtpPorta] = useState(587);
  const [smtpUsuario, setSmtpUsuario] = useState("");
  const [smtpSenha, setSmtpSenha] = useState("");
  const [smtpSenhaDefinida, setSmtpSenhaDefinida] = useState(false);
  const [frequencia, setFrequencia] = useState("DIARIO");
  const [horarioEnquadrado, setHorarioEnquadrado] = useState("08:00");
  const [notificacaoAtiva, setNotificacaoAtiva] = useState(true);
  
  const [novoEmailAdicional, setNovoEmailAdicional] = useState("");
  const [todosDestinatarios, setTodosDestinatarios] = useState<DestinatarioIntegrado[]>([]);

  const [carregando, setCarregando] = useState(true);
  const [processando, setProcessando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [sucesso, setSucesso] = useState<string | null>(null);

  const eAdmin = session?.user?.role === "ADMIN";

  useEffect(() => {
    if (status === "unauthenticated" || (status === "authenticated" && !eAdmin)) {
      router.push("/");
    } else if (status === "authenticated" && eAdmin) {
      carregarDados();
    }
  }, [status, eAdmin, router]);

  useEffect(() => {
    if (!erro && !sucesso) return;
    const t = setTimeout(() => { setErro(null); setSucesso(null); }, 6000);
    return () => clearTimeout(t);
  }, [erro, sucesso]);

  useEffect(() => {
    if (abaAtiva === "notificacoes" && eAdmin) {
      carregarDadosNotificacoes();
    }
  }, [abaAtiva, eAdmin]);

  async function carregarDados() {
    try {
      const resUsers = await fetch("/api/admin/usuarios");
      const jsonUsers = await resUsers.json();
      if (jsonUsers.success) setUsuarios(jsonUsers.data || []);

      try {
        const resLogs = await fetch("/api/admin/logs");
        const jsonLogs = await resLogs.json();
        if (jsonLogs.success) setLogs(jsonLogs.data || []);
        const resIntegridade = await fetch("/api/admin/logs/integridade");
        const jsonIntegridade = await resIntegridade.json();
        if (jsonIntegridade.success) setIntegridade(jsonIntegridade.data);
      } catch {
        console.log("Aguardando inicialização da tabela de logs.");
      }

      try {
        const resConfig = await fetch("/api/admin/config");
        const jsonConfig = await resConfig.json();
        if (jsonConfig.success && jsonConfig.data) setNomeEmpresa(jsonConfig.data.nomeEmpresa);
      } catch {
        console.log("Aguardando inicialização da tabela de branding.");
      }

    } catch {
      setErro("Falha ao carregar dados do painel de administração.");
    } finally {
      setCarregando(false);
    }
  }

  async function carregarDadosNotificacoes() {
    try {
      const resConfig = await fetch("/api/admin/notificacoes/config");
      const jsonConfig = await resConfig.json();
      if (jsonConfig.success && jsonConfig.data) {
        setSmtpServidor(jsonConfig.data.smtpServidor || "");
        setSmtpPorta(jsonConfig.data.smtpPorta || 587);
        setSmtpUsuario(jsonConfig.data.smtpUsuario || "");
        setSmtpSenha(""); // a senha nunca volta do servidor; em branco = manter a atual
        setSmtpSenhaDefinida(Boolean(jsonConfig.data.senhaDefinida));
        setFrequencia(jsonConfig.data.frequencia || "DIARIO");
        setHorarioEnquadrado(jsonConfig.data.horarioEnquadrado || "08:00");
        setNotificacaoAtiva(jsonConfig.data.notificacaoAtiva ?? true);
      }

      const resDest = await fetch("/api/admin/notificacoes/destinatarios");
      const jsonDest = await resDest.json();
      if (jsonDest.success) {
        setTodosDestinatarios(jsonDest.data || []);
      }
    } catch {
      setErro("Erro ao carregar ecossistema de notificações automáticas.");
    }
  }

  async function handleSalvarConfigSMTP(e: React.FormEvent) {
    e.preventDefault();
    setProcessando(true);
    try {
      const res = await fetch("/api/admin/notificacoes/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          smtpServidor,
          smtpPorta,
          smtpUsuario,
          smtpSenha,
          frequencia,
          horarioEnquadrado,
          notificacaoAtiva
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || "Erro ao salvar SMTP.");
      setSucesso("Motor de notificações updated com sucesso!");
    } catch (err) {
      setErro(mensagemDeErro(err));
    } finally {
      setProcessando(false);
    }
  }

  async function handleAdicionarEmailAdicional(e: React.FormEvent) {
    e.preventDefault();
    if (!novoEmailAdicional.trim()) return;
    setProcessando(true);
    try {
      const res = await fetch("/api/admin/notificacoes/destinatarios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: novoEmailAdicional })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || "Erro ao incluir destinatário.");
      
      setNovoEmailAdicional("");
      setSucesso("E-mail adicional de cópia inserido!");
      await carregarDadosNotificacoes();
    } catch (err) {
      setErro(mensagemDeErro(err));
    } finally {
      setProcessando(false);
    }
  }

  async function handleRemoverEmailAdicional(id: string) {
    if (!(await confirmar({ titulo: "Remover destinatário?", mensagem: "O e-mail deixa de receber os alertas de vencimento.", textoConfirmar: "Remover", perigo: true }))) return;
    setProcessando(true);
    try {
      const res = await fetch(`/api/admin/notificacoes/destinatarios?id=${id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || "Erro ao remover.");
      
      setSucesso("Destinatário adicional excluído.");
      await carregarDadosNotificacoes();
    } catch (err) {
      setErro(mensagemDeErro(err));
    } finally {
      setProcessando(false);
    }
  }

  async function handleCriarUsuario(e: React.FormEvent) {
    e.preventDefault();
    setProcessando(true);
    try {
      const res = await fetch("/api/admin/usuarios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nome, email, senha, role }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || "Erro ao criar usuário.");

      setSucesso(`Usuário ${email} cadastrado com sucesso!`);
      setNome(""); setEmail(""); setSenha(""); setRole("USER");
      await carregarDados();
    } catch (err) { 
      setErro(mensagemDeErro(err)); 
    } finally { 
      setProcessando(false); 
    }
  }

  function abrirModalEdicao(u: UsuarioLista) {
    setModalUsuario(u);
    setNovaRole(u.role);
    setNovaSenha("");
    setResetarMFASwitch(false);
  }

  async function handleSalvarEdicaoUsuario(e: React.FormEvent) {
    e.preventDefault();
    if (!modalUsuario) return;
    setProcessando(true);

    try {
      const res = await fetch("/api/admin/usuarios", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: modalUsuario.id,
          role: novaRole,
          senha: novaSenha.trim() || undefined,
          resetarMFA: resetarMFASwitch
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || "Erro ao atualizar credencial.");

      setSucesso(`Perfil de ${modalUsuario.email} modificado com sucesso.`);
      setModalUsuario(null);
      await carregarDados();
    } catch (err) {
      setErro(mensagemDeErro(err));
    } finally {
      setProcessando(false);
    }
  }

  async function handleExcluirUsuario(u: UsuarioLista) {
    if (u.email === session?.user?.email) {
      avisar("Você não pode excluir a sua própria conta.", "erro");
      return;
    }

    if (!(await confirmar({ titulo: "Excluir usuário?", mensagem: `${u.nome} (${u.email}) perde o acesso na hora. Os registros de auditoria dele são mantidos.`, textoConfirmar: "Excluir", perigo: true }))) return;

    setProcessando(true);
    try {
      const res = await fetch(`/api/admin/usuarios?id=${u.id}`, { method: "DELETE" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.message || "Erro ao deletar usuário.");

      setSucesso("Acesso revogado e credencial excluída.");
      await carregarDados();
    } catch (err) {
      setErro(mensagemDeErro(err));
    } finally {
      setProcessando(false);
    }
  }

  const handleBaixarModelo = () => {
    const conteudoCSV = 
      "norma;descricao_norma;codigo;descricao\n" +
      "ISO 27001:2022;Sistema de Gestao da Seguranca da Informacao;A.5.1;Politicas de seguranca da informacao devem ser definidas e revisadas.\n" +
      "LGPD;Lei Geral de Protecao de Dados Pessoais do Brasil;Art. 7, I;O tratamento de dados pessoais podera ser realizado mediante o consentimento do titular.";
    
    const blob = new Blob(["\uFEFF" + conteudoCSV], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url; 
    link.setAttribute("download", "modelo_importacao_grc.csv");
    document.body.appendChild(link); 
    link.click(); 
    document.body.removeChild(link);
  };

  const handleMudarArquivo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const arquivo = e.target.files?.[0]; if (!arquivo) return;
    const leitor = new FileReader();
    leitor.onload = (evento) => {
      const texto = evento.target?.result as string;
      try {
        const linhasRaw = texto.split(/\r?\n/);
        if (linhasRaw.length < 2) throw new Error("O arquivo está vazio ou não possui cabeçalho.");
        
        const cabecalho = linhasRaw[0];
        const separador = cabecalho.includes(";") ? ";" : ",";
        
        const normalizarChave = (str: string) =>
          str.trim()
             .toLowerCase()
             .normalize("NFD")
             .replace(/[\u0300-\u036f]/g, "") 
             .replace(/^["']|["']$/g, "");

        const colunasCabecalho = cabecalho.split(separador).map(c => normalizarChave(c));
        
        const idxNorma = colunasCabecalho.indexOf("norma");
        const idxDescNorma = colunasCabecalho.indexOf("descricao_norma");
        const idxCodigo = colunasCabecalho.indexOf("codigo");
        const idxDescricao = colunasCabecalho.indexOf("descricao");
        
        if (idxNorma === -1 || idxDescNorma === -1 || idxCodigo === -1 || idxDescricao === -1) {
          throw new Error("Colunas ausentes no cabeçalho. Utilize exatamente: norma;descricao_norma;codigo;descricao");
        }
        
        const linhasProcessadas: PreviaLinha[] = [];
        for (let i = 1; i < linhasRaw.length; i++) {
          if (!linhasRaw[i].trim()) continue;
          
          const colunas = linhasRaw[i].split(separador).map(c => c.trim().replace(/^["']|["']$/g, ""));
          if (colunas.length < 4) continue;
          
          linhasProcessadas.push({
            norma: colunas[idxNorma] || "",
            descricaoNorma: colunas[idxDescNorma] || "",
            codigo: colunas[idxCodigo] || "",
            descricao: colunas[idxDescricao] || ""
          });
        }
        
        if (linhasProcessadas.length === 0) throw new Error("Nenhuma linha válida encontrada para processamento.");
        setDadosPrevia(linhasProcessadas);
        setSucesso("Arquivo CSV validado e estruturado!");
      } catch (err) { 
        setErro(mensagemDeErro(err)); 
        setDadosPrevia([]); 
      }
    };
    leitor.readAsText(arquivo, "UTF-8");
  };

  async function handleConfirmarImportacao() {
    if (dadosPrevia.length === 0) return;
    setProcessando(true);
    try {
      const linesParaAPI = dadosPrevia.map(linha => ({
        codigoNorma: linha.norma,
        descricaoNorma: linha.descricaoNorma.trim() !== "" ? linha.descricaoNorma : `${linha.norma} - Descrição via Planilha`, 
        codigoRequisito: linha.codigo,
        descricao: linha.descricao
      }));

      const res = await fetch("/api/importar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ linhas: linesParaAPI })
      });
      
      const resultado = await res.json();
      if (!res.ok) throw new Error(resultado.message || "Erro na importação.");
      
      setSucesso(`Carga executada com sucesso! Itens e descrições integrados.`);
      setDadosPrevia([]);
      await carregarDados();
    } catch (err) { 
      setErro(mensagemDeErro(err)); 
    } finally { 
      setProcessando(false); 
    }
  }

  async function handleSalvarBranding(e: React.FormEvent) {
    e.preventDefault();
    setProcessando(true);
    try {
      const res = await fetch("/api/admin/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nomeEmpresa }),
      });
      if (!res.ok) throw new Error("Erro ao atualizar branding.");
      setSucesso("Identidade corporativa atualizada!");
      await carregarDados();
    } catch (err) { setErro(mensagemDeErro(err)); } finally { setProcessando(false); }
  }

  async function handleZerarSistema() {
    // Dupla checagem: o modal exige digitar o próprio e-mail; a API exige a frase de confirmação
    const ok = await confirmar({
      titulo: "Apagar todos os dados de GRC?",
      mensagem: "Normas, requisitos, controles e evidências (com os arquivos) serão apagados. A trilha de auditoria é mantida. Não há como desfazer.",
      textoConfirmar: "Apagar tudo",
      perigo: true,
      exigirTexto: session?.user?.email ?? "",
    });
    if (!ok) return;
    setProcessando(true);
    try {
      const confirmacao = "APAGAR TODOS OS DADOS"; // frase exigida pela API após a dupla confirmação acima
      const res = await fetch("/api/admin/reset", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmacao }),
      });
      if (!res.ok) throw new Error("Erro de processamento no reset.");
      avisar("Dados de GRC e arquivos apagados.", "sucesso");
      setTimeout(() => window.location.reload(), 1500);
    } catch (err) { setErro(mensagemDeErro(err)); setProcessando(false); }
  }

  // 🚀 NOVO RECURSO: Disparador de e-mail de teste via painel administrativo
  async function handleDispararTesteNotificacao() {
    if (!(await confirmar({ titulo: "Disparar os alertas agora?", mensagem: "Os responsáveis por controles vencidos ou a vencer em 7 dias recebem o e-mail imediatamente.", textoConfirmar: "Disparar" }))) return;
    setProcessando(true);
    setErro(null);
    setSucesso(null);

    try {
      const res = await fetch("/api/admin/notificacoes/testar", { method: "POST" });

      const json = await res.json().catch(() => ({}));

      if (!res.ok) {
        throw new Error(json.message || `O servidor retornou status ${res.status} no processamento.`);
      }

      setSucesso("🚀 Motor acionado! Alertas processados e enviados aos destinatários.");
    } catch (err) {
      console.error("Erro ao disparar teste de e-mail:", err);
      setErro(mensagemDeErro(err, "Erro ao conectar com o microsserviço de CRON."));
    } finally {
      setProcessando(false);
    }
  }

  if (carregando || status === "loading") {
    return (
      <div className="py-20 text-center space-y-3">
        <div className="w-10 h-10 border-4 border-indigo-500/20 border-t-indigo-500 rounded-full animate-spin mx-auto" />
        <p className="text-sm text-slate-400">Carregando painel de controle corporativo...</p>
      </div>
    );
  }

  return (
    <main className="max-w-6xl mx-auto px-6 py-10 space-y-8">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
          ⚙️ Painel de Controle de TI
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">White-label, provisionamento de acessos, importações e trilhas de logs</p>
      </div>

      {(erro || sucesso) && (
        <div className={`rounded-lg border px-4 py-3 text-sm font-medium ${
          erro ? "bg-red-950/40 border-red-800/60 text-red-300" : "bg-emerald-950/40 border-emerald-800/60 text-emerald-300"
        }`}>
          {erro ?? sucesso}
        </div>
      )}

      {/* Navegação por Abas Horizontal */}
      <div className="flex border-b border-slate-800 gap-2 overflow-x-auto scrollbar-none">
        <button onClick={() => setAbaAtiva("usuarios")} className={`px-4 py-2 text-xs font-semibold uppercase tracking-wider border-b-2 transition-all cursor-pointer whitespace-nowrap ${abaAtiva === "usuarios" ? "border-indigo-500 text-white" : "border-transparent text-slate-500 hover:text-slate-300"}`}>
          👥 Usuários
        </button>
        <button onClick={() => setAbaAtiva("importar")} className={`px-4 py-2 text-xs font-semibold uppercase tracking-wider border-b-2 transition-all cursor-pointer whitespace-nowrap ${abaAtiva === "importar" ? "border-indigo-500 text-white" : "border-transparent text-slate-500 hover:text-slate-300"}`}>
          📥 Importar Planilha
        </button>
        <button onClick={() => setAbaAtiva("branding")} className={`px-4 py-2 text-xs font-semibold uppercase tracking-wider border-b-2 transition-all cursor-pointer whitespace-nowrap ${abaAtiva === "branding" ? "border-indigo-500 text-white" : "border-transparent text-slate-500 hover:text-slate-300"}`}>
          🏷️ Empresa & Branding
        </button>
        <button onClick={() => setAbaAtiva("logs")} className={`px-4 py-2 text-xs font-semibold uppercase tracking-wider border-b-2 transition-all cursor-pointer whitespace-nowrap ${abaAtiva === "logs" ? "border-indigo-500 text-white" : "border-transparent text-slate-500 hover:text-slate-300"}`}>
          📜 Logs de Auditoria
        </button>
        <button onClick={() => setAbaAtiva("notificacoes")} className={`px-4 py-2 text-xs font-semibold uppercase tracking-wider border-b-2 transition-all cursor-pointer whitespace-nowrap ${abaAtiva === "notificacoes" ? "border-indigo-500 text-white" : "border-transparent text-slate-500 hover:text-slate-300"}`}>
          🔔 Notificações
        </button>
        <button onClick={() => setAbaAtiva("integracoes")} className={`px-4 py-2 text-xs font-semibold uppercase tracking-wider border-b-2 transition-all cursor-pointer whitespace-nowrap ${abaAtiva === "integracoes" ? "border-indigo-500 text-white" : "border-transparent text-slate-500 hover:text-slate-300"}`}>
          🔗 Integrações
        </button>
        <button onClick={() => setAbaAtiva("perigo")} className={`px-4 py-2 text-xs font-semibold uppercase tracking-wider border-b-2 transition-all cursor-pointer whitespace-nowrap ${abaAtiva === "perigo" ? "border-red-500 text-red-400" : "border-transparent text-slate-500 hover:text-red-500/60"}`}>
          🚨 Zona de Perigo
        </button>
      </div>

      {abaAtiva === "usuarios" && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <form onSubmit={handleCriarUsuario} className="md:col-span-1 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4 h-fit">
            <h3 className="text-sm font-semibold text-white">Criar Nova Credencial</h3>
            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Nome Completo</label>
              <input type="text" required value={nome} onChange={(e) => setNome(e.target.value)} placeholder="ex: Patrick Figueiredo" className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none" />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">E-mail Corporativo</label>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nome@empresa.com" className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none" />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Senha de Acesso Inicial</label>
              <input type="password" required value={senha} onChange={(e) => setSenha(e.target.value)} placeholder="••••••••" className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none" />
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Nível de Acesso (Role)</label>
              <select value={role} onChange={(e) => setRole(e.target.value)} className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none">
                <option value="USER">USER (Apenas anexa provas)</option>
                <option value="AUDITOR">AUDITOR (Altera status e valida)</option>
                <option value="ADMIN">ADMIN (Controle total do GRC)</option>
              </select>
            </div>
            <button type="submit" disabled={processando} className="w-full bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold py-2.5 rounded-lg transition-colors cursor-pointer">
              {processando ? "Criando..." : "Provisionar Usuário"}
            </button>
          </form>

          <div className="md:col-span-2 bg-slate-900 border border-slate-800 rounded-xl overflow-hidden h-fit">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                <tr>
                  <th className="px-4 py-3">Nome / E-mail</th>
                  <th className="px-4 py-3 text-center">Nível de Acesso</th>
                  <th className="px-4 py-3 text-center">Segurança</th>
                  <th className="px-4 py-3 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {usuarios.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-slate-500">Nenhum usuário secundário retornado do banco.</td>
                  </tr>
                ) : (
                  usuarios.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-800/20">
                      <td className="px-4 py-3">
                        <p className="font-medium text-white">{u.nome}</p>
                        <p className="text-slate-500 text-[11px]">{u.email}</p>
                      </td>
                      <td className="px-4 py-3 text-center">
                        <span className={`px-2 py-0.5 font-bold rounded text-[10px] uppercase border ${
                          u.role === 'ADMIN' ? 'bg-red-950/40 text-red-400 border-red-900/40' :
                          u.role === 'AUDITOR' ? 'bg-indigo-950/40 text-indigo-400 border-indigo-900/40' :
                          'bg-slate-800 text-slate-400 border-slate-700'
                        }`}>{u.role}</span>
                        {u.origem && u.origem !== "LOCAL" && (
                          <span className="ml-1 px-2 py-0.5 font-bold rounded text-[10px] uppercase border bg-sky-950/40 text-sky-300 border-sky-900/40" title="Conta do login corporativo">
                            {u.origem === "ENTRA" ? "Entra ID" : "Google"}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-center">
                        {u.mfaAtivo ? (
                          <span className="px-2 py-0.5 font-bold rounded text-[9px] uppercase bg-emerald-950/40 border border-emerald-900/40 text-emerald-400 select-none">
                            🔒 MFA ATIVO
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 font-bold rounded text-[9px] uppercase bg-slate-800 text-slate-500 border border-slate-700/50 select-none">
                            🔓 Desprotegido
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right space-x-2">
                        <button onClick={() => abrirModalEdicao(u)} className="text-indigo-400 hover:text-indigo-300 font-semibold px-2 py-1 hover:bg-indigo-950/40 rounded transition-all cursor-pointer">Editar</button>
                        <button onClick={() => handleExcluirUsuario(u)} className="text-red-400 hover:text-red-300 font-semibold px-2 py-1 hover:bg-red-950/40 rounded transition-all cursor-pointer">Excluir</button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {modalUsuario && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-xl max-w-sm w-full p-6 space-y-4 shadow-2xl">
            <div>
              <h3 className="text-sm font-bold text-white">Configurações de Acesso</h3>
              <p className="text-xs text-slate-500 mt-0.5 truncate">{modalUsuario.email}</p>
            </div>
            <form onSubmit={handleSalvarEdicaoUsuario} className="space-y-4">
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Nível de Permissão</label>
                <select value={novaRole} onChange={(e) => setNovaRole(e.target.value)} className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none">
                  <option value="USER">USER (Apenas anexa provas)</option>
                  <option value="AUDITOR">AUDITOR (Altera status e valida)</option>
                  <option value="ADMIN">ADMIN (Controle total do GRC)</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Forçar Nova Senha</label>
                <input type="password" value={novaSenha} onChange={(e) => setNovaSenha(e.target.value)} placeholder="Deixe em branco para manter a atual" className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none" />
              </div>
              
              {modalUsuario.mfaAtivo && (
                <div className="bg-red-950/20 border border-red-900/30 p-3 rounded-lg flex items-center justify-between gap-4">
                  <div>
                    <p className="text-xs font-bold text-red-400 uppercase">Revogar Dispositivo</p>
                    <p className="text-[10px] text-slate-400 mt-0.5">Desativa o aplicativo autenticador do colaborador.</p>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer flex-shrink-0">
                    <input type="checkbox" checked={resetarMFASwitch} onChange={(e) => setResetarMFASwitch(e.target.checked)} className="sr-only peer" />
                    <div className="w-7 h-4 bg-slate-800 rounded-full peer peer-checked:after:translate-x-full peer-checked:bg-red-600 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-slate-400 after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:after:bg-white" />
                  </label>
                </div>
              )}

              <div className="flex gap-2 justify-end pt-2">
                <button type="button" onClick={() => setModalUsuario(null)} className="text-xs font-semibold text-slate-400 hover:text-white px-3 py-2 rounded-lg border border-slate-800 hover:border-slate-700 transition-colors cursor-pointer">Fechar</button>
                <button type="submit" disabled={processando} className="text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white px-4 py-2 rounded-lg transition-colors cursor-pointer">{processando ? "Salvando..." : "Salvar Alterações"}</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {abaAtiva === "importar" && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="md:col-span-1 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4 h-fit">
            <h3 className="text-sm font-semibold text-white">Carregar Planilha</h3>
            <p className="text-xs text-slate-400 leading-relaxed">Carregue a listagem de requisitos estruturada nas colunas padrão para popular o banco.</p>
            <button onClick={handleBaixarModelo} type="button" className="w-full text-xs font-semibold text-indigo-400 hover:text-indigo-300 bg-indigo-950/30 border border-indigo-900/40 py-2 rounded-lg transition-all cursor-pointer">
              📊 Baixar Planilha Modelo (.CSV)
            </button>
            <label className="flex flex-col items-center justify-center border border-dashed border-slate-700 hover:border-indigo-500 bg-slate-950/40 rounded-lg p-6 cursor-pointer text-center group transition-all">
              <span className="text-xs font-medium text-slate-400 group-hover:text-white">Escolher Arquivo .CSV</span>
              <input type="file" accept=".csv" onChange={handleMudarArquivo} className="hidden" />
            </label>
          </div>

          <div className="md:col-span-2 bg-slate-900 border border-slate-800 rounded-xl p-5 flex flex-col justify-between min-h-[250px]">
            <div className="space-y-3 w-full">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">Pré-visualização dos Dados</h3>
                {dadosPrevia.length > 0 && <span className="text-xs font-mono bg-slate-950 border border-slate-800 px-2 py-0.5 rounded text-indigo-400">{dadosPrevia.length} lines</span>}
              </div>
              {dadosPrevia.length === 0 ? (
                <div className="border border-dashed border-slate-800 rounded-xl py-12 text-center text-xs text-slate-600">Nenhum arquivo processado até o momento.</div>
              ) : (
                <div className="max-h-[200px] overflow-y-auto border border-slate-800 rounded-lg">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-950 sticky top-0 text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="px-3 py-2">Framework / Norma</th>
                        <th className="px-3 py-2">Cód. Requisito</th>
                        <th className="px-3 py-2">Descrição Completa</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/50 bg-slate-950/10">
                      {dadosPrevia.map((item, index) => (
                        <tr key={index} className="hover:bg-slate-800/20 text-slate-300">
                          <td className="px-3 py-2">
                            <p className="font-semibold text-indigo-400">{item.norma}</p>
                            <p className="text-[10px] text-slate-500 font-sans truncate max-w-[120px]" title={item.descricaoNorma}>{item.descricaoNorma}</p>
                          </td>
                          <td className="px-3 py-2 font-mono text-violet-400">{item.codigo}</td>
                          <td className="px-3 py-2 truncate max-w-[240px]" title={item.descricao}>{item.descricao}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            {dadosPrevia.length > 0 && (
              <div className="pt-4 border-t border-slate-800/60 flex justify-end">
                <button onClick={handleConfirmarImportacao} disabled={processando} className="bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-xs px-4 py-2 rounded-lg transition-all cursor-pointer">
                  {processando ? "Gravando Registros..." : "Confirmar e Gravar no Banco"}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {abaAtiva === "branding" && (
        <form onSubmit={handleSalvarBranding} className="max-w-xl bg-slate-900 border border-slate-800 rounded-xl p-6 space-y-4">
          <h3 className="text-sm font-semibold text-white">Identidade da Plataforma (White-label)</h3>
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">Nome de Exibição Corporativo (Layout Superior)</label>
            <input type="text" required value={nomeEmpresa} onChange={(e) => setNomeEmpresa(e.target.value)} placeholder="ex: Minha Empresa S.A." className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2.5 text-xs text-white focus:outline-none" />
          </div>
          <div className="text-xs text-slate-500 bg-slate-950 border border-slate-800 p-3 rounded-lg leading-relaxed">
            💡 <strong>Customização de Imagens:</strong> Substitua as imagens na pasta física <code>public/</code> por arquivos com os nomes exatos de <code>logo.png</code> e <code>favicon.ico</code>.
          </div>
          <button type="submit" disabled={processando} className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold px-4 py-2 rounded-lg transition-colors cursor-pointer">
            {processando ? "Salvando..." : "Salvar Configurações"}
          </button>
        </form>
      )}

      {abaAtiva === "logs" && (
        <div className="mb-3 flex justify-end">
          <CampoBusca valor={listaLogs.termo} aoMudar={listaLogs.setTermo} placeholder="Buscar ação, detalhe ou usuário" />
        </div>
      )}

      {abaAtiva === "logs" && integridade && (
        <div className={`mb-3 rounded-lg border px-4 py-3 text-xs ${integridade.integra ? "border-emerald-800/60 bg-emerald-950/30 text-emerald-300" : "border-red-800/60 bg-red-950/40 text-red-300"}`}>
          {integridade.integra
            ? `Cadeia de hash íntegra: ${integridade.total} registros verificados.`
            : "Cadeia de hash quebrada: há registros alterados ou removidos. Verifique o banco e o backup."}
          {integridade.ultimoHash && <span className="block mt-1 font-mono text-[10px] text-slate-500 break-all">Último hash: {integridade.ultimoHash}</span>}
        </div>
      )}

      {abaAtiva === "logs" && (
        <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
              <tr>
                <th className="px-4 py-3 w-40">Horário</th>
                <th className="px-4 py-3 w-32">Ação</th>
                <th className="px-4 py-3">Colaborador / Histórico</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 font-mono">
              {listaLogs.itensDaPagina.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-4 py-8 text-center text-slate-600 font-sans">Nenhuma atividade registrada na trilha de auditoria.</td>
                </tr>
              ) : (
                listaLogs.itensDaPagina.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-800/20 text-slate-300">
                    <td className="px-4 py-3 text-slate-500">{new Date(l.criadoEm).toLocaleString("pt-BR")}</td>
                    <td className="px-4 py-3"><span className="text-indigo-400 font-bold">{l.acao}</span></td>
                    <td className="px-4 py-3">
                      <span className="text-white font-sans font-medium">{l.colaborador || l.usuario?.nome || "Sistema"}</span>
                      <p className="text-slate-400 mt-0.5 font-sans">{l.detalhes}</p>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
          <Paginacao pagina={listaLogs.pagina} totalPaginas={listaLogs.totalPaginas} aoMudar={listaLogs.setPagina} />
        </div>
      )}

      {abaAtiva === "notificacoes" && (
        <div className="space-y-6">
          {/* 🚀 CABEÇALHO DA ABA DA NOTIFICAÇÃO ADAPTADO COM O BOTÃO DE DISPARO DE TESTE */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-slate-900 border border-slate-800 p-4 rounded-xl">
            <div>
              <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
                🔔 Console do Motor de Notificações
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">Gerencie os disparos automáticos e valide os fluxos de e-mail cadastrados.</p>
            </div>
            <button
              type="button"
              disabled={processando}
              onClick={handleDispararTesteNotificacao}
              className="flex items-center justify-center gap-2 bg-violet-600 hover:bg-violet-500 disabled:bg-violet-800 text-white text-xs font-semibold px-4 py-2.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap shadow-lg shadow-violet-950/20"
            >
              <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 19l9 2-9-18-9 18 9-2zm0 0v-8" />
              </svg>
              {processando ? "Disparando..." : "Forçar Envio de Teste"}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <form onSubmit={handleSalvarConfigSMTP} className="md:col-span-1 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4 h-fit">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-white">Configurar Saída SMTP</h3>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input type="checkbox" checked={notificacaoAtiva} onChange={(e) => setNotificacaoAtiva(e.target.checked)} className="sr-only peer" />
                  <div className="w-7 h-4 bg-slate-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-slate-400 after:border-slate-300 after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-indigo-600 peer-checked:after:bg-white"></div>
                </label>
              </div>
              
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Servidor SMTP</label>
                <input type="text" required value={smtpServidor} onChange={(e) => setSmtpServidor(e.target.value)} placeholder="smtp.titan.email" className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500" />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div className="col-span-2">
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Usuário / E-mail</label>
                  <input type="email" required value={smtpUsuario} onChange={(e) => setSmtpUsuario(e.target.value)} placeholder="alerta@empresa.com" className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500" />
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Porta</label>
                  <input type="number" required value={smtpPorta} onChange={(e) => setSmtpPorta(Number(e.target.value))} placeholder="587" className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500" />
                </div>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Senha do E-mail</label>
                <input type="password" required={!smtpSenhaDefinida} autoComplete="new-password" value={smtpSenha} onChange={(e) => setSmtpSenha(e.target.value)} placeholder={smtpSenhaDefinida ? "Definida (deixe em branco para manter)" : "Senha do SMTP"} className="w-full bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500" />
              </div>

              <div className="border-t border-slate-800/60 pt-3 grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Frequência</label>
                  <select value={frequencia} onChange={(e) => setFrequencia(e.target.value)} className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-2 text-xs text-white focus:outline-none">
                    <option value="DIARIO">Diário</option>
                    <option value="SEMANAL">Semanal</option>
                    <option value="MENSAL">Mensal</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1">Horário de Envio</label>
                  <input type="time" required value={horarioEnquadrado} onChange={(e) => setHorarioEnquadrado(e.target.value)} className="w-full bg-slate-800 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-white focus:outline-none focus:border-indigo-500" />
                </div>
              </div>

              <button type="submit" disabled={processando} className="w-full bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold py-2.5 rounded-lg transition-colors cursor-pointer">
                {processando ? "Salvando..." : "Salvar Configurações"}
              </button>
            </form>

            <div className="md:col-span-2 bg-slate-900 border border-slate-800 rounded-xl p-5 space-y-4 h-fit">
              <div>
                <h3 className="text-sm font-semibold text-white">📋 Lista de Destinatários Integrada</h3>
                <p className="text-xs text-slate-500 mt-0.5">Os responsáveis pelos controles ativos entram de forma automática. Inclua e-mails adicionais de auditoria abaixo.</p>
              </div>

              <form onSubmit={handleAdicionarEmailAdicional} className="flex gap-2 max-w-md">
                <input type="email" required placeholder="diretoria@empresa.com" value={novoEmailAdicional} onChange={(e) => setNovoEmailAdicional(e.target.value)} className="flex-1 bg-slate-800 border border-slate-700 rounded-lg px-3 py-2 text-xs text-white focus:outline-none focus:border-indigo-500" />
                <button type="submit" disabled={processando} className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold px-4 py-2 rounded-lg transition-colors cursor-pointer whitespace-nowrap">
                  ➕ Adicionar Cópia
                </button>
              </form>

              <div className="border border-slate-800 rounded-lg overflow-hidden">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-950 text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="px-4 py-2.5">Endereço de E-mail</th>
                      <th className="px-4 py-2.5 text-center">Origem / Vínculo</th>
                      <th className="px-4 py-2.5 text-right">Ação</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 bg-slate-950/10">
                    {todosDestinatarios.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="px-4 py-6 text-center text-slate-600">Nenhum e-mail atrelado no ecossistema de compliance.</td>
                      </tr>
                    ) : (
                      todosDestinatarios.map((dest, index) => (
                        <tr key={index} className="hover:bg-slate-800/20 text-slate-300">
                          <td className="px-4 py-3 font-medium text-slate-200">{dest.email}</td>
                          <td className="px-4 py-3 text-center">
                            {dest.tipo === "RESPONSAVEL" ? (
                              <span className="px-2 py-0.5 text-[9px] font-bold uppercase bg-violet-950/50 text-violet-400 border border-violet-900/40 rounded-full">
                                👤 Dono de Controle
                              </span>
                            ) : (
                              <span className="px-2 py-0.5 text-[9px] font-bold uppercase bg-slate-800 text-slate-400 border border-slate-700 rounded-full">
                                📩 Cópia Adicional
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {dest.tipo === "ADICIONAL" && dest.id ? (
                              <button onClick={() => handleRemoverEmailAdicional(dest.id!)} type="button" className="text-red-400 hover:text-red-300 font-semibold px-2 py-1 hover:bg-red-950/40 rounded transition-all cursor-pointer">
                                Remover
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-600 pr-2 italic select-none">Vinculado</span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {abaAtiva === "integracoes" && eAdmin && <IntegracaoGovernorWeb />}

      {abaAtiva === "perigo" && (
        <div className="bg-red-950/20 border border-red-900/40 rounded-xl p-6 space-y-4 max-w-2xl">
          <h3 className="text-sm font-semibold text-red-400 flex items-center gap-1.5">⚠️ Ações Destrutivas Irreversíveis</h3>
          <p className="text-xs text-slate-400 leading-relaxed">Ao acionar o botão de reset, a aplicação apagará em cascata todos os registros do banco de dados e executará uma limpeza na pasta de armazenamento física do servidor NodeJS.</p>
          <div className="pt-2">
            <button onClick={handleZerarSistema} disabled={processando} type="button" className="bg-red-600 hover:bg-red-500 text-white text-xs font-bold px-4 py-2.5 rounded-lg transition-colors cursor-pointer shadow-lg shadow-red-950/40">
              {processando ? "Limpando Ecossistema..." : "Zerar Todas as Normas e Evidências"}
            </button>
          </div>
        </div>
      )}
    </main>
  );
}