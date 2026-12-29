# Exceções de segurança

Achados conhecidos que ainda não foram corrigidos, com justificativa, risco e prazo. Um achado de severidade alta ou crítica não fica aqui por mais de 30 dias.

| ID | Data | Achado | Severidade | Justificativa | Mitigação até a correção | Prazo |
| --- | --- | --- | --- | --- | --- | --- |
| E1 | 2026-12-29 | MFA opcional (`mfaAtivo` começa falso) | Média | A ativação obrigatória muda o fluxo de login e precisa de teste | Limite de tentativas no login; administradores devem ativar o MFA em Configurações > Segurança | PR4 (v0.4.0) |
| E2 | 2026-12-29 | Trilha de auditoria mutável e sem hash encadeado | Média | Exige migração de banco e trigger, junto com a troca do Prisma | Exportar os logs para destino só de escrita (SIEM ou armazenamento imutável), como já diz o SECURITY.md | PR4 (v0.4.0) |
| E4 | 2026-12-29 | Rotas de escrita sem checagem explícita de origem (CSRF) | Baixa | Cookie SameSite=Lax e corpo JSON já barram o cenário comum | Sem formulários HTML de escrita fora do NextAuth, que tem token CSRF próprio | PR4 (v0.4.0) |
| E5 | 2026-12-29 | Limite de tentativas em memória (vale por instância) | Baixa | Implantação de referência com uma instância | Troca para armazenamento compartilhado antes de escalar horizontalmente | Sem data |

## Decisões registradas

| Data | Decisão | Motivo |
| --- | --- | --- |
| 2026-12-29 | Exceção E3 encerrada: testes automatizados | Vitest com testes unitários (cripto, validação, TOTP, rate limit, escape de HTML) e de integração contra PostgreSQL real no CI (segregação de funções, revisões simultâneas, autoaprovação, revogação de sessão e papéis). Teste de mutação manual: remover a checagem de segregação quebra 2 testes. |
| 2026-12-29 | Prisma 5.22 → 7.10.1, com overrides de `effect` (3.22.6) e `mysql2` (3.26.1) | O CLI do Prisma 7.10.1 traz `effect` 3.20.0 (ReDoS, GHSA-7589-6fvf-x4pw) e `mysql2` 3.24.4 (SQL injection em modo NO_BACKSLASH_ESCAPES), ambos de severidade alta. As versões fixadas são da mesma versão principal e corrigem as falhas; o mesmo foi feito no GovernorWeb. Remover os overrides na migração para o Prisma 8. |
| 2026-12-29 | Dependabot não propõe TypeScript 7 nem ESLint 10 | O `eslint-config-next` 16.5 ainda não suporta essas versões principais (a PR agrupada #12 quebrou o CI). A troca é decisão manual. |
| 2026-12-29 | Lint com `--max-warnings=0` e `no-explicit-any` como erro | Os 33 avisos herdados foram corrigidos com tipos reais; aviso que não quebra o CI vira dívida silenciosa. |
| 2026-12-29 | Tag GCM fixada em 16 bytes em `src/lib/cripto.ts` | Achado bloqueante do Semgrep no primeiro CI com a regra. Corrigido no mesmo PR, com teste manual de ida e volta, recusa de tag truncada e leitura de valor legado. |
| 2026-12-29 | Removido `src/lib/report-generator.ts` | Código morto: nenhuma tela o importava e o relatório PDF é gerado em `src/app/(painel)/controles/page.tsx`. |
