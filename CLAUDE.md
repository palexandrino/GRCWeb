# GRCWeb — contexto do projeto

Plataforma open source (licença MIT) de Governança, Risco e Compliance: normas, requisitos, controles, evidências com fluxo de aprovação e segregação de funções, trilha de auditoria e relatórios. Projeto pessoal de portfólio de Patrick Figueiredo Alexandrino, irmão do GovernorWeb (palexandrino/GovernorWeb).

Divisão de papéis: o **GovernorWeb mede** (coleta somente leitura de identidades, acessos e postura de nuvem) e o **GRCWeb julga** (controles, evidências, testes, auditoria). Conectores e revisões de acesso ficam no GovernorWeb; o GRCWeb recebe as métricas dele como evidência de controle (Fase 3 do roadmap).

## Regras inegociáveis

1. **Toda rota de API chama `exigirSessao(req, papeis)`** (`src/lib/sessao.ts`) e valida a entrada com Zod (`src/lib/validacao.ts`). O proxy (`src/proxy.ts`) é só a segunda barreira. Exceções intencionais: a rota de cron (segredo no `Authorization`) e o `GET /api/admin/config` (branding público).
2. **Segregação de funções:** quem envia uma evidência não a aprova. Autoaprovação só com `EVIDENCIA_AUTOAPROVACAO=true`, e cada uso vai para o log.
3. **Toda escrita relevante gera registro em `LogAtividade`.** Nada de detalhe sensível (senha, token, conteúdo de evidência) no log ou na mensagem de erro.
4. **Evidências** ficam fora de `public/`, saem só pela rota autenticada e passam por validação de extensão, magic bytes e tamanho.
5. **Segredos** só em variáveis de ambiente. Semente do MFA e senha do SMTP cifradas com `APP_ENCRYPTION_KEY` (`src/lib/cripto.ts`).
6. **Sem dados reais de empregador** em código, testes, seeds, prints ou commits. Exemplos com empresa e pessoas fictícias.
7. **Lint sem aviso** (`--max-warnings=0`) e sem `any`: tipos vêm do Prisma, do Zod ou de tipos locais.

## Stack

| Camada | Escolha |
| --- | --- |
| Web | Next.js 16 (App Router), React 19, TypeScript strict, Tailwind 4 |
| Autenticação | NextAuth v4 (credenciais com bcrypt) + TOTP (otplib) e códigos de recuperação |
| Banco | PostgreSQL, Prisma 7 (gerador `prisma-client` em `src/generated/prisma`, adaptador `@prisma/adapter-pg`, configuração em `prisma.config.ts`). O salto para o Prisma 8 é feito junto com o GovernorWeb |
| Relatórios | jsPDF + jspdf-autotable, Chart.js |
| E-mail | nodemailer (alertas de vencimento via rota de cron) |
| Testes | Vitest: `npm test` (unitários) e `npm run test:db` (PostgreSQL real, banco descartável) |
| CI | GitHub Actions: lint, typecheck, build, npm audit, Semgrep, gitleaks, Trivy, SBOM, CodeQL, OSV-Scanner e Scorecard; Dependabot com cooldown |

## Pendências de segurança

Ver `docs/security-exceptions.md` (E1 a E5) e `docs/threat-model.md`. Plano: PR4 MFA obrigatório, auditoria append-only com hash encadeado, Dockerfile e checagem de origem (v0.4.0).

## Como trabalhar neste repositório

- Blocos pequenos e incrementais. Antes de cada bloco, dizer o que vai fazer e quais arquivos vai tocar; depois, o que mudou e como testar.
- Toda regra de acesso nova ganha teste em `src/test/*.db.test.ts` (sessão simulada com `vi.mock("next-auth/jwt")`), inclusive o caso negativo.
- Sempre incluir os comandos necessários (npm, Prisma). Depois de mudar o schema: `npx prisma migrate dev` e `npx prisma generate`.
- Código modular e tipado, com comentários em português onde a lógica não for óbvia.
- Commits pequenos, mensagem em português, no padrão `tipo: descrição`.
- O autor publica pelo GitHub Desktop ou pelo navegador (branch, PR, merge). Não fazer push nem criar repositório remoto a partir do workspace.
