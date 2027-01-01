# Modelo de ameaças

Análise STRIDE das fronteiras de confiança do GRCWeb. Atualize este arquivo sempre que uma mudança criar ou alterar uma fronteira. Os controles citados estão detalhados no [SECURITY.md](../SECURITY.md).

## Ativos

| Ativo | Por que importa |
| --- | --- |
| Evidências de auditoria (arquivos e metadados) | Documentos internos e prints de configuração; vazamento expõe a empresa, adulteração vira fraude de conformidade |
| Mapa de controles, normas e requisitos | Mostra onde a empresa é fraca e o que já foi testado |
| Contas, papéis e segundo fator (TOTP) | Quem aprova evidência e quem administra o sistema |
| Trilha de auditoria (`LogAtividade`) | Prova de quem fez o quê; base do não-repúdio |
| Segredos da aplicação (`NEXTAUTH_SECRET`, `APP_ENCRYPTION_KEY`, SMTP, `CRON_SECRET`) | Permitem forjar sessão, decifrar MFA ou disparar e-mails |

## Fronteiras de confiança

1. Navegador do usuário → aplicação Next.js (páginas e rotas de API)
2. Aplicação → PostgreSQL
3. Aplicação → armazenamento de evidências (disco fora de `public/`)
4. Agendador externo → rota de cron
5. Aplicação → servidor SMTP
6. Repositório e CI → pacote publicado (cadeia de suprimentos)
7. Provedor de identidade (Entra ID, Google) → callback do login corporativo

## Análise STRIDE

