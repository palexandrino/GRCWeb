-- v0.15.0: Trust Center — página pública de confiança com certificações, resumo de conformidade,
-- subprocessadores e documentos, e acesso a documentos sensíveis sob aceite de NDA.
--
-- Regras críticas no banco (SQLSTATE GR004):
--  * o termo de NDA é versionado e imutável, com hash calculado pelo banco;
--  * o aceite (quem, qual termo, hash, quando, de onde) não muda;
--  * a solicitação só avança: pendente → aprovada ou recusada; aprovada → revogada;
--  * a contagem de downloads só sobe de um em um, dentro do prazo e do limite;
--  * o arquivo do documento não muda (trocar = novo documento), e downloads são só de acréscimo.

-- ============================================================
-- CONFIGURAÇÃO
-- ============================================================
CREATE TABLE "ConfigTrustCenter" (
  "id"                      TEXT NOT NULL DEFAULT 'trust' CHECK ("id" = 'trust'),
  "publicado"               BOOLEAN NOT NULL DEFAULT false,
  "titulo"                  TEXT NOT NULL DEFAULT 'Trust Center' CHECK (char_length(btrim("titulo")) BETWEEN 3 AND 120),
  "apresentacao"            TEXT NOT NULL DEFAULT '' CHECK (char_length("apresentacao") <= 3000),
  "contatoSeguranca"        TEXT CHECK ("contatoSeguranca" IS NULL OR char_length("contatoSeguranca") <= 254),
  "mostrarSubprocessadores" BOOLEAN NOT NULL DEFAULT true,
  "validadeLinkDias"        INTEGER NOT NULL DEFAULT 7 CHECK ("validadeLinkDias" BETWEEN 1 AND 30),
  "maxDownloads"            INTEGER NOT NULL DEFAULT 10 CHECK ("maxDownloads" BETWEEN 1 AND 50),
  "atualizadoPorId"         TEXT,
  "atualizadoEm"            TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ConfigTrustCenter_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "ConfigTrustCenter_atualizadoPorId_fkey" FOREIGN KEY ("atualizadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- Normas cujo resumo de conformidade (agregado, vindo da SoA) aparece na página pública.
CREATE TABLE "NormaTrust" (
  "normaId" TEXT NOT NULL,
  CONSTRAINT "NormaTrust_pkey" PRIMARY KEY ("normaId"),
  CONSTRAINT "NormaTrust_normaId_fkey" FOREIGN KEY ("normaId") REFERENCES "Norma"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- ============================================================
-- DOCUMENTOS, CERTIFICAÇÕES E SUBPROCESSADORES
-- ============================================================
CREATE TABLE "DocumentoTrust" (
  "id"           TEXT NOT NULL,
  "titulo"       TEXT NOT NULL CHECK (char_length(btrim("titulo")) BETWEEN 3 AND 200),
  "descricao"    TEXT CHECK ("descricao" IS NULL OR char_length("descricao") <= 1000),
  "categoria"    TEXT NOT NULL CHECK ("categoria" IN ('CERTIFICADO', 'RELATORIO', 'POLITICA', 'QUESTIONARIO', 'OUTRO')),
  "acesso"       TEXT NOT NULL CHECK ("acesso" IN ('PUBLICO', 'SOB_NDA')),
  "publicado"    BOOLEAN NOT NULL DEFAULT false,
  "validoAte"    TIMESTAMP(3),
  "ordem"        INTEGER NOT NULL DEFAULT 0,
  "urlArquivo"   TEXT NOT NULL,
  "nomeArquivo"  TEXT NOT NULL CHECK (char_length("nomeArquivo") BETWEEN 1 AND 200),
  "tamanhoBytes" INTEGER NOT NULL CHECK ("tamanhoBytes" > 0),
  "mimeType"     TEXT NOT NULL,
  "sha256"       TEXT NOT NULL CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
  "criadoPorId"  TEXT,
  "criadoEm"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "atualizadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DocumentoTrust_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DocumentoTrust_criadoPorId_fkey" FOREIGN KEY ("criadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE "CertificacaoTrust" (
  "id"           TEXT NOT NULL,
  "nome"         TEXT NOT NULL CHECK (char_length(btrim("nome")) BETWEEN 2 AND 120),
  "emissor"      TEXT NOT NULL CHECK (char_length(btrim("emissor")) BETWEEN 2 AND 120),
  "escopo"       TEXT CHECK ("escopo" IS NULL OR char_length("escopo") <= 500),
  "emitidaEm"    TIMESTAMP(3) NOT NULL,
  "validaAte"    TIMESTAMP(3) NOT NULL,
  "documentoId"  TEXT,
  "publicado"    BOOLEAN NOT NULL DEFAULT true,
  "ordem"        INTEGER NOT NULL DEFAULT 0,
  "criadoEm"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "atualizadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CertificacaoTrust_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CertificacaoTrust_documentoId_fkey" FOREIGN KEY ("documentoId") REFERENCES "DocumentoTrust"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "CertificacaoTrust_validade" CHECK ("validaAte" > "emitidaEm")
);

CREATE TABLE "SubprocessadorTrust" (
  "fornecedorId" TEXT NOT NULL,
  "finalidade"   TEXT NOT NULL CHECK (char_length(btrim("finalidade")) BETWEEN 3 AND 300),
  "localizacao"  TEXT NOT NULL CHECK (char_length(btrim("localizacao")) BETWEEN 2 AND 100),
  "publicado"    BOOLEAN NOT NULL DEFAULT true,
  "atualizadoEm" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SubprocessadorTrust_pkey" PRIMARY KEY ("fornecedorId"),
  CONSTRAINT "SubprocessadorTrust_fornecedorId_fkey" FOREIGN KEY ("fornecedorId") REFERENCES "Fornecedor"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE FUNCTION grc_documento_trust_regras() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN RAISE EXCEPTION 'Documentos do Trust Center não podem ser truncados' USING ERRCODE = 'GR004'; END IF;
  IF TG_OP = 'INSERT' THEN
    NEW."criadoEm" := clock_timestamp();
    NEW."atualizadoEm" := NEW."criadoEm";
    RETURN NEW;
  END IF;
  -- UPDATE: o arquivo e a autoria não mudam (trocar o arquivo é cadastrar outro documento).
  IF NEW."urlArquivo" <> OLD."urlArquivo" OR NEW."nomeArquivo" <> OLD."nomeArquivo" OR NEW."tamanhoBytes" <> OLD."tamanhoBytes"
     OR NEW."mimeType" <> OLD."mimeType" OR NEW."sha256" <> OLD."sha256" OR NEW."criadoEm" <> OLD."criadoEm"
     OR (NEW."criadoPorId" IS DISTINCT FROM OLD."criadoPorId" AND NEW."criadoPorId" IS NOT NULL) THEN
    RAISE EXCEPTION 'O arquivo do documento não muda: cadastre um novo documento' USING ERRCODE = 'GR004';
  END IF;
  -- Documento já pedido sob NDA não vira público nem o contrário: o aceite valeu para aquela condição.
  IF NEW."acesso" <> OLD."acesso" AND (EXISTS (SELECT 1 FROM "SolicitacaoDocumento" WHERE "documentoId" = OLD."id")
                                     OR EXISTS (SELECT 1 FROM "DownloadTrust" WHERE "documentoId" = OLD."id")) THEN
    RAISE EXCEPTION 'Documento já pedido ou baixado não muda de nível de acesso' USING ERRCODE = 'GR004';
  END IF;
  NEW."atualizadoEm" := clock_timestamp();
  RETURN NEW;
END $$;
CREATE TRIGGER documento_trust_regras BEFORE INSERT OR UPDATE ON "DocumentoTrust"
  FOR EACH ROW EXECUTE FUNCTION grc_documento_trust_regras();
CREATE TRIGGER documento_trust_sem_truncate BEFORE TRUNCATE ON "DocumentoTrust"
  FOR EACH STATEMENT EXECUTE FUNCTION grc_documento_trust_regras();

-- ============================================================
-- TERMO DE NDA (versionado e imutável)
-- ============================================================
CREATE TABLE "TermoNda" (
  "id"          TEXT NOT NULL,
  "numero"      INTEGER NOT NULL DEFAULT 0,
  "texto"       TEXT NOT NULL CHECK (char_length(btrim("texto")) BETWEEN 50 AND 20000),
  "hash"        TEXT NOT NULL DEFAULT '',
  "criadoPorId" TEXT,
  "criadoEm"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TermoNda_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "TermoNda_criadoPorId_fkey" FOREIGN KEY ("criadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "TermoNda_hash" CHECK ("hash" ~ '^[0-9a-f]{64}$')
);
CREATE UNIQUE INDEX "TermoNda_numero_key" ON "TermoNda"("numero");

CREATE FUNCTION grc_termo_nda_regras() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN RAISE EXCEPTION 'Termos de NDA não podem ser truncados' USING ERRCODE = 'GR004'; END IF;
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Termo de NDA não se apaga' USING ERRCODE = 'GR004'; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - 'criadoPorId') <> (to_jsonb(OLD) - 'criadoPorId') OR NEW."criadoPorId" IS NOT NULL THEN
      RAISE EXCEPTION 'Termo de NDA não muda: publique uma nova versão' USING ERRCODE = 'GR004';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."criadoPorId" IS NULL OR NOT EXISTS (SELECT 1 FROM "Usuario" WHERE "id" = NEW."criadoPorId" AND "role"::text = 'ADMIN') THEN
    RAISE EXCEPTION 'Só um administrador publica o termo de NDA' USING ERRCODE = 'GR004';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('grcweb:termo-nda'));
  NEW."texto" := btrim(NEW."texto");
  NEW."hash" := encode(sha256(convert_to(NEW."texto", 'UTF8')), 'hex');
  NEW."numero" := COALESCE((SELECT max("numero") FROM "TermoNda"), 0) + 1;
  NEW."criadoEm" := clock_timestamp();
  RETURN NEW;
END $$;
CREATE TRIGGER termo_nda_regras BEFORE INSERT OR UPDATE OR DELETE ON "TermoNda"
  FOR EACH ROW EXECUTE FUNCTION grc_termo_nda_regras();
CREATE TRIGGER termo_nda_sem_truncate BEFORE TRUNCATE ON "TermoNda"
  FOR EACH STATEMENT EXECUTE FUNCTION grc_termo_nda_regras();

-- ============================================================
-- SOLICITAÇÕES DE ACESSO SOB NDA
-- ============================================================
CREATE TABLE "SolicitacaoTrust" (
  "id"             TEXT NOT NULL,
  "nome"           TEXT NOT NULL CHECK (char_length(btrim("nome")) BETWEEN 2 AND 120),
  "email"          TEXT NOT NULL CHECK (char_length("email") BETWEEN 3 AND 254 AND "email" = lower("email") AND position('@' IN "email") > 1),
  "empresa"        TEXT NOT NULL CHECK (char_length(btrim("empresa")) BETWEEN 2 AND 200),
  "motivo"         TEXT CHECK ("motivo" IS NULL OR char_length("motivo") <= 1000),
  "termoId"        TEXT NOT NULL,
  "termoHash"      TEXT NOT NULL DEFAULT '',
  "aceiteEm"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "ip"             TEXT NOT NULL DEFAULT '' CHECK (char_length("ip") <= 64),
  "agenteUsuario"  TEXT CHECK ("agenteUsuario" IS NULL OR char_length("agenteUsuario") <= 300),
  "status"         TEXT NOT NULL DEFAULT 'PENDENTE' CHECK ("status" IN ('PENDENTE', 'APROVADA', 'RECUSADA', 'REVOGADA')),
  "decididoPorId"  TEXT,
  "decididoEm"     TIMESTAMP(3),
  "motivoDecisao"  TEXT CHECK ("motivoDecisao" IS NULL OR char_length("motivoDecisao") <= 1000),
  "tokenHash"      TEXT CHECK ("tokenHash" IS NULL OR "tokenHash" ~ '^[0-9a-f]{64}$'),
  "expiraEm"       TIMESTAMP(3),
  "maxDownloads"   INTEGER CHECK ("maxDownloads" IS NULL OR "maxDownloads" BETWEEN 1 AND 50),
  "downloads"      INTEGER NOT NULL DEFAULT 0 CHECK ("downloads" >= 0),
  "revogadoEm"     TIMESTAMP(3),
  "revogadoPorId"  TEXT,
  "transacao"      BIGINT NOT NULL DEFAULT 0,
  "criadoEm"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "SolicitacaoTrust_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "SolicitacaoTrust_termoId_fkey" FOREIGN KEY ("termoId") REFERENCES "TermoNda"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "SolicitacaoTrust_decididoPorId_fkey" FOREIGN KEY ("decididoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "SolicitacaoTrust_revogadoPorId_fkey" FOREIGN KEY ("revogadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "SolicitacaoTrust_aprovacao" CHECK (
    ("status" IN ('APROVADA', 'REVOGADA')) = ("tokenHash" IS NOT NULL AND "expiraEm" IS NOT NULL AND "maxDownloads" IS NOT NULL)
    AND ("status" = 'PENDENTE') = ("decididoEm" IS NULL)
    AND ("status" = 'REVOGADA') = ("revogadoEm" IS NOT NULL)
    AND "downloads" <= COALESCE("maxDownloads", 0)
  )
);
CREATE UNIQUE INDEX "SolicitacaoTrust_tokenHash_key" ON "SolicitacaoTrust"("tokenHash");
CREATE INDEX "SolicitacaoTrust_status_criadoEm_idx" ON "SolicitacaoTrust"("status", "criadoEm");
CREATE INDEX "SolicitacaoTrust_email_idx" ON "SolicitacaoTrust"("email");

CREATE TABLE "SolicitacaoDocumento" (
  "solicitacaoId" TEXT NOT NULL,
  "documentoId"   TEXT NOT NULL,
  CONSTRAINT "SolicitacaoDocumento_pkey" PRIMARY KEY ("solicitacaoId", "documentoId"),
  CONSTRAINT "SolicitacaoDocumento_solicitacaoId_fkey" FOREIGN KEY ("solicitacaoId") REFERENCES "SolicitacaoTrust"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  -- Documento pedido sob NDA não some (despublique): o registro do que foi concedido fica.
  CONSTRAINT "SolicitacaoDocumento_documentoId_fkey" FOREIGN KEY ("documentoId") REFERENCES "DocumentoTrust"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE FUNCTION grc_solicitacao_trust_regras() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  v_termo "TermoNda"%ROWTYPE;
  v_gestao boolean;
BEGIN
  IF TG_OP = 'TRUNCATE' THEN RAISE EXCEPTION 'Solicitações não podem ser truncadas' USING ERRCODE = 'GR004'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'PENDENTE' OR NEW."tokenHash" IS NOT NULL OR NEW."downloads" <> 0 OR NEW."decididoPorId" IS NOT NULL OR NEW."revogadoEm" IS NOT NULL THEN
      RAISE EXCEPTION 'Solicitação nasce pendente' USING ERRCODE = 'GR004';
    END IF;
    -- O aceite vale para a versão vigente do termo, com o hash dela.
    SELECT * INTO v_termo FROM "TermoNda" ORDER BY "numero" DESC LIMIT 1;
    IF NOT FOUND OR v_termo."id" <> NEW."termoId" THEN RAISE EXCEPTION 'Aceite só da versão vigente do termo' USING ERRCODE = 'GR004'; END IF;
    NEW."termoHash" := v_termo."hash";
    NEW."aceiteEm" := clock_timestamp();
    NEW."criadoEm" := NEW."aceiteEm";
    NEW."expiraEm" := NULL;
    NEW."maxDownloads" := NULL;
    NEW."transacao" := txid_current();
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    -- Retenção (LGPD): só some a solicitação encerrada (recusada, revogada ou com o link vencido).
    IF OLD."status" = 'PENDENTE' OR (OLD."status" = 'APROVADA' AND OLD."expiraEm" > clock_timestamp()) THEN
      RAISE EXCEPTION 'Só solicitação encerrada pode ser apagada' USING ERRCODE = 'GR004';
    END IF;
    RETURN OLD;
  END IF;
  -- UPDATE: o aceite não muda.
  IF NEW."nome" <> OLD."nome" OR NEW."email" <> OLD."email" OR NEW."empresa" <> OLD."empresa" OR NEW."motivo" IS DISTINCT FROM OLD."motivo"
     OR NEW."termoId" <> OLD."termoId" OR NEW."termoHash" <> OLD."termoHash" OR NEW."aceiteEm" <> OLD."aceiteEm" OR NEW."ip" <> OLD."ip"
     OR NEW."agenteUsuario" IS DISTINCT FROM OLD."agenteUsuario" OR NEW."criadoEm" <> OLD."criadoEm" OR NEW."transacao" <> OLD."transacao" THEN
    RAISE EXCEPTION 'O aceite do termo não muda' USING ERRCODE = 'GR004';
  END IF;

  IF OLD."status" = 'PENDENTE' AND NEW."status" IN ('APROVADA', 'RECUSADA') THEN
    SELECT "role"::text IN ('ADMIN', 'AUDITOR') INTO v_gestao FROM "Usuario" WHERE "id" = NEW."decididoPorId";
    IF NOT COALESCE(v_gestao, false) THEN RAISE EXCEPTION 'Só a gestão (ADMIN ou AUDITOR) decide a solicitação' USING ERRCODE = 'GR004'; END IF;
    NEW."decididoEm" := clock_timestamp();
    IF NEW."status" = 'APROVADA' THEN
      IF NEW."tokenHash" IS NULL OR NEW."expiraEm" IS NULL OR NEW."maxDownloads" IS NULL THEN RAISE EXCEPTION 'Aprovação exige link, prazo e limite' USING ERRCODE = 'GR004'; END IF;
      IF NEW."expiraEm" <= clock_timestamp() OR NEW."expiraEm" > clock_timestamp() + interval '30 days' THEN
        RAISE EXCEPTION 'Prazo do link entre agora e 30 dias' USING ERRCODE = 'GR004';
      END IF;
      IF NEW."downloads" <> 0 THEN RAISE EXCEPTION 'Aprovação começa sem downloads' USING ERRCODE = 'GR004'; END IF;
    ELSIF NEW."tokenHash" IS NOT NULL OR NEW."expiraEm" IS NOT NULL OR NEW."maxDownloads" IS NOT NULL THEN
      RAISE EXCEPTION 'Recusa não gera link' USING ERRCODE = 'GR004';
    END IF;
    IF NEW."revogadoEm" IS NOT NULL OR NEW."revogadoPorId" IS NOT NULL THEN RAISE EXCEPTION 'Revogação só depois da aprovação' USING ERRCODE = 'GR004'; END IF;
    RETURN NEW;
  END IF;

  IF OLD."status" = 'APROVADA' AND NEW."status" = 'REVOGADA' THEN
    SELECT "role"::text IN ('ADMIN', 'AUDITOR') INTO v_gestao FROM "Usuario" WHERE "id" = NEW."revogadoPorId";
    IF NOT COALESCE(v_gestao, false) THEN RAISE EXCEPTION 'Só a gestão revoga o link' USING ERRCODE = 'GR004'; END IF;
    IF NEW."tokenHash" <> OLD."tokenHash" OR NEW."expiraEm" <> OLD."expiraEm" OR NEW."maxDownloads" <> OLD."maxDownloads"
       OR NEW."downloads" <> OLD."downloads" OR NEW."decididoEm" <> OLD."decididoEm" THEN
      RAISE EXCEPTION 'Revogação não altera a aprovação' USING ERRCODE = 'GR004';
    END IF;
    NEW."revogadoEm" := clock_timestamp();
    RETURN NEW;
  END IF;

  IF NEW."status" <> OLD."status" THEN RAISE EXCEPTION 'A situação da solicitação só avança' USING ERRCODE = 'GR004'; END IF;

  -- Mesmo status: só o SET NULL dos autores e, na aprovada, o download (+1, no prazo e no limite).
  IF (to_jsonb(NEW) - 'decididoPorId' - 'revogadoPorId' - 'downloads') <> (to_jsonb(OLD) - 'decididoPorId' - 'revogadoPorId' - 'downloads')
     OR (NEW."decididoPorId" IS NOT NULL AND NEW."decididoPorId" IS DISTINCT FROM OLD."decididoPorId")
     OR (NEW."revogadoPorId" IS NOT NULL AND NEW."revogadoPorId" IS DISTINCT FROM OLD."revogadoPorId") THEN
    RAISE EXCEPTION 'Solicitação decidida não muda' USING ERRCODE = 'GR004';
  END IF;
  IF NEW."downloads" <> OLD."downloads" THEN
    IF OLD."status" <> 'APROVADA' OR NEW."downloads" <> OLD."downloads" + 1 OR OLD."expiraEm" <= clock_timestamp() OR NEW."downloads" > OLD."maxDownloads" THEN
      RAISE EXCEPTION 'Download fora do prazo ou do limite do link' USING ERRCODE = 'GR004';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER solicitacao_trust_regras BEFORE INSERT OR UPDATE OR DELETE ON "SolicitacaoTrust"
  FOR EACH ROW EXECUTE FUNCTION grc_solicitacao_trust_regras();
CREATE TRIGGER solicitacao_trust_sem_truncate BEFORE TRUNCATE ON "SolicitacaoTrust"
  FOR EACH STATEMENT EXECUTE FUNCTION grc_solicitacao_trust_regras();

CREATE FUNCTION grc_solicitacao_documento_regras() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN RAISE EXCEPTION 'Documentos das solicitações não podem ser truncados' USING ERRCODE = 'GR004'; END IF;
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'Documentos da solicitação não mudam' USING ERRCODE = 'GR004'; END IF;
  IF TG_OP = 'DELETE' THEN
    IF pg_trigger_depth() <= 1 THEN RAISE EXCEPTION 'Documentos da solicitação não mudam' USING ERRCODE = 'GR004'; END IF;
    RETURN OLD; -- junto com a solicitação apagada na retenção
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "SolicitacaoTrust" WHERE "id" = NEW."solicitacaoId" AND "status" = 'PENDENTE' AND "transacao" = txid_current()) THEN
    RAISE EXCEPTION 'Os documentos entram só junto com a solicitação' USING ERRCODE = 'GR004';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "DocumentoTrust" WHERE "id" = NEW."documentoId" AND "acesso" = 'SOB_NDA' AND "publicado"
                 AND ("validoAte" IS NULL OR "validoAte" > clock_timestamp())) THEN
    RAISE EXCEPTION 'Só documento publicado sob NDA pode ser pedido' USING ERRCODE = 'GR004';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER solicitacao_documento_regras BEFORE INSERT OR UPDATE OR DELETE ON "SolicitacaoDocumento"
  FOR EACH ROW EXECUTE FUNCTION grc_solicitacao_documento_regras();
CREATE TRIGGER solicitacao_documento_sem_truncate BEFORE TRUNCATE ON "SolicitacaoDocumento"
  FOR EACH STATEMENT EXECUTE FUNCTION grc_solicitacao_documento_regras();

-- ============================================================
-- DOWNLOADS (só acréscimo)
-- ============================================================
CREATE TABLE "DownloadTrust" (
  "id"            TEXT NOT NULL,
  "documentoId"   TEXT NOT NULL,
  "solicitacaoId" TEXT,
  "ip"            TEXT NOT NULL DEFAULT '' CHECK (char_length("ip") <= 64),
  "criadoEm"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DownloadTrust_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DownloadTrust_documentoId_fkey" FOREIGN KEY ("documentoId") REFERENCES "DocumentoTrust"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "DownloadTrust_solicitacaoId_fkey" FOREIGN KEY ("solicitacaoId") REFERENCES "SolicitacaoTrust"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "DownloadTrust_documentoId_criadoEm_idx" ON "DownloadTrust"("documentoId", "criadoEm");
CREATE INDEX "DownloadTrust_solicitacaoId_idx" ON "DownloadTrust"("solicitacaoId");

CREATE FUNCTION grc_download_trust_regras() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN RAISE EXCEPTION 'Downloads não podem ser truncados' USING ERRCODE = 'GR004'; END IF;
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Registro de download não se apaga' USING ERRCODE = 'GR004'; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (to_jsonb(NEW) - 'solicitacaoId') <> (to_jsonb(OLD) - 'solicitacaoId') OR NEW."solicitacaoId" IS NOT NULL THEN
      RAISE EXCEPTION 'Registro de download não muda' USING ERRCODE = 'GR004';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW."solicitacaoId" IS NULL THEN
    IF NOT EXISTS (SELECT 1 FROM "DocumentoTrust" WHERE "id" = NEW."documentoId" AND "acesso" = 'PUBLICO' AND "publicado") THEN
      RAISE EXCEPTION 'Download sem solicitação só de documento público' USING ERRCODE = 'GR004';
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM "SolicitacaoDocumento" WHERE "solicitacaoId" = NEW."solicitacaoId" AND "documentoId" = NEW."documentoId") THEN
    RAISE EXCEPTION 'Documento fora do que foi concedido' USING ERRCODE = 'GR004';
  END IF;
  NEW."criadoEm" := clock_timestamp();
  RETURN NEW;
END $$;
CREATE TRIGGER download_trust_regras BEFORE INSERT OR UPDATE OR DELETE ON "DownloadTrust"
  FOR EACH ROW EXECUTE FUNCTION grc_download_trust_regras();
CREATE TRIGGER download_trust_sem_truncate BEFORE TRUNCATE ON "DownloadTrust"
  FOR EACH STATEMENT EXECUTE FUNCTION grc_download_trust_regras();

INSERT INTO "ConfigTrustCenter" ("id") VALUES ('trust');
