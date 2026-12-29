# Exceções de segurança

Achados conhecidos que ainda não foram corrigidos, com justificativa, risco e prazo. Um achado de severidade alta ou crítica não fica aqui por mais de 30 dias.

| ID | Data | Achado | Severidade | Justificativa | Mitigação até a correção | Prazo |
| --- | --- | --- | --- | --- | --- | --- |
| E1 | 2026-12-29 | MFA opcional (`mfaAtivo` começa falso) | Média | A ativação obrigatória muda o fluxo de login e precisa de teste | Limite de tentativas no login; administradores devem ativar o MFA em Configurações > Segurança | PR4 (v0.4.0) |
| E2 | 2026-12-29 | Trilha de auditoria mutável e sem hash encadeado | Média | Exige migração de banco e trigger, junto com a troca do Prisma | Exportar os logs para destino só de escrita (SIEM ou armazenamento imutável), como já diz o SECURITY.md | PR4 (v0.4.0) |
| E3 | 2026-12-29 | Prisma 5.22 (versão principal antiga) e sem testes automatizados | Baixa | A migração para o Prisma 7 e a criação dos testes vêm em PRs separados para facilitar a revisão | Sem vulnerabilidade conhecida no `npm audit`; CI com lint, typecheck e build | PR2 e PR3 |
| E4 | 2026-12-29 | Rotas de escrita sem checagem explícita de origem (CSRF) | Baixa | Cookie SameSite=Lax e corpo JSON já barram o cenário comum | Sem formulários HTML de escrita fora do NextAuth, que tem token CSRF próprio | PR4 (v0.4.0) |
| E5 | 2026-12-29 | Limite de tentativas em memória (vale por instância) | Baixa | Implantação de referência com uma instância | Troca para armazenamento compartilhado antes de escalar horizontalmente | Sem data |

## Decisões registradas

| Data | Decisão | Motivo |
| --- | --- | --- |
| 2026-12-29 | Lint com `--max-warnings=0` e `no-explicit-any` como erro | Os 33 avisos herdados foram corrigidos com tipos reais; aviso que não quebra o CI vira dívida silenciosa. |
| 2026-12-29 | Tag GCM fixada em 16 bytes em `src/lib/cripto.ts` | Achado bloqueante do Semgrep no primeiro CI com a regra. Corrigido no mesmo PR, com teste manual de ida e volta, recusa de tag truncada e leitura de valor legado. |
| 2026-12-29 | Removido `src/lib/report-generator.ts` | Código morto: nenhuma tela o importava e o relatório PDF é gerado em `src/app/(painel)/controles/page.tsx`. |