| # | Fronteira | Ameaça | Categoria | Mitigação | Estado |
| --- | --- | --- | --- | --- | --- |
| T1 | 1 | Força bruta ou credential stuffing no login | Spoofing | bcrypt custo 12, senha de 12+ caracteres, limite por IP e por conta, tempo de resposta constante | Implementado |
| T2 | 1 | Conta tomada sem segundo fator | Spoofing | TOTP obrigatório para todos os perfis, com bloqueio de reuso e códigos de recuperação de uso único | Implementado e testado |
| T3 | 1 | Sessão continua válida após troca de senha, reset de MFA ou rebaixamento | Spoofing / Elevation | `exigirSessao()` relê usuário e papel no banco e revoga tokens emitidos antes de `credenciaisAlteradasEm` | Implementado |
| T4 | 1 | Usuário comum chama rota de auditor ou admin (quebra de controle de acesso) | Elevation | `exigirSessao(req, papeis)` em toda rota; proxy como segunda barreira; matriz de permissões no SECURITY.md | Implementado e testado (`src/test/revisao.db.test.ts`) |
| T5 | 1 | Quem envia a evidência também aprova | Tampering / Repudiation | Segregação de funções na revisão; troca de status condicional; autoaprovação só com variável explícita e registrada no log | Implementado e testado, inclusive revisões simultâneas |
| T6 | 1 | XSS no painel ou nos e-mails | Tampering | CSP com nonce, React escapa saída, conteúdo escapado antes do HTML do e-mail | Implementado |
| T7 | 1 | CSRF em rota de escrita | Tampering | Cookie SameSite=Lax, corpo JSON e checagem de `Origin`/`Sec-Fetch-Site` no proxy para toda rota de escrita | Implementado e testado |
| T8 | 1 / 3 | Upload malicioso (tipo falso, arquivo enorme, path traversal) | Tampering / DoS | Lista de extensões, magic bytes, limite de 20 MB, nome interno aleatório, entrega só por rota autenticada com `nosniff` | Implementado |
| T9 | 2 | SQL injection | Tampering | Prisma parametrizado; nenhum `$queryRawUnsafe` ou `$executeRawUnsafe` no código | Implementado |
| T10 | 2 | Alteração ou apagamento da trilha de auditoria | Repudiation | Append-only por trigger, hash SHA-256 encadeado, data do relógio do banco e verificação de integridade. Âncora externa: ver E6 | Implementado e testado |
| T11 | 4 | Disparo indevido da rota de cron | Spoofing | Segredo no cabeçalho `Authorization`, comparado em tempo constante | Implementado |
| T12 | 5 | Senha do SMTP vazada ou e-mail sem TLS | Information disclosure | Senha cifrada com AES-256-GCM e nunca devolvida ao navegador; envio exige TLS | Implementado |
| T13 | todas | Segredo, senha ou token em log ou mensagem de erro | Information disclosure | Mensagens genéricas ao cliente; detalhe só no log do servidor, sem segredo | Implementado |
| T14 | 6 | Dependência ou action comprometida | Tampering | Actions fixadas por SHA, `npm ci --ignore-scripts`, cooldown de 7 dias no Dependabot, npm audit, OSV, Trivy, Semgrep, CodeQL, gitleaks e SBOM | Implementado |
| T15 | 7 | Conta de outro tenant ou de domínio não autorizado entra pelo SSO | Spoofing | Entra: `tid` precisa ser o tenant configurado (`common`/`organizations` recusados) e grupo de acesso opcional. Google: `email_verified` e `hd` do Workspace permitido. PKCE, state e nonce no fluxo OIDC | Implementado e testado |
| T16 | 7 | Tomada de conta local por vínculo automático de e-mail | Spoofing / Elevation | Vínculo só com identidade validada (tenant fixo ou e-mail verificado do domínio); conta já ligada a um provedor não é ligada a outro; após o vínculo, o login por senha é recusado e as sessões antigas encerradas | Implementado e testado |
| T17 | 7 | Perfil elevado mantido depois de sair do grupo no diretório | Elevation | Perfil relido dos grupos a cada login; mudança encerra as sessões (`credenciaisAlteradasEm`); sessão dura no máximo 8 horas | Implementado e testado |
| T18 | 1 | Quem registra o risco também aprova o aceite dele | Tampering / Repudiation | Só ADMIN aceita; criador do risco bloqueado (autoaprovação só com variável explícita e registrada no log); um aceite vigente por vez | Implementado e testado (`src/test/riscos.db.test.ts`) |
| T19 | 1 / 2 | Aceite de risco "eterno" ou apagado para esconder a decisão | Repudiation | Validade máxima de 365 dias; vencido aparece no painel e no alerta; revogação não apaga, guarda motivo e autor; toda decisão na trilha encadeada | Implementado e testado |
| T21 | 1 | Dono do controle registra teste aprovado do próprio controle | Tampering / Repudiation | Independência: testador não pode ser o responsável do controle (autoaprovação só com variável explícita e registrada) | Implementado e testado (`src/test/achados.db.test.ts`) |
| T22 | 1 / 2 | Teste reprovado reescrito como aprovado depois do fato | Tampering / Repudiation | Trigger no banco recusa UPDATE e DELETE em `TesteControle` (só a cascata do controle excluído passa); a API não tem rota de edição | Implementado e testado |
| T23 | 1 | Achado encerrado sem correção efetiva, ou pelo próprio responsável | Tampering / Repudiation | Encerramento exige plano com todas as ações concluídas (conferido de novo dentro da transação), verificação de eficácia descrita e encerrador diferente do responsável; CHECK no banco exige data e conclusão | Implementado e testado |
| T24 | 1 / 2 | Achado de auditoria apagado para esconder o problema | Repudiation | Achados de teste e de vencimento não podem ser excluídos, só encerrados; exclusão de achado manual só por ADMIN e registrada na trilha | Implementado e testado |
| T20 | 1 / 2 | Residual informado menor que o real ou maior que o inerente para maquiar o mapa | Tampering | Residual não pode passar do inerente (Zod, API com valores do banco e CHECK); reavaliações registradas no log com antes e depois | Implementado e testado |
| T25 | 1 / 8 | Integração com o GovernorWeb usada para SSRF, vazamento do token, evidência forjada, apagada ou desatualizada, ou desvio escondido | Spoofing / Information disclosure / Tampering / Repudiation | URL só do ambiente (`GOVERNORWEB_URL`), nunca do banco ou do painel; HTTPS obrigatório (HTTP só localhost fora de produção), sem usuário, senha ou parâmetros, montada pela origem e conferida (sem referência relativa); sem seguir redirecionamento, tempo limite de 15 s, resposta de no máximo 1 MB lida com limite e validada por esquema; token só leitura do GovernorWeb cifrado com AES-256-GCM, nunca devolvido nem registrado (só o prefixo); organização do GovernorWeb fixada na primeira sincronização (token de outro ambiente para tudo até ser cadastrado de novo); hash de cada métrica conferido na chegada e JSON bruto guardado na leitura (recalcula o hash depois; não prova a origem, que é o GovernorWeb da URL configurada); mensagens de erro próprias, nunca o corpo da resposta; cron só com `CRON_SECRET` no cabeçalho; sincronização manual só para ADMIN, com limite global; mapeamento só para AUDITOR/ADMIN e só com métrica do catálogo sincronizado; leitura sem UPDATE, DELETE ou TRUNCATE (trigger), e remover mapeamento só desativa (o histórico sai só com a exclusão do controle, por ADMIN); indeterminada, campo ausente, dado com mais de 72 horas ou métrica ausente contam como desvio; leitura com mais de 48 horas aparece como desatualizada e entra na divergência; aviso quando a versão do catálogo muda; no máximo um achado de métrica aberto por mapeamento (índice único parcial); fechar o achado continua manual. Revisões de acesso (v0.10.0): só os campos agregados da versão 1 (esquema estrito, números e datas coerentes, até 4 KB), hash conferido na chegada, texto externo sem caracteres de controle ou de direção e JSON em ASCII no arquivo; evidência sempre *Em análise*, em nome do ADMIN que cadastrou o token (que não a aprova, pela segregação de funções); só revisões mais novas que a última importada, prazo contado do encerramento e revisão antiga sem substituir a mais nova aprovada; uma por revisão e controle (índice único), registro da importação sem UPDATE, DELETE ou TRUNCATE (salvo a exclusão do controle e da evidência) e no máximo 20 por sincronização. Risco residual: o GRCWeb confia no GovernorWeb que a URL indica; o resumo da revisão não traz a decisão de cada conta (fica no GovernorWeb, que exporta em CSV) | v0.9.0 / v0.10.0 |
