-- Revisões de acesso do GovernorWeb como evidência (v0.10.0).
-- Cada revisão encerrada lida do GovernorWeb vira, uma única vez por controle, uma evidência EM_ANALISE
-- (o auditor aprova ou rejeita como qualquer evidência). Esta tabela guarda o que foi importado, com o
-- resumo exatamente como veio e o hash, e impede importar a mesma revisão duas vezes no mesmo controle.
-- Evidência excluída pelo ADMIN: a linha fica (sem a evidência) e a revisão não volta sozinha.
CREATE TABLE "RevisaoAcessoImportada" (
  "id" TEXT NOT NULL,
  "revisaoGovernorWebId" TEXT NOT NULL,
  "organizacaoGovernorWeb" TEXT NOT NULL,
  "controleId" TEXT NOT NULL,
  "evidenciaId" TEXT,
  "hash" TEXT NOT NULL,
  "encerradaEm" TIMESTAMP(3) NOT NULL,
  "snapshot" JSONB NOT NULL,
  "importadaEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RevisaoAcessoImportada_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RevisaoAcessoImportada_hash_check" CHECK ("hash" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "RevisaoAcessoImportada_snapshot_check" CHECK (pg_column_size("snapshot") <= 8192),
  CONSTRAINT "RevisaoAcessoImportada_controleId_fkey" FOREIGN KEY ("controleId") REFERENCES "Controle"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "RevisaoAcessoImportada_evidenciaId_fkey" FOREIGN KEY ("evidenciaId") REFERENCES "Evidencia"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "RevisaoAcessoImportada_revisaoGovernorWebId_controleId_key" ON "RevisaoAcessoImportada"("revisaoGovernorWebId", "controleId");
CREATE UNIQUE INDEX "RevisaoAcessoImportada_evidenciaId_key" ON "RevisaoAcessoImportada"("evidenciaId");

CREATE INDEX "RevisaoAcessoImportada_controleId_encerradaEm_idx" ON "RevisaoAcessoImportada"("controleId", "encerradaEm");

-- Quem responde pela importação: o ADMIN que cadastrou o token vigente. As evidências importadas saem
-- em nome dele, e a segregação de funções de sempre impede que ele mesmo as aprove.
ALTER TABLE "IntegracaoGovernorWeb" ADD COLUMN "tokenCadastradoPorId" TEXT;
ALTER TABLE "IntegracaoGovernorWeb" ADD CONSTRAINT "IntegracaoGovernorWeb_tokenCadastradoPorId_fkey"
  FOREIGN KEY ("tokenCadastradoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- O registro da importação não muda nem é apagado. Sai só com a exclusão do controle (cascata), e só
-- perde a evidência quando ela é excluída (SET NULL depois que a evidência já não existe).
CREATE FUNCTION revisao_importada_imutavel() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public
  AS $$
BEGIN
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM public."Controle" c WHERE c."id" = OLD."controleId") THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND NEW."evidenciaId" IS NULL AND OLD."evidenciaId" IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public."Evidencia" e WHERE e."id" = OLD."evidenciaId")
     AND NEW."id" = OLD."id" AND NEW."revisaoGovernorWebId" = OLD."revisaoGovernorWebId" AND NEW."organizacaoGovernorWeb" = OLD."organizacaoGovernorWeb"
     AND NEW."controleId" = OLD."controleId" AND NEW."hash" = OLD."hash" AND NEW."encerradaEm" = OLD."encerradaEm"
     AND NEW."snapshot" = OLD."snapshot" AND NEW."importadaEm" = OLD."importadaEm" THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'RevisaoAcessoImportada não pode ser alterada nem apagada';
END $$;
CREATE TRIGGER "RevisaoAcessoImportada_imutavel" BEFORE UPDATE OR DELETE ON "RevisaoAcessoImportada" FOR EACH ROW EXECUTE FUNCTION revisao_importada_imutavel();
CREATE TRIGGER "RevisaoAcessoImportada_sem_truncate" BEFORE TRUNCATE ON "RevisaoAcessoImportada" FOR EACH STATEMENT EXECUTE FUNCTION revisao_importada_imutavel();
