-- CreateTable
CREATE TABLE "LogAtividade" (
    "id" TEXT NOT NULL,
    "usuarioId" TEXT,
    "acao" TEXT NOT NULL,
    "detalhes" TEXT NOT NULL,
    "ip" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LogAtividade_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConfiguracaoSistema" (
    "id" TEXT NOT NULL DEFAULT 'global_config',
    "nomeEmpresa" TEXT NOT NULL DEFAULT 'Governança · Risco · Compliance',
    "logoUrl" TEXT,
    "faviconUrl" TEXT,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConfiguracaoSistema_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConfigNotificacao" (
    "id" TEXT NOT NULL DEFAULT 'global_notification',
    "smtpServidor" TEXT NOT NULL,
    "smtpPorta" INTEGER NOT NULL DEFAULT 587,
    "smtpUsuario" TEXT NOT NULL,
    "smtpSenha" TEXT NOT NULL,
    "frequencia" TEXT NOT NULL DEFAULT 'DIARIO',
    "horarioEnquadrado" TEXT NOT NULL DEFAULT '08:00',
    "notificacaoAtiva" BOOLEAN NOT NULL DEFAULT true,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConfigNotificacao_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DestinatarioAdicional" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DestinatarioAdicional_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DestinatarioAdicional_email_key" ON "DestinatarioAdicional"("email");

-- AddForeignKey
ALTER TABLE "LogAtividade" ADD CONSTRAINT "LogAtividade_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
