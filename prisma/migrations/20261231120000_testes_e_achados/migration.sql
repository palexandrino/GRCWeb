-- Testes de controle, achados e planos de ação (Fase 3)

CREATE TABLE "TesteControle" (
    "id" TEXT NOT NULL,
    "controleId" TEXT NOT NULL,
    "resultado" TEXT NOT NULL,
    "metodo" TEXT NOT NULL,
    "periodoInicio" TIMESTAMP(3) NOT NULL,
    "periodoFim" TIMESTAMP(3) NOT NULL,
    "procedimento" TEXT NOT NULL,
    "amostra" TEXT,
    "conclusao" TEXT NOT NULL,
    "evidenciaId" TEXT,
    "executadoPorId" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TesteControle_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "TesteControle_resultado" CHECK ("resultado" IN ('PASSOU', 'FALHOU', 'NAO_TESTADO')),
    CONSTRAINT "TesteControle_metodo" CHECK ("metodo" IN ('INSPECAO', 'OBSERVACAO', 'REEXECUCAO', 'INDAGACAO')),
    CONSTRAINT "TesteControle_periodo" CHECK ("periodoFim" >= "periodoInicio")
);

CREATE TABLE "Achado" (
    "id" TEXT NOT NULL,
    "titulo" TEXT NOT NULL,
    "descricao" TEXT,
    "severidade" TEXT NOT NULL,
    "origem" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'ABERTO',
    "causaRaiz" TEXT,
    "responsavelEmail" TEXT NOT NULL,
    "prazo" TIMESTAMP(3) NOT NULL,
    "controleId" TEXT,
    "testeId" TEXT,
    "riscoId" TEXT,
    "criadoPorId" TEXT,
    "encerradoPorId" TEXT,
    "encerradoEm" TIMESTAMP(3),
    "conclusao" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "atualizadoEm" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Achado_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Achado_severidade" CHECK ("severidade" IN ('BAIXA', 'MEDIA', 'ALTA', 'CRITICA')),
    CONSTRAINT "Achado_origem" CHECK ("origem" IN ('TESTE', 'VENCIMENTO', 'MANUAL')),
    CONSTRAINT "Achado_status" CHECK ("status" IN ('ABERTO', 'EM_TRATAMENTO', 'ENCERRADO')),
    -- Encerrado sempre com autor, data e conclusão
    CONSTRAINT "Achado_encerramento" CHECK (
      ("status" = 'ENCERRADO' AND "encerradoEm" IS NOT NULL AND "conclusao" IS NOT NULL)
      OR ("status" <> 'ENCERRADO' AND "encerradoEm" IS NULL)
    )
);

CREATE TABLE "AcaoAchado" (
    "id" TEXT NOT NULL,
    "achadoId" TEXT NOT NULL,
    "tipo" TEXT NOT NULL,
    "descricao" TEXT NOT NULL,
    "responsavelEmail" TEXT NOT NULL,
    "prazo" TIMESTAMP(3) NOT NULL,
    "concluidaEm" TIMESTAMP(3),
    "concluidaPorId" TEXT,
    "observacao" TEXT,
    "criadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AcaoAchado_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "AcaoAchado_tipo" CHECK ("tipo" IN ('CORRETIVA', 'PREVENTIVA'))
);

CREATE INDEX "TesteControle_controleId_criadoEm_idx" ON "TesteControle"("controleId", "criadoEm");
CREATE UNIQUE INDEX "Achado_testeId_key" ON "Achado"("testeId");
CREATE INDEX "Achado_status_prazo_idx" ON "Achado"("status", "prazo");
CREATE INDEX "Achado_controleId_idx" ON "Achado"("controleId");
CREATE INDEX "AcaoAchado_achadoId_idx" ON "AcaoAchado"("achadoId");

-- No máximo um achado de vencimento aberto por controle (a rotina pode rodar várias vezes)
CREATE UNIQUE INDEX "Achado_vencimento_aberto_key" ON "Achado"("controleId") WHERE "origem" = 'VENCIMENTO' AND "status" <> 'ENCERRADO';

ALTER TABLE "TesteControle" ADD CONSTRAINT "TesteControle_controleId_fkey" FOREIGN KEY ("controleId") REFERENCES "Controle"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "TesteControle" ADD CONSTRAINT "TesteControle_evidenciaId_fkey" FOREIGN KEY ("evidenciaId") REFERENCES "Evidencia"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TesteControle" ADD CONSTRAINT "TesteControle_executadoPorId_fkey" FOREIGN KEY ("executadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Achado" ADD CONSTRAINT "Achado_controleId_fkey" FOREIGN KEY ("controleId") REFERENCES "Controle"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Achado" ADD CONSTRAINT "Achado_testeId_fkey" FOREIGN KEY ("testeId") REFERENCES "TesteControle"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Achado" ADD CONSTRAINT "Achado_riscoId_fkey" FOREIGN KEY ("riscoId") REFERENCES "Risco"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Achado" ADD CONSTRAINT "Achado_criadoPorId_fkey" FOREIGN KEY ("criadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Achado" ADD CONSTRAINT "Achado_encerradoPorId_fkey" FOREIGN KEY ("encerradoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AcaoAchado" ADD CONSTRAINT "AcaoAchado_achadoId_fkey" FOREIGN KEY ("achadoId") REFERENCES "Achado"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "AcaoAchado" ADD CONSTRAINT "AcaoAchado_concluidaPorId_fkey" FOREIGN KEY ("concluidaPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Teste de controle é registro de auditoria: a aplicação não altera nem apaga.
-- Só a desvinculação automática (evidência ou usuário excluído) é permitida.
CREATE FUNCTION teste_controle_imutavel() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Exclusão em cascata do controle é permitida (o controle saiu do escopo)
    IF NOT EXISTS (SELECT 1 FROM "Controle" WHERE "id" = OLD."controleId") THEN
      RETURN OLD;
    END IF;
    RAISE EXCEPTION 'Teste de controle não pode ser apagado' USING ERRCODE = 'P0001';
  END IF;
  IF (NEW."controleId", NEW."resultado", NEW."metodo", NEW."periodoInicio", NEW."periodoFim", NEW."procedimento",
      COALESCE(NEW."amostra", ''), NEW."conclusao", NEW."criadoEm")
     IS DISTINCT FROM
     (OLD."controleId", OLD."resultado", OLD."metodo", OLD."periodoInicio", OLD."periodoFim", OLD."procedimento",
      COALESCE(OLD."amostra", ''), OLD."conclusao", OLD."criadoEm")
     OR (NEW."evidenciaId" IS DISTINCT FROM OLD."evidenciaId" AND NEW."evidenciaId" IS NOT NULL)
     OR (NEW."executadoPorId" IS DISTINCT FROM OLD."executadoPorId" AND NEW."executadoPorId" IS NOT NULL) THEN
    RAISE EXCEPTION 'Teste de controle não pode ser alterado' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER teste_controle_imutavel
  BEFORE UPDATE OR DELETE ON "TesteControle"
  FOR EACH ROW EXECUTE FUNCTION teste_controle_imutavel();
