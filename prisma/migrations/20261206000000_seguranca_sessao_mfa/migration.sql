-- Proteção contra reutilização de código TOTP e revogação de sessões
ALTER TABLE "Usuario" ADD COLUMN "mfaUltimoPasso" INTEGER;
ALTER TABLE "Usuario" ADD COLUMN "credenciaisAlteradasEm" TIMESTAMP(3);
