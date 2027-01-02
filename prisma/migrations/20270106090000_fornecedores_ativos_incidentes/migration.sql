-- v0.13.0: riscos de fornecedores (TPRM), inventário de ativos com BIA e registro de incidentes.

-- ============================================================
-- FORNECEDORES (TPRM)
-- ============================================================
CREATE TABLE "Fornecedor" (
  "id"               TEXT NOT NULL,
  "nome"             TEXT NOT NULL CHECK (char_length(btrim("nome")) BETWEEN 2 AND 200),
  -- CNPJ sem máscara (numérico ou alfanumérico, 14 caracteres); o dígito é conferido pela aplicação.
  "documento"        TEXT CHECK ("documento" IS NULL OR "documento" ~ '^[0-9A-Z]{12}[0-9]{2}$'),
  "servico"          TEXT NOT NULL CHECK (char_length(btrim("servico")) BETWEEN 3 AND 1000),
  "categoria"        TEXT CHECK ("categoria" IS NULL OR char_length("categoria") <= 100),
  "criticidade"      "Severidade" NOT NULL,
  "acessoSistemas"   BOOLEAN NOT NULL DEFAULT false,
  "dadosPessoais"    BOOLEAN NOT NULL DEFAULT false,
  "dadosSensiveis"   BOOLEAN NOT NULL DEFAULT false,
  "dadosCartao"      BOOLEAN NOT NULL DEFAULT false,
  "responsavelEmail" TEXT NOT NULL CHECK (char_length("responsavelEmail") <= 254),
  "contatoNome"      TEXT CHECK ("contatoNome" IS NULL OR char_length("contatoNome") <= 200),
  "contatoEmail"     TEXT CHECK ("contatoEmail" IS NULL OR char_length("contatoEmail") <= 254),
  "ativo"            BOOLEAN NOT NULL DEFAULT true,
  "encerradoEm"      TIMESTAMP(3),
  "criadoPorId"      TEXT,
  "criadoEm"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "atualizadoEm"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Fornecedor_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Fornecedor_criadoPorId_fkey" FOREIGN KEY ("criadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  -- Dado sensível é dado pessoal (LGPD art. 5º, II).
  CONSTRAINT "Fornecedor_sensivel_e_pessoal" CHECK (NOT "dadosSensiveis" OR "dadosPessoais"),
  CONSTRAINT "Fornecedor_encerramento_coerente" CHECK ("ativo" = ("encerradoEm" IS NULL))
);
CREATE UNIQUE INDEX "Fornecedor_documento_key" ON "Fornecedor"("documento");

