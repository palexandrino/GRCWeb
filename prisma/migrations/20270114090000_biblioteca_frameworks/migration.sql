-- v0.16.0: biblioteca de frameworks — normas regulatórias prontas (Resolução CMN nº 4.893/2021 e
-- Resolução BCB nº 85/2021) que o ADMIN adiciona ao ambiente quando quiser.
--
-- Regras críticas no banco (SQLSTATE GR005):
--  * requisito de norma da biblioteca não é criado, alterado nem excluído fora da rotina da
--    biblioteca (que liga grcweb.biblioteca = 'aplicar' só dentro da própria transação);
--  * o nome e a origem/versão/hash de uma norma da biblioteca seguem a mesma regra;
--  * excluir a norma inteira continua possível (os requisitos caem em cascata).

ALTER TABLE "Norma"
  ADD COLUMN "origemBiblioteca" TEXT CHECK ("origemBiblioteca" IS NULL OR "origemBiblioteca" ~ '^[a-z0-9-]{3,40}$'),
  ADD COLUMN "versaoBiblioteca" TEXT CHECK ("versaoBiblioteca" IS NULL OR "versaoBiblioteca" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  ADD COLUMN "hashBiblioteca"   TEXT CHECK ("hashBiblioteca" IS NULL OR "hashBiblioteca" ~ '^[0-9a-f]{64}$'),
  ADD CONSTRAINT "Norma_biblioteca_completa" CHECK (
    ("origemBiblioteca" IS NULL AND "versaoBiblioteca" IS NULL AND "hashBiblioteca" IS NULL)
    OR ("origemBiblioteca" IS NOT NULL AND "versaoBiblioteca" IS NOT NULL AND "hashBiblioteca" IS NOT NULL));
CREATE UNIQUE INDEX "Norma_origemBiblioteca_key" ON "Norma"("origemBiblioteca");

ALTER TABLE "Requisito"
  ADD COLUMN "chaveBiblioteca" TEXT CHECK ("chaveBiblioteca" IS NULL OR "chaveBiblioteca" ~ '^[a-z0-9-]{2,60}$'),
  ADD COLUMN "temaBiblioteca"  TEXT CHECK ("temaBiblioteca" IS NULL OR char_length("temaBiblioteca") BETWEEN 2 AND 60),
  ADD COLUMN "revogadoEm"      TIMESTAMP(3),
  ADD CONSTRAINT "Requisito_revogado_so_biblioteca" CHECK ("revogadoEm" IS NULL OR "chaveBiblioteca" IS NOT NULL);
CREATE UNIQUE INDEX "Requisito_normaId_chaveBiblioteca_key" ON "Requisito"("normaId", "chaveBiblioteca");

-- Histórico da SoA ganha os eventos da biblioteca.
ALTER TABLE "HistoricoSoa" DROP CONSTRAINT IF EXISTS "HistoricoSoa_tipo_check";
ALTER TABLE "HistoricoSoa" ADD CONSTRAINT "HistoricoSoa_tipo_check" CHECK ("tipo" IN (
  'DECISAO', 'REQUISITO_ALTERADO', 'REQUISITO_MOVIDO', 'REQUISITO_EXCLUIDO', 'REQUISITO_IMPORTADO',
  'REQUISITO_BIBLIOTECA', 'REQUISITO_REVOGADO', 'REQUISITO_RESTAURADO'));

CREATE FUNCTION biblioteca_aplicando() RETURNS boolean LANGUAGE sql STABLE
  SET search_path = pg_catalog
  AS $$ SELECT coalesce(current_setting('grcweb.biblioteca', true), '') = 'aplicar' $$;

CREATE FUNCTION requisito_biblioteca_travado() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public
  AS $$
DECLARE
  linha RECORD;
  da_biblioteca boolean;
BEGIN
  IF public.biblioteca_aplicando() THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' THEN
    -- Cascata da exclusão da norma (trigger de integridade referencial, nível > 1): permitido.
    IF pg_trigger_depth() > 1 THEN RETURN OLD; END IF;
    linha := OLD;
  ELSE
    linha := NEW;
  END IF;
  SELECT n."origemBiblioteca" IS NOT NULL INTO da_biblioteca FROM public."Norma" n WHERE n."id" = linha."normaId";
  IF coalesce(da_biblioteca, false) OR linha."chaveBiblioteca" IS NOT NULL
     OR (TG_OP = 'UPDATE' AND (OLD."chaveBiblioteca" IS NOT NULL OR EXISTS (SELECT 1 FROM public."Norma" n WHERE n."id" = OLD."normaId" AND n."origemBiblioteca" IS NOT NULL)))
     OR (TG_OP = 'UPDATE' AND OLD."revogadoEm" IS DISTINCT FROM NEW."revogadoEm") THEN
    RAISE EXCEPTION 'Requisitos de norma da biblioteca só mudam pela atualização da biblioteca' USING ERRCODE = 'GR005';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER "Requisito_biblioteca_travado" BEFORE INSERT OR UPDATE OR DELETE ON "Requisito"
  FOR EACH ROW EXECUTE FUNCTION requisito_biblioteca_travado();

CREATE FUNCTION norma_biblioteca_travada() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public
  AS $$
BEGIN
  IF public.biblioteca_aplicando() THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."origemBiblioteca" IS NOT NULL THEN
      RAISE EXCEPTION 'Normas da biblioteca só entram pela biblioteca' USING ERRCODE = 'GR005';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."origemBiblioteca" IS DISTINCT FROM OLD."origemBiblioteca"
     OR NEW."versaoBiblioteca" IS DISTINCT FROM OLD."versaoBiblioteca"
     OR NEW."hashBiblioteca" IS DISTINCT FROM OLD."hashBiblioteca"
     OR (OLD."origemBiblioteca" IS NOT NULL AND NEW."nome" IS DISTINCT FROM OLD."nome") THEN
    RAISE EXCEPTION 'O nome e a versão de uma norma da biblioteca só mudam pela biblioteca' USING ERRCODE = 'GR005';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "Norma_biblioteca_travada" BEFORE INSERT OR UPDATE ON "Norma"
  FOR EACH ROW EXECUTE FUNCTION norma_biblioteca_travada();
