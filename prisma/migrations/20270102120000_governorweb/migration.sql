-- GRCWeb — ponte com o GovernorWeb (v0.9.0).
--
-- O GovernorWeb mede (catálogo versionado de métricas, API com token só leitura); o GRCWeb julga:
-- cada controle pode ter métricas mapeadas com um limiar. A sincronização grava a leitura no
-- controle e, se a métrica sai do limiar, abre um achado de origem METRICA (no máximo um aberto
-- por mapeamento). Fechar o achado continua manual, com conclusão, como os demais.

ALTER TYPE "OrigemAchado" ADD VALUE IF NOT EXISTS 'METRICA';

CREATE TYPE "OperadorLimiar" AS ENUM ('MENOR_OU_IGUAL', 'MAIOR_OU_IGUAL', 'IGUAL');

-- Configuração da integração (linha única). A URL do GovernorWeb vem do ambiente (GOVERNORWEB_URL),
-- nunca do banco: o painel não consegue apontar a aplicação para outro endereço (SSRF).
CREATE TABLE "IntegracaoGovernorWeb" (
  "id"                    TEXT NOT NULL DEFAULT 'governorweb' CHECK ("id" = 'governorweb'),
  "tokenCifrado"          TEXT,
  "tokenPrefixo"          TEXT CHECK ("tokenPrefixo" ~ '^gwm_[A-Za-z0-9]{8}$'),
  "versaoCatalogo"        TEXT,
  "catalogo"              JSONB,
  "ultimaSincronizacaoEm" TIMESTAMP(3),
  "ultimoErro"            TEXT,
  -- Organização do GovernorWeb que o token lê: trocar de organização (token de outro ambiente) para a sincronização.
  "organizacaoGovernorWeb" TEXT,
  "atualizadoEm"          TIMESTAMP(3) NOT NULL,
  CONSTRAINT "IntegracaoGovernorWeb_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "IntegracaoGovernorWeb_token" CHECK (("tokenCifrado" IS NULL) = ("tokenPrefixo" IS NULL))
);

CREATE TABLE "MetricaControle" (
  "id"               TEXT NOT NULL,
  "controleId"       TEXT NOT NULL,
  "codigo"           TEXT NOT NULL CHECK ("codigo" ~ '^[a-z]+\.[a-z0-9_]{1,80}$'),
  "operador"         "OperadorLimiar" NOT NULL,
  "limiar"           DOUBLE PRECISION NOT NULL CHECK ("limiar" = "limiar" AND "limiar" BETWEEN -1e12 AND 1e12),
  "severidadeDesvio" "Severidade" NOT NULL DEFAULT 'ALTA',
  -- Remover pelo painel só desativa: o histórico de leituras (evidência) não some.
  "ativo"            BOOLEAN NOT NULL DEFAULT true,
  "desativadoEm"     TIMESTAMP(3),
  "criadoPorId"      TEXT,
  "criadoEm"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "atualizadoEm"     TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MetricaControle_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MetricaControle_controleId_fkey" FOREIGN KEY ("controleId") REFERENCES "Controle"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "MetricaControle_criadoPorId_fkey" FOREIGN KEY ("criadoPorId") REFERENCES "Usuario"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "MetricaControle_controleId_codigo_key" ON "MetricaControle"("controleId", "codigo");

-- Leitura de cada sincronização: a evidência automática. Append-only (trigger abaixo).
CREATE TABLE "LeituraMetrica" (
  "id"             TEXT NOT NULL,
  "mapeamentoId"   TEXT NOT NULL,
  "codigo"         TEXT NOT NULL,
  "valor"          DOUBLE PRECISION NOT NULL,
  "unidade"        TEXT NOT NULL,
  "limiar"         DOUBLE PRECISION NOT NULL,
  "operador"       "OperadorLimiar" NOT NULL,
  "conforme"       BOOLEAN NOT NULL,
  -- O GovernorWeb não tinha dado para afirmar o valor (sem coleta, MFA desconhecido): conta como desvio.
  "indeterminado"  BOOLEAN NOT NULL DEFAULT false,
  "coletadoEm"     TIMESTAMP(3),
  "hashSnapshot"   TEXT NOT NULL CHECK ("hashSnapshot" ~ '^[0-9a-f]{64}$'),
  "versaoCatalogo" TEXT NOT NULL,
  -- JSON da métrica como veio do GovernorWeb: permite recalcular o hashSnapshot depois.
  "snapshot"       JSONB NOT NULL,
  "lidoEm"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LeituraMetrica_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LeituraMetrica_mapeamentoId_fkey" FOREIGN KEY ("mapeamentoId") REFERENCES "MetricaControle"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "LeituraMetrica_mapeamentoId_lidoEm_idx" ON "LeituraMetrica"("mapeamentoId", "lidoEm" DESC);

-- Leitura não muda nem é apagada. Só sai junto com o mapeamento, e o mapeamento só é apagado com
-- a exclusão do controle (ADMIN), como os testes de controle.
CREATE FUNCTION leitura_metrica_imutavel() RETURNS trigger LANGUAGE plpgsql
  SET search_path = pg_catalog, public
  AS $$
BEGIN
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM public."MetricaControle" m WHERE m."id" = OLD."mapeamentoId") THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'LeituraMetrica não pode ser alterada nem apagada';
END $$;
CREATE TRIGGER "LeituraMetrica_imutavel" BEFORE UPDATE OR DELETE ON "LeituraMetrica" FOR EACH ROW EXECUTE FUNCTION leitura_metrica_imutavel();
CREATE TRIGGER "LeituraMetrica_sem_truncate" BEFORE TRUNCATE ON "LeituraMetrica" FOR EACH STATEMENT EXECUTE FUNCTION leitura_metrica_imutavel();

ALTER TABLE "Achado" ADD COLUMN "mapeamentoMetricaId" TEXT;
ALTER TABLE "Achado" ADD CONSTRAINT "Achado_mapeamentoMetricaId_fkey" FOREIGN KEY ("mapeamentoMetricaId") REFERENCES "MetricaControle"("id") ON DELETE SET NULL ON UPDATE CASCADE;
