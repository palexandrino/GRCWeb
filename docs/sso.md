# Login corporativo (SSO)

O GRCWeb aceita login com Microsoft Entra ID e Google Workspace (OIDC), além de e-mail e senha. Cada provedor só aparece na tela de login quando as variáveis dele estão preenchidas.

## Regras

| Tema | Entra ID | Google Workspace |
| --- | --- | --- |
| Quem entra | Só contas do tenant configurado (`tid`), opcionalmente só do grupo `SSO_GRUPO_ACESSO` | Só e-mail verificado; com `SSO_DOMINIOS_PERMITIDOS`, só contas do Workspace desses domínios (contas pessoais não têm `hd`) |
| Perfil | Definido pelos grupos a cada login: `SSO_GRUPO_ADMIN` → ADMIN, `SSO_GRUPO_AUDITOR` → AUDITOR, demais → USER. Mudança de perfil encerra as sessões antigas | Definido no GRCWeb (conta nova entra como USER); o Google não envia grupos no token |
| MFA | Cumprido pelo provedor quando o token traz `mfa` no claim `amr` ou quando `SSO_ENTRA_MFA_GARANTIDO=true`. Senão, o usuário ativa o TOTP do GRCWeb | Sempre o TOTP do GRCWeb |
| Desligamento | Conta desativada no Entra não consegue mais entrar; a sessão aberta dura no máximo 8 horas | Idem, no Google Admin |

Conta local com o mesmo e-mail é vinculada no primeiro login SSO e, a partir daí, **não entra mais por senha** (o login por senha responde que a conta usa o login corporativo). Uma conta já vinculada a um provedor não é vinculada a outro.

Todos os eventos vão para a trilha de auditoria: `SSO_LOGIN`, `SSO_CONTA_CRIADA`, `SSO_CONTA_VINCULADA`, `SSO_PERFIL_ATUALIZADO`, `SSO_NEGADO` e `LOGIN_SSO_EXIGIDO`.

## Microsoft Entra ID

1. **Entra ID > Registros de aplicativo > Novo registro.** Tipo de conta: *somente este diretório*. URI de redirecionamento (Web): `https://<seu-dominio>/api/auth/callback/azure-ad`.
2. **Certificados e segredos:** crie um segredo do cliente e guarde o valor em cofre. O GRCWeb não pede nenhuma permissão de API além de `openid`, `profile` e `email`.
3. **Configuração de token > Adicionar declaração de grupos:** marque *Grupos atribuídos ao aplicativo* e emita como *ID do grupo* no token de ID. Assim o token traz só os grupos relevantes e não estoura o limite de grupos.
4. **Aplicativos empresariais > (o app) > Usuários e grupos:** atribua os grupos de ADMIN, AUDITOR e acesso. Em *Propriedades*, marque *Atribuição necessária* para que só os grupos atribuídos consigam entrar.
5. **Acesso condicional (recomendado):** exija MFA para o aplicativo e defina `SSO_ENTRA_MFA_GARANTIDO=true`.
6. Preencha no `.env`: `AZURE_AD_CLIENT_ID`, `AZURE_AD_CLIENT_SECRET`, `AZURE_AD_TENANT_ID` (o GUID do tenant; `common` e `organizations` são recusados) e os Object IDs em `SSO_GRUPO_ADMIN`, `SSO_GRUPO_AUDITOR` e, se quiser, `SSO_GRUPO_ACESSO`.

## Google Workspace

1. **Google Cloud Console > APIs e serviços > Tela de permissão OAuth:** tipo *Interno* (só usuários da organização).
2. **Credenciais > Criar ID do cliente OAuth** (aplicativo da Web). URI de redirecionamento: `https://<seu-dominio>/api/auth/callback/google`.
3. Preencha `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` e `SSO_DOMINIOS_PERMITIDOS` (ex.: `empresa.com.br`).
4. Defina o perfil de cada pessoa em **Admin > Usuários** depois do primeiro login.

## Como revogar

- Entra ID: exclua o segredo do cliente ou o registro do aplicativo, ou remova a atribuição do grupo.
- Google: exclua o ID do cliente OAuth.
- No GRCWeb: apague as variáveis do provedor e reinicie; contas SSO existentes ficam sem login até o administrador redefinir (excluir e recriar como conta local).
