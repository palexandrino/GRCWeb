# Segurança do GRCWeb

## Como reportar uma vulnerabilidade

Não abra uma issue pública. Reporte de forma privada:

1. Formulário privado do GitHub: https://github.com/palexandrino/GRCWeb/security/advisories/new
2. Se não puder usar o GitHub, contato pelo LinkedIn: https://www.linkedin.com/in/pfalexandrino

A resposta inicial sai em até 5 dias úteis. Depois da correção, a falha é divulgada num security advisory, com crédito a quem reportou (se quiser).

## O que o sistema protege

O GRCWeb guarda evidências de auditoria (documentos internos, prints de configuração, relatórios), o mapa de controles da empresa e as contas dos usuários. Os riscos principais são: acesso não autorizado às evidências, alteração indevida de controles e evidências (fraude de conformidade), tomada de conta e vazamento de segredos.

## Controles implementados

| Área | Controle | Onde |
| --- | --- | --- |
| Autenticação | Senhas com bcrypt (custo 12) e política de 12+ caracteres | `src/lib/auth.ts`, `src/lib/validacao.ts` |
| Autenticação | MFA TOTP obrigatório para todos os perfis: sem segundo fator ativo, só a tela de ativação abre e as APIs respondem 403. O próprio usuário não desativa; o administrador redefine | `src/lib/sessao.ts`, `src/proxy.ts` |
| Autenticação | MFA TOTP com tolerância de ±30 s e bloqueio de reuso do mesmo código | `src/lib/totp.ts` |
| Autenticação | Códigos de recuperação de uso único, guardados só como hash e consumidos de forma atômica | `src/lib/auth.ts` |
| Autenticação | Limite de tentativas por IP e por conta no login, no MFA e na troca de senha | `src/lib/rate-limit.ts` |
| Autenticação | Tempo de resposta igual para e-mail existente e inexistente (sem enumeração de contas) | `src/lib/auth.ts` |
| Login corporativo | OIDC com Entra ID (tenant fixo, perfil pelo grupo, grupo de acesso opcional) e Google Workspace (e-mail verificado, domínio permitido). Conta SSO não entra por senha; mudança de perfil no diretório encerra as sessões | `src/lib/sso.ts`, `docs/sso.md` |
| Sessão | JWT de 8 horas; troca de senha, reset de MFA e mudança de papel encerram as sessões abertas | `src/lib/sessao.ts` |
| Autorização | Toda rota de API chama `exigirSessao()`, que relê usuário e papel no banco a cada requisição | `src/lib/sessao.ts` |
| Autorização | Proxy bloqueia cedo rotas e páginas sem sessão (segunda barreira) | `src/proxy.ts` |
| Autorização | Não é possível remover o último administrador nem rebaixar ou excluir a própria conta | `src/app/api/admin/usuarios/route.ts` |
| Evidências | Arquivos fora de `public/`, entregues só pela rota autenticada, com acesso registrado | `src/lib/storage.ts`, `src/app/api/evidencias/[id]/arquivo/route.ts` |
| Evidências | Fluxo de aprovação com segregação de funções: toda evidência entra `EM_ANALISE`, só AUDITOR ou ADMIN revisa, quem enviou não aprova o próprio envio e a troca de status é condicional (duas revisões simultâneas não passam). Só a aprovação renova o prazo do controle | `src/app/api/evidencias/[id]/revisao/route.ts` |
| Evidências | Rejeição exige parecer; comentários e decisões ficam num histórico que não pode ser editado nem apagado pela aplicação | `src/app/api/evidencias/[id]/comentarios/route.ts` |
| Evidências | Lista de extensões, conferência de assinatura (magic bytes), limite de 20 MB, nome interno aleatório e download com `nosniff` e CSP restritiva | `src/lib/storage.ts` |
| Riscos | Residual nunca maior que o inerente (Zod, API e CHECK no banco); aceite só por ADMIN, com justificativa, validade de até 365 dias e sem aprovar o próprio risco; revogação com motivo, sem apagar o histórico | `src/lib/riscos.ts`, `src/app/api/riscos/` |
| Testes de controle | Só AUDITOR e ADMIN testam; o responsável pelo controle não testa o próprio controle; teste imutável por trigger no banco; evidência do teste precisa ser do controle e aprovada | `src/app/api/controles/[id]/testes/route.ts`, migração `20261231120000_testes_e_achados` |
| Achados | Teste reprovado e controle vencido abrem achado sozinhos (índice único parcial evita duplicata); encerramento com plano concluído, eficácia descrita e sem o responsável encerrar o próprio achado; achado de teste ou vencimento não pode ser excluído | `src/lib/achados.ts`, `src/app/api/achados/` |
| Entrada | Validação com Zod e limite de tamanho em todos os corpos de requisição; importação limitada a 5.000 linhas | `src/lib/validacao.ts`, `src/lib/sessao.ts` |
| Segredos | Nenhum segredo no código ou no repositório; a aplicação não sobe sem `NEXTAUTH_SECRET` | `src/lib/env.ts`, `.env.example` |
| Segredos | Semente do MFA e senha do SMTP cifradas com AES-256-GCM; a senha do SMTP nunca volta ao navegador | `src/lib/cripto.ts` |
| Cron | Segredo só no cabeçalho `Authorization`, comparado em tempo constante | `src/app/api/cron/disparar-alertas/route.ts` |
| E-mail | Conteúdo de controles escapado antes de entrar no HTML; envio SMTP exige TLS | `src/lib/alertas.ts` |
| Navegador | CSP com nonce por requisição, `frame-ancestors 'none'`, HSTS, `nosniff`, Referrer-Policy e Permissions-Policy | `src/proxy.ts`, `next.config.ts` |
| Erros e logs | Mensagens genéricas para o cliente; detalhe só no log do servidor, sem senha ou token | `src/lib/sessao.ts` |
| Auditoria | Trilha com usuário, ação, IP e data para autenticação e todas as operações de escrita | tabela `LogAtividade` |
| Auditoria | Só inclusão: o banco recusa UPDATE, DELETE e TRUNCATE. Cada registro guarda o hash SHA-256 do conteúdo e do registro anterior; a data vem do relógio do banco. Verificação em Admin > Logs | migração `20261229120000_auditoria_encadeada` |
| CSRF | Rotas de API que alteram dados recusam requisições sem `Origin` ou de outra origem | `src/lib/origem.ts`, `src/proxy.ts` |
| Contêiner | Imagem `node:22-alpine` fixada por digest, usuário sem privilégio, sem npm na imagem final, varrida pelo Trivy no CI | `Dockerfile` |
| Cadeia de suprimentos | CI com lint sem avisos, typecheck e build; `npm audit` e OSV-Scanner (SCA); CodeQL e Semgrep (SAST); gitleaks (segredos); Trivy; SBOM CycloneDX; OpenSSF Scorecard. Actions fixadas por SHA, `npm ci --ignore-scripts` e Dependabot com cooldown de 7 dias | `.github/` |

