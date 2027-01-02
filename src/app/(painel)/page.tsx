// src/app/(painel)/page.tsx
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { aceiteVencido, nivelRisco } from "@/lib/riscos";
import { prazoVencido } from "@/lib/achados";

// ------------------------------------------------------------
// TIPOS E CONFIGURAÇÕES
// ------------------------------------------------------------
type Controle = {
  id: string;
  nome: string;
  proximaRevisao: string;
  responsavelEmail: string;
};

type DashboardData = {
  totalControles: number;
  totalNormas: number;
  totalRequisitos: number;
  totalEvidencias: number;
  evidenciasEmAnalise: number;
  controlesConformes: number;
  controlesAVencer: number;
  controlesVencidos: number;
  proximosControles: Controle[];
  totalRiscos: number;
  riscosAltosOuCriticos: number;
  aceitesVencidos: number;
  achadosAbertos: number;
  achadosAtrasados: number;
  achadosCriticos: number;
  totalPoliticas: number;
  politicasPendentes: number;
  politicasRevisaoVencida: number;
  totalAtivos: number;
  incidentesAbertos: number;
  incidentesPrazoLgpd: number;
  totalFornecedores: number | null; // null: perfil sem acesso ao TPRM
  fornecedoresVencidos: number;
  auditoriasAbertas: number | null; // null: perfil sem acesso às auditorias externas
  pedidosAuditoriaAtrasados: number;
  pedidosTrustPendentes: number;
};

type IncidenteResumo = { status: string; prazos?: { anpd: { situacao: string } | null; titulares: { situacao: string } | null } };
type FornecedorResumo = { reavaliacaoVencida: boolean };

type PoliticaResumo = { vigente: { minhaCiencia: string | null; revisaoVencida: boolean } | null };

type AchadoResumo = { status: string; prazo: string; severidade: string };

type RiscoResumo = {
  probabilidade: number;
  impacto: number;
  probabilidadeResidual: number | null;
  impactoResidual: number | null;
  status: string;
  aceites: { validoAte: string; revogadoEm: string | null }[];
};

// CORREÇÃO VISUAL: Ajustado para disparar o alerta amarelo apenas nos últimos 7 dias
function obterStatusControle(proximaRevisaoISO: string): "Conforme" | "A Vencer" | "Vencido" {
  const hoje = new Date();
  hoje.setHours(0, 0, 0, 0);

  const revisao = new Date(proximaRevisaoISO);
  revisao.setHours(0, 0, 0, 0);

  const diffMs = revisao.getTime() - hoje.getTime();
  const diffDias = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

  if (diffDias < 0) return "Vencido";
  if (diffDias <= 7) return "A Vencer"; // Janela reduzida de 30 para 7 dias críticos
  return "Conforme";
}

function formatarData(iso: string): string {
  return new Date(iso).toLocaleDateString("pt-BR", { timeZone: "UTC" });
}

