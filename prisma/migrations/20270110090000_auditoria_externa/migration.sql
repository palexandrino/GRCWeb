-- v0.14.0: área do auditor externo — auditoria com escopo e janela de acesso, conta de auditor externo
-- restrita a ela, pedidos de evidência (PBC) com linha do tempo imutável e amostragem reprodutível.
--
-- Regras críticas no banco (SQLSTATE GR003), valendo para qualquer cliente que fale com ele:
--  * o papel AUDITOR_EXTERNO só nasce em conta local e nunca muda (nem para nem de outro papel);
--  * só o auditor externo com acesso vigente à auditoria abre pedido, devolve, aceita, cancela ou sorteia;
--  * só a equipe interna (ADMIN ou AUDITOR) responde;
--  * o status do pedido só muda pela linha do tempo; nada se apaga; auditoria encerrada fica imutável;
--  * a amostra é calculada pelo próprio banco (população, hash e itens) a partir da semente.

ALTER TYPE "Role" ADD VALUE IF NOT EXISTS 'AUDITOR_EXTERNO';

-- ============================================================
-- PAPEL DO AUDITOR EXTERNO NA CONTA
-- ============================================================
CREATE FUNCTION grc_usuario_papel_externo() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."role"::text = 'AUDITOR_EXTERNO' AND NEW."origem"::text <> 'LOCAL' THEN
    RAISE EXCEPTION 'Conta de auditor externo é sempre local (sem SSO)' USING ERRCODE = 'GR003';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD."role" IS DISTINCT FROM NEW."role"
     AND (OLD."role"::text = 'AUDITOR_EXTERNO' OR NEW."role"::text = 'AUDITOR_EXTERNO') THEN
    RAISE EXCEPTION 'O papel de auditor externo não é dado nem retirado de uma conta existente' USING ERRCODE = 'GR003';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER usuario_papel_externo BEFORE INSERT OR UPDATE OF "role", "origem" ON "Usuario"
  FOR EACH ROW EXECUTE FUNCTION grc_usuario_papel_externo();

