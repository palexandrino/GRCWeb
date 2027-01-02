-- v0.12.0: gestão de políticas. Política com versões (rascunho → vigente → substituída), texto
-- aprovado imutável com hash SHA-256 calculado pelo próprio banco, segregação de funções na
-- aprovação (quem escreveu ou editou o rascunho não aprova) e ciência ("li e concordo") de cada
-- usuário, presa à versão vigente e ao hash do texto lido.

CREATE TABLE "Politica" (
  "id"                       TEXT NOT NULL,
  "codigo"                   TEXT NOT NULL CHECK ("codigo" ~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$'),
  "titulo"                   TEXT NOT NULL CHECK (char_length(btrim("titulo")) BETWEEN 3 AND 200),
  "descricao"                TEXT CHECK ("descricao" IS NULL OR char_length("descricao") <= 2000),
  "periodicidadeRevisaoDias" INTEGER NOT NULL DEFAULT 365 CHECK ("periodicidadeRevisaoDias" BETWEEN 30 AND 1095),
  "criadoEm"                 TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "atualizadoEm"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Politica_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "Politica_codigo_key" ON "Politica"("codigo");

CREATE TABLE "PoliticaControle" (
  "politicaId" TEXT NOT NULL,
  "controleId" TEXT NOT NULL,
  CONSTRAINT "PoliticaControle_pkey" PRIMARY KEY ("politicaId", "controleId"),
  CONSTRAINT "PoliticaControle_politicaId_fkey" FOREIGN KEY ("politicaId") REFERENCES "Politica"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "PoliticaControle_controleId_fkey" FOREIGN KEY ("controleId") REFERENCES "Controle"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "VersaoPolitica" (
  "id"             TEXT NOT NULL,
  "politicaId"     TEXT NOT NULL,
  "numero"         INTEGER NOT NULL CHECK ("numero" >= 1),
  "status"         TEXT NOT NULL DEFAULT 'RASCUNHO' CHECK ("status" IN ('RASCUNHO', 'VIGENTE', 'SUBSTITUIDA')),
  "conteudo"       TEXT NOT NULL CHECK (char_length(btrim("conteudo")) BETWEEN 20 AND 100000),
  "resumoMudancas" TEXT CHECK ("resumoMudancas" IS NULL OR char_length("resumoMudancas") <= 1000),
  "hash"           TEXT NOT NULL DEFAULT '',
  "autoresIds"     TEXT[] NOT NULL DEFAULT '{}',
  -- Título e periodicidade aprovados junto com o texto (congelados na publicação).
  "titulo"                   TEXT,
  "periodicidadeRevisaoDias" INTEGER,
  "autoaprovacao"  BOOLEAN NOT NULL DEFAULT false,
  "criadoPorId"    TEXT,
  "aprovadoPorId"  TEXT,
  "aprovadoEm"     TIMESTAMP(3),
  "substituidaEm"  TIMESTAMP(3),
  "criadoEm"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "atualizadoEm"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VersaoPolitica_pkey" PRIMARY KEY ("id"),
  -- Política com versão publicada não se exclui (o histórico de ciência depende dela).
  CONSTRAINT "VersaoPolitica_politicaId_fkey" FOREIGN KEY ("politicaId") REFERENCES "Politica"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "VersaoPolitica_criadoPorId_fkey" FOREIGN KEY ("criadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "VersaoPolitica_aprovadoPorId_fkey" FOREIGN KEY ("aprovadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "VersaoPolitica_aprovacao_coerente" CHECK (("status" = 'RASCUNHO') = ("aprovadoEm" IS NULL)),
  CONSTRAINT "VersaoPolitica_publicada_completa" CHECK ("status" = 'RASCUNHO' OR ("titulo" IS NOT NULL AND "periodicidadeRevisaoDias" IS NOT NULL)),
  CONSTRAINT "VersaoPolitica_substituicao_coerente" CHECK (("status" = 'SUBSTITUIDA') = ("substituidaEm" IS NOT NULL))
);
CREATE UNIQUE INDEX "VersaoPolitica_politicaId_numero_key" ON "VersaoPolitica"("politicaId", "numero");
-- No máximo um rascunho e uma versão vigente por política.
CREATE UNIQUE INDEX "VersaoPolitica_um_rascunho" ON "VersaoPolitica"("politicaId") WHERE "status" = 'RASCUNHO';
CREATE UNIQUE INDEX "VersaoPolitica_uma_vigente" ON "VersaoPolitica"("politicaId") WHERE "status" = 'VIGENTE';

-- Regras da versão, no banco (não dependem só da aplicação):
--  * o hash é sempre o SHA-256 do texto, calculado aqui;
--  * rascunho muda livremente, mas ninguém sai da lista de autores, e pode ser descartado;
--  * na aprovação o texto não muda, quem aprova não é autor (salvo autoaprovação marcada), a data
--    vem do relógio do banco e o título e a periodicidade da política ficam congelados na versão;
--  * versão vigente só muda para substituída (com a data do banco) e nada mais;
--  * versão publicada não se apaga; só perde a referência a um usuário excluído (SET NULL).
-- SQLSTATE PL001: regra de versão de política violada (a API traduz para 409).
CREATE FUNCTION versao_politica_regras() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public
  AS $$
DECLARE
  p record;
BEGIN
  IF TG_OP = 'TRUNCATE' THEN RAISE EXCEPTION 'Versões de política não podem ser truncadas' USING ERRCODE = 'PL001'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'RASCUNHO' THEN RAISE EXCEPTION 'Versão de política nasce como rascunho' USING ERRCODE = 'PL001'; END IF;
    NEW."hash" := encode(sha256(convert_to(NEW."conteudo", 'UTF8')), 'hex');
    NEW."titulo" := NULL; NEW."periodicidadeRevisaoDias" := NULL; NEW."autoaprovacao" := false;
    NEW."aprovadoPorId" := NULL; NEW."aprovadoEm" := NULL; NEW."substituidaEm" := NULL;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" = 'RASCUNHO' THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'Versão publicada de política não pode ser apagada' USING ERRCODE = 'PL001';
  END IF;
  -- UPDATE
  IF NEW."id" <> OLD."id" OR NEW."politicaId" <> OLD."politicaId" OR NEW."numero" <> OLD."numero" OR NEW."criadoEm" <> OLD."criadoEm" THEN
    RAISE EXCEPTION 'Identidade da versão de política não muda' USING ERRCODE = 'PL001';
  END IF;
  IF OLD."status" = 'RASCUNHO' THEN
    IF NOT (OLD."autoresIds" <@ NEW."autoresIds") THEN RAISE EXCEPTION 'Autor não sai da lista de autores do rascunho' USING ERRCODE = 'PL001'; END IF;
    IF NEW."status" = 'RASCUNHO' THEN
      IF NEW."aprovadoPorId" IS NOT NULL OR NEW."titulo" IS NOT NULL OR NEW."periodicidadeRevisaoDias" IS NOT NULL OR NEW."autoaprovacao" OR NEW."substituidaEm" IS NOT NULL THEN
        RAISE EXCEPTION 'Rascunho não tem dados de aprovação' USING ERRCODE = 'PL001';
      END IF;
      NEW."hash" := encode(sha256(convert_to(NEW."conteudo", 'UTF8')), 'hex');
      RETURN NEW;
    END IF;
    IF NEW."status" <> 'VIGENTE' THEN RAISE EXCEPTION 'Rascunho só vira vigente' USING ERRCODE = 'PL001'; END IF;
    IF NEW."conteudo" <> OLD."conteudo" OR NEW."resumoMudancas" IS DISTINCT FROM OLD."resumoMudancas" OR NEW."autoresIds" <> OLD."autoresIds" OR NEW."substituidaEm" IS NOT NULL THEN
      RAISE EXCEPTION 'A aprovação não altera o texto' USING ERRCODE = 'PL001';
    END IF;
    IF NEW."aprovadoPorId" IS NULL THEN RAISE EXCEPTION 'Aprovação sem aprovador' USING ERRCODE = 'PL001'; END IF;
    IF NEW."aprovadoPorId" = ANY (OLD."autoresIds") AND NOT NEW."autoaprovacao" THEN
      RAISE EXCEPTION 'Segregação de funções: autor do rascunho não o aprova' USING ERRCODE = 'PL001';
    END IF;
    IF NEW."autoaprovacao" AND NOT (NEW."aprovadoPorId" = ANY (OLD."autoresIds")) THEN NEW."autoaprovacao" := false; END IF;
    SELECT "titulo", "periodicidadeRevisaoDias" INTO p FROM public."Politica" WHERE "id" = OLD."politicaId";
    NEW."titulo" := p."titulo";
    NEW."periodicidadeRevisaoDias" := p."periodicidadeRevisaoDias";
    NEW."hash" := OLD."hash";
    NEW."aprovadoEm" := clock_timestamp();
    RETURN NEW;
  END IF;
  -- Versão publicada: o texto, o hash e a aprovação ficam como estão.
  IF NEW."conteudo" <> OLD."conteudo" OR NEW."hash" <> OLD."hash" OR NEW."resumoMudancas" IS DISTINCT FROM OLD."resumoMudancas"
     OR NEW."autoresIds" <> OLD."autoresIds" OR NEW."aprovadoEm" IS DISTINCT FROM OLD."aprovadoEm" OR NEW."atualizadoEm" <> OLD."atualizadoEm"
     OR NEW."titulo" IS DISTINCT FROM OLD."titulo" OR NEW."periodicidadeRevisaoDias" IS DISTINCT FROM OLD."periodicidadeRevisaoDias" OR NEW."autoaprovacao" <> OLD."autoaprovacao" THEN
    RAISE EXCEPTION 'Versão publicada de política não pode ser alterada' USING ERRCODE = 'PL001';
  END IF;
  -- Referência a usuário excluído (SET NULL) é a única outra mudança aceita.
  IF NEW."criadoPorId" IS DISTINCT FROM OLD."criadoPorId"
     AND NOT (NEW."criadoPorId" IS NULL AND NOT EXISTS (SELECT 1 FROM public."Usuario" u WHERE u."id" = OLD."criadoPorId")) THEN
    RAISE EXCEPTION 'Versão publicada de política não pode ser alterada' USING ERRCODE = 'PL001';
  END IF;
  IF NEW."aprovadoPorId" IS DISTINCT FROM OLD."aprovadoPorId"
     AND NOT (NEW."aprovadoPorId" IS NULL AND NOT EXISTS (SELECT 1 FROM public."Usuario" u WHERE u."id" = OLD."aprovadoPorId")) THEN
    RAISE EXCEPTION 'Versão publicada de política não pode ser alterada' USING ERRCODE = 'PL001';
  END IF;
  IF OLD."status" = 'VIGENTE' AND NEW."status" = 'SUBSTITUIDA' THEN
    NEW."substituidaEm" := clock_timestamp();
    RETURN NEW;
  END IF;
  IF NEW."status" = OLD."status" AND NEW."substituidaEm" IS NOT DISTINCT FROM OLD."substituidaEm" THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'Transição de status de política inválida' USING ERRCODE = 'PL001';
END $$;
CREATE TRIGGER "VersaoPolitica_regras" BEFORE INSERT OR UPDATE OR DELETE ON "VersaoPolitica" FOR EACH ROW EXECUTE FUNCTION versao_politica_regras();
CREATE TRIGGER "VersaoPolitica_sem_truncate" BEFORE TRUNCATE ON "VersaoPolitica" FOR EACH STATEMENT EXECUTE FUNCTION versao_politica_regras();

-- Versão só vira substituída se, até o fim da transação, uma versão mais nova passou a vigente.
CREATE FUNCTION versao_politica_substituida_por_nova() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public
  AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public."VersaoPolitica" v WHERE v."politicaId" = NEW."politicaId" AND v."status" = 'VIGENTE' AND v."numero" > NEW."numero") THEN
    RAISE EXCEPTION 'Versão de política só é substituída por uma versão mais nova publicada' USING ERRCODE = 'PL001';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER "VersaoPolitica_substituida_por_nova" AFTER UPDATE ON "VersaoPolitica" DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (OLD."status" = 'VIGENTE' AND NEW."status" = 'SUBSTITUIDA') EXECUTE FUNCTION versao_politica_substituida_por_nova();

-- Ciência ("li e concordo"): de uma versão vigente, com o hash do texto que a pessoa leu, uma vez por
-- pessoa e versão. Guarda nome e e-mail do momento (a ciência sobrevive à exclusão do usuário).
CREATE TABLE "CienciaPolitica" (
  "id"           TEXT NOT NULL,
  "versaoId"     TEXT NOT NULL,
  "usuarioId"    TEXT,
  "usuarioNome"  TEXT NOT NULL,
  "usuarioEmail" TEXT NOT NULL,
  "hash"         TEXT NOT NULL CHECK ("hash" ~ '^[0-9a-f]{64}$'),
  "ip"           TEXT,
  "criadoEm"     TIMESTAMP(3) NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "CienciaPolitica_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CienciaPolitica_versaoId_fkey" FOREIGN KEY ("versaoId") REFERENCES "VersaoPolitica"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "CienciaPolitica_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "CienciaPolitica_versaoId_usuarioId_key" ON "CienciaPolitica"("versaoId", "usuarioId");

-- No registro, o banco fixa a data (relógio do banco), o nome e o e-mail do usuário e confere o hash
-- com o texto vigente. SQLSTATE PL002: ciência de versão que não é a vigente ou de outro texto.
CREATE FUNCTION ciencia_politica_regras() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public
  AS $$
DECLARE
  v record;
  cadastro record;
BEGIN
  IF TG_OP = 'TRUNCATE' THEN RAISE EXCEPTION 'Ciências de política não podem ser truncadas' USING ERRCODE = 'PL001'; END IF;
  IF TG_OP = 'INSERT' THEN
    -- Trava a versão: uma aprovação simultânea não a substitui no meio da ciência.
    SELECT "status", "hash" INTO v FROM public."VersaoPolitica" WHERE "id" = NEW."versaoId" FOR SHARE;
    IF NOT FOUND OR v."status" <> 'VIGENTE' THEN RAISE EXCEPTION 'Ciência só da versão vigente da política' USING ERRCODE = 'PL002'; END IF;
    IF v."hash" <> NEW."hash" THEN RAISE EXCEPTION 'O texto lido não é o texto vigente da política' USING ERRCODE = 'PL002'; END IF;
    SELECT "nome", "email" INTO cadastro FROM public."Usuario" WHERE "id" = NEW."usuarioId";
    IF NEW."usuarioId" IS NULL OR NOT FOUND THEN RAISE EXCEPTION 'Ciência sem usuário' USING ERRCODE = 'PL001'; END IF;
    NEW."usuarioNome" := cadastro."nome";
    NEW."usuarioEmail" := cadastro."email";
    NEW."criadoEm" := clock_timestamp();
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND NEW."id" = OLD."id" AND NEW."versaoId" = OLD."versaoId" AND NEW."usuarioNome" = OLD."usuarioNome" AND NEW."usuarioEmail" = OLD."usuarioEmail"
     AND NEW."hash" = OLD."hash" AND NEW."ip" IS NOT DISTINCT FROM OLD."ip" AND NEW."criadoEm" = OLD."criadoEm"
     AND NEW."usuarioId" IS NULL AND OLD."usuarioId" IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public."Usuario" u WHERE u."id" = OLD."usuarioId") THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Ciência de política não pode ser alterada nem apagada' USING ERRCODE = 'PL001';
END $$;
CREATE TRIGGER "CienciaPolitica_regras" BEFORE INSERT OR UPDATE OR DELETE ON "CienciaPolitica" FOR EACH ROW EXECUTE FUNCTION ciencia_politica_regras();
CREATE TRIGGER "CienciaPolitica_sem_truncate" BEFORE TRUNCATE ON "CienciaPolitica" FOR EACH STATEMENT EXECUTE FUNCTION ciencia_politica_regras();
