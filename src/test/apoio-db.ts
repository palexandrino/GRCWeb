// Apoio aos testes de banco: dados fictícios e requisições simuladas.
// Exige DATABASE_URL de um banco descartável com as migrações aplicadas.
import { randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";

export type Papel = "ADMIN" | "AUDITOR" | "USER";

// MFA ativo por padrão: o MFA é obrigatório e as rotas recusam quem não o ativou
export async function criarUsuario(role: Papel, opcoes: { mfaAtivo?: boolean } = {}) {
  const sufixo = randomUUID().slice(0, 8);
  return prisma.usuario.create({
    data: {
      nome: `Teste ${role} ${sufixo}`,
      email: `${role.toLowerCase()}.${sufixo}@exemplo.test`,
      senha: "hash-ficticio",
      role,
      mfaAtivo: opcoes.mfaAtivo ?? true,
    },
  });
}

export async function criarControle(periodicidadeDias = 30) {
  return prisma.controle.create({
    data: {
      nome: `Controle de teste ${randomUUID().slice(0, 8)}`,
      responsavelEmail: "responsavel@exemplo.test",
      periodicidadeDias,
      // Relativa a hoje: uma data fixa vence um dia e quebra os testes (venceu em 01/01/2027).
      proximaRevisao: new Date(Date.now() + periodicidadeDias * 86_400_000),
    },
  });
}

export async function criarEvidencia(controleId: string, enviadoPorId: string, status: "EM_ANALISE" | "ATIVA" = "EM_ANALISE") {
  return prisma.evidencia.create({
    data: {
      controleId,
      enviadoPorId,
      status,
      urlArquivo: `armazenamento:${randomUUID()}.pdf`,
      nomeArquivo: "politica-de-senhas.pdf",
      descricao: "Política de senhas aprovada pela diretoria",
    },
  });
}

export function requisicao(url: string, corpo?: unknown, metodo?: string): NextRequest {
  return new NextRequest(`http://localhost${url}`, {
    method: metodo ?? (corpo === undefined ? "GET" : "POST"),
    headers: { "content-type": "application/json" },
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
}
