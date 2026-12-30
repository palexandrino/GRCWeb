-- Registro de riscos (Fase 5): riscos, vínculo com controles e aceite com validade

CREATE TABLE "Risco" (
    "id" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "descricao" TEXT,
    "ativo" TEXT NOT NULL,
    "ameaca" TEXT NOT NULL,
    "vulnerabilidade" TEXT,
    "categoria" TEXT,
    "probabilidade" INTEGER NOT NULL,
    "impacto" INTEGER NOT NULL,
    "probabilidadeResidual" INTEGER,
    "impactoResidual" INTEGER,
    "tratamento" TEXT NOT NULL DEFAULT 'MITIGAR',
    "status" TEXT NOT NULL DEFAULT 'ABERTO',
    "responsavelEmail" TEXT NOT NULL,
    "proximaRevisao" TIMESTAMP(3) NOT NULL,
    "criadoPorId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Risco_pkey" PRIMARY KEY ("id"),
    -- A escala vale também no banco, não só na validação da API
    CONSTRAINT "Risco_escala_inerente" CHECK ("probabilidade" BETWEEN 1 AND 5 AND "impacto" BETWEEN 1 AND 5),
    CONSTRAINT "Risco_escala_residual" CHECK (
      ("probabilidadeResidual" IS NULL AND "impactoResidual" IS NULL)
      OR ("probabilidadeResidual" BETWEEN 1 AND 5 AND "impactoResidual" BETWEEN 1 AND 5)
    ),
    CONSTRAINT "Risco_tratamento" CHECK ("tratamento" IN ('MITIGAR', 'ACEITAR', 'TRANSFERIR', 'EVITAR')),
    CONSTRAINT "Risco_status" CHECK ("status" IN ('ABERTO', 'EM_TRATAMENTO', 'ENCERRADO'))
);

CREATE TABLE "RiscoControle" (
    "riscoId" TEXT NOT NULL,
    "controleId" TEXT NOT NULL,
    "vinculadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "RiscoControle_pkey" PRIMARY KEY ("riscoId", "controleId")
);

CREATE TABLE "AceiteRisco" (
    "id" TEXT NOT NULL,
    "riscoId" TEXT NOT NULL,
    "justificativa" TEXT NOT NULL,
    "validoAte" TIMESTAMP(3) NOT NULL,
    "aprovadoPorId" TEXT,
    "revogadoEm" TIMESTAMP(3),
    "revogadoPorId" TEXT,
    "motivoRevogacao" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AceiteRisco_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Risco_status_idx" ON "Risco"("status");
CREATE INDEX "AceiteRisco_riscoId_idx" ON "AceiteRisco"("riscoId");

ALTER TABLE "Risco" ADD CONSTRAINT "Risco_criadoPorId_fkey" FOREIGN KEY ("criadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "RiscoControle" ADD CONSTRAINT "RiscoControle_riscoId_fkey" FOREIGN KEY ("riscoId") REFERENCES "Risco"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RiscoControle" ADD CONSTRAINT "RiscoControle_controleId_fkey" FOREIGN KEY ("controleId") REFERENCES "Controle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AceiteRisco" ADD CONSTRAINT "AceiteRisco_riscoId_fkey" FOREIGN KEY ("riscoId") REFERENCES "Risco"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AceiteRisco" ADD CONSTRAINT "AceiteRisco_aprovadoPorId_fkey" FOREIGN KEY ("aprovadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AceiteRisco" ADD CONSTRAINT "AceiteRisco_revogadoPorId_fkey" FOREIGN KEY ("revogadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