// ------------------------------------------------------------
// COMPONENTE PRINCIPAL
// ------------------------------------------------------------
export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    async function carregarDashboard() {
      try {
        const [resN, resR, resC, resE, resRi, resA, resP, resAt, resI, resF, resAu, resT] = await Promise.all([
          fetch("/api/normas"),
          fetch("/api/requisitos"),
          fetch("/api/controles"),
          fetch("/api/evidencias"),
          fetch("/api/riscos"),
          fetch("/api/achados"),
          fetch("/api/politicas"),
          fetch("/api/ativos"),
          fetch("/api/incidentes"),
          fetch("/api/fornecedores"),
          fetch("/api/auditorias"),
          fetch("/api/trust-center"),
        ]);

        const [jsonN, jsonR, jsonC, jsonE, jsonRi, jsonA, jsonP, jsonAt, jsonI, jsonF, jsonAu, jsonT] = await Promise.all([
          resN.json(),
          resR.json(),
          resC.json(),
          resE.json(),
          resRi.json(),
          resA.json(),
          resP.json(),
          resAt.json(),
          resI.json(),
          resF.json(),
          resAu.json(),
          resT.json(),
        ]);
        const incidentesAbertos: IncidenteResumo[] = (jsonI.data || []).filter((i: IncidenteResumo) => i.status !== "ENCERRADO");
        // Prazo da LGPD correndo ou estourado (só ADMIN e AUDITOR recebem os prazos).
        const prazoLgpd = (i: IncidenteResumo) => [i.prazos?.anpd?.situacao, i.prazos?.titulares?.situacao].some((x) => x === "ATRASADO" || x === "EM_AVALIACAO" || x === "NO_PRAZO");
        const fornecedores: FornecedorResumo[] | null = jsonF.success ? jsonF.data : null;
        const politicas: PoliticaResumo[] = jsonP.data || [];

        const achadosAbertos: AchadoResumo[] = (jsonA.data || []).filter((a: AchadoResumo) => a.status !== "ENCERRADO");

        // Riscos em aberto pelo nível atual (residual, se avaliado; senão, inerente)
        const listaRiscos: RiscoResumo[] = (jsonRi.data || []).filter((r: RiscoResumo) => r.status !== "ENCERRADO");
        const riscosAltosOuCriticos = listaRiscos.filter((r) => {
          const p = r.probabilidadeResidual ?? r.probabilidade;
          const i = r.impactoResidual ?? r.impacto;
          return nivelRisco(p, i).pontuacao >= 10;
        }).length;
        const aceitesVencidos = listaRiscos.filter((r) => aceiteVencido(r.aceites)).length;

        const listaControles: Controle[] = jsonC.data || [];

        let conformes = 0;
        let aVencer = 0;
        let vencidos = 0;

        listaControles.forEach((c) => {
          const st = obterStatusControle(c.proximaRevisao);
          if (st === "Conforme") conformes++;
          else if (st === "A Vencer") aVencer++;
          else if (st === "Vencido") vencidos++;
        });

        // CORRIGIDO: Mapeando os totais com base na extensão (.length) real do array em 'data'
        setData({
          totalNormas: jsonN.data ? jsonN.data.length : (jsonN.total || 0),
          totalRequisitos: jsonR.data ? jsonR.data.length : (jsonR.total || 0),
          totalEvidencias: jsonE.data ? jsonE.data.length : (jsonE.total || 0),
          evidenciasEmAnalise: (jsonE.data || []).filter((e: { status: string }) => e.status === "EM_ANALISE").length,
          totalControles: listaControles.length,
          controlesConformes: conformes,
          controlesAVencer: aVencer,
          controlesVencidos: vencidos,
          proximosControles: listaControles.slice(0, 5),
          totalRiscos: listaRiscos.length,
          riscosAltosOuCriticos,
          aceitesVencidos,
          achadosAbertos: achadosAbertos.length,
          achadosAtrasados: achadosAbertos.filter((a) => prazoVencido(a)).length,
          achadosCriticos: achadosAbertos.filter((a) => a.severidade === "CRITICA" || a.severidade === "ALTA").length,
          totalPoliticas: politicas.length,
          politicasPendentes: politicas.filter((p) => p.vigente && !p.vigente.minhaCiencia).length,
          politicasRevisaoVencida: politicas.filter((p) => p.vigente?.revisaoVencida).length,
          totalAtivos: (jsonAt.data || []).length,
          incidentesAbertos: incidentesAbertos.length,
          incidentesPrazoLgpd: incidentesAbertos.filter(prazoLgpd).length,
          totalFornecedores: fornecedores ? fornecedores.length : null,
          fornecedoresVencidos: fornecedores ? fornecedores.filter((f) => f.reavaliacaoVencida).length : 0,
          auditoriasAbertas: jsonAu.success ? (jsonAu.data as { status: string }[]).filter((x) => x.status === "ABERTA").length : null,
          pedidosTrustPendentes: jsonT.success ? (jsonT.data.solicitacoes as { status: string }[]).filter((x) => x.status === "PENDENTE").length : 0,
          pedidosAuditoriaAtrasados: jsonAu.success ? (jsonAu.data as { status: string; pedidosAtrasados: number }[]).reduce((t, x) => t + (x.status === "ABERTA" ? x.pedidosAtrasados : 0), 0) : 0,
        });
      } catch (error) {
        console.error("Erro ao montar o dashboard:", error);
      } finally {
        setCarregando(false);
      }
    }

    carregarDashboard();
  }, []);

  if (carregando) {
    return (
      <div className="py-20 flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 border-4 border-emerald-500/20 border-t-emerald-500 rounded-full animate-spin mx-auto" />
          <p className="text-sm text-slate-400">Consolidando métricas globais de GRC...</p>
        </div>
      </div>
    );
  }

  return (
    <main className="max-w-6xl mx-auto px-6 py-10 space-y-8">
      
      {/* NAVEGAÇÃO RÁPIDA ATRAVÉS DE LINKS */}
      <section className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3">
        <Link href="/normas" className="flex items-center justify-between bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 p-4 rounded-xl transition-all group">
          <span className="text-sm font-medium text-slate-300 group-hover:text-white">📚 Frameworks</span>
          <span className="text-xs font-mono text-indigo-400 bg-indigo-950/50 px-1.5 py-0.5 rounded border border-indigo-900/40">{data?.totalNormas}</span>
        </Link>
        <Link href="/requisitos" className="flex items-center justify-between bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 p-4 rounded-xl transition-all group">
          <span className="text-sm font-medium text-slate-300 group-hover:text-white">📋 Requisitos</span>
          <span className="text-xs font-mono text-violet-400 bg-violet-950/50 px-1.5 py-0.5 rounded border border-violet-900/40">{data?.totalRequisitos}</span>
        </Link>
        <Link href="/controles" className="flex items-center justify-between bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 p-4 rounded-xl transition-all group">
          <span className="text-sm font-medium text-slate-300 group-hover:text-white">🛡️ Controles</span>
          <span className="text-xs font-mono text-teal-400 bg-teal-950/50 px-1.5 py-0.5 rounded border border-teal-900/40">{data?.totalControles}</span>
        </Link>
        <Link href="/evidencias" className="flex items-center justify-between bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 p-4 rounded-xl transition-all group">
          <span className="text-sm font-medium text-slate-300 group-hover:text-white">📎 Evidências</span>
          <span className="text-xs font-mono text-sky-400 bg-sky-950/50 px-1.5 py-0.5 rounded border border-sky-900/40">{data?.totalEvidencias}</span>
        </Link>
        <Link href="/riscos" className="flex items-center justify-between bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 p-4 rounded-xl transition-all group">
          <span className="text-sm font-medium text-slate-300 group-hover:text-white">⚠️ Riscos</span>
          <span className="text-xs font-mono text-rose-400 bg-rose-950/50 px-1.5 py-0.5 rounded border border-rose-900/40">{data?.totalRiscos}</span>
        </Link>
        <Link href="/achados" className="flex items-center justify-between bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 p-4 rounded-xl transition-all group">
          <span className="text-sm font-medium text-slate-300 group-hover:text-white">🔎 Achados</span>
          <span className="text-xs font-mono text-amber-400 bg-amber-950/50 px-1.5 py-0.5 rounded border border-amber-900/40">{data?.achadosAbertos}</span>
        </Link>
        <Link href="/politicas" className="flex items-center justify-between bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 p-4 rounded-xl transition-all group">
          <span className="text-sm font-medium text-slate-300 group-hover:text-white">📜 Políticas</span>
          <span className="text-xs font-mono text-emerald-400 bg-emerald-950/50 px-1.5 py-0.5 rounded border border-emerald-900/40">{data?.totalPoliticas}</span>
        </Link>
        <Link href="/ativos" className="flex items-center justify-between bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 p-4 rounded-xl transition-all group">
          <span className="text-sm font-medium text-slate-300 group-hover:text-white">🗄️ Ativos</span>
          <span className="text-xs font-mono text-cyan-400 bg-cyan-950/50 px-1.5 py-0.5 rounded border border-cyan-900/40">{data?.totalAtivos}</span>
        </Link>
        <Link href="/incidentes" className="flex items-center justify-between bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 p-4 rounded-xl transition-all group">
          <span className="text-sm font-medium text-slate-300 group-hover:text-white">🚨 Incidentes</span>
          <span className="text-xs font-mono text-red-400 bg-red-950/50 px-1.5 py-0.5 rounded border border-red-900/40">{data?.incidentesAbertos}</span>
        </Link>
        {data?.auditoriasAbertas !== null && data?.auditoriasAbertas !== undefined && (
          <Link href="/trust-center" className="flex items-center justify-between bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 p-4 rounded-xl transition-all group">
            <span className="text-sm font-medium text-slate-300 group-hover:text-white">🛡️ Trust Center</span>
            {data.pedidosTrustPendentes > 0 && <span className="text-xs font-mono px-1.5 py-0.5 rounded border text-amber-300 bg-amber-950/50 border-amber-900/40" title="Pedidos de acesso sob NDA pendentes">{data.pedidosTrustPendentes}</span>}
          </Link>
        )}
        {data?.auditoriasAbertas !== null && data?.auditoriasAbertas !== undefined && (
          <Link href="/auditorias" className="flex items-center justify-between bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 p-4 rounded-xl transition-all group">
            <span className="text-sm font-medium text-slate-300 group-hover:text-white">🔍 Auditorias externas</span>
            <span className={`text-xs font-mono px-1.5 py-0.5 rounded border ${data.pedidosAuditoriaAtrasados > 0 ? "text-red-300 bg-red-950/50 border-red-900/40" : "text-indigo-300 bg-indigo-950/50 border-indigo-900/40"}`} title={data.pedidosAuditoriaAtrasados > 0 ? `${data.pedidosAuditoriaAtrasados} pedido(s) atrasado(s)` : "Auditorias abertas"}>{data.auditoriasAbertas}</span>
          </Link>
        )}
        {data?.totalFornecedores !== null && data?.totalFornecedores !== undefined && (
          <Link href="/fornecedores" className="flex items-center justify-between bg-slate-900 hover:bg-slate-800 border border-slate-800 hover:border-slate-700 p-4 rounded-xl transition-all group">
            <span className="text-sm font-medium text-slate-300 group-hover:text-white">🤝 Fornecedores</span>
            <span className="text-xs font-mono text-orange-400 bg-orange-950/50 px-1.5 py-0.5 rounded border border-orange-900/40">{data.totalFornecedores}</span>
          </Link>
        )}
      </section>

      {/* INCIDENTES COM PRAZO DA LGPD CORRENDO E FORNECEDORES COM REAVALIAÇÃO VENCIDA */}
      {((data?.incidentesPrazoLgpd ?? 0) > 0 || (data?.fornecedoresVencidos ?? 0) > 0) && (
        <div className="grid gap-3 md:grid-cols-2">
          {(data?.incidentesPrazoLgpd ?? 0) > 0 && (
            <Link href="/incidentes" className="flex items-center justify-between gap-4 rounded-xl border border-red-900/50 bg-red-950/20 hover:bg-red-950/30 px-5 py-4 transition-colors">
              <div>
                <p className="text-sm font-semibold text-red-200">{data?.incidentesPrazoLgpd} {data?.incidentesPrazoLgpd === 1 ? "incidente com prazo" : "incidentes com prazo"} de comunicação da LGPD em aberto</p>
                <p className="text-xs text-red-300/70">ANPD e titulares em até 3 dias úteis (Resolução CD/ANPD 15/2024).</p>
              </div>
              <span className="text-xs font-semibold text-red-300 whitespace-nowrap">Ver →</span>
            </Link>
          )}
          {(data?.fornecedoresVencidos ?? 0) > 0 && (
            <Link href="/fornecedores" className="flex items-center justify-between gap-4 rounded-xl border border-orange-900/50 bg-orange-950/20 hover:bg-orange-950/30 px-5 py-4 transition-colors">
              <div>
                <p className="text-sm font-semibold text-orange-200">{data?.fornecedoresVencidos} {data?.fornecedoresVencidos === 1 ? "fornecedor sem avaliação em dia" : "fornecedores sem avaliação em dia"}</p>
                <p className="text-xs text-orange-300/70">Reavaliação pela criticidade: crítica a cada 180 dias, alta 365.</p>
              </div>
              <span className="text-xs font-semibold text-orange-300 whitespace-nowrap">Ver →</span>
            </Link>
          )}
        </div>
      )}

      {/* POLÍTICAS QUE PEDEM A CIÊNCIA DE QUEM ESTÁ VENDO */}
      {((data?.politicasPendentes ?? 0) > 0 || (data?.politicasRevisaoVencida ?? 0) > 0) && (
        <Link
          href="/politicas"
          className="flex items-center justify-between gap-4 rounded-xl border border-emerald-800/50 bg-emerald-950/20 hover:bg-emerald-950/30 px-5 py-4 transition-colors"
        >
          <div className="flex items-center gap-3">
            <span className="text-xl" aria-hidden>📜</span>
            <div>
              <p className="text-sm font-semibold text-emerald-200">
                {(data?.politicasPendentes ?? 0) > 0 && `${data?.politicasPendentes} ${data?.politicasPendentes === 1 ? "política aguarda" : "políticas aguardam"} a sua leitura e ciência`}
                {(data?.politicasPendentes ?? 0) > 0 && (data?.politicasRevisaoVencida ?? 0) > 0 && " · "}
                {(data?.politicasRevisaoVencida ?? 0) > 0 && `${data?.politicasRevisaoVencida} com revisão vencida`}
              </p>
              <p className="text-xs text-emerald-300/70">O “li e concordo” fica registrado com a data e o hash do texto lido.</p>
            </div>
          </div>
          <span className="text-xs font-semibold text-emerald-300 whitespace-nowrap">Ver políticas →</span>
        </Link>
      )}

      {/* ACHADOS QUE PEDEM ATENÇÃO */}
      {((data?.achadosAtrasados ?? 0) > 0 || (data?.achadosCriticos ?? 0) > 0) && (
        <Link
          href="/achados"
          className="flex items-center justify-between gap-4 rounded-xl border border-amber-800/50 bg-amber-950/20 hover:bg-amber-950/30 px-5 py-4 transition-colors"
        >
          <div className="flex items-center gap-3">
            <span className="text-xl" aria-hidden>🔎</span>
            <div>
              <p className="text-sm font-semibold text-amber-200">
                {data?.achadosAtrasados} {data?.achadosAtrasados === 1 ? "achado com prazo estourado" : "achados com prazo estourado"}
                {(data?.achadosCriticos ?? 0) > 0 && ` · ${data?.achadosCriticos} de severidade alta ou crítica`}
              </p>
              <p className="text-xs text-amber-300/70">Teste reprovado e controle vencido abrem achado sozinhos. O encerramento exige o plano de ação concluído.</p>
            </div>
          </div>
          <span className="text-xs font-semibold text-amber-300 whitespace-nowrap">Ver achados →</span>
        </Link>
      )}

      {/* RISCOS QUE PEDEM ATENÇÃO */}
      {((data?.riscosAltosOuCriticos ?? 0) > 0 || (data?.aceitesVencidos ?? 0) > 0) && (
        <Link
          href="/riscos"
          className="flex items-center justify-between gap-4 rounded-xl border border-rose-800/50 bg-rose-950/20 hover:bg-rose-950/30 px-5 py-4 transition-colors"
        >
          <div className="flex items-center gap-3">
            <span className="text-xl" aria-hidden>⚠️</span>
            <div>
              <p className="text-sm font-semibold text-rose-200">
                {data?.riscosAltosOuCriticos} {data?.riscosAltosOuCriticos === 1 ? "risco alto ou crítico" : "riscos altos ou críticos"} em aberto
                {(data?.aceitesVencidos ?? 0) > 0 && ` · ${data?.aceitesVencidos} ${data?.aceitesVencidos === 1 ? "aceite vencido" : "aceites vencidos"}`}
              </p>
              <p className="text-xs text-rose-300/70">Nível pelo risco residual quando já avaliado. Aceite vencido precisa ser renovado ou o risco volta a ser tratado.</p>
            </div>
          </div>
          <span className="text-xs font-semibold text-rose-300 whitespace-nowrap">Ver riscos →</span>
        </Link>
      )}

      {/* FILA DE REVISÃO */}
      {(data?.evidenciasEmAnalise ?? 0) > 0 && (
        <Link
          href="/evidencias"
          className="flex items-center justify-between gap-4 rounded-xl border border-amber-800/50 bg-amber-950/20 hover:bg-amber-950/30 px-5 py-4 transition-colors"
        >
          <div className="flex items-center gap-3">
            <span className="text-xl" aria-hidden>📥</span>
            <div>
              <p className="text-sm font-semibold text-amber-200">
                {data?.evidenciasEmAnalise} {data?.evidenciasEmAnalise === 1 ? "evidência aguardando revisão" : "evidências aguardando revisão"}
              </p>
              <p className="text-xs text-amber-300/70">Evidências só renovam o prazo do controle depois de aprovadas por um auditor.</p>
            </div>
          </div>
          <span className="text-xs font-semibold text-amber-300 whitespace-nowrap">Revisar →</span>
        </Link>
      )}

      {/* DISTRIBUIÇÃO DINÂMICA DE STATUS */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-5">
        <div className="bg-slate-900/40 border border-emerald-900/50 rounded-2xl p-6 relative overflow-hidden">
          <div className="absolute top-0 right-0 w-24 h-24 bg-emerald-500/5 rounded-full blur-2xl" />
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-500">Controles Conformes</p>
          <p className="text-4xl font-bold text-emerald-400 mt-2">{data?.controlesConformes}</p>
          <p className="text-xs text-slate-500 mt-1">Revisões periódicas atualizadas</p>
        </div>

        <div className="bg-slate-900/40 border border-amber-900/50 rounded-2xl p-6 relative overflow-hidden">
          <div className="absolute top-0 right-0 w-24 h-24 bg-amber-500/5 rounded-full blur-2xl" />
          <p className="text-xs font-semibold uppercase tracking-wider text-amber-500">A Vencer (Próximos 7d)</p>
          <p className="text-4xl font-bold text-amber-400 mt-2">{data?.controlesAVencer}</p>
          <p className="text-xs text-slate-500 mt-1">Janelas de reavaliação críticas abertas</p>
        </div>

        <div className="bg-slate-900/40 border border-red-900/50 rounded-2xl p-6 relative overflow-hidden">
          <div className="absolute top-0 right-0 w-24 h-24 bg-red-500/5 rounded-full blur-2xl" />
          <p className="text-xs font-semibold uppercase tracking-wider text-red-500">Controles Vencidos</p>
          <p className="text-4xl font-bold text-red-400 mt-2">{data?.controlesVencidos}</p>
          <p className="text-xs text-slate-400 font-medium mt-1">🚨 Necessita mitigação imediata</p>
        </div>
      </section>

      {/* FILA CRÍTICA DE REVISÕES (TOP 5) */}
      <section className="bg-slate-900 border border-slate-800 rounded-2xl p-6">
        <div className="mb-4">
          <h3 className="text-base font-semibold text-white">Cronograma Crítico de Ação</h3>
          <p className="text-xs text-slate-500 mt-0.5">Prioridade cronológica estrita dos prazos de GRC</p>
        </div>

        {!data?.proximosControles || data.proximosControles.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-600 border border-dashed border-slate-800 rounded-xl">
            Nenhum controle ativo para monitorar prazos.
          </div>
        ) : (
          <div className="overflow-hidden border border-slate-800/80 rounded-xl">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-950/60 border-b border-slate-800 text-slate-500 text-xs text-left">
                  <th className="px-5 py-3 font-medium">Procedimento / Controle</th>
                  <th className="px-5 py-3 font-medium hidden sm:table-cell">Responsável</th>
                  <th className="px-5 py-3 font-medium">Prazo Limite</th>
                  <th className="px-5 py-3 font-medium text-center">Gravidade</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 bg-slate-900/20">
                {data.proximosControles.map((c) => {
                  const status = obterStatusControle(c.proximaRevisao);
                  return (
                    <tr key={c.id} className="hover:bg-slate-800/20 transition-colors">
                      <td className="px-5 py-3 font-medium text-slate-200">{c.nome}</td>
                      <td className="px-5 py-3 text-xs text-slate-500 hidden sm:table-cell">{c.responsavelEmail}</td>
                      <td className="px-5 py-3 text-xs text-slate-400 font-mono">{formatarData(c.proximaRevisao)}</td>
                      <td className="px-5 py-3">
                        <div className="flex justify-center">
                          <span className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded border
                            ${status === "Vencido" ? "text-red-400 bg-red-950/30 border-red-900/50" : ""}
                            ${status === "A Vencer" ? "text-amber-400 bg-amber-950/30 border-amber-900/50" : ""}
                            ${status === "Conforme" ? "text-emerald-400 bg-emerald-950/30 border-emerald-900/50" : ""}
                          `}>
                            {status}
                          </span>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
      
    </main>
  );
}