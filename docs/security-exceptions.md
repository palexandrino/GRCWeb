# Exceções de segurança

Achados conhecidos que ainda não foram corrigidos, com justificativa, risco e prazo. Um achado de severidade alta ou crítica não fica aqui por mais de 30 dias.

| ID | Data | Achado | Severidade | Justificativa | Mitigação até a correção | Prazo |
| --- | --- | --- | --- | --- | --- | --- |
| E6 | 2026-12-29 | Cadeia de auditoria sem âncora externa: a role dona do banco poderia reescrever a tabela e recalcular os hashes | Baixa | A âncora depende de armazenamento imutável fora do banco | O painel mostra o último hash para registro manual; a aplicação não usa a role dona em produção | Sem data |
| E5 | 2026-12-29 | Limite de tentativas em memória (vale por instância) | Baixa | Implantação de referência com uma instância | Troca para armazenamento compartilhado antes de escalar horizontalmente | Sem data |

## Decisões registradas

| Data | Decisão | Motivo |
| --- | --- | --- |
| 2026-12-31 | Independência do teste comparada pelo e-mail do responsável | O controle guarda o responsável como e-mail, não como usuário. Um responsável com dois e-mails diferentes poderia testar o próprio controle; o risco é aceito porque o perfil de testador é restrito a AUDITOR e ADMIN e cada teste registra o autor na trilha encadeada. |
| 2026-12-31 | Rotina de vencimento abre achado só para controles já vencidos | Controle "a vencer" ainda está no prazo; abrir achado antes do vencimento geraria ruído. O alerta por e-mail continua avisando 7 dias antes. |
| 2026-12-30 | `minimatch` 11.0.25 fixado por override (GHSA-p9q2-3w37-w9wr, média, só desenvolvimento) | Achado do OSV-Scanner no `@typescript-eslint/typescript-estree`. A versão corrigida tem menos de 7 dias, mas correção de segurança dispensa o cooldown (como nas atualizações de segurança do Dependabot); foi fixada a primeira versão corrigida, não a mais nova. Remover o override quando o `typescript-eslint` trouxer a versão corrigida. |
| 2026-12-30 | Aceite de risco reaproveita `EVIDENCIA_AUTOAPROVACAO` | Equipes de uma pessoa só precisam aceitar riscos que elas mesmas registraram. Uma variável única evita ligar a autoaprovação de evidências sem perceber que o aceite também fica liberado (e vice-versa); cada uso vai para o log como `AUTOAPROVACAO_ACEITE_RISCO`. |
| 2026-12-30 | Exclusão de risco apaga aceites, mas não o rastro | O ADMIN pode excluir um risco cadastrado por engano; os aceites saem junto (cascata), mas a trilha encadeada guarda a criação, os aceites e a exclusão. |
| 2026-12-30 | MFA do Entra aceito só com evidência | O token v2 do Entra nem sempre traz `amr`; por isso o login conta como MFA apenas com `mfa` no `amr` ou quando o administrador declara `SSO_ENTRA_MFA_GARANTIDO=true` (acesso condicional exigindo MFA). Sem isso, o usuário ativa o TOTP do GRCWeb. Google sempre exige o TOTP. |
| 2026-12-30 | Desligamento pelo SSO vale no próximo login | O GRCWeb não consulta o diretório a cada requisição (seria preciso permissão de leitura no Graph). A sessão dura no máximo 8 horas; para corte imediato, o administrador exclui o usuário no GRCWeb. |
| 2026-12-29 | Exceção E1 encerrada: MFA obrigatório para todos os perfis | Sem MFA ativo, o proxy só abre a tela de ativação e `exigirSessao` devolve 403 (`MFA_OBRIGATORIO`). O usuário não desativa o próprio MFA; o administrador redefine. Coberto por testes de banco. |
| 2026-12-29 | Exceção E2 encerrada: trilha append-only com hash encadeado | Triggers recusam UPDATE, DELETE e TRUNCATE (exceto desvincular usuário excluído, com o autor preservado em `ator`); `log_atividade_verificar()` aponta a primeira linha alterada. Testado inclusive com adulteração por superusuário. Âncora externa: E6. |
| 2026-12-29 | Exceção E4 encerrada: checagem de origem nas rotas de escrita | `Origin` precisa ser a própria aplicação e `Sec-Fetch-Site`, quando enviado, `same-origin`. NextAuth (token CSRF próprio) e cron (segredo no cabeçalho) ficam isentos. |
| 2026-12-29 | Exceção E3 encerrada: testes automatizados | Vitest com testes unitários (cripto, validação, TOTP, rate limit, escape de HTML) e de integração contra PostgreSQL real no CI (segregação de funções, revisões simultâneas, autoaprovação, revogação de sessão e papéis). Teste de mutação manual: remover a checagem de segregação quebra 2 testes. |
| 2026-12-29 | Prisma 5.22 → 7.10.1, com overrides de `effect` (3.22.6) e `mysql2` (3.26.1) | O CLI do Prisma 7.10.1 traz `effect` 3.20.0 (ReDoS, GHSA-7589-6fvf-x4pw) e `mysql2` 3.24.4 (SQL injection em modo NO_BACKSLASH_ESCAPES), ambos de severidade alta. As versões fixadas são da mesma versão principal e corrigem as falhas; o mesmo foi feito no GovernorWeb. Remover os overrides na migração para o Prisma 8. |
| 2026-12-29 | Dependabot não propõe TypeScript 7 nem ESLint 10 | O `eslint-config-next` 16.5 ainda não suporta essas versões principais (a PR agrupada #12 quebrou o CI). A troca é decisão manual. |
| 2026-12-29 | Lint com `--max-warnings=0` e `no-explicit-any` como erro | Os 33 avisos herdados foram corrigidos com tipos reais; aviso que não quebra o CI vira dívida silenciosa. |
| 2026-12-29 | Tag GCM fixada em 16 bytes em `src/lib/cripto.ts` | Achado bloqueante do Semgrep no primeiro CI com a regra. Corrigido no mesmo PR, com teste manual de ida e volta, recusa de tag truncada e leitura de valor legado. |
| 2026-12-29 | Removido `src/lib/report-generator.ts` | Código morto: nenhuma tela o importava e o relatório PDF é gerado em `src/app/(painel)/controles/page.tsx`. |