CREATE TABLE "FornecedorRisco" (
  "fornecedorId" TEXT NOT NULL,
  "riscoId"      TEXT NOT NULL,
  CONSTRAINT "FornecedorRisco_pkey" PRIMARY KEY ("fornecedorId", "riscoId"),
  CONSTRAINT "FornecedorRisco_fornecedorId_fkey" FOREIGN KEY ("fornecedorId") REFERENCES "Fornecedor"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "FornecedorRisco_riscoId_fkey" FOREIGN KEY ("riscoId") REFERENCES "Risco"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "FornecedorControle" (
  "fornecedorId" TEXT NOT NULL,
  "controleId"   TEXT NOT NULL,
  CONSTRAINT "FornecedorControle_pkey" PRIMARY KEY ("fornecedorId", "controleId"),
  CONSTRAINT "FornecedorControle_fornecedorId_fkey" FOREIGN KEY ("fornecedorId") REFERENCES "Fornecedor"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "FornecedorControle_controleId_fkey" FOREIGN KEY ("controleId") REFERENCES "Controle"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- Avaliação do fornecedor pelo questionário: rascunho → em análise (conteúdo congelado com hash) →
-- concluída (resultado e parecer de quem não preencheu). A em análise pode ser devolvida ao rascunho.
CREATE TABLE "AvaliacaoFornecedor" (
  "id"                 TEXT NOT NULL,
  "fornecedorId"       TEXT NOT NULL,
  "numero"             INTEGER NOT NULL CHECK ("numero" >= 1),
  "questionario"       TEXT NOT NULL CHECK ("questionario" ~ '^tprm-v[0-9]+$'),
  "status"             TEXT NOT NULL DEFAULT 'RASCUNHO' CHECK ("status" IN ('RASCUNHO', 'EM_ANALISE', 'CONCLUIDA')),
  "respostas"          JSONB NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof("respostas") = 'object' AND octet_length("respostas"::text) <= 200000),
  "autoresIds"         TEXT[] NOT NULL DEFAULT '{}',
  "criadoPorId"        TEXT,
  "enviadoPorId"       TEXT,
  "enviadoEm"          TIMESTAMP(3),
  "conteudo"           JSONB,
  "hash"               TEXT CHECK ("hash" IS NULL OR "hash" ~ '^[0-9a-f]{64}$'),
  "pontuacao"          INTEGER CHECK ("pontuacao" IS NULL OR "pontuacao" BETWEEN 0 AND 100),
  "sugestao"           TEXT CHECK ("sugestao" IS NULL OR "sugestao" IN ('APTO', 'APTO_COM_RESSALVAS', 'NAO_APTO')),
  "resultado"          TEXT CHECK ("resultado" IS NULL OR "resultado" IN ('APTO', 'APTO_COM_RESSALVAS', 'NAO_APTO')),
  "parecer"            TEXT CHECK ("parecer" IS NULL OR char_length("parecer") BETWEEN 10 AND 4000),
  "proximaAvaliacao"   TIMESTAMP(3),
  "autoaprovacao"      BOOLEAN NOT NULL DEFAULT false,
  -- Enviada ao menos uma vez: não se descarta mais (o número e o hash no log continuam valendo).
  "enviadaAlgumaVez"   BOOLEAN NOT NULL DEFAULT false,
  "motivoDevolucao"    TEXT CHECK ("motivoDevolucao" IS NULL OR char_length("motivoDevolucao") BETWEEN 10 AND 2000),
  "concluidoPorId"     TEXT,
  "concluidoEm"        TIMESTAMP(3),
  "criadoEm"           TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "atualizadoEm"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AvaliacaoFornecedor_pkey" PRIMARY KEY ("id"),
  -- Fornecedor com avaliação concluída não se exclui (a avaliação é evidência).
  CONSTRAINT "AvaliacaoFornecedor_fornecedorId_fkey" FOREIGN KEY ("fornecedorId") REFERENCES "Fornecedor"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "AvaliacaoFornecedor_criadoPorId_fkey" FOREIGN KEY ("criadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "AvaliacaoFornecedor_enviadoPorId_fkey" FOREIGN KEY ("enviadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "AvaliacaoFornecedor_concluidoPorId_fkey" FOREIGN KEY ("concluidoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "AvaliacaoFornecedor_envio_coerente" CHECK (("status" = 'RASCUNHO') = ("conteudo" IS NULL) AND ("conteudo" IS NULL) = ("hash" IS NULL) AND ("hash" IS NULL) = ("enviadoEm" IS NULL)),
  CONSTRAINT "AvaliacaoFornecedor_conclusao_coerente" CHECK (("status" = 'CONCLUIDA') = ("concluidoEm" IS NOT NULL) AND ("concluidoEm" IS NULL) = ("resultado" IS NULL) AND ("resultado" IS NULL) = ("parecer" IS NULL) AND ("parecer" IS NULL) = ("proximaAvaliacao" IS NULL))
);
CREATE UNIQUE INDEX "AvaliacaoFornecedor_fornecedorId_numero_key" ON "AvaliacaoFornecedor"("fornecedorId", "numero");
-- No máximo uma avaliação aberta (rascunho ou em análise) por fornecedor.
CREATE UNIQUE INDEX "AvaliacaoFornecedor_uma_aberta" ON "AvaliacaoFornecedor"("fornecedorId") WHERE "status" IN ('RASCUNHO', 'EM_ANALISE');

-- Regras da avaliação no banco. SQLSTATE GR001 (a API traduz para 409).
CREATE FUNCTION avaliacao_fornecedor_regras() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public
  AS $$
DECLARE
  -- Colunas que só podem mudar de valor para NULL quando o usuário referenciado é excluído (SET NULL).
  refs CONSTANT TEXT[] := ARRAY['criadoPorId', 'enviadoPorId', 'concluidoPorId'];
  r TEXT;
BEGIN
  IF TG_OP = 'TRUNCATE' THEN RAISE EXCEPTION 'Avaliações de fornecedor não podem ser truncadas' USING ERRCODE = 'GR001'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'RASCUNHO' THEN RAISE EXCEPTION 'Avaliação nasce como rascunho' USING ERRCODE = 'GR001'; END IF;
    NEW."conteudo" := NULL; NEW."hash" := NULL; NEW."enviadoEm" := NULL; NEW."enviadoPorId" := NULL;
    NEW."pontuacao" := NULL; NEW."sugestao" := NULL; NEW."resultado" := NULL; NEW."parecer" := NULL;
    NEW."proximaAvaliacao" := NULL; NEW."concluidoPorId" := NULL; NEW."concluidoEm" := NULL; NEW."autoaprovacao" := false;
    NEW."enviadaAlgumaVez" := false; NEW."motivoDevolucao" := NULL;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" = 'RASCUNHO' AND NOT OLD."enviadaAlgumaVez" THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'Avaliação já enviada não pode ser apagada' USING ERRCODE = 'GR001';
  END IF;
  -- UPDATE
  IF NEW."id" <> OLD."id" OR NEW."fornecedorId" <> OLD."fornecedorId" OR NEW."numero" <> OLD."numero" OR NEW."questionario" <> OLD."questionario" OR NEW."criadoEm" <> OLD."criadoEm" THEN
    RAISE EXCEPTION 'Identidade da avaliação não muda' USING ERRCODE = 'GR001';
  END IF;
  IF OLD."enviadaAlgumaVez" AND NOT NEW."enviadaAlgumaVez" THEN RAISE EXCEPTION 'Envio registrado não se desfaz' USING ERRCODE = 'GR001'; END IF;
  IF OLD."status" <> 'CONCLUIDA' AND NOT (OLD."autoresIds" <@ NEW."autoresIds") THEN
    RAISE EXCEPTION 'Autor não sai da lista de autores da avaliação' USING ERRCODE = 'GR001';
  END IF;
  -- Referências a usuário: mudam só na transição própria (envio, devolução, conclusão) ou para NULL
  -- quando o usuário foi excluído (SET NULL).
  FOREACH r IN ARRAY refs LOOP
    IF (to_jsonb(NEW) ->> r) IS DISTINCT FROM (to_jsonb(OLD) ->> r)
       AND NOT ((to_jsonb(NEW) ->> r) IS NULL AND NOT EXISTS (SELECT 1 FROM public."Usuario" x WHERE x."id" = (to_jsonb(OLD) ->> r)))
       AND NOT (r = 'enviadoPorId' AND OLD."status" = 'RASCUNHO' AND NEW."status" = 'EM_ANALISE')
       AND NOT (r = 'enviadoPorId' AND OLD."status" = 'EM_ANALISE' AND NEW."status" = 'RASCUNHO')
       AND NOT (r = 'concluidoPorId' AND OLD."status" = 'EM_ANALISE' AND NEW."status" = 'CONCLUIDA') THEN
      RAISE EXCEPTION 'Referência de usuário da avaliação não muda' USING ERRCODE = 'GR001';
    END IF;
  END LOOP;
  IF OLD."status" = 'RASCUNHO' AND NEW."status" = 'RASCUNHO' THEN
    IF NEW."conteudo" IS NOT NULL OR NEW."resultado" IS NOT NULL OR NEW."concluidoPorId" IS NOT NULL OR NEW."autoaprovacao" OR NEW."enviadoPorId" IS NOT NULL THEN
      RAISE EXCEPTION 'Rascunho não tem envio nem conclusão' USING ERRCODE = 'GR001';
    END IF;
    IF NEW."enviadaAlgumaVez" <> OLD."enviadaAlgumaVez" OR NEW."motivoDevolucao" IS DISTINCT FROM OLD."motivoDevolucao" THEN
      RAISE EXCEPTION 'Rascunho não muda o histórico de envio' USING ERRCODE = 'GR001';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."status" = 'RASCUNHO' AND NEW."status" = 'EM_ANALISE' THEN
    IF NEW."respostas" <> OLD."respostas" THEN RAISE EXCEPTION 'O envio não altera as respostas' USING ERRCODE = 'GR001'; END IF;
    IF NEW."conteudo" IS NULL OR NEW."hash" IS NULL OR NEW."enviadoPorId" IS NULL OR NEW."pontuacao" IS NULL OR NEW."sugestao" IS NULL THEN
      RAISE EXCEPTION 'Envio sem conteúdo congelado' USING ERRCODE = 'GR001';
    END IF;
    -- Quem envia assume o conteúdo: passa a ser autor (e não conclui).
    IF NOT (NEW."enviadoPorId" = ANY (NEW."autoresIds")) THEN RAISE EXCEPTION 'Quem envia entra na lista de autores' USING ERRCODE = 'GR001'; END IF;
    NEW."enviadoEm" := clock_timestamp();
    NEW."enviadaAlgumaVez" := true;
    RETURN NEW;
  END IF;
  IF OLD."status" = 'EM_ANALISE' AND NEW."status" = 'RASCUNHO' THEN
    -- Devolução: volta a ser rascunho, sem o conteúdo congelado, com o motivo.
    IF NEW."respostas" <> OLD."respostas" OR NEW."autoresIds" <> OLD."autoresIds" THEN RAISE EXCEPTION 'A devolução não altera as respostas' USING ERRCODE = 'GR001'; END IF;
    IF NEW."motivoDevolucao" IS NULL THEN RAISE EXCEPTION 'Devolução sem motivo' USING ERRCODE = 'GR001'; END IF;
    NEW."conteudo" := NULL; NEW."hash" := NULL; NEW."enviadoEm" := NULL; NEW."enviadoPorId" := NULL; NEW."pontuacao" := NULL; NEW."sugestao" := NULL;
    RETURN NEW;
  END IF;
  IF OLD."status" = 'EM_ANALISE' AND NEW."status" = 'CONCLUIDA' THEN
    IF (to_jsonb(NEW) - ARRAY['status', 'resultado', 'parecer', 'proximaAvaliacao', 'concluidoPorId', 'concluidoEm', 'autoaprovacao', 'criadoPorId', 'enviadoPorId', 'atualizadoEm'])
       <> (to_jsonb(OLD) - ARRAY['status', 'resultado', 'parecer', 'proximaAvaliacao', 'concluidoPorId', 'concluidoEm', 'autoaprovacao', 'criadoPorId', 'enviadoPorId', 'atualizadoEm']) THEN
      RAISE EXCEPTION 'A conclusão não altera o que foi enviado' USING ERRCODE = 'GR001';
    END IF;
    IF NEW."concluidoPorId" IS NULL THEN RAISE EXCEPTION 'Conclusão sem avaliador' USING ERRCODE = 'GR001'; END IF;
    -- Autoconclusão = quem conclui é autor ou quem enviou; só vale marcada (e a marca só vale nesse caso).
    NEW."autoaprovacao" := NEW."autoaprovacao" AND (NEW."concluidoPorId" = ANY (OLD."autoresIds") OR NEW."concluidoPorId" IS NOT DISTINCT FROM OLD."enviadoPorId");
    IF (NEW."concluidoPorId" = ANY (OLD."autoresIds") OR NEW."concluidoPorId" IS NOT DISTINCT FROM OLD."enviadoPorId") AND NOT NEW."autoaprovacao" THEN
      RAISE EXCEPTION 'Segregação de funções: quem preencheu ou enviou a avaliação não a conclui' USING ERRCODE = 'GR001';
    END IF;
    -- O resultado não pode ser melhor que a sugestão calculada pelas respostas.
    IF array_position(ARRAY['NAO_APTO', 'APTO_COM_RESSALVAS', 'APTO'], NEW."resultado") > array_position(ARRAY['NAO_APTO', 'APTO_COM_RESSALVAS', 'APTO'], OLD."sugestao") THEN
      RAISE EXCEPTION 'O resultado não pode ser melhor que o calculado pelas respostas' USING ERRCODE = 'GR001';
    END IF;
    NEW."concluidoEm" := clock_timestamp();
    IF NEW."proximaAvaliacao" IS NULL OR NEW."proximaAvaliacao" <= NEW."concluidoEm" THEN
      RAISE EXCEPTION 'Próxima avaliação precisa estar no futuro' USING ERRCODE = 'GR001';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."status" = NEW."status" AND OLD."status" IN ('EM_ANALISE', 'CONCLUIDA') THEN
    -- Enviada ou concluída: nada muda além do SET NULL de um usuário excluído (conferido acima).
    IF (to_jsonb(NEW) - refs) <> (to_jsonb(OLD) - refs) THEN
      RAISE EXCEPTION 'Avaliação enviada ou concluída não pode ser alterada' USING ERRCODE = 'GR001';
    END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Transição de avaliação inválida' USING ERRCODE = 'GR001';
END $$;
CREATE TRIGGER "AvaliacaoFornecedor_regras" BEFORE INSERT OR UPDATE OR DELETE ON "AvaliacaoFornecedor" FOR EACH ROW EXECUTE FUNCTION avaliacao_fornecedor_regras();
CREATE TRIGGER "AvaliacaoFornecedor_sem_truncate" BEFORE TRUNCATE ON "AvaliacaoFornecedor" FOR EACH STATEMENT EXECUTE FUNCTION avaliacao_fornecedor_regras();

-- Evidências da avaliação (arquivos fora de public/, servidos só pela rota autenticada). Entram e saem
-- só enquanto a avaliação é rascunho; depois, fazem parte do conteúdo congelado (com o SHA-256).
CREATE TABLE "AnexoAvaliacao" (
  "id"           TEXT NOT NULL,
  "avaliacaoId"  TEXT NOT NULL,
  "urlArquivo"   TEXT NOT NULL,
  "nomeArquivo"  TEXT NOT NULL CHECK (char_length("nomeArquivo") BETWEEN 1 AND 200),
  "descricao"    TEXT CHECK ("descricao" IS NULL OR char_length("descricao") <= 500),
  "tamanhoBytes" INTEGER NOT NULL CHECK ("tamanhoBytes" > 0),
  "mimeType"     TEXT NOT NULL,
  "sha256"       TEXT NOT NULL CHECK ("sha256" ~ '^[0-9a-f]{64}$'),
  "enviadoPorId" TEXT,
  "criadoEm"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "AnexoAvaliacao_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "AnexoAvaliacao_avaliacaoId_fkey" FOREIGN KEY ("avaliacaoId") REFERENCES "AvaliacaoFornecedor"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "AnexoAvaliacao_enviadoPorId_fkey" FOREIGN KEY ("enviadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "AnexoAvaliacao_avaliacaoId_idx" ON "AnexoAvaliacao"("avaliacaoId");

CREATE FUNCTION anexo_avaliacao_regras() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public
  AS $$
DECLARE
  s TEXT;
BEGIN
  IF TG_OP = 'TRUNCATE' THEN RAISE EXCEPTION 'Anexos de avaliação não podem ser truncados' USING ERRCODE = 'GR001'; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW."id" = OLD."id" AND NEW."avaliacaoId" = OLD."avaliacaoId" AND NEW."urlArquivo" = OLD."urlArquivo" AND NEW."nomeArquivo" = OLD."nomeArquivo"
       AND NEW."descricao" IS NOT DISTINCT FROM OLD."descricao" AND NEW."tamanhoBytes" = OLD."tamanhoBytes" AND NEW."mimeType" = OLD."mimeType" AND NEW."sha256" = OLD."sha256" AND NEW."criadoEm" = OLD."criadoEm"
       AND NEW."enviadoPorId" IS NULL AND OLD."enviadoPorId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public."Usuario" x WHERE x."id" = OLD."enviadoPorId") THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Anexo de avaliação não pode ser alterado' USING ERRCODE = 'GR001';
  END IF;
  -- INSERT e DELETE: só com a avaliação em rascunho (travada até o fim da transação).
  SELECT "status" INTO s FROM public."AvaliacaoFornecedor" WHERE "id" = COALESCE(NEW."avaliacaoId", OLD."avaliacaoId") FOR SHARE;
  IF s IS DISTINCT FROM 'RASCUNHO' THEN RAISE EXCEPTION 'Anexos só mudam com a avaliação em rascunho' USING ERRCODE = 'GR001'; END IF;
  IF TG_OP = 'INSERT' THEN NEW."criadoEm" := clock_timestamp(); RETURN NEW; END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER "AnexoAvaliacao_regras" BEFORE INSERT OR UPDATE OR DELETE ON "AnexoAvaliacao" FOR EACH ROW EXECUTE FUNCTION anexo_avaliacao_regras();
CREATE TRIGGER "AnexoAvaliacao_sem_truncate" BEFORE TRUNCATE ON "AnexoAvaliacao" FOR EACH STATEMENT EXECUTE FUNCTION anexo_avaliacao_regras();

-- ============================================================
-- INVENTÁRIO DE ATIVOS COM BIA
-- ============================================================
CREATE TABLE "Ativo" (
  "id"                    TEXT NOT NULL,
  "codigo"                TEXT NOT NULL CHECK ("codigo" ~ '^[A-Za-z0-9][A-Za-z0-9._-]{1,39}$'),
  "nome"                  TEXT NOT NULL CHECK (char_length(btrim("nome")) BETWEEN 2 AND 200),
  "tipo"                  TEXT NOT NULL CHECK ("tipo" IN ('SISTEMA', 'DADOS', 'INFRAESTRUTURA', 'PROCESSO', 'SERVICO_TERCEIRO', 'PESSOAS', 'LOCAL')),
  "descricao"             TEXT CHECK ("descricao" IS NULL OR char_length("descricao") <= 2000),
  "donoEmail"             TEXT NOT NULL CHECK (char_length("donoEmail") <= 254),
  "classificacao"         TEXT NOT NULL CHECK ("classificacao" IN ('PUBLICA', 'INTERNA', 'CONFIDENCIAL', 'RESTRITA')),
  "dadosPessoais"         BOOLEAN NOT NULL DEFAULT false,
  "fornecedorId"          TEXT,
  "ativo"                 BOOLEAN NOT NULL DEFAULT true,
  -- BIA: tempo máximo de indisponibilidade (RTO), perda de dados tolerada (RPO) e impactos de 1 a 5.
  "rtoHoras"              INTEGER CHECK ("rtoHoras" IS NULL OR "rtoHoras" BETWEEN 0 AND 8760),
  "rpoHoras"              INTEGER CHECK ("rpoHoras" IS NULL OR "rpoHoras" BETWEEN 0 AND 8760),
  "impactoFinanceiro"     INTEGER CHECK ("impactoFinanceiro" IS NULL OR "impactoFinanceiro" BETWEEN 1 AND 5),
  "impactoOperacional"    INTEGER CHECK ("impactoOperacional" IS NULL OR "impactoOperacional" BETWEEN 1 AND 5),
  "impactoLegal"          INTEGER CHECK ("impactoLegal" IS NULL OR "impactoLegal" BETWEEN 1 AND 5),
  "impactoReputacional"   INTEGER CHECK ("impactoReputacional" IS NULL OR "impactoReputacional" BETWEEN 1 AND 5),
  "biaRevisadaEm"         TIMESTAMP(3),
  "biaRevisadaPorId"      TEXT,
  "criadoPorId"           TEXT,
  "criadoEm"              TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "atualizadoEm"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Ativo_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Ativo_fornecedorId_fkey" FOREIGN KEY ("fornecedorId") REFERENCES "Fornecedor"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "Ativo_biaRevisadaPorId_fkey" FOREIGN KEY ("biaRevisadaPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "Ativo_criadoPorId_fkey" FOREIGN KEY ("criadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  -- BIA é tudo ou nada: com a data de revisão, todos os campos preenchidos; sem ela, nenhum.
  CONSTRAINT "Ativo_bia_completa" CHECK (
    ("biaRevisadaEm" IS NULL AND "rtoHoras" IS NULL AND "rpoHoras" IS NULL AND "impactoFinanceiro" IS NULL AND "impactoOperacional" IS NULL AND "impactoLegal" IS NULL AND "impactoReputacional" IS NULL)
    OR ("biaRevisadaEm" IS NOT NULL AND "rtoHoras" IS NOT NULL AND "rpoHoras" IS NOT NULL AND "impactoFinanceiro" IS NOT NULL AND "impactoOperacional" IS NOT NULL AND "impactoLegal" IS NOT NULL AND "impactoReputacional" IS NOT NULL)
  )
);
CREATE UNIQUE INDEX "Ativo_codigo_key" ON "Ativo"("codigo");

CREATE TABLE "AtivoRisco" (
  "ativoId" TEXT NOT NULL,
  "riscoId" TEXT NOT NULL,
  CONSTRAINT "AtivoRisco_pkey" PRIMARY KEY ("ativoId", "riscoId"),
  CONSTRAINT "AtivoRisco_ativoId_fkey" FOREIGN KEY ("ativoId") REFERENCES "Ativo"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AtivoRisco_riscoId_fkey" FOREIGN KEY ("riscoId") REFERENCES "Risco"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "AtivoControle" (
  "ativoId"    TEXT NOT NULL,
  "controleId" TEXT NOT NULL,
  CONSTRAINT "AtivoControle_pkey" PRIMARY KEY ("ativoId", "controleId"),
  CONSTRAINT "AtivoControle_ativoId_fkey" FOREIGN KEY ("ativoId") REFERENCES "Ativo"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "AtivoControle_controleId_fkey" FOREIGN KEY ("controleId") REFERENCES "Controle"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- ============================================================
-- REGISTRO DE INCIDENTES
-- Registro guardado por no mínimo cinco anos (Resolução CD/ANPD 15/2024): incidente não se apaga,
-- a linha do tempo só recebe acréscimos e o incidente encerrado fica imutável.
-- ============================================================
CREATE TABLE "Incidente" (
  "id"                        TEXT NOT NULL,
  "codigo"                    TEXT NOT NULL CHECK ("codigo" ~ '^INC-[0-9]{4}-[0-9]{4,6}$'),
  "titulo"                    TEXT NOT NULL CHECK (char_length(btrim("titulo")) BETWEEN 3 AND 200),
  -- Relato original de quem registrou: imutável (a análise da equipe fica em "analise").
  "descricao"                 TEXT NOT NULL CHECK (char_length(btrim("descricao")) BETWEEN 10 AND 8000),
  "analise"                   TEXT CHECK ("analise" IS NULL OR char_length("analise") <= 8000),
  "categoria"                 TEXT NOT NULL CHECK ("categoria" IN ('MALWARE', 'PHISHING', 'ACESSO_INDEVIDO', 'VAZAMENTO', 'INDISPONIBILIDADE', 'FRAUDE', 'PERDA_EQUIPAMENTO', 'OUTRO')),
  "severidade"                "Severidade" NOT NULL,
  "status"                    TEXT NOT NULL DEFAULT 'ABERTO' CHECK ("status" IN ('ABERTO', 'CONTIDO', 'RESOLVIDO', 'ENCERRADO')),
  "responsavelEmail"          TEXT NOT NULL CHECK (char_length("responsavelEmail") <= 254),
  "ocorridoEm"                TIMESTAMP(3),
  "detectadoEm"               TIMESTAMP(3) NOT NULL,
  "contidoEm"                 TIMESTAMP(3),
  "resolvidoEm"               TIMESTAMP(3),
  "encerradoEm"               TIMESTAMP(3),
  -- LGPD: desde quando se sabe que dados pessoais foram afetados (início do prazo de comunicação).
  "dadosPessoais"             BOOLEAN NOT NULL DEFAULT false,
  "dadosPessoaisDesde"        TIMESTAMP(3),
  -- Quem registrou indicou possível dado pessoal: a equipe confirma (dadosPessoais) ou descarta com justificativa.
  "dadosPessoaisRelatados"    BOOLEAN NOT NULL DEFAULT false,
  "descarteDadosPessoais"     TEXT CHECK ("descarteDadosPessoais" IS NULL OR char_length("descarteDadosPessoais") BETWEEN 10 AND 4000),
  "riscoRelevante"            BOOLEAN, -- null: em avaliação
  "justificativaRisco"        TEXT CHECK ("justificativaRisco" IS NULL OR char_length("justificativaRisco") BETWEEN 10 AND 4000),
  "prazoEmDobro"              BOOLEAN NOT NULL DEFAULT false, -- agente de tratamento de pequeno porte
  "comunicadoAnpdEm"          TIMESTAMP(3),
  "protocoloAnpd"             TEXT CHECK ("protocoloAnpd" IS NULL OR char_length("protocoloAnpd") <= 100),
  "comunicadoTitularesEm"     TIMESTAMP(3),
  "causaRaiz"                 TEXT CHECK ("causaRaiz" IS NULL OR char_length("causaRaiz") <= 4000),
  "licoesAprendidas"          TEXT CHECK ("licoesAprendidas" IS NULL OR char_length("licoesAprendidas") <= 4000),
  "autoaprovacao"             BOOLEAN NOT NULL DEFAULT false,
  "criadoPorId"               TEXT,
  "encerradoPorId"            TEXT,
  "criadoEm"                  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "atualizadoEm"              TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Incidente_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Incidente_criadoPorId_fkey" FOREIGN KEY ("criadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "Incidente_encerradoPorId_fkey" FOREIGN KEY ("encerradoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT "Incidente_datas_em_ordem" CHECK (
    ("ocorridoEm" IS NULL OR "ocorridoEm" <= "detectadoEm")
    AND ("contidoEm" IS NULL OR "contidoEm" >= COALESCE("ocorridoEm", "detectadoEm"))
    AND ("resolvidoEm" IS NULL OR "resolvidoEm" >= COALESCE("contidoEm", "ocorridoEm", "detectadoEm"))
  ),
  CONSTRAINT "Incidente_status_coerente" CHECK (
    ("status" = 'ABERTO' OR "contidoEm" IS NOT NULL)
    AND ("status" NOT IN ('RESOLVIDO', 'ENCERRADO') OR "resolvidoEm" IS NOT NULL)
    AND (("status" = 'ENCERRADO') = ("encerradoEm" IS NOT NULL))
  ),
  CONSTRAINT "Incidente_lgpd_coerente" CHECK (
    ("dadosPessoais" = ("dadosPessoaisDesde" IS NOT NULL))
    AND ("dadosPessoais" OR ("riscoRelevante" IS NULL AND "comunicadoAnpdEm" IS NULL AND "comunicadoTitularesEm" IS NULL))
    AND ("riscoRelevante" IS NULL OR "justificativaRisco" IS NOT NULL)
    AND ("comunicadoAnpdEm" IS NULL OR "riscoRelevante" IS TRUE)
    AND ("comunicadoTitularesEm" IS NULL OR "riscoRelevante" IS TRUE)
    AND ("descarteDadosPessoais" IS NULL OR NOT "dadosPessoais")
  ),
  -- Encerrar exige causa raiz e lições aprendidas e, com risco relevante, as duas comunicações feitas.
  CONSTRAINT "Incidente_encerramento_completo" CHECK (
    "status" <> 'ENCERRADO' OR (
      char_length(btrim(COALESCE("causaRaiz", ''))) >= 10 AND char_length(btrim(COALESCE("licoesAprendidas", ''))) >= 10
      AND (NOT "dadosPessoais" OR "riscoRelevante" IS NOT NULL)
      AND ("riscoRelevante" IS NOT TRUE OR ("comunicadoAnpdEm" IS NOT NULL AND "comunicadoTitularesEm" IS NOT NULL))
      AND (NOT "dadosPessoaisRelatados" OR "dadosPessoais" OR "descarteDadosPessoais" IS NOT NULL)
    )
  )
);
CREATE UNIQUE INDEX "Incidente_codigo_key" ON "Incidente"("codigo");
CREATE INDEX "Incidente_status_idx" ON "Incidente"("status");

-- Regras do incidente. SQLSTATE GR002 (a API traduz para 409).
CREATE FUNCTION incidente_regras() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public
  AS $$
BEGIN
  IF TG_OP = 'TRUNCATE' THEN RAISE EXCEPTION 'Incidentes não podem ser truncados' USING ERRCODE = 'GR002'; END IF;
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Incidente não se apaga: o registro é guardado por no mínimo cinco anos' USING ERRCODE = 'GR002'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'ABERTO' AND NEW."status" <> 'CONTIDO' AND NEW."status" <> 'RESOLVIDO' THEN RAISE EXCEPTION 'Incidente não nasce encerrado' USING ERRCODE = 'GR002'; END IF;
    NEW."encerradoEm" := NULL; NEW."encerradoPorId" := NULL; NEW."autoaprovacao" := false;
    RETURN NEW;
  END IF;
  -- UPDATE
  IF NEW."id" <> OLD."id" OR NEW."codigo" <> OLD."codigo" OR NEW."criadoEm" <> OLD."criadoEm" OR NEW."descricao" <> OLD."descricao" OR NEW."dadosPessoaisRelatados" <> OLD."dadosPessoaisRelatados" OR NEW."criadoPorId" IS DISTINCT FROM OLD."criadoPorId" AND NOT (NEW."criadoPorId" IS NULL AND NOT EXISTS (SELECT 1 FROM public."Usuario" x WHERE x."id" = OLD."criadoPorId")) THEN
    RAISE EXCEPTION 'Identidade e relato original do incidente não mudam' USING ERRCODE = 'GR002';
  END IF;
  IF OLD."status" = 'ENCERRADO' THEN
    -- Encerrado: só a referência a um usuário excluído (SET NULL).
    IF (to_jsonb(NEW) - 'criadoPorId' - 'encerradoPorId') <> (to_jsonb(OLD) - 'criadoPorId' - 'encerradoPorId')
       OR (NEW."encerradoPorId" IS DISTINCT FROM OLD."encerradoPorId" AND NOT (NEW."encerradoPorId" IS NULL AND NOT EXISTS (SELECT 1 FROM public."Usuario" x WHERE x."id" = OLD."encerradoPorId"))) THEN
      RAISE EXCEPTION 'Incidente encerrado não pode ser alterado' USING ERRCODE = 'GR002';
    END IF;
    RETURN NEW;
  END IF;
  -- O status só anda para a frente (ABERTO → CONTIDO → RESOLVIDO → ENCERRADO).
  IF array_position(ARRAY['ABERTO', 'CONTIDO', 'RESOLVIDO', 'ENCERRADO'], NEW."status") < array_position(ARRAY['ABERTO', 'CONTIDO', 'RESOLVIDO', 'ENCERRADO'], OLD."status") THEN
    RAISE EXCEPTION 'O status do incidente não volta' USING ERRCODE = 'GR002';
  END IF;
  -- Dado pessoal afetado não deixa de ter sido afetado, e o início do prazo não muda depois de definido.
  IF OLD."dadosPessoais" AND (NOT NEW."dadosPessoais" OR NEW."dadosPessoaisDesde" IS DISTINCT FROM OLD."dadosPessoaisDesde") THEN
    RAISE EXCEPTION 'O início do prazo da LGPD não muda depois de registrado' USING ERRCODE = 'GR002';
  END IF;
  -- Comunicações feitas não se desfazem.
  IF (OLD."comunicadoAnpdEm" IS NOT NULL AND NEW."comunicadoAnpdEm" IS DISTINCT FROM OLD."comunicadoAnpdEm")
     OR (OLD."comunicadoTitularesEm" IS NOT NULL AND NEW."comunicadoTitularesEm" IS DISTINCT FROM OLD."comunicadoTitularesEm") THEN
    RAISE EXCEPTION 'Comunicação registrada não muda' USING ERRCODE = 'GR002';
  END IF;
  IF NEW."status" = 'ENCERRADO' THEN
    IF OLD."status" <> 'RESOLVIDO' THEN RAISE EXCEPTION 'Só incidente resolvido se encerra' USING ERRCODE = 'GR002'; END IF;
    IF NEW."encerradoPorId" IS NULL THEN RAISE EXCEPTION 'Encerramento sem responsável' USING ERRCODE = 'GR002'; END IF;
    -- A marca de autoaprovação só vale quando quem encerra é quem registrou.
    NEW."autoaprovacao" := NEW."autoaprovacao" AND NEW."encerradoPorId" IS NOT DISTINCT FROM OLD."criadoPorId";
    IF NEW."encerradoPorId" IS NOT DISTINCT FROM OLD."criadoPorId" AND NOT NEW."autoaprovacao" THEN
      RAISE EXCEPTION 'Segregação de funções: quem registrou o incidente não o encerra' USING ERRCODE = 'GR002';
    END IF;
    NEW."encerradoEm" := clock_timestamp();
  ELSE
    NEW."encerradoEm" := NULL; NEW."encerradoPorId" := NULL; NEW."autoaprovacao" := false;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "Incidente_regras" BEFORE INSERT OR UPDATE OR DELETE ON "Incidente" FOR EACH ROW EXECUTE FUNCTION incidente_regras();
CREATE TRIGGER "Incidente_sem_truncate" BEFORE TRUNCATE ON "Incidente" FOR EACH STATEMENT EXECUTE FUNCTION incidente_regras();

-- Vínculos do incidente (ativos afetados, riscos materializados, controles que falharam). Com o
-- incidente encerrado, não mudam; ativo ou controle vinculado a incidente não se exclui.
CREATE TABLE "IncidenteAtivo" (
  "incidenteId" TEXT NOT NULL,
  "ativoId"     TEXT NOT NULL,
  CONSTRAINT "IncidenteAtivo_pkey" PRIMARY KEY ("incidenteId", "ativoId"),
  CONSTRAINT "IncidenteAtivo_incidenteId_fkey" FOREIGN KEY ("incidenteId") REFERENCES "Incidente"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "IncidenteAtivo_ativoId_fkey" FOREIGN KEY ("ativoId") REFERENCES "Ativo"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE TABLE "IncidenteRisco" (
  "incidenteId" TEXT NOT NULL,
  "riscoId"     TEXT NOT NULL,
  CONSTRAINT "IncidenteRisco_pkey" PRIMARY KEY ("incidenteId", "riscoId"),
  CONSTRAINT "IncidenteRisco_incidenteId_fkey" FOREIGN KEY ("incidenteId") REFERENCES "Incidente"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "IncidenteRisco_riscoId_fkey" FOREIGN KEY ("riscoId") REFERENCES "Risco"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE TABLE "IncidenteControle" (
  "incidenteId" TEXT NOT NULL,
  "controleId"  TEXT NOT NULL,
  CONSTRAINT "IncidenteControle_pkey" PRIMARY KEY ("incidenteId", "controleId"),
  CONSTRAINT "IncidenteControle_incidenteId_fkey" FOREIGN KEY ("incidenteId") REFERENCES "Incidente"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "IncidenteControle_controleId_fkey" FOREIGN KEY ("controleId") REFERENCES "Controle"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE FUNCTION incidente_vinculo_regras() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public
  AS $$
DECLARE
  s TEXT;
BEGIN
  IF TG_OP = 'TRUNCATE' THEN RAISE EXCEPTION 'Vínculos de incidente não podem ser truncados' USING ERRCODE = 'GR002'; END IF;
  IF TG_OP = 'UPDATE' THEN RAISE EXCEPTION 'Vínculo de incidente não se altera' USING ERRCODE = 'GR002'; END IF;
  SELECT "status" INTO s FROM public."Incidente" WHERE "id" = COALESCE(NEW."incidenteId", OLD."incidenteId") FOR SHARE;
  IF s = 'ENCERRADO' THEN RAISE EXCEPTION 'Vínculos de incidente encerrado não mudam' USING ERRCODE = 'GR002'; END IF;
  IF TG_OP = 'INSERT' THEN RETURN NEW; END IF;
  RETURN OLD;
END $$;
CREATE TRIGGER "IncidenteAtivo_regras" BEFORE INSERT OR UPDATE OR DELETE ON "IncidenteAtivo" FOR EACH ROW EXECUTE FUNCTION incidente_vinculo_regras();
CREATE TRIGGER "IncidenteRisco_regras" BEFORE INSERT OR UPDATE OR DELETE ON "IncidenteRisco" FOR EACH ROW EXECUTE FUNCTION incidente_vinculo_regras();
CREATE TRIGGER "IncidenteControle_regras" BEFORE INSERT OR UPDATE OR DELETE ON "IncidenteControle" FOR EACH ROW EXECUTE FUNCTION incidente_vinculo_regras();
CREATE TRIGGER "IncidenteAtivo_sem_truncate" BEFORE TRUNCATE ON "IncidenteAtivo" FOR EACH STATEMENT EXECUTE FUNCTION incidente_vinculo_regras();
CREATE TRIGGER "IncidenteRisco_sem_truncate" BEFORE TRUNCATE ON "IncidenteRisco" FOR EACH STATEMENT EXECUTE FUNCTION incidente_vinculo_regras();
CREATE TRIGGER "IncidenteControle_sem_truncate" BEFORE TRUNCATE ON "IncidenteControle" FOR EACH STATEMENT EXECUTE FUNCTION incidente_vinculo_regras();

-- Linha do tempo do incidente: só acréscimos, com a data do banco e o nome de quem registrou.
CREATE TABLE "RegistroIncidente" (
  "id"          TEXT NOT NULL,
  "incidenteId" TEXT NOT NULL,
  "tipo"        TEXT NOT NULL CHECK ("tipo" IN ('ABERTURA', 'ATUALIZACAO', 'STATUS', 'NOTA', 'LGPD', 'VINCULOS', 'ENCERRAMENTO')),
  "texto"       TEXT NOT NULL CHECK (char_length(btrim("texto")) BETWEEN 1 AND 8000),
  "usuarioId"   TEXT,
  "usuarioNome" TEXT NOT NULL,
  "criadoEm"    TIMESTAMP(3) NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "RegistroIncidente_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "RegistroIncidente_incidenteId_fkey" FOREIGN KEY ("incidenteId") REFERENCES "Incidente"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "RegistroIncidente_usuarioId_fkey" FOREIGN KEY ("usuarioId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "RegistroIncidente_incidenteId_criadoEm_idx" ON "RegistroIncidente"("incidenteId", "criadoEm");

CREATE FUNCTION registro_incidente_regras() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public
  AS $$
DECLARE
  s TEXT;
  nome_usuario TEXT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT "status" INTO s FROM public."Incidente" WHERE "id" = NEW."incidenteId" FOR SHARE;
    -- O registro do encerramento entra (uma vez) com o incidente já encerrado; depois, nada mais.
    IF NEW."tipo" = 'ENCERRAMENTO' THEN
      IF s IS DISTINCT FROM 'ENCERRADO' OR EXISTS (SELECT 1 FROM public."RegistroIncidente" x WHERE x."incidenteId" = NEW."incidenteId" AND x."tipo" = 'ENCERRAMENTO') THEN
        RAISE EXCEPTION 'Registro de encerramento só um, com o incidente encerrado' USING ERRCODE = 'GR002';
      END IF;
    ELSIF s = 'ENCERRADO' THEN
      RAISE EXCEPTION 'Incidente encerrado não recebe registros' USING ERRCODE = 'GR002';
    END IF;
    IF NEW."usuarioId" IS NOT NULL THEN
      SELECT u."nome" INTO nome_usuario FROM public."Usuario" u WHERE u."id" = NEW."usuarioId";
      IF nome_usuario IS NOT NULL THEN NEW."usuarioNome" := nome_usuario; END IF;
    END IF;
    NEW."criadoEm" := clock_timestamp();
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE'
     AND NEW."id" = OLD."id" AND NEW."incidenteId" = OLD."incidenteId" AND NEW."tipo" = OLD."tipo" AND NEW."texto" = OLD."texto"
     AND NEW."usuarioNome" = OLD."usuarioNome" AND NEW."criadoEm" = OLD."criadoEm"
     AND NEW."usuarioId" IS NULL AND OLD."usuarioId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public."Usuario" x WHERE x."id" = OLD."usuarioId") THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Registro de incidente não pode ser alterado nem apagado' USING ERRCODE = 'GR002';
END $$;
CREATE TRIGGER "RegistroIncidente_regras" BEFORE INSERT OR UPDATE OR DELETE ON "RegistroIncidente" FOR EACH ROW EXECUTE FUNCTION registro_incidente_regras();
CREATE TRIGGER "RegistroIncidente_sem_truncate" BEFORE TRUNCATE ON "RegistroIncidente" FOR EACH STATEMENT EXECUTE FUNCTION registro_incidente_regras();
