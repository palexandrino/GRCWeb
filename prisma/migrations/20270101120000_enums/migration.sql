-- Perfis, estados e categorias como enums do PostgreSQL (issue #44).
--
-- Antes eram TEXT (alguns com CHECK). Com enum, o banco recusa valor fora da lista em qualquer
-- caminho de escrita e o Prisma tipa os campos no código. Nenhum dado é perdido: a conversão é
-- feita com USING coluna::enum, e se existir valor fora da lista a migração para antes de alterar
-- qualquer coisa, mostrando tabela, coluna e valores para correção manual.

-- 0. Conferência prévia (sem alterar nada).
DO $$
DECLARE
  achados text := '';
  invalidos text;
  r record;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('Usuario', 'role', ARRAY['USER', 'AUDITOR', 'ADMIN']),
      ('Usuario', 'origem', ARRAY['LOCAL', 'ENTRA', 'GOOGLE']),
      ('ComentarioEvidencia', 'tipo', ARRAY['COMENTARIO', 'APROVACAO', 'REJEICAO']),
      ('ConfigNotificacao', 'frequencia', ARRAY['DIARIO', 'SEMANAL', 'MENSAL']),
      ('Risco', 'tratamento', ARRAY['MITIGAR', 'ACEITAR', 'TRANSFERIR', 'EVITAR']),
      ('Risco', 'status', ARRAY['ABERTO', 'EM_TRATAMENTO', 'ENCERRADO']),
      ('TesteControle', 'resultado', ARRAY['PASSOU', 'FALHOU', 'NAO_TESTADO']),
      ('TesteControle', 'metodo', ARRAY['INSPECAO', 'OBSERVACAO', 'REEXECUCAO', 'INDAGACAO']),
      ('Achado', 'severidade', ARRAY['BAIXA', 'MEDIA', 'ALTA', 'CRITICA']),
      ('Achado', 'origem', ARRAY['TESTE', 'VENCIMENTO', 'MANUAL']),
      ('Achado', 'status', ARRAY['ABERTO', 'EM_TRATAMENTO', 'ENCERRADO']),
      ('AcaoAchado', 'tipo', ARRAY['CORRETIVA', 'PREVENTIVA'])
    ) AS t(tabela, coluna, permitidos)
  LOOP
    EXECUTE format('SELECT string_agg(DISTINCT quote_nullable(%1$I), '', '') FROM %2$I WHERE %1$I IS NULL OR NOT (%1$I = ANY ($1))', r.coluna, r.tabela)
      INTO invalidos USING r.permitidos;
    IF invalidos IS NOT NULL THEN
      achados := achados || format(' %s.%s: %s;', r.tabela, r.coluna, invalidos);
    END IF;
  END LOOP;
  IF achados <> '' THEN
    RAISE EXCEPTION 'valores fora da lista permitida, corrija antes de migrar:%', achados;
  END IF;
END $$;

-- 1. Tipos. Role já existia no schema do Prisma, mas sem uso; cria se faltar.
DO $$ BEGIN
  CREATE TYPE "Role" AS ENUM ('USER', 'AUDITOR', 'ADMIN');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
CREATE TYPE "OrigemConta" AS ENUM ('LOCAL', 'ENTRA', 'GOOGLE');
CREATE TYPE "TipoComentario" AS ENUM ('COMENTARIO', 'APROVACAO', 'REJEICAO');
CREATE TYPE "FrequenciaNotificacao" AS ENUM ('DIARIO', 'SEMANAL', 'MENSAL');
CREATE TYPE "TratamentoRisco" AS ENUM ('MITIGAR', 'ACEITAR', 'TRANSFERIR', 'EVITAR');
CREATE TYPE "StatusTratamento" AS ENUM ('ABERTO', 'EM_TRATAMENTO', 'ENCERRADO');
CREATE TYPE "ResultadoTeste" AS ENUM ('PASSOU', 'FALHOU', 'NAO_TESTADO');
CREATE TYPE "MetodoTeste" AS ENUM ('INSPECAO', 'OBSERVACAO', 'REEXECUCAO', 'INDAGACAO');
CREATE TYPE "Severidade" AS ENUM ('BAIXA', 'MEDIA', 'ALTA', 'CRITICA');
CREATE TYPE "OrigemAchado" AS ENUM ('TESTE', 'VENCIMENTO', 'MANUAL');
CREATE TYPE "TipoAcao" AS ENUM ('CORRETIVA', 'PREVENTIVA');

