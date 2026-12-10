-- Fluxo de aprovação de evidências (segregação de funções) e comentários

-- AlterEnum
ALTER TYPE "StatusEvidencia" ADD VALUE 'EM_ANALISE';
ALTER TYPE "StatusEvidencia" ADD VALUE 'REJEITADA';

-- AlterTable
ALTER TABLE "Evidencia" ADD COLUMN     "descricao" TEXT,
ADD COLUMN     "enviadoPorId" TEXT,
ADD COLUMN     "parecer" TEXT,
ADD COLUMN     "periodoReferencia" TEXT,
ADD COLUMN     "revisadoEm" TIMESTAMP(3),
ADD COLUMN     "revisadoPorId" TEXT;

-- CreateTable
CREATE TABLE "ComentarioEvidencia" (
    "id" TEXT NOT NULL,
    "evidenciaId" TEXT NOT NULL,
    "autorId" TEXT,
    "tipo" TEXT NOT NULL DEFAULT 'COMENTARIO',
    "texto" TEXT NOT NULL,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ComentarioEvidencia_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ComentarioEvidencia_evidenciaId_idx" ON "ComentarioEvidencia"("evidenciaId");

-- CreateIndex
CREATE INDEX "Evidencia_controleId_status_idx" ON "Evidencia"("controleId", "status");

-- AddForeignKey
ALTER TABLE "Evidencia" ADD CONSTRAINT "Evidencia_enviadoPorId_fkey" FOREIGN KEY ("enviadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Evidencia" ADD CONSTRAINT "Evidencia_revisadoPorId_fkey" FOREIGN KEY ("revisadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComentarioEvidencia" ADD CONSTRAINT "ComentarioEvidencia_evidenciaId_fkey" FOREIGN KEY ("evidenciaId") REFERENCES "Evidencia"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ComentarioEvidencia" ADD CONSTRAINT "ComentarioEvidencia_autorId_fkey" FOREIGN KEY ("autorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
