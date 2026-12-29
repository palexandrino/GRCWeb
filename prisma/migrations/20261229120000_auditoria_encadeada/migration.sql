-- Trilha de auditoria append-only com hash encadeado (LogAtividade)
--
-- Cada linha guarda o hash SHA-256 do próprio conteúdo somado ao hash da linha anterior.
-- Alterar, apagar ou inserir uma linha no meio quebra a cadeia, e log_atividade_verificar() aponta onde.
-- A aplicação só insere: UPDATE e DELETE são recusados por trigger, com uma exceção:
-- apagar um usuário zera "usuarioId" (ON DELETE SET NULL), mas o autor original continua em "ator",
-- que entra no hash.

-- Colunas novas (os valores reais vêm do trigger; os padrões só existem para o Prisma não exigi-los)
ALTER TABLE "LogAtividade"
  ADD COLUMN "seq" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "ator" TEXT,
  ADD COLUMN "hashAnterior" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "hash" TEXT NOT NULL DEFAULT '';

-- Conteúdo canônico (versão 1): campos com prefixo de tamanho, para que um "|" no texto não crie ambiguidade
CREATE FUNCTION log_atividade_conteudo(
  p_seq INTEGER, p_criado_em TIMESTAMP(3), p_ator TEXT, p_acao TEXT, p_detalhes TEXT, p_ip TEXT, p_hash_anterior TEXT
) RETURNS TEXT
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog
AS $$
  SELECT concat_ws('|', 'v1',
    p_seq::text,
    to_char(p_criado_em, 'YYYY-MM-DD"T"HH24:MI:SS.MS'),
    length(coalesce(p_ator, ''))::text || ':' || coalesce(p_ator, ''),
    length(p_acao)::text || ':' || p_acao,
    length(p_detalhes)::text || ':' || p_detalhes,
    length(coalesce(p_ip, ''))::text || ':' || coalesce(p_ip, ''),
    p_hash_anterior)
$$;

CREATE FUNCTION log_atividade_hash(p_conteudo TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE
SET search_path = pg_catalog
AS $$ SELECT encode(sha256(convert_to(p_conteudo, 'UTF8')), 'hex') $$;

-- Encadeia as linhas que já existem, em ordem de criação
DO $$
DECLARE
  r RECORD;
  v_seq INTEGER := 0;
  v_anterior TEXT := repeat('0', 64);
  v_hash TEXT;
BEGIN
  FOR r IN SELECT "id", "usuarioId", "acao", "detalhes", "ip", "criadoEm" FROM "LogAtividade" ORDER BY "criadoEm", "id" LOOP
    v_seq := v_seq + 1;
    v_hash := log_atividade_hash(log_atividade_conteudo(v_seq, r."criadoEm", r."usuarioId", r."acao", r."detalhes", r."ip", v_anterior));
    UPDATE "LogAtividade"
      SET "seq" = v_seq, "ator" = r."usuarioId", "hashAnterior" = v_anterior, "hash" = v_hash
      WHERE "id" = r."id";
    v_anterior := v_hash;
  END LOOP;
END $$;

CREATE UNIQUE INDEX "LogAtividade_seq_key" ON "LogAtividade"("seq");

-- Inserção: número de sequência e hash calculados no banco, sob trava, para inserções simultâneas não disputarem a mesma posição
CREATE FUNCTION log_atividade_encadear() RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public, pg_catalog
AS $$
DECLARE
  v_ultimo RECORD;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('LogAtividade.cadeia'));
  SELECT "seq", "hash" INTO v_ultimo FROM "LogAtividade" ORDER BY "seq" DESC LIMIT 1;

  NEW."seq" := coalesce(v_ultimo."seq", 0) + 1;
  NEW."hashAnterior" := coalesce(v_ultimo."hash", repeat('0', 64));
  NEW."ator" := NEW."usuarioId";
  -- Data sempre do relógio do banco, em UTC: a aplicação não consegue gravar um evento com data retroativa
  NEW."criadoEm" := date_trunc('milliseconds', clock_timestamp() AT TIME ZONE 'UTC');
  NEW."hash" := log_atividade_hash(log_atividade_conteudo(
    NEW."seq", NEW."criadoEm", NEW."ator", NEW."acao", NEW."detalhes", NEW."ip", NEW."hashAnterior"));
  RETURN NEW;
END $$;

CREATE TRIGGER log_atividade_encadear
  BEFORE INSERT ON "LogAtividade"
  FOR EACH ROW EXECUTE FUNCTION log_atividade_encadear();

-- Alteração: só a desvinculação do usuário excluído (usuarioId -> NULL) é aceita
CREATE FUNCTION log_atividade_bloquear_alteracao() RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND NEW."usuarioId" IS NULL
     AND OLD."usuarioId" IS NOT NULL
     AND NEW."id" = OLD."id" AND NEW."seq" = OLD."seq" AND NEW."acao" = OLD."acao"
     AND NEW."detalhes" = OLD."detalhes" AND NEW."ip" IS NOT DISTINCT FROM OLD."ip"
     AND NEW."criadoEm" = OLD."criadoEm" AND NEW."ator" IS NOT DISTINCT FROM OLD."ator"
     AND NEW."hash" = OLD."hash" AND NEW."hashAnterior" = OLD."hashAnterior" THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'LogAtividade é append-only: % não é permitido', TG_OP USING ERRCODE = 'insufficient_privilege';
END $$;

CREATE TRIGGER log_atividade_bloquear_alteracao
  BEFORE UPDATE OR DELETE ON "LogAtividade"
  FOR EACH ROW EXECUTE FUNCTION log_atividade_bloquear_alteracao();

CREATE TRIGGER log_atividade_bloquear_truncate
  BEFORE TRUNCATE ON "LogAtividade"
  FOR EACH STATEMENT EXECUTE FUNCTION log_atividade_bloquear_alteracao();

-- Verificação: devolve as linhas cuja posição ou hash não confere (vazio = cadeia íntegra)
CREATE FUNCTION log_atividade_verificar()
RETURNS TABLE ("seq" INTEGER, "motivo" TEXT)
LANGUAGE plpgsql STABLE
SET search_path = public, pg_catalog
AS $$
DECLARE
  r RECORD;
  v_esperado_seq INTEGER := 0;
  v_anterior TEXT := repeat('0', 64);
BEGIN
  FOR r IN SELECT l."seq", l."criadoEm", l."ator", l."acao", l."detalhes", l."ip", l."hashAnterior", l."hash"
           FROM "LogAtividade" l ORDER BY l."seq" LOOP
    v_esperado_seq := v_esperado_seq + 1;
    IF r."seq" <> v_esperado_seq THEN
      seq := r."seq"; motivo := 'sequência fora de ordem (esperado ' || v_esperado_seq || ')'; RETURN NEXT;
      v_esperado_seq := r."seq";
    END IF;
    IF r."hashAnterior" <> v_anterior THEN
      seq := r."seq"; motivo := 'hash anterior não confere'; RETURN NEXT;
    END IF;
    IF r."hash" <> log_atividade_hash(log_atividade_conteudo(r."seq", r."criadoEm", r."ator", r."acao", r."detalhes", r."ip", r."hashAnterior")) THEN
      seq := r."seq"; motivo := 'conteúdo alterado'; RETURN NEXT;
    END IF;
    v_anterior := r."hash";
  END LOOP;
END $$;