-- ============================================================
-- AUDITORIA EXTERNA
-- ============================================================
CREATE TABLE "AuditoriaExterna" (
  "id"              TEXT NOT NULL,
  "codigo"          TEXT NOT NULL CHECK ("codigo" ~ '^AUD-[0-9]{4}-[0-9]{3,6}$'),
  "titulo"          TEXT NOT NULL CHECK (char_length(btrim("titulo")) BETWEEN 3 AND 200),
  "empresaAuditora" TEXT NOT NULL CHECK (char_length(btrim("empresaAuditora")) BETWEEN 2 AND 200),
  "tipo"            TEXT NOT NULL CHECK ("tipo" IN ('CERTIFICACAO', 'MANUTENCAO', 'RECERTIFICACAO', 'PCI_DSS', 'OUTRA')),
  "periodoInicio"   TIMESTAMP(3) NOT NULL,
  "periodoFim"      TIMESTAMP(3) NOT NULL,
  "acessoInicio"    TIMESTAMP(3) NOT NULL,
  "acessoFim"       TIMESTAMP(3) NOT NULL,
  "status"          TEXT NOT NULL DEFAULT 'ABERTA' CHECK ("status" IN ('ABERTA', 'ENCERRADA')),
  "observacoes"     TEXT CHECK ("observacoes" IS NULL OR char_length("observacoes") <= 2000),
  "conclusao"       TEXT CHECK ("conclusao" IS NULL OR char_length("conclusao") <= 2000),
  "criadoPorId"     TEXT,
  "encerradaEm"     TIMESTAMP(3),
  "encerradaPorId"  TEXT,
  "criadoEm"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "atualizadoEm"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AuditoriaExterna_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AuditoriaExterna_criadoPorId_fkey" FOREIGN KEY ("criadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "AuditoriaExterna_encerradaPorId_fkey" FOREIGN KEY ("encerradaPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "AuditoriaExterna_periodo" CHECK ("periodoFim" >= "periodoInicio" AND "periodoFim" - "periodoInicio" <= interval '1100 days'),
  -- Acesso temporário: no máximo 180 dias de janela.
  CONSTRAINT "AuditoriaExterna_janela" CHECK ("acessoFim" > "acessoInicio" AND "acessoFim" - "acessoInicio" <= interval '180 days'),
  CONSTRAINT "AuditoriaExterna_encerramento" CHECK (("status" = 'ENCERRADA') = ("encerradaEm" IS NOT NULL))
);
CREATE UNIQUE INDEX "AuditoriaExterna_codigo_key" ON "AuditoriaExterna"("codigo");

CREATE TABLE "AuditoriaNorma" (
  "auditoriaId" TEXT NOT NULL,
  "normaId"     TEXT NOT NULL,
  CONSTRAINT "AuditoriaNorma_pkey" PRIMARY KEY ("auditoriaId", "normaId"),
  CONSTRAINT "AuditoriaNorma_auditoriaId_fkey" FOREIGN KEY ("auditoriaId") REFERENCES "AuditoriaExterna"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  -- Norma em escopo de auditoria não some (o escopo é evidência do que foi auditado).
  CONSTRAINT "AuditoriaNorma_normaId_fkey" FOREIGN KEY ("normaId") REFERENCES "Norma"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE TABLE "AcessoAuditor" (
  "id"            TEXT NOT NULL,
  "auditoriaId"   TEXT NOT NULL,
  "usuarioId"     TEXT NOT NULL,
  "concedidoPorId" TEXT,
  "concedidoEm"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revogadoEm"    TIMESTAMP(3),
  "revogadoPorId" TEXT,
  CONSTRAINT "AcessoAuditor_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AcessoAuditor_auditoriaId_fkey" FOREIGN KEY ("auditoriaId") REFERENCES "AuditoriaExterna"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "AcessoAuditor_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AcessoAuditor_concedidoPorId_fkey" FOREIGN KEY ("concedidoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "AcessoAuditor_revogadoPorId_fkey" FOREIGN KEY ("revogadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
-- Uma conta de auditor externo tem no máximo um acesso ativo (a uma auditoria só).
CREATE UNIQUE INDEX "AcessoAuditor_ativo_key" ON "AcessoAuditor"("usuarioId") WHERE "revogadoEm" IS NULL;
CREATE INDEX "AcessoAuditor_auditoriaId_idx" ON "AcessoAuditor"("auditoriaId");

-- Auditor externo com acesso vigente a esta auditoria, agora (relógio do banco).
CREATE FUNCTION grc_auditor_vigente(p_usuario TEXT, p_auditoria TEXT) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1
      FROM "AcessoAuditor" a
      JOIN "AuditoriaExterna" x ON x."id" = a."auditoriaId"
      JOIN "Usuario" u ON u."id" = a."usuarioId"
     WHERE a."usuarioId" = p_usuario AND a."auditoriaId" = p_auditoria AND a."revogadoEm" IS NULL
       AND u."role"::text = 'AUDITOR_EXTERNO'
       AND x."status" = 'ABERTA'
       AND clock_timestamp() >= x."acessoInicio" AND clock_timestamp() <= x."acessoFim"
  );
$$;

-- Controle no escopo: atende a algum requisito de uma norma da auditoria.
CREATE FUNCTION grc_controle_no_escopo(p_controle TEXT, p_auditoria TEXT) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (
    SELECT 1
      FROM "ControleRequisito" cr
      JOIN "Requisito" r ON r."id" = cr."requisitoId"
      JOIN "AuditoriaNorma" an ON an."normaId" = r."normaId"
     WHERE cr."controleId" = p_controle AND an."auditoriaId" = p_auditoria
  );
$$;

CREATE FUNCTION grc_auditoria_regras() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN RAISE EXCEPTION 'Auditorias externas não podem ser truncadas' USING ERRCODE = 'GR003'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'ABERTA' OR NEW."encerradaEm" IS NOT NULL THEN RAISE EXCEPTION 'Auditoria nasce aberta' USING ERRCODE = 'GR003'; END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    -- Só some a auditoria que nunca teve acesso, pedido nem amostra (cadastrada por engano).
    IF EXISTS (SELECT 1 FROM "AcessoAuditor" WHERE "auditoriaId" = OLD."id")
       OR EXISTS (SELECT 1 FROM "PedidoEvidencia" WHERE "auditoriaId" = OLD."id")
       OR EXISTS (SELECT 1 FROM "AmostraAuditoria" WHERE "auditoriaId" = OLD."id") THEN
      RAISE EXCEPTION 'Auditoria com acessos, pedidos ou amostras não pode ser apagada' USING ERRCODE = 'GR003';
    END IF;
    RETURN OLD;
  END IF;
  -- UPDATE
  IF NEW."codigo" <> OLD."codigo" OR NEW."criadoEm" <> OLD."criadoEm" THEN
    RAISE EXCEPTION 'Código e criação da auditoria não mudam' USING ERRCODE = 'GR003';
  END IF;
  IF NEW."criadoPorId" IS DISTINCT FROM OLD."criadoPorId" AND NEW."criadoPorId" IS NOT NULL THEN
    RAISE EXCEPTION 'Autor da auditoria não muda' USING ERRCODE = 'GR003';
  END IF;
  IF (NEW."periodoInicio" <> OLD."periodoInicio" OR NEW."periodoFim" <> OLD."periodoFim")
     AND EXISTS (SELECT 1 FROM "AmostraAuditoria" WHERE "auditoriaId" = OLD."id") THEN
    RAISE EXCEPTION 'Período auditado não muda depois da primeira amostra' USING ERRCODE = 'GR003';
  END IF;
  IF OLD."status" = 'ENCERRADA' THEN
    -- Encerrada: só a exclusão de usuário (SET NULL) passa.
    IF (to_jsonb(NEW) - 'criadoPorId' - 'encerradaPorId') <> (to_jsonb(OLD) - 'criadoPorId' - 'encerradaPorId')
       OR (NEW."criadoPorId" IS NOT NULL AND NEW."criadoPorId" IS DISTINCT FROM OLD."criadoPorId")
       OR (NEW."encerradaPorId" IS NOT NULL AND NEW."encerradaPorId" IS DISTINCT FROM OLD."encerradaPorId") THEN
      RAISE EXCEPTION 'Auditoria encerrada não muda' USING ERRCODE = 'GR003';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."status" = 'ENCERRADA' THEN
    IF NEW."encerradaPorId" IS NULL THEN RAISE EXCEPTION 'Encerramento exige quem encerrou' USING ERRCODE = 'GR003'; END IF;
    IF NOT EXISTS (SELECT 1 FROM "Usuario" WHERE "id" = NEW."encerradaPorId" AND "role"::text IN ('ADMIN', 'AUDITOR')) THEN
      RAISE EXCEPTION 'Só a equipe interna encerra a auditoria' USING ERRCODE = 'GR003';
    END IF;
    NEW."encerradaEm" := clock_timestamp();
  ELSIF NEW."encerradaPorId" IS NOT NULL OR NEW."encerradaEm" IS NOT NULL OR NEW."conclusao" IS DISTINCT FROM OLD."conclusao" THEN
    RAISE EXCEPTION 'Conclusão e encerramento só no encerramento' USING ERRCODE = 'GR003';
  END IF;
  NEW."atualizadoEm" := clock_timestamp();
  RETURN NEW;
END $$;
CREATE TRIGGER auditoria_regras BEFORE INSERT OR UPDATE OR DELETE ON "AuditoriaExterna"
  FOR EACH ROW EXECUTE FUNCTION grc_auditoria_regras();
CREATE TRIGGER auditoria_sem_truncate BEFORE TRUNCATE ON "AuditoriaExterna"
  FOR EACH STATEMENT EXECUTE FUNCTION grc_auditoria_regras();

-- Encerrar revoga todos os acessos (o trigger do acesso derruba as sessões).
CREATE FUNCTION grc_auditoria_encerrada() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "AcessoAuditor" SET "revogadoEm" = clock_timestamp(), "revogadoPorId" = NEW."encerradaPorId"
   WHERE "auditoriaId" = NEW."id" AND "revogadoEm" IS NULL;
  RETURN NULL;
END $$;
CREATE TRIGGER auditoria_encerrada AFTER UPDATE OF "status" ON "AuditoriaExterna"
  FOR EACH ROW WHEN (OLD."status" = 'ABERTA' AND NEW."status" = 'ENCERRADA') EXECUTE FUNCTION grc_auditoria_encerrada();

CREATE FUNCTION grc_auditoria_norma_regras() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_status TEXT;
BEGIN
  IF TG_OP = 'TRUNCATE' THEN RAISE EXCEPTION 'Escopo de auditoria não pode ser truncado' USING ERRCODE = 'GR003'; END IF;
  SELECT "status" INTO v_status FROM "AuditoriaExterna" WHERE "id" = COALESCE(NEW."auditoriaId", OLD."auditoriaId");
  -- Na exclusão em cascata da própria auditoria (só possível se vazia), a linha já não existe.
  IF v_status IS NOT NULL AND v_status <> 'ABERTA' THEN
    RAISE EXCEPTION 'Escopo de auditoria encerrada não muda' USING ERRCODE = 'GR003';
  END IF;
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'Escopo: inclua ou retire normas, sem alterar' USING ERRCODE = 'GR003'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER auditoria_norma_regras BEFORE INSERT OR UPDATE OR DELETE ON "AuditoriaNorma"
  FOR EACH ROW EXECUTE FUNCTION grc_auditoria_norma_regras();
CREATE TRIGGER auditoria_norma_sem_truncate BEFORE TRUNCATE ON "AuditoriaNorma"
  FOR EACH STATEMENT EXECUTE FUNCTION grc_auditoria_norma_regras();

CREATE FUNCTION grc_acesso_auditor_regras() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN RAISE EXCEPTION 'Acessos de auditor não podem ser truncados' USING ERRCODE = 'GR003'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM "AuditoriaExterna" WHERE "id" = NEW."auditoriaId" AND "status" = 'ABERTA') THEN
      RAISE EXCEPTION 'Acesso só a auditoria aberta' USING ERRCODE = 'GR003';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "Usuario" WHERE "id" = NEW."usuarioId" AND "role"::text = 'AUDITOR_EXTERNO') THEN
      RAISE EXCEPTION 'Acesso de auditoria só para conta de auditor externo' USING ERRCODE = 'GR003';
    END IF;
    IF NEW."concedidoPorId" IS NULL OR NOT EXISTS (SELECT 1 FROM "Usuario" WHERE "id" = NEW."concedidoPorId" AND "role"::text = 'ADMIN') THEN
      RAISE EXCEPTION 'Só um administrador concede acesso de auditor externo' USING ERRCODE = 'GR003';
    END IF;
    IF NEW."revogadoEm" IS NOT NULL OR NEW."revogadoPorId" IS NOT NULL THEN RAISE EXCEPTION 'Acesso nasce ativo' USING ERRCODE = 'GR003'; END IF;
    NEW."concedidoEm" := clock_timestamp();
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    -- Só some com a conta (cascata da exclusão do usuário); direto, nunca.
    IF pg_trigger_depth() <= 1 THEN RAISE EXCEPTION 'Acesso de auditor não se apaga: revogue' USING ERRCODE = 'GR003'; END IF;
    RETURN OLD;
  END IF;
  -- UPDATE: só a revogação (uma vez) e o SET NULL dos autores.
  IF NEW."auditoriaId" <> OLD."auditoriaId" OR NEW."usuarioId" <> OLD."usuarioId" OR NEW."concedidoEm" <> OLD."concedidoEm"
     OR (NEW."concedidoPorId" IS DISTINCT FROM OLD."concedidoPorId" AND NEW."concedidoPorId" IS NOT NULL) THEN
    RAISE EXCEPTION 'Acesso de auditor não muda' USING ERRCODE = 'GR003';
  END IF;
  IF OLD."revogadoEm" IS NOT NULL THEN
    IF NEW."revogadoEm" IS DISTINCT FROM OLD."revogadoEm" OR (NEW."revogadoPorId" IS DISTINCT FROM OLD."revogadoPorId" AND NEW."revogadoPorId" IS NOT NULL) THEN
      RAISE EXCEPTION 'Acesso revogado não volta' USING ERRCODE = 'GR003';
    END IF;
  ELSIF NEW."revogadoEm" IS NOT NULL THEN
    NEW."revogadoEm" := clock_timestamp();
  ELSIF NEW."revogadoPorId" IS NOT NULL THEN
    RAISE EXCEPTION 'Revogação exige a data' USING ERRCODE = 'GR003';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER acesso_auditor_regras BEFORE INSERT OR UPDATE OR DELETE ON "AcessoAuditor"
  FOR EACH ROW EXECUTE FUNCTION grc_acesso_auditor_regras();
CREATE TRIGGER acesso_auditor_sem_truncate BEFORE TRUNCATE ON "AcessoAuditor"
  FOR EACH STATEMENT EXECUTE FUNCTION grc_acesso_auditor_regras();

-- Revogado: as sessões abertas da conta deixam de valer na hora (exigirSessao confere a data).
CREATE FUNCTION grc_acesso_revogado() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "Usuario" SET "credenciaisAlteradasEm" = clock_timestamp() WHERE "id" = NEW."usuarioId";
  RETURN NULL;
END $$;
CREATE TRIGGER acesso_revogado AFTER UPDATE OF "revogadoEm" ON "AcessoAuditor"
  FOR EACH ROW WHEN (OLD."revogadoEm" IS NULL AND NEW."revogadoEm" IS NOT NULL) EXECUTE FUNCTION grc_acesso_revogado();

-- ============================================================
-- AMOSTRAGEM REPRODUTÍVEL
-- O banco calcula a população (evidências aprovadas do controle no período), o hash dela e os itens:
-- a aplicação só manda controle, período, tamanho e semente. Itens = os n menores
-- SHA-256(semente || ':' || id). Qualquer um refaz com a semente e a lista.
-- ============================================================
CREATE TABLE "AmostraAuditoria" (
  "id"               TEXT NOT NULL,
  "auditoriaId"      TEXT NOT NULL,
  "numero"           INTEGER NOT NULL DEFAULT 0,
  "controleId"       TEXT,
  "controleNome"     TEXT NOT NULL DEFAULT '',
  "periodoInicio"    TIMESTAMP(3) NOT NULL,
  "periodoFim"       TIMESTAMP(3) NOT NULL,
  "metodo"           TEXT NOT NULL DEFAULT 'SHA256_SEMENTE_V1' CHECK ("metodo" = 'SHA256_SEMENTE_V1'),
  "semente"          TEXT NOT NULL CHECK ("semente" ~ '^[0-9a-f]{64}$'),
  "tamanhoSolicitado" INTEGER NOT NULL CHECK ("tamanhoSolicitado" BETWEEN 1 AND 200),
  "tamanhoPopulacao" INTEGER NOT NULL DEFAULT 0,
  "tamanhoAmostra"   INTEGER NOT NULL DEFAULT 0,
  "hashPopulacao"    TEXT NOT NULL DEFAULT '',
  "populacaoIds"     TEXT[] NOT NULL DEFAULT '{}',
  "itensIds"         TEXT[] NOT NULL DEFAULT '{}',
  "criadoPorId"      TEXT,
  "criadoPorNome"    TEXT NOT NULL DEFAULT '',
  "criadoEm"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AmostraAuditoria_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AmostraAuditoria_auditoriaId_fkey" FOREIGN KEY ("auditoriaId") REFERENCES "AuditoriaExterna"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "AmostraAuditoria_controleId_fkey" FOREIGN KEY ("controleId") REFERENCES "Controle"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "AmostraAuditoria_criadoPorId_fkey" FOREIGN KEY ("criadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "AmostraAuditoria_periodo" CHECK ("periodoFim" >= "periodoInicio"),
  CONSTRAINT "AmostraAuditoria_tamanhos" CHECK ("tamanhoAmostra" BETWEEN 1 AND "tamanhoPopulacao" AND "tamanhoPopulacao" <= 5000
    AND cardinality("populacaoIds") = "tamanhoPopulacao" AND cardinality("itensIds") = "tamanhoAmostra"),
  CONSTRAINT "AmostraAuditoria_hash" CHECK ("hashPopulacao" ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX "AmostraAuditoria_auditoriaId_numero_key" ON "AmostraAuditoria"("auditoriaId", "numero");

CREATE FUNCTION grc_amostra_regras() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_aud "AuditoriaExterna"%ROWTYPE;
  v_nome TEXT;
  v_pop TEXT[];
BEGIN
  IF TG_OP = 'TRUNCATE' THEN RAISE EXCEPTION 'Amostras não podem ser truncadas' USING ERRCODE = 'GR003'; END IF;
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Amostra não se apaga' USING ERRCODE = 'GR003'; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - 'controleId' - 'criadoPorId') <> (to_jsonb(OLD) - 'controleId' - 'criadoPorId')
       OR (NEW."controleId" IS NOT NULL AND NEW."controleId" IS DISTINCT FROM OLD."controleId")
       OR (NEW."criadoPorId" IS NOT NULL AND NEW."criadoPorId" IS DISTINCT FROM OLD."criadoPorId") THEN
      RAISE EXCEPTION 'Amostra não muda' USING ERRCODE = 'GR003';
    END IF;
    RETURN NEW;
  END IF;
  -- INSERT: trava a auditoria (numeração e status).
  SELECT * INTO v_aud FROM "AuditoriaExterna" WHERE "id" = NEW."auditoriaId" FOR UPDATE;
  IF NOT FOUND OR v_aud."status" <> 'ABERTA' THEN RAISE EXCEPTION 'Amostra só em auditoria aberta' USING ERRCODE = 'GR003'; END IF;
  IF NEW."criadoPorId" IS NULL OR NOT grc_auditor_vigente(NEW."criadoPorId", NEW."auditoriaId") THEN
    RAISE EXCEPTION 'Só o auditor externo desta auditoria, com acesso vigente, sorteia amostras' USING ERRCODE = 'GR003';
  END IF;
  IF NEW."controleId" IS NULL OR NOT grc_controle_no_escopo(NEW."controleId", NEW."auditoriaId") THEN
    RAISE EXCEPTION 'Controle fora do escopo da auditoria' USING ERRCODE = 'GR003';
  END IF;
  IF NEW."periodoInicio" < v_aud."periodoInicio" OR NEW."periodoFim" > v_aud."periodoFim" THEN
    RAISE EXCEPTION 'Período da amostra fora do período auditado' USING ERRCODE = 'GR003';
  END IF;
  SELECT "nome" INTO v_nome FROM "Usuario" WHERE "id" = NEW."criadoPorId";
  NEW."criadoPorNome" := v_nome;
  SELECT "nome" INTO NEW."controleNome" FROM "Controle" WHERE "id" = NEW."controleId";

  -- População: evidências aprovadas (vigentes ou já expiradas) enviadas no período, ordenadas pelo id.
  SELECT COALESCE(array_agg(e."id" ORDER BY e."id"), '{}') INTO v_pop
    FROM "Evidencia" e
   WHERE e."controleId" = NEW."controleId" AND e."status"::text IN ('ATIVA', 'EXPIRADA')
     AND e."dataUpload" >= NEW."periodoInicio" AND e."dataUpload" <= NEW."periodoFim";
  IF cardinality(v_pop) = 0 THEN RAISE EXCEPTION 'Sem evidência aprovada do controle no período: nada a sortear' USING ERRCODE = 'GR003'; END IF;
  IF cardinality(v_pop) > 5000 THEN RAISE EXCEPTION 'População acima de 5000 itens: reduza o período' USING ERRCODE = 'GR003'; END IF;

  NEW."populacaoIds" := v_pop;
  NEW."tamanhoPopulacao" := cardinality(v_pop);
  NEW."tamanhoAmostra" := LEAST(NEW."tamanhoSolicitado", cardinality(v_pop));
  NEW."hashPopulacao" := encode(sha256(convert_to(array_to_string(v_pop, E'\n'), 'UTF8')), 'hex');
  SELECT array_agg(x.id ORDER BY x.chave, x.id) INTO NEW."itensIds"
    FROM (
      SELECT id, encode(sha256(convert_to(NEW."semente" || ':' || id, 'UTF8')), 'hex') AS chave
        FROM unnest(v_pop) AS id
       ORDER BY chave, id
       LIMIT NEW."tamanhoAmostra"
    ) x;
  NEW."numero" := COALESCE((SELECT max("numero") FROM "AmostraAuditoria" WHERE "auditoriaId" = NEW."auditoriaId"), 0) + 1;
  NEW."criadoEm" := clock_timestamp();
  RETURN NEW;
END $$;
CREATE TRIGGER amostra_regras BEFORE INSERT OR UPDATE OR DELETE ON "AmostraAuditoria"
  FOR EACH ROW EXECUTE FUNCTION grc_amostra_regras();
CREATE TRIGGER amostra_sem_truncate BEFORE TRUNCATE ON "AmostraAuditoria"
  FOR EACH STATEMENT EXECUTE FUNCTION grc_amostra_regras();

-- ============================================================
-- PEDIDOS DE EVIDÊNCIA (PBC) E LINHA DO TEMPO
-- ============================================================
CREATE TABLE "PedidoEvidencia" (
  "id"             TEXT NOT NULL,
  "auditoriaId"    TEXT NOT NULL,
  "numero"         INTEGER NOT NULL DEFAULT 0,
  "titulo"         TEXT NOT NULL CHECK (char_length(btrim("titulo")) BETWEEN 3 AND 200),
  "descricao"      TEXT NOT NULL CHECK (char_length(btrim("descricao")) BETWEEN 3 AND 4000),
  "controleId"     TEXT,
  "controleNome"   TEXT,
  "amostraId"      TEXT,
  "prazo"          TIMESTAMP(3) NOT NULL,
  "status"         TEXT NOT NULL DEFAULT 'ABERTO' CHECK ("status" IN ('ABERTO', 'RESPONDIDO', 'DEVOLVIDO', 'ACEITO', 'CANCELADO')),
  "criadoPorId"    TEXT,
  "criadoPorNome"  TEXT NOT NULL DEFAULT '',
  "concluidoEm"    TIMESTAMP(3),
  "concluidoPorId" TEXT,
  "criadoEm"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "atualizadoEm"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PedidoEvidencia_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "PedidoEvidencia_auditoriaId_fkey" FOREIGN KEY ("auditoriaId") REFERENCES "AuditoriaExterna"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PedidoEvidencia_controleId_fkey" FOREIGN KEY ("controleId") REFERENCES "Controle"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "PedidoEvidencia_amostraId_fkey" FOREIGN KEY ("amostraId") REFERENCES "AmostraAuditoria"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "PedidoEvidencia_criadoPorId_fkey" FOREIGN KEY ("criadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "PedidoEvidencia_concluidoPorId_fkey" FOREIGN KEY ("concluidoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "PedidoEvidencia_conclusao" CHECK (("status" IN ('ACEITO', 'CANCELADO')) = ("concluidoEm" IS NOT NULL))
);
CREATE UNIQUE INDEX "PedidoEvidencia_auditoriaId_numero_key" ON "PedidoEvidencia"("auditoriaId", "numero");
CREATE INDEX "PedidoEvidencia_auditoriaId_status_idx" ON "PedidoEvidencia"("auditoriaId", "status");

CREATE FUNCTION grc_pedido_regras() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_aud "AuditoriaExterna"%ROWTYPE;
  v_amostra "AmostraAuditoria"%ROWTYPE;
BEGIN
  IF TG_OP = 'TRUNCATE' THEN RAISE EXCEPTION 'Pedidos não podem ser truncados' USING ERRCODE = 'GR003'; END IF;
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Pedido não se apaga: cancele' USING ERRCODE = 'GR003'; END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO v_aud FROM "AuditoriaExterna" WHERE "id" = NEW."auditoriaId" FOR UPDATE;
    IF NOT FOUND OR v_aud."status" <> 'ABERTA' THEN RAISE EXCEPTION 'Pedido só em auditoria aberta' USING ERRCODE = 'GR003'; END IF;
    IF NEW."criadoPorId" IS NULL OR NOT grc_auditor_vigente(NEW."criadoPorId", NEW."auditoriaId") THEN
      RAISE EXCEPTION 'Só o auditor externo desta auditoria, com acesso vigente, abre pedidos' USING ERRCODE = 'GR003';
    END IF;
    IF NEW."status" <> 'ABERTO' OR NEW."concluidoEm" IS NOT NULL OR NEW."concluidoPorId" IS NOT NULL THEN
      RAISE EXCEPTION 'Pedido nasce aberto' USING ERRCODE = 'GR003';
    END IF;
    IF NEW."prazo" <= clock_timestamp() THEN RAISE EXCEPTION 'Prazo do pedido precisa ser futuro' USING ERRCODE = 'GR003'; END IF;
    IF NEW."amostraId" IS NOT NULL THEN
      SELECT * INTO v_amostra FROM "AmostraAuditoria" WHERE "id" = NEW."amostraId";
      IF NOT FOUND OR v_amostra."auditoriaId" <> NEW."auditoriaId" THEN RAISE EXCEPTION 'Amostra de outra auditoria' USING ERRCODE = 'GR003'; END IF;
      NEW."controleId" := v_amostra."controleId";
    END IF;
    IF NEW."controleId" IS NOT NULL THEN
      IF NOT grc_controle_no_escopo(NEW."controleId", NEW."auditoriaId") THEN RAISE EXCEPTION 'Controle fora do escopo da auditoria' USING ERRCODE = 'GR003'; END IF;
      SELECT "nome" INTO NEW."controleNome" FROM "Controle" WHERE "id" = NEW."controleId";
    ELSE
      NEW."controleNome" := NULL;
    END IF;
    SELECT "nome" INTO NEW."criadoPorNome" FROM "Usuario" WHERE "id" = NEW."criadoPorId";
    NEW."numero" := COALESCE((SELECT max("numero") FROM "PedidoEvidencia" WHERE "auditoriaId" = NEW."auditoriaId"), 0) + 1;
    NEW."criadoEm" := clock_timestamp();
    NEW."atualizadoEm" := NEW."criadoEm";
    RETURN NEW;
  END IF;
  -- UPDATE: conteúdo do pedido nunca muda; status e conclusão só pela linha do tempo (trigger aninhado).
  IF (to_jsonb(NEW) - 'controleId' - 'criadoPorId' - 'concluidoPorId' - 'status' - 'concluidoEm' - 'atualizadoEm')
     <> (to_jsonb(OLD) - 'controleId' - 'criadoPorId' - 'concluidoPorId' - 'status' - 'concluidoEm' - 'atualizadoEm')
     OR (NEW."controleId" IS NOT NULL AND NEW."controleId" IS DISTINCT FROM OLD."controleId")
     OR (NEW."criadoPorId" IS NOT NULL AND NEW."criadoPorId" IS DISTINCT FROM OLD."criadoPorId") THEN
    RAISE EXCEPTION 'Pedido não muda: registre na linha do tempo' USING ERRCODE = 'GR003';
  END IF;
  IF (NEW."status" IS DISTINCT FROM OLD."status" OR NEW."concluidoEm" IS DISTINCT FROM OLD."concluidoEm"
      OR (NEW."concluidoPorId" IS DISTINCT FROM OLD."concluidoPorId" AND NEW."concluidoPorId" IS NOT NULL))
     AND pg_trigger_depth() <= 1 THEN
    RAISE EXCEPTION 'Status do pedido só muda pela linha do tempo' USING ERRCODE = 'GR003';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER pedido_regras BEFORE INSERT OR UPDATE OR DELETE ON "PedidoEvidencia"
  FOR EACH ROW EXECUTE FUNCTION grc_pedido_regras();
CREATE TRIGGER pedido_sem_truncate BEFORE TRUNCATE ON "PedidoEvidencia"
  FOR EACH STATEMENT EXECUTE FUNCTION grc_pedido_regras();

CREATE TABLE "MovimentoPedido" (
  "id"           TEXT NOT NULL,
  "pedidoId"     TEXT NOT NULL,
  "tipo"         TEXT NOT NULL CHECK ("tipo" IN ('RESPOSTA', 'DEVOLUCAO', 'ACEITE', 'CANCELAMENTO')),
  "texto"        TEXT NOT NULL DEFAULT '' CHECK (char_length("texto") <= 4000),
  "autorId"      TEXT,
  "autorNome"    TEXT NOT NULL DEFAULT '',
  "autorExterno" BOOLEAN NOT NULL DEFAULT false,
  -- Transação que criou o movimento: anexos e evidências só entram nela.
  "transacao"    BIGINT NOT NULL DEFAULT 0,
  "criadoEm"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MovimentoPedido_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MovimentoPedido_pedidoId_fkey" FOREIGN KEY ("pedidoId") REFERENCES "PedidoEvidencia"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "MovimentoPedido_autorId_fkey" FOREIGN KEY ("autorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "MovimentoPedido_pedidoId_criadoEm_idx" ON "MovimentoPedido"("pedidoId", "criadoEm");

CREATE FUNCTION grc_movimento_regras() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_pedido "PedidoEvidencia"%ROWTYPE;
  v_role TEXT;
  v_nome TEXT;
BEGIN
  IF TG_OP = 'TRUNCATE' THEN RAISE EXCEPTION 'Linha do tempo não pode ser truncada' USING ERRCODE = 'GR003'; END IF;
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Linha do tempo não se apaga' USING ERRCODE = 'GR003'; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - 'autorId') <> (to_jsonb(OLD) - 'autorId') OR NEW."autorId" IS NOT NULL THEN
      RAISE EXCEPTION 'Linha do tempo não muda' USING ERRCODE = 'GR003';
    END IF;
    RETURN NEW;
  END IF;
  -- INSERT
  SELECT * INTO v_pedido FROM "PedidoEvidencia" WHERE "id" = NEW."pedidoId" FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pedido não encontrado' USING ERRCODE = 'GR003'; END IF;
  IF NOT EXISTS (SELECT 1 FROM "AuditoriaExterna" WHERE "id" = v_pedido."auditoriaId" AND "status" = 'ABERTA') THEN
    RAISE EXCEPTION 'Auditoria encerrada: linha do tempo fechada' USING ERRCODE = 'GR003';
  END IF;
  IF NEW."autorId" IS NULL THEN RAISE EXCEPTION 'Movimento exige autor' USING ERRCODE = 'GR003'; END IF;
  SELECT "role"::text, "nome" INTO v_role, v_nome FROM "Usuario" WHERE "id" = NEW."autorId";
  NEW."autorNome" := v_nome;
  NEW."autorExterno" := (v_role = 'AUDITOR_EXTERNO');
  NEW."texto" := btrim(NEW."texto");

  IF NEW."tipo" = 'RESPOSTA' THEN
    -- Segregação: quem audita não responde.
    IF v_role IS NULL OR v_role NOT IN ('ADMIN', 'AUDITOR') THEN
      RAISE EXCEPTION 'Só a equipe interna (ADMIN ou AUDITOR) responde ao pedido' USING ERRCODE = 'GR003';
    END IF;
    IF v_pedido."status" NOT IN ('ABERTO', 'DEVOLVIDO', 'RESPONDIDO') THEN RAISE EXCEPTION 'Pedido já concluído' USING ERRCODE = 'GR003'; END IF;
    IF char_length(NEW."texto") < 3 THEN RAISE EXCEPTION 'A resposta precisa de um texto' USING ERRCODE = 'GR003'; END IF;
  ELSE
    IF NOT grc_auditor_vigente(NEW."autorId", v_pedido."auditoriaId") THEN
      RAISE EXCEPTION 'Só o auditor externo desta auditoria, com acesso vigente, devolve, aceita ou cancela' USING ERRCODE = 'GR003';
    END IF;
    IF NEW."tipo" IN ('DEVOLUCAO', 'ACEITE') AND v_pedido."status" <> 'RESPONDIDO' THEN
      RAISE EXCEPTION 'Só pedido respondido é devolvido ou aceito' USING ERRCODE = 'GR003';
    END IF;
    IF NEW."tipo" = 'CANCELAMENTO' AND v_pedido."status" NOT IN ('ABERTO', 'DEVOLVIDO', 'RESPONDIDO') THEN
      RAISE EXCEPTION 'Pedido já concluído' USING ERRCODE = 'GR003';
    END IF;
    IF NEW."tipo" IN ('DEVOLUCAO', 'CANCELAMENTO') AND char_length(NEW."texto") < 3 THEN
      RAISE EXCEPTION 'Informe o motivo' USING ERRCODE = 'GR003';
    END IF;
  END IF;
  NEW."transacao" := txid_current();
  NEW."criadoEm" := clock_timestamp();
  RETURN NEW;
END $$;
CREATE TRIGGER movimento_regras BEFORE INSERT OR UPDATE OR DELETE ON "MovimentoPedido"
  FOR EACH ROW EXECUTE FUNCTION grc_movimento_regras();
CREATE TRIGGER movimento_sem_truncate BEFORE TRUNCATE ON "MovimentoPedido"
  FOR EACH STATEMENT EXECUTE FUNCTION grc_movimento_regras();

CREATE FUNCTION grc_movimento_aplicar() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "PedidoEvidencia" SET
    "status" = CASE NEW."tipo" WHEN 'RESPOSTA' THEN 'RESPONDIDO' WHEN 'DEVOLUCAO' THEN 'DEVOLVIDO' WHEN 'ACEITE' THEN 'ACEITO' ELSE 'CANCELADO' END,
    "concluidoEm" = CASE WHEN NEW."tipo" IN ('ACEITE', 'CANCELAMENTO') THEN NEW."criadoEm" ELSE NULL END,
    "concluidoPorId" = CASE WHEN NEW."tipo" IN ('ACEITE', 'CANCELAMENTO') THEN NEW."autorId" ELSE NULL END,
    "atualizadoEm" = NEW."criadoEm"
  WHERE "id" = NEW."pedidoId";
  RETURN NULL;
END $$;
CREATE TRIGGER movimento_aplicar AFTER INSERT ON "MovimentoPedido"
  FOR EACH ROW EXECUTE FUNCTION grc_movimento_aplicar();

CREATE TABLE "AnexoMovimento" (
  "id"           TEXT NOT NULL,
  "movimentoId"  TEXT NOT NULL,
  "urlArquivo"   TEXT NOT NULL,
  "nomeArquivo"  TEXT NOT NULL CHECK (char_length("nomeArquivo") BETWEEN 1 AND 200),
  "tamanhoBytes" INTEGER NOT NULL CHECK ("tamanhoBytes" > 0),
  "mimeType"     TEXT NOT NULL,
  "sha256"       TEXT NOT NULL CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
  "criadoEm"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AnexoMovimento_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AnexoMovimento_movimentoId_fkey" FOREIGN KEY ("movimentoId") REFERENCES "MovimentoPedido"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE INDEX "AnexoMovimento_movimentoId_idx" ON "AnexoMovimento"("movimentoId");

-- Evidência do repositório citada na resposta: guarda nome e SHA-256 do arquivo no momento da citação.
CREATE TABLE "EvidenciaMovimento" (
  "id"           TEXT NOT NULL,
  "movimentoId"  TEXT NOT NULL,
  "evidenciaId"  TEXT,
  "nomeArquivo"  TEXT NOT NULL CHECK (char_length("nomeArquivo") BETWEEN 1 AND 200),
  "controleNome" TEXT NOT NULL DEFAULT '',
  "sha256"       TEXT NOT NULL CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "EvidenciaMovimento_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EvidenciaMovimento_movimentoId_fkey" FOREIGN KEY ("movimentoId") REFERENCES "MovimentoPedido"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "EvidenciaMovimento_evidenciaId_fkey" FOREIGN KEY ("evidenciaId") REFERENCES "Evidencia"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "EvidenciaMovimento_movimentoId_idx" ON "EvidenciaMovimento"("movimentoId");

CREATE FUNCTION grc_anexo_movimento_regras() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_mov "MovimentoPedido"%ROWTYPE;
  v_aud TEXT;
BEGIN
  IF TG_OP = 'TRUNCATE' THEN RAISE EXCEPTION 'Anexos de pedido não podem ser truncados' USING ERRCODE = 'GR003'; END IF;
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Anexo de pedido não se apaga' USING ERRCODE = 'GR003'; END IF;
  IF TG_OP = 'UPDATE' THEN
    -- Evidência apagada do repositório (SET NULL): o registro (nome e hash) fica. Nada mais muda.
    -- (to_jsonb evita citar um campo que a outra tabela não tem.)
    IF TG_TABLE_NAME = 'EvidenciaMovimento' THEN
      IF (to_jsonb(NEW) - 'evidenciaId') = (to_jsonb(OLD) - 'evidenciaId') AND (to_jsonb(NEW) ->> 'evidenciaId') IS NULL THEN
        RETURN NEW;
      END IF;
    END IF;
    RAISE EXCEPTION 'Anexo de pedido não muda' USING ERRCODE = 'GR003';
  END IF;
  SELECT * INTO v_mov FROM "MovimentoPedido" WHERE "id" = NEW."movimentoId";
  IF NOT FOUND OR v_mov."tipo" <> 'RESPOSTA' OR v_mov."transacao" <> txid_current() THEN
    RAISE EXCEPTION 'Anexo só entra junto com a resposta' USING ERRCODE = 'GR003';
  END IF;
  IF TG_TABLE_NAME = 'EvidenciaMovimento' THEN
    SELECT p."auditoriaId" INTO v_aud FROM "PedidoEvidencia" p WHERE p."id" = v_mov."pedidoId";
    IF NEW."evidenciaId" IS NULL OR NOT EXISTS (
      SELECT 1 FROM "Evidencia" e
       WHERE e."id" = NEW."evidenciaId" AND e."status"::text IN ('ATIVA', 'EXPIRADA')
         AND grc_controle_no_escopo(e."controleId", v_aud)
    ) THEN
      RAISE EXCEPTION 'Só evidência aprovada de controle do escopo entra na resposta' USING ERRCODE = 'GR003';
    END IF;
    SELECT e."nomeArquivo", c."nome" INTO NEW."nomeArquivo", NEW."controleNome"
      FROM "Evidencia" e JOIN "Controle" c ON c."id" = e."controleId" WHERE e."id" = NEW."evidenciaId";
  ELSE
    NEW."criadoEm" := clock_timestamp();
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER anexo_movimento_regras BEFORE INSERT OR UPDATE OR DELETE ON "AnexoMovimento"
  FOR EACH ROW EXECUTE FUNCTION grc_anexo_movimento_regras();
CREATE TRIGGER anexo_movimento_sem_truncate BEFORE TRUNCATE ON "AnexoMovimento"
  FOR EACH STATEMENT EXECUTE FUNCTION grc_anexo_movimento_regras();
CREATE TRIGGER evidencia_movimento_regras BEFORE INSERT OR UPDATE OR DELETE ON "EvidenciaMovimento"
  FOR EACH ROW EXECUTE FUNCTION grc_anexo_movimento_regras();
CREATE TRIGGER evidencia_movimento_sem_truncate BEFORE TRUNCATE ON "EvidenciaMovimento"
  FOR EACH STATEMENT EXECUTE FUNCTION grc_anexo_movimento_regras();
