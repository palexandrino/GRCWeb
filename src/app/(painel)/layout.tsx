// src/app/(painel)/layout.tsx
"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import UserMenu from "@/components/UserMenu";
import { DialogoProvider } from "@/components/Dialogo";

// Mapeamento centralizado de títulos de aba por rota do painel
const TITULOS_ROTAS: Record<string, string> = {
  "/": "Dashboard · GRCWeb",
  "/normas": "Frameworks Normativos · GRCWeb",
  "/biblioteca": "Biblioteca de frameworks · GRCWeb",
  "/requisitos": "Requisitos de Compliance · GRCWeb",
  "/controles": "Controles de Segurança · GRCWeb",
  "/evidencias": "Repositório de Evidências · GRCWeb",
  "/riscos": "Registro de Riscos · GRCWeb",
  "/achados": "Achados e Planos de Ação · GRCWeb",
  "/politicas": "Políticas · GRCWeb",
  "/fornecedores": "Riscos de Fornecedores · GRCWeb",
  "/ativos": "Inventário de Ativos · GRCWeb",
  "/incidentes": "Registro de Incidentes · GRCWeb",
  "/auditorias": "Auditorias Externas · GRCWeb",
  "/trust-center": "Trust Center · GRCWeb",
  "/auditor": "Área do Auditor Externo · GRCWeb",
  "/admin": "Painel de Controle de TI · GRCWeb",
};

export default function PainelLayout({ children }: { children: React.ReactNode }) {
  const { data: session } = useSession();
  const pathname = usePathname() || "/";
  // Auditor externo (v0.14.0): o "início" dele é o portal da auditoria.
  const inicio = session?.user?.role === "AUDITOR_EXTERNO" ? "/auditor" : "/";
  
  // Guardamos o nome padrão e garantimos um fallback de segurança
  const [nomeEmpresa, setNomeEmpresa] = useState("Governança · Risco · Compliance");

  // EFFECT 1: Cuida estritamente de mudar o título da aba/guia do navegador
  useEffect(() => {
    // Se a rota exata estiver mapeada, usa o título dela. 
    // Caso contrário, faz um tratamento estético (ex: /normas/nova -> "Normas · GRCWeb")
    if (TITULOS_ROTAS[pathname]) {
      document.title = TITULOS_ROTAS[pathname];
    } else if (pathname.startsWith("/controles/")) {
      document.title = "Controle · GRCWeb";
    } else {
      // Cria um título dinâmico para sub-rotas pegando a primeira palavra relevante
      const segmento = pathname.split("/")[1];
      if (segmento) {
        const nomeFormatado = segmento.charAt(0).toUpperCase() + segmento.slice(1);
        document.title = `${nomeFormatado} · ${nomeEmpresa}`;
      } else {
        document.title = `GRCWeb · ${nomeEmpresa}`;
      }
    }
  }, [pathname, nomeEmpresa]);

  // EFFECT 2: Busca o nome customizado no banco de forma assíncrona e segura
  useEffect(() => {
    let ativo = true;

    async function carregarBranding() {
      try {
        const res = await fetch("/api/admin/config");
        if (!res.ok) return;
        
        const json = await res.json();
        if (ativo && json && json.success && json.data?.nomeEmpresa) {
          setNomeEmpresa(json.data.nomeEmpresa);
        }
      } catch {
        console.log("Aguardando inicialização da API de Branding...");
      }
    }

    carregarBranding();

    return () => {
      ativo = false;
    };
  }, [pathname]); // Sincroniza suavemente ao mudar de rota

  return (
    <DialogoProvider>
    <div className="min-h-screen bg-slate-950 text-slate-100 font-sans flex flex-col">
      {/* ── HEADER GLOBAL ── */}
      <header className="border-b border-slate-800 bg-slate-900/60 backdrop-blur-sm sticky top-0 z-50 w-full">
        <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between gap-4">
          
          {/* Lado Esquerdo: Navegação e Identidade */}
          <div className="flex items-center gap-4">
            {pathname !== inicio && (
              <Link 
                href={inicio} 
                className="text-xs text-slate-400 hover:text-white border border-slate-800 hover:border-slate-700 bg-slate-950 px-2.5 py-1.5 rounded-lg transition-colors flex items-center gap-1 font-medium select-none"
              >
                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5L8.25 12l7.5-7.5" />
                </svg>
                Início
              </Link>
            )}

            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-indigo-600 flex items-center justify-center font-bold text-white text-sm select-none">
                🔷
              </div>
              <div>
                <h1 className="text-base font-semibold text-white tracking-tight">Sistema GRCWeb</h1>
                <p className="text-xs text-slate-400 font-medium transition-all">{nomeEmpresa}</p>
              </div>
            </div>
          </div>

          {/* Lado Direito: Menu de Perfil */}
          <div className="flex items-center">
            <UserMenu />
          </div>

        </div>
      </header>

      {/* ── CONTEÚDO DA PÁGINA ── */}
      <div className="flex-1 w-full">
        {children}
      </div>
    </div>
    </DialogoProvider>
  );
}
