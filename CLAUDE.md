# GRCWeb — contexto do projeto

Plataforma open source (licença MIT) de Governança, Risco e Compliance: normas, requisitos, controles, evidências com fluxo de aprovação e segregação de funções, trilha de auditoria e relatórios. Projeto pessoal de portfólio de Patrick Figueiredo Alexandrino, irmão do GovernorWeb (palexandrino/GovernorWeb).

Divisão de papéis: o **GovernorWeb mede** (coleta somente leitura de identidades, acessos e postura de nuvem) e o **GRCWeb julga** (controles, evidências, testes, auditoria). Conectores e revisões de acesso ficam no GovernorWeb; o GRCWeb recebe as métricas dele como evidência de controle (Fase 3 do roadmap).

## Regras inegociáveis

1. **MFA obrigatório para todos os perfis:** `exigirSessao` recusa quem não ativou o MFA; só as rotas de ativação do MFA e de troca de senha usam `{ permitirSemMfa: true }`.
2. **Toda rota de API chama `exigirSessao(req, papeis)`** (`src/lib/sessao.ts`) e valida a entrada com Zod (`src/lib/validacao.ts`). O proxy (`src/proxy.ts`) é só a segunda barreira. Exceções intencionais: a rota de cron (segredo no `Authorization`) e o `GET /api/admin/config` (branding público).
3. **Segregação de funções:** quem envia uma evidência não a aprova. Autoaprovação só com `EVIDENCIA_AUTOAPROVACAO=true`, e cada uso vai para o log.
4. **Toda escrita relevante gera registro em `LogAtividade`**, que é append-only com hash encadeado (o banco recusa UPDATE e DELETE; nunca tente apagar ou corrigir um registro). Nada de detalhe sensível (senha, token, conteúdo de evidência) no log ou na mensagem de erro.
5. **Evidências** ficam fora de `public/`, saem só pela rota autenticada e passam por validação de extensão, magic bytes e tamanho.
6. **Segredos** só em variáveis de ambiente. Semente do MFA e senha do SMTP cifradas com `APP_ENCRYPTION_KEY` (`src/lib/cripto.ts`).
7. **Sem dados reais de empregador** em código, testes, seeds, prints ou commits. Exemplos com empresa e pessoas fictícias.
8. **Lint sem aviso** (`--max-warnings=0`) e sem `any`: tipos vêm do Prisma, do Zod ou de tipos locais.

## Stack

| Camada | Escolha |
| --- | --- |
| Web | Next.js 16 (App Router), React 19, TypeScript strict, Tailwind 4 |
| Autenticação | NextAuth v4: credenciais com bcrypt + TOTP (otplib) e códigos de recuperação; SSO OIDC com Entra ID e Google (`src/lib/sso.ts`, `docs/sso.md`) |
| Banco | PostgreSQL, Prisma 7 (gerador `prisma-client` em `src/generated/prisma`, adaptador `@prisma/adapter-pg`, configuração em `prisma.config.ts`). O salto para o Prisma 8 é feito junto com o GovernorWeb |
| Relatórios | jsPDF + jspdf-autotable, Chart.js |
| E-mail | nodemailer via `src/lib/email.ts` (alertas de vencimento e aviso de revisão de evidência) |
| Testes | Vitest: `npm test` (unitários) e `npm run test:db` (PostgreSQL real, banco descartável) |
| CI | GitHub Actions: lint, typecheck, build, npm audit, Semgrep, gitleaks, Trivy, SBOM, CodeQL, OSV-Scanner e Scorecard; Dependabot com cooldown |

## Pendências de segurança

Ver `docs/security-exceptions.md` (E5 e E6) e `docs/threat-model.md`.

## Como trabalhar neste repositório

- Blocos pequenos e incrementais. Antes de cada bloco, dizer o que vai fazer e quais arquivos vai tocar; depois, o que mudou e como testar.
- Testes, achados e linha do tempo: regras puras em `src/lib/achados.ts` (usado também pelas telas, sem Prisma); a rotina de vencimento fica em `src/lib/achados-rotina.ts`. `TesteControle` é imutável por trigger: correção é um novo teste.
- Riscos: regras de nível, residual e validade do aceite ficam em `src/lib/riscos.ts` (fonte única para API, tela e alertas).
- Auditor externo (v0.14.0): o papel `AUDITOR_EXTERNO` fica **fora** de `LEITURA` e de `GESTAO` e nunca entra neles. Rotas internas o recusam por padrão; o portal usa `exigirAuditorExterno` (`src/lib/auditoria-externa-servidor.ts`), que confere acesso ativo, auditoria aberta e janela a cada requisição e filtra tudo pelo escopo. Para saber se é gestão, use `GESTAO.includes(role)`, nunca `role !== "USER"`.
- Biblioteca de frameworks (v0.16.0): catálogo em `src/lib/biblioteca/` (só atos oficiais, sem direito autoral). Requisito de norma da biblioteca não muda à mão: o banco recusa (GR005) fora de `adicionarFramework`/`atualizarFramework`, que ligam `grcweb.biblioteca` com `set_config(..., true)` dentro da transação. Nova redação: mude o catálogo e a versão, nunca a chave de um requisito.
- Telas: confirmação e avisos pelo `useDialogo()` (`src/components/Dialogo.tsx`), nunca `confirm()`/`alert()`; listas com `usePaginacao` (`src/components/Paginacao.tsx`).
- Toda regra de acesso nova ganha teste em `src/test/*.db.test.ts` (sessão simulada com `vi.mock("next-auth/jwt")`), inclusive o caso negativo.
- Sempre incluir os comandos necessários (npm, Prisma). Depois de mudar o schema: `npx prisma migrate dev` e `npx prisma generate`.
- Código modular e tipado, com comentários em português onde a lógica não for óbvia.
- Commits pequenos, mensagem em português, no padrão `tipo: descrição`.
- O autor publica pelo GitHub Desktop ou pelo navegador (branch, PR, merge). Não fazer push nem criar repositório remoto a partir do workspace.