-- 2. Restrições que comparam essas colunas com texto: o enum passa a garantir a lista, e as
--    regras de encerramento e o índice parcial são recriados sobre o novo tipo.
ALTER TABLE "Risco" DROP CONSTRAINT "Risco_tratamento", DROP CONSTRAINT "Risco_status";
ALTER TABLE "TesteControle" DROP CONSTRAINT "TesteControle_resultado", DROP CONSTRAINT "TesteControle_metodo";
ALTER TABLE "Achado" DROP CONSTRAINT "Achado_severidade", DROP CONSTRAINT "Achado_origem", DROP CONSTRAINT "Achado_status", DROP CONSTRAINT "Achado_encerramento";
ALTER TABLE "AcaoAchado" DROP CONSTRAINT "AcaoAchado_tipo";
DROP INDEX "Achado_vencimento_aberto_key";

-- 3. Conversão (default removido e recolocado, porque o default TEXT não converte sozinho).
ALTER TABLE "Usuario"
  ALTER COLUMN "role" DROP DEFAULT,
  ALTER COLUMN "role" TYPE "Role" USING "role"::"Role",
  ALTER COLUMN "role" SET DEFAULT 'USER',
  ALTER COLUMN "origem" DROP DEFAULT,
  ALTER COLUMN "origem" TYPE "OrigemConta" USING "origem"::"OrigemConta",
  ALTER COLUMN "origem" SET DEFAULT 'LOCAL';
ALTER TABLE "ComentarioEvidencia"
  ALTER COLUMN "tipo" DROP DEFAULT,
  ALTER COLUMN "tipo" TYPE "TipoComentario" USING "tipo"::"TipoComentario",
  ALTER COLUMN "tipo" SET DEFAULT 'COMENTARIO';
ALTER TABLE "ConfigNotificacao"
  ALTER COLUMN "frequencia" DROP DEFAULT,
  ALTER COLUMN "frequencia" TYPE "FrequenciaNotificacao" USING "frequencia"::"FrequenciaNotificacao",
  ALTER COLUMN "frequencia" SET DEFAULT 'DIARIO';
ALTER TABLE "Risco"
  ALTER COLUMN "tratamento" DROP DEFAULT,
  ALTER COLUMN "tratamento" TYPE "TratamentoRisco" USING "tratamento"::"TratamentoRisco",
  ALTER COLUMN "tratamento" SET DEFAULT 'MITIGAR',
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "StatusTratamento" USING "status"::"StatusTratamento",
  ALTER COLUMN "status" SET DEFAULT 'ABERTO';
ALTER TABLE "TesteControle"
  ALTER COLUMN "resultado" TYPE "ResultadoTeste" USING "resultado"::"ResultadoTeste",
  ALTER COLUMN "metodo" TYPE "MetodoTeste" USING "metodo"::"MetodoTeste";
ALTER TABLE "Achado"
  ALTER COLUMN "severidade" TYPE "Severidade" USING "severidade"::"Severidade",
  ALTER COLUMN "origem" TYPE "OrigemAchado" USING "origem"::"OrigemAchado",
  ALTER COLUMN "status" DROP DEFAULT,
  ALTER COLUMN "status" TYPE "StatusTratamento" USING "status"::"StatusTratamento",
  ALTER COLUMN "status" SET DEFAULT 'ABERTO';
ALTER TABLE "AcaoAchado"
  ALTER COLUMN "tipo" TYPE "TipoAcao" USING "tipo"::"TipoAcao";

-- 4. Regras recriadas, iguais às anteriores.
ALTER TABLE "Achado" ADD CONSTRAINT "Achado_encerramento" CHECK (
  ("status" = 'ENCERRADO' AND "encerradoEm" IS NOT NULL AND "conclusao" IS NOT NULL)
  OR ("status" <> 'ENCERRADO' AND "encerradoEm" IS NULL)
);
CREATE UNIQUE INDEX "Achado_vencimento_aberto_key" ON "Achado"("controleId") WHERE "origem" = 'VENCIMENTO' AND "status" <> 'ENCERRADO';
