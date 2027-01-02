-- v0.11.0: Declaração de Aplicabilidade (SoA) por norma.
-- Decisão por requisito (aplicável ou excluído, sempre com justificativa, ISO 27001:2022 6.1.3 d)
-- e versões aprovadas imutáveis, com o conteúdo congelado e o hash SHA-256 dele.

CREATE TABLE "AplicabilidadeRequisito" (
  "requisitoId"     TEXT NOT NULL,
  "aplicavel"       BOOLEAN NOT NULL,
  "justificativa"   TEXT NOT NULL CHECK (char_length(btrim("justificativa")) BETWEEN 10 AND 2000),
  "atualizadoPorId" TEXT,
  "atualizadoEm"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AplicabilidadeRequisito_pkey" PRIMARY KEY ("requisitoId"),
  CONSTRAINT "AplicabilidadeRequisito_requisitoId_fkey" FOREIGN KEY ("requisitoId") REFERENCES "Requisito"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AplicabilidadeRequisito_atualizadoPorId_fkey" FOREIGN KEY ("atualizadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE "VersaoSoa" (
  "id"            TEXT NOT NULL,
  "normaId"       TEXT NOT NULL,
  "numero"        INTEGER NOT NULL CHECK ("numero" >= 1),
  "conteudo"      JSONB NOT NULL CHECK (pg_column_size("conteudo") <= 4194304),
  "hash"          TEXT NOT NULL CHECK ("hash" ~ '^[0-9a-f]{64}$'),
  "observacao"    TEXT CHECK ("observacao" IS NULL OR char_length("observacao") <= 1000),
  "aprovadoPorId" TEXT,
  "aprovadoEm"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VersaoSoa_pkey" PRIMARY KEY ("id"),
  -- Norma com versão aprovada não se exclui: o histórico aprovado não some nem recomeça do v1.
  CONSTRAINT "VersaoSoa_normaId_fkey" FOREIGN KEY ("normaId") REFERENCES "Norma"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "VersaoSoa_aprovadoPorId_fkey" FOREIGN KEY ("aprovadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "VersaoSoa_normaId_numero_key" ON "VersaoSoa"("normaId", "numero");

-- A versão aprovada é registro de auditoria: não muda nem some. Só perde a referência a quem aprovou
-- quando o usuário deixa de existir (SET NULL da chave), e nada mais muda junto.
CREATE FUNCTION versao_soa_imutavel() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public
  AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW."id" = OLD."id" AND NEW."normaId" = OLD."normaId" AND NEW."numero" = OLD."numero" AND NEW."conteudo" = OLD."conteudo"
     AND NEW."hash" = OLD."hash" AND NEW."observacao" IS NOT DISTINCT FROM OLD."observacao" AND NEW."aprovadoEm" = OLD."aprovadoEm"
     AND NEW."aprovadoPorId" IS NULL AND OLD."aprovadoPorId" IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public."Usuario" u WHERE u."id" = OLD."aprovadoPorId") THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'VersaoSoa não pode ser alterada nem apagada';
END $$;
CREATE TRIGGER "VersaoSoa_imutavel" BEFORE UPDATE OR DELETE ON "VersaoSoa" FOR EACH ROW EXECUTE FUNCTION versao_soa_imutavel();
CREATE TRIGGER "VersaoSoa_sem_truncate" BEFORE TRUNCATE ON "VersaoSoa" FOR EACH STATEMENT EXECUTE FUNCTION versao_soa_imutavel();

-- Histórico de quem mexeu na declaração (só acréscimo): decisões e mudanças estruturais nos
-- requisitos. A segregação de funções na aprovação olha este histórico inteiro desde a última versão,
-- não só o último autor de cada decisão. Sem chave estrangeira: o histórico sobrevive à exclusão
-- do requisito. A data vem do relógio do banco.
CREATE TABLE "HistoricoSoa" (
  "id"          BIGSERIAL NOT NULL,
  "normaId"     TEXT NOT NULL,
  "requisitoId" TEXT NOT NULL,
  "codigo"      TEXT NOT NULL,
  "tipo"        TEXT NOT NULL CHECK ("tipo" IN ('DECISAO', 'REQUISITO_ALTERADO', 'REQUISITO_MOVIDO', 'REQUISITO_EXCLUIDO', 'REQUISITO_IMPORTADO')),
  "aplicavel"   BOOLEAN,
  "usuarioId"   TEXT,
  "criadoEm"    TIMESTAMP(3) NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "HistoricoSoa_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "HistoricoSoa_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "HistoricoSoa_normaId_criadoEm_idx" ON "HistoricoSoa"("normaId", "criadoEm");

CREATE FUNCTION historico_soa_imutavel() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public
  AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW."id" = OLD."id" AND NEW."normaId" = OLD."normaId" AND NEW."requisitoId" = OLD."requisitoId" AND NEW."codigo" = OLD."codigo"
     AND NEW."tipo" = OLD."tipo" AND NEW."aplicavel" IS NOT DISTINCT FROM OLD."aplicavel" AND NEW."criadoEm" = OLD."criadoEm"
     AND NEW."usuarioId" IS NULL AND OLD."usuarioId" IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public."Usuario" u WHERE u."id" = OLD."usuarioId") THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'HistoricoSoa não pode ser alterado nem apagado';
END $$;
CREATE TRIGGER "HistoricoSoa_imutavel" BEFORE UPDATE OR DELETE ON "HistoricoSoa" FOR EACH ROW EXECUTE FUNCTION historico_soa_imutavel();
CREATE TRIGGER "HistoricoSoa_sem_truncate" BEFORE TRUNCATE ON "HistoricoSoa" FOR EACH STATEMENT EXECUTE FUNCTION historico_soa_imutavel();

-- Requisito que muda de norma, de código ou de texto perde a decisão, venha a mudança de qualquer
-- rota (edição, importação): a justificativa valia para outro texto ou outra norma. Quem decidir de
-- novo fica registrado como autor.
CREATE FUNCTION requisito_invalida_aplicabilidade() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public
  AS $$
BEGIN
  IF NEW."normaId" IS DISTINCT FROM OLD."normaId" OR NEW."codigo" IS DISTINCT FROM OLD."codigo" OR NEW."descricao" IS DISTINCT FROM OLD."descricao" THEN
    DELETE FROM public."AplicabilidadeRequisito" WHERE "requisitoId" = NEW."id";
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "Requisito_invalida_aplicabilidade" AFTER UPDATE ON "Requisito" FOR EACH ROW EXECUTE FUNCTION requisito_invalida_aplicabilidade();
