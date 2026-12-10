-- CreateEnum
CREATE TYPE "StatusEvidencia" AS ENUM ('ATIVA', 'SUBSTITUIDA', 'EXPIRADA');

-- CreateTable
CREATE TABLE "Norma" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "descricao" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Norma_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Requisito" (
    "id" TEXT NOT NULL,
    "codigo" TEXT NOT NULL,
    "descricao" TEXT NOT NULL,
    "normaId" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Requisito_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Controle" (
    "id" TEXT NOT NULL,
    "nome" TEXT NOT NULL,
    "descricao" TEXT,
    "periodicidadeDias" INTEGER NOT NULL,
    "proximaRevisao" TIMESTAMP(3) NOT NULL,
    "responsavelEmail" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Controle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ControleRequisito" (
    "controleId" TEXT NOT NULL,
    "requisitoId" TEXT NOT NULL,
    "vinculadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ControleRequisito_pkey" PRIMARY KEY ("controleId","requisitoId")
);

-- CreateTable
CREATE TABLE "Evidencia" (
    "id" TEXT NOT NULL,
    "urlArquivo" TEXT NOT NULL,
    "nomeArquivo" TEXT NOT NULL,
    "dataUpload" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "StatusEvidencia" NOT NULL DEFAULT 'ATIVA',
    "controleId" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Evidencia_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Norma_nome_key" ON "Norma"("nome");

-- CreateIndex
CREATE UNIQUE INDEX "Requisito_normaId_codigo_key" ON "Requisito"("normaId", "codigo");

-- AddForeignKey
ALTER TABLE "Requisito" ADD CONSTRAINT "Requisito_normaId_fkey" FOREIGN KEY ("normaId") REFERENCES "Norma"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControleRequisito" ADD CONSTRAINT "ControleRequisito_controleId_fkey" FOREIGN KEY ("controleId") REFERENCES "Controle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ControleRequisito" ADD CONSTRAINT "ControleRequisito_requisitoId_fkey" FOREIGN KEY ("requisitoId") REFERENCES "Requisito"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Evidencia" ADD CONSTRAINT "Evidencia_controleId_fkey" FOREIGN KEY ("controleId") REFERENCES "Controle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
