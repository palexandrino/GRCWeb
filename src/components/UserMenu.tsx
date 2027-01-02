// src/components/UserMenu.tsx
"use client";

import { signOut, useSession } from "next-auth/react";
import Link from "next/link";

export default function UserMenu() {
  const { data: session } = useSession();

  // Captura os dados da sessão logada
  const nomeUsuario = session?.user?.name || "Usuário GRC";
  const emailUsuario = session?.user?.email || "";
  
  // Role injetada no JWT (tipada em src/types/next-auth.d.ts)
  const roleUsuario = session?.user?.role || "USER";
  
  // Condicional estrita: se for ADMIN, habilita a engrenagem
  const eAdmin = roleUsuario === "ADMIN";

  return (
    <div className="relative group inline-block">
      
      {/* Botão Gatilho (Onde passa o mouse) */}
      <button className="flex items-center gap-2 px-4 py-2 bg-slate-900 border border-slate-800 rounded-lg text-sm font-medium text-slate-200 hover:border-slate-700 transition-colors cursor-pointer">
        <div className="w-6 h-6 rounded-full bg-indigo-600 flex items-center justify-center text-xs font-bold text-white uppercase select-none">
          {nomeUsuario.substring(0, 2)}
        </div>
        <span>{nomeUsuario}</span>
        <svg className="w-4 h-4 text-slate-500 group-hover:text-slate-300 transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {/* Caixa Dropdown (Aparece no hover do 'group') */}
      <div className="absolute right-0 mt-2 w-56 bg-slate-900 border border-slate-800 rounded-xl shadow-2xl invisible opacity-0 group-hover:visible group-hover:opacity-100 transition-all duration-200 z-50 p-2 space-y-1">
        
        {/* Card de Identidade */}
        <div className="px-3 py-2.5 border-b border-slate-800 mb-1">
          <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Acesso Liberado</p>
          <p className="text-sm font-medium text-slate-200 truncate">{emailUsuario}</p>
          <span className="inline-block mt-1 px-2 py-0.5 text-[10px] font-bold bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 rounded-md uppercase">
            {roleUsuario === "AUDITOR_EXTERNO" ? "Auditor externo" : roleUsuario}
          </span>
        </div>

        {/* ⚙️ LINK DO PAINEL DE TI: Aparece apenas se eAdmin for true */}
        {eAdmin && (
          <Link
            href="/admin"
            className="flex items-center gap-3 w-full px-3 py-2 text-sm font-medium text-slate-400 hover:text-indigo-400 hover:bg-indigo-950/20 rounded-lg transition-colors group/btn cursor-pointer"
          >
            <svg className="w-4 h-4 text-slate-500 group-hover/btn:text-indigo-400 transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" />
              <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
            <span>Configurações</span>
          </Link>
        )}

        {/* 🔑 LINK DE ALTERAÇÃO DE SENHA E MFA (Exibido globalmente para todos os usuários) */}
        <Link
          href="/configuracoes/seguranca"
          className="flex items-center gap-3 w-full px-3 py-2 text-sm font-medium text-slate-400 hover:text-violet-400 hover:bg-violet-950/20 rounded-lg transition-colors group/btn cursor-pointer"
        >
          <svg className="w-4 h-4 text-slate-500 group-hover/btn:text-violet-400 transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
          </svg>
          <span>Senha e MFA</span>
        </Link>

        {/* Botão de Logout */}
        <button
          onClick={() => signOut({ callbackUrl: "/login" })}
          className="flex items-center gap-3 w-full px-3 py-2 text-sm font-medium text-slate-400 hover:text-red-400 hover:bg-red-950/30 rounded-lg transition-colors group/btn text-left cursor-pointer"
        >
          <svg className="w-4 h-4 text-slate-500 group-hover/btn:text-red-400 transition-colors" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
          </svg>
          <span>Sair do Sistema</span>
        </button>
      </div>
    </div>
  );
}