## Matriz de permissões

| Ação | USER | AUDITOR | ADMIN |
| --- | :---: | :---: | :---: |
| Consultar normas, requisitos, controles e evidências | ✓ | ✓ | ✓ |
| Baixar evidências | ✓ | ✓ | ✓ |
| Enviar evidência | ✓ | ✓ | ✓ |
| Comentar em evidências | ✓ | ✓ | ✓ |
| Aprovar ou rejeitar evidência enviada por outra pessoa | | ✓ | ✓ |
| Aprovar a própria evidência (só com `EVIDENCIA_AUTOAPROVACAO=true`) | | | ✓ |
| Consultar riscos e o histórico de aceites | ✓ | ✓ | ✓ |
| Registrar e editar riscos | | ✓ | ✓ |
| Aceitar e revogar aceite de risco registrado por outra pessoa | | | ✓ |
| Excluir risco | | | ✓ |
| Consultar achados, testes e a linha do tempo dos controles | ✓ | ✓ | ✓ |
| Incluir ações no achado de que é responsável e concluir as próprias ações | ✓ | ✓ | ✓ |
| Registrar teste de controle de que não é responsável | | ✓ | ✓ |
| Registrar, editar e encerrar achado de que não é responsável | | ✓ | ✓ |
| Excluir achado registrado manualmente | | | ✓ |
| Excluir evidência | | | ✓ |
| Criar, editar e excluir normas, requisitos e controles | | | ✓ |
| Importar CSV, usuários, branding, SMTP, logs e reset | | | ✓ |

## Riscos residuais conhecidos

Pendências com prazo de correção ficam em [docs/security-exceptions.md](docs/security-exceptions.md); o modelo de ameaças, em [docs/threat-model.md](docs/threat-model.md).

- **Autoaprovação opcional:** `EVIDENCIA_AUTOAPROVACAO=true` permite que um ADMIN aprove o próprio envio, para equipes de uma pessoa só. Isso enfraquece a segregação de funções; cada uso fica registrado no log como `AUTOAPROVACAO_EVIDENCIA`.
- **Limite de tentativas:** sem `REDIS_URL`, vale por instância e zera quando o processo reinicia. Com várias instâncias, configure o Redis (de preferência `rediss://`); se ele cair, cada instância volta a contar sozinha até ele voltar.
- **`style-src 'unsafe-inline'`:** necessário para os estilos do Tailwind e das bibliotecas de gráfico. Os scripts estão protegidos por nonce.
- **Trilha de auditoria:** a cadeia de hash detecta alteração feita por fora da aplicação, mas quem tem a role dona do banco poderia reescrever a tabela inteira e recalcular os hashes. Guarde periodicamente o último hash (Admin > Logs) fora do banco ou exporte os logs para um destino só de escrita (SIEM, armazenamento imutável).
- **Conteúdo das evidências:** a conferência de assinatura não substitui antivírus. Em produção, varra os arquivos (por exemplo, Defender for Storage) antes de liberá-los.
- **Perda da `APP_ENCRYPTION_KEY`:** sem a chave, as sementes de MFA e a senha do SMTP não podem ser decifradas; os usuários precisam reconfigurar o MFA.
