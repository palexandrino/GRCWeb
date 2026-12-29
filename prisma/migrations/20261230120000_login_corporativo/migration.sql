-- Login corporativo (SSO): de onde vem a conta e o identificador imutável no provedor
-- LOCAL = e-mail e senha no GRCWeb; ENTRA = Microsoft Entra ID; GOOGLE = Google Workspace
ALTER TABLE "Usuario"
  ADD COLUMN "origem" TEXT NOT NULL DEFAULT 'LOCAL',
  ADD COLUMN "idExterno" TEXT;

-- Uma conta do provedor corresponde a um único usuário do GRCWeb
CREATE UNIQUE INDEX "Usuario_origem_idExterno_key" ON "Usuario"("origem", "idExterno");
