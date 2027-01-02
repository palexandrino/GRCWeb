<p align="center">
  <img src="docs/banner.svg" alt="GRCWeb — Governança, Risco e Compliance com segurança desde o desenho" width="100%">
</p>

<p align="center">
  <a href="https://github.com/palexandrino/GRCWeb/actions/workflows/ci.yml"><img src="https://github.com/palexandrino/GRCWeb/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://github.com/palexandrino/GRCWeb/actions/workflows/codeql.yml"><img src="https://github.com/palexandrino/GRCWeb/actions/workflows/codeql.yml/badge.svg" alt="CodeQL"></a>
  <a href="https://scorecard.dev/viewer/?uri=github.com/palexandrino/GRCWeb"><img src="https://api.scorecard.dev/projects/github.com/palexandrino/GRCWeb/badge" alt="OpenSSF Scorecard"></a>
  <img src="https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs&logoColor=white" alt="Next.js 16">
  <img src="https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/PostgreSQL-Prisma-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL com Prisma">
  <img src="https://img.shields.io/badge/MFA-TOTP-16a34a" alt="MFA TOTP">
  <img src="https://img.shields.io/badge/licen%C3%A7a-MIT-yellow" alt="Licença MIT">
</p>

<p align="center">
  <a href="#-telas">Telas</a> ·
  <a href="#-casos-de-uso">Casos de uso</a> ·
  <a href="#-como-funciona">Como funciona</a> ·
  <a href="#-segurança">Segurança</a> ·
  <a href="#-como-rodar-localmente">Como rodar</a> ·
  <a href="#-roadmap">Roadmap</a>
</p>

---

O **GRCWeb** é uma plataforma web para quem precisa provar, com evidência, que os controles de segurança da empresa funcionam. Ele liga cada **controle interno** aos **requisitos das normas** que esse controle atende e aos **riscos** que ele mitiga, guarda as **evidências** de execução com ciclo de vida, registra os **testes** que provam que o controle funciona e acompanha cada **achado** até a correção, avisando os responsáveis **antes** de um prazo vencer.

O problema que ele resolve é conhecido de qualquer área de GRC: a mesma revisão de acessos atende à ISO 27001, ao CIS Controls, ao NIST CSF e ao PCI DSS, mas cada auditoria pede a evidência num formato e numa planilha diferente. No GRCWeb, o controle é cadastrado uma vez, mapeado para todas as normas e comprovado num único lugar.

> [!NOTE]
> Projeto pessoal e de portfólio, em evolução. As telas abaixo usam dados fictícios de demonstração (empresa, pessoas e arquivos inventados).

## ✨ Destaques

| Recurso | O que entrega |
| --- | --- |
| 🔗 **Cross-walking de normas** | Um controle atende a vários requisitos de normas diferentes (relação N:N). Uma evidência comprova todos de uma vez. |
| ✅ **Aprovação com segregação de funções** | Toda evidência entra *Em análise* e só passa a valer depois que um auditor aprova. Quem envia não aprova o próprio envio, e a rejeição exige parecer. |
| 💬 **Contexto e conversa por evidência** | Quem envia explica o que o arquivo comprova e o período coberto. Remetente e revisor conversam num histórico que guarda também as decisões. |
| 📎 **Evidências com ciclo de vida** | A aprovação substitui a evidência vigente e renova o prazo do controle. Evidências de controles vencidos expiram pela rotina do agendador, com registro na trilha, e o histórico fica preservado. |
| ⚠️ **Registro de riscos** | Ativo, ameaça, probabilidade × impacto, risco inerente e residual, mapa de calor 5×5 e controles que mitigam cada risco. |
| 🧾 **Aceite de risco com validade** | Justificativa, aprovador diferente de quem registrou o risco e data de expiração (no máximo 1 ano). Aceite vencido aparece no painel e gera alerta por e-mail; a revogação fica no histórico. |
| 🧪 **Testes de controle** | Resultado por ciclo (passou, falhou, não testado), método e amostra, separando "tem evidência" de "o controle funciona". O responsável não testa o próprio controle e o registro é imutável no banco. |
| 🔎 **Achados e planos de ação (CAPA)** | Teste reprovado ou controle vencido abre achado sozinho, com prazo pela severidade. Ações corretivas e preventivas com responsável e prazo; encerrar exige o plano concluído e a eficácia verificada por quem não é o responsável. |
| 📡 **Monitoramento contínuo pelo GovernorWeb** | Cada controle pode ter métricas do [GovernorWeb](https://github.com/palexandrino/GovernorWeb) mapeadas com limiar (ex.: "administradores sem MFA = 0"). A sincronização diária confere o hash e grava a leitura como evidência automática, e abre um achado quando a métrica sai do limiar, vem sem dado suficiente, fica velha ou some. Se o último teste diz "passou" e a métrica diz o contrário, o controle mostra a divergência. |
| 🧭 **Sugestão de métricas pelas normas** | O GRCWeb cruza os requisitos do controle (ex.: ISO 27001 A.5.18, PCI DSS 7.2.4) com as referências do catálogo do GovernorWeb e sugere as métricas que servem para aquele controle, para mapear com um clique e o limiar do catálogo. *(v0.10.0)* |
| 🪪 **Revisões de acesso como evidência** | Cada nova revisão de acesso encerrada no GovernorWeb entra como evidência *Em análise* nos controles que medem a revisão de acesso, com um resumo (contas revisadas, decisões, revogações aplicadas) e o hash conferido. Sai em nome de quem cadastrou o token, que por isso não a aprova: outro auditor decide, e o prazo do controle conta do encerramento da revisão. *(v0.10.0)* |
| 📜 **Declaração de Aplicabilidade e análise de gap** | Por norma, cada requisito recebe a decisão (aplicável ou excluído) com justificativa obrigatória. A situação (implementado, parcial, não implementado) sai dos controles mapeados, com o motivo de cada lacuna. A versão aprovada fica congelada com hash SHA-256, quem mexeu na declaração desde a última versão não a aprova, e sai em PDF ou Excel. *(v0.11.0)* |
| 🖋️ **Gestão de políticas com "li e concordo"** | Cada política tem versões: o rascunho é editado, um ADMIN que não o escreveu aprova e publica, e a versão anterior fica como substituída. Texto, título e periodicidade aprovados ficam imutáveis, com hash SHA-256, e cada pessoa registra a ciência da versão que leu. O painel mostra a adesão, as pendências e a revisão vencida, e a lista de quem leu sai em Excel. *(v0.12.0)* |
| 🤝 **Riscos de fornecedores (TPRM)** | Fornecedor com criticidade e perfil (acesso a sistemas, dados pessoais, sensíveis, cartão), que decide as perguntas do questionário (ISO 27001 A.5.19–A.5.23, LGPD, PCI DSS 12.8). A avaliação enviada congela respostas e evidências com hash, quem preencheu não conclui, o resultado nunca é melhor que o calculado e a reavaliação segue a criticidade. Aceita o CNPJ alfanumérico. *(v0.13.0)* |
| 🗄️ **Inventário de ativos com BIA** | Dono, classificação, dados pessoais e a análise de impacto no negócio (RTO, RPO e impactos financeiro, operacional, legal e reputacional), que define a criticidade do ativo e vence em um ano. Ligado a riscos, controles e ao fornecedor que o hospeda. *(v0.13.0)* |
| 🚨 **Registro de incidentes** | Qualquer pessoa registra; a equipe trata com linha do tempo só de acréscimos, status que só avança, causa raiz e lições aprendidas. Com dado pessoal afetado, mostra os prazos de comunicação à ANPD e aos titulares em dias úteis (Resolução CD/ANPD 15/2024). Quem registrou não encerra, e o registro não se apaga. *(v0.13.0)* |
| 🔍 **Área do auditor externo** | O auditor da certificadora entra com conta própria, MFA obrigatório e acesso só ao escopo da auditoria e ao período auditado, dentro de uma janela que vence sozinha. Ele abre pedidos de evidência, a equipe responde com anexos (SHA-256) ou evidências aprovadas, e ele aceita ou devolve. A amostragem é sorteada pelo banco a partir de uma semente registrada, e qualquer pessoa refaz e confere. Cada visualização e download fica na trilha. *(v0.14.0)* |
| 🛡️ **Trust Center** | Página pública de confiança com certificações válidas, percentual de implementação por norma (calculado da SoA), subprocessadores e documentos públicos. Relatórios, AOC e questionários ficam sob NDA: o interessado aceita o termo (versão e hash gravados), a equipe aprova e ele recebe um link com prazo e limite de downloads, que pode ser revogado. *(v0.15.0)* |
| 📦 **Biblioteca de frameworks** | Resolução CMN nº 4.893/2021 (com a CMN nº 5.274/2025) e Resolução BCB nº 85/2021 (com as BCB nº 368/2024, 538/2025 e 552/2026) prontas, com 145 requisitos cada, por tema. Nada entra sozinho: o ADMIN adiciona a que se aplica. O texto dos requisitos fica travado no banco, e a redação nova chega com a diferença na tela: texto alterado perde a decisão da SoA, requisito que saiu fica revogado com os mapeamentos. *(v0.16.0)* |
| 🕓 **Linha do tempo do controle** | Evidências, decisões, testes, achados, ações e riscos de cada controle numa tela só. |
| ⏰ **Prazos que não passam despercebidos** | Painel com controles conformes, a vencer em 7 dias e vencidos, além de alertas por e-mail agendados para os responsáveis. |
| 👥 **Perfis de acesso (RBAC)** | ADMIN, AUDITOR e USER, verificados no servidor em todas as rotas. As telas escondem o que o perfil não pode fazer. |
| 🏢 **Login corporativo (SSO)** | Microsoft Entra ID e Google Workspace via OIDC, com perfil pelo grupo do diretório, MFA do provedor aceito e desligamento refletido no acesso. |
| 🔐 **MFA obrigatório** | TOTP compatível com Google Authenticator e Microsoft Authenticator, obrigatório para todos os perfis, com 8 códigos de recuperação de uso único. |
| 🔗 **Trilha à prova de adulteração** | Log de auditoria só de inclusão, com hash SHA-256 encadeado e verificação de integridade no painel. |
| 🧾 **Trilha de auditoria** | Logins, falhas de autenticação, alterações de cadastro, acessos a evidências e operações administrativas, com usuário, IP e data. |
| 📥 **Carga em massa** | Importação de normas e requisitos por CSV, com pré-visualização e validação linha a linha. |
| 📄 **Relatório executivo em PDF** | Indicadores de conformidade, gráfico e tabela de controles com requisitos, próxima revisão e evidências recentes, pronto para enviar ao auditor ou à diretoria. |
| 🏷️ **White-label** | Nome da empresa, logo e favicon configuráveis pelo administrador. |

## 🖥 Telas

### Painel de conformidade
Visão geral do programa: quantidade de normas, requisitos, controles, evidências, riscos e achados, a fila de evidências aguardando revisão, avisos de riscos altos, aceites vencidos e achados atrasados, e o cronograma de ação ordenado por urgência.

<img src="docs/screenshots/dashboard.png" alt="Painel com indicadores de controles conformes, a vencer e vencidos" width="100%">

### Controles e mapeamento normativo
Cada controle mostra o responsável, a próxima revisão, o status e os requisitos que atende em cada norma. Dá para filtrar por framework e exportar em PDF. Clicar no controle abre a tela de detalhe, com o último teste, os achados abertos, os riscos que ele mitiga e a linha do tempo de tudo o que aconteceu com ele.

<img src="docs/screenshots/controles.png" alt="Lista de controles com status e requisitos de várias normas" width="100%">

### Detalhe do controle e linha do tempo
O último teste, os achados abertos, os riscos que o controle mitiga, o histórico de testes por ciclo e a linha do tempo com evidências, decisões, testes, achados e ações, do mais recente para o mais antigo.

<img src="docs/screenshots/controle-detalhe.png" alt="Detalhe do controle com último teste reprovado, achado aberto, risco mitigado, testes por ciclo e linha do tempo" width="100%">

### Monitoramento contínuo pelo GovernorWeb
Métricas do GovernorWeb mapeadas no controle, com limiar e a última leitura (valor, data do dado e hash do snapshot). Fora do limiar, o achado abre sozinho; com o último teste "passou" e a métrica dizendo o contrário, o controle mostra a divergência.

<img src="docs/screenshots/controle-indicadores.png" alt="Controle de MFA com três métricas do GovernorWeb fora do limiar, achados de métrica abertos e aviso de divergência com o último teste aprovado" width="100%">

### Declaração de Aplicabilidade (SoA) e análise de gap
A SoA da ISO 27001:2022 da Empresa Demo: cada requisito com a decisão e a justificativa, a situação calculada pelos controles mapeados e o motivo de cada lacuna (sem controle, sem evidência aprovada, revisão vencida, teste reprovado, achado grave aberto). No topo, a versão 1 aprovada, com o hash, e o aviso de uma decisão alterada depois dela. Exportação em PDF e em CSV para o Excel, do rascunho ou de uma versão aprovada.

<img src="docs/screenshots/declaracao-aplicabilidade.png" alt="Declaração de Aplicabilidade da ISO 27001:2022 com resumo, versão aprovada, decisões com justificativa, situação por requisito e lacunas dos controles" width="100%">

### Riscos de fornecedores, ativos e incidentes
À esquerda, a avaliação de um fornecedor de RH em análise: as perguntas do perfil dele, as respostas congeladas com o hash e a conclusão, que só quem não preencheu pode dar. À direita, um vazamento de dados em tratamento, com os prazos de comunicação à ANPD e aos titulares correndo enquanto o risco relevante é avaliado, os vínculos e a linha do tempo.

<p>
<img src="docs/screenshots/fornecedor-avaliacao.png" alt="Avaliação de fornecedor em análise com as perguntas do perfil, respostas congeladas, pontuação, hash conferido e o formulário de conclusão" width="49%">
<img src="docs/screenshots/incidente-lgpd.png" alt="Incidente de vazamento de dados com prazos de comunicação à ANPD e aos titulares, tratamento, vínculos e linha do tempo" width="49%">
</p>

<img src="docs/screenshots/ativos.png" alt="Inventário de ativos com classificação, criticidade pela BIA, RTO e RPO, e aviso de ativos sem BIA ou com BIA vencida" width="100%">

### Área do auditor externo
O portal do auditor da certificadora mostra só a auditoria dele: os controles do escopo com o tamanho de amostra sugerido pela frequência, os pedidos e as amostras. À direita, uma amostra de 3 entre 12 varreduras mensais, sorteada pelo banco e conferida. Abaixo, a mesma auditoria vista pela equipe interna, com o auditor, os pedidos (um atrasado) e o encerramento.

<p>
<img src="docs/screenshots/auditor-portal.png" alt="Portal do auditor externo com a auditoria de certificação ISO 27001, o período auditado, a janela de acesso e os controles do escopo com amostra sugerida" width="49%">
<img src="docs/screenshots/auditor-amostra.png" alt="Amostra de 3 de 12 evidências aprovadas com a semente, o hash da população, a conferência e os itens sorteados" width="49%">
</p>

<img src="docs/screenshots/auditoria-gestao.png" alt="Auditoria externa vista pela equipe interna com escopo, janela, auditor com acesso, pedidos aceito, devolvido, atrasado e respondido, amostra e encerramento" width="100%">

### Biblioteca de frameworks
As duas resoluções de segurança cibernética do setor financeiro e de pagamentos, com a redação compilada até dezembro de 2025 (BCB 85 até março de 2026), a aplicabilidade de cada uma e o link para o texto oficial. À direita, os requisitos por tema, com a marcação do que foi incluído ou alterado em 2025. O ADMIN adiciona a que se aplica à instituição; a partir daí a norma aparece em Frameworks com o selo da biblioteca e segue para a Declaração de Aplicabilidade.

<p>
<img src="docs/screenshots/biblioteca.png" alt="Biblioteca de frameworks com a Resolução CMN 4.893 adicionada e em dia e a Resolução BCB 85 disponível, com órgão, redação, número de requisitos, normas que alteraram e aplicabilidade" width="49%">
<img src="docs/screenshots/biblioteca-requisitos.png" alt="Requisitos da Resolução BCB 85 na biblioteca, com o dispositivo, o tema e a marcação de incluído pela Resolução BCB 538/2025" width="49%">
</p>

### Trust Center
A página pública mostra as certificações válidas, o percentual de implementação por norma (vindo da SoA), os subprocessadores e os documentos públicos. Para os documentos sob NDA, o interessado preenche o pedido e aceita o termo. Abaixo, a fila de pedidos da equipe (aprovar, recusar com motivo, revogar o link) e a página que o cliente abre pelo link, com prazo e downloads restantes.

<img src="docs/screenshots/trust-publico.png" alt="Página pública do Trust Center com certificação ISO 27001 válida, percentual de implementação, subprocessadores, documentos públicos e formulário de pedido sob NDA" width="100%">

<p>
<img src="docs/screenshots/trust-gestao.png" alt="Fila de pedidos de acesso do Trust Center com pedidos pendentes, recusado e aprovado com link até a data de validade e downloads usados" width="49%">
<img src="docs/screenshots/trust-acesso.png" alt="Página de acesso sob NDA com o nome do solicitante, a validade do link, os downloads restantes e os documentos liberados" width="49%">
</p>

### Gestão de políticas
À esquerda, a visão de um colaborador: as políticas que aguardam a leitura dele, a adesão de cada uma e a revisão vencida da política de controle de acesso (a política ainda em rascunho não aparece para ele). À direita, a mesma política vista pelo ADMIN: a versão vigente com o hash, o botão "Li e concordo", o rascunho da versão 2 com o resumo das mudanças, o título e a periodicidade que serão aprovados junto e quem o escreveu (que não pode aprová-lo), e as versões publicadas com as ciências de cada uma.

<p>
<img src="docs/screenshots/politicas.png" alt="Lista de políticas vista por um colaborador, com duas políticas aguardando a leitura, adesão por política e revisão vencida" width="49%">
<img src="docs/screenshots/politica-detalhe.png" alt="Política de Controle de Acesso com versão vigente, hash, botão li e concordo, rascunho da versão 2 e versões publicadas" width="49%">
</p>

### Revisão de acesso do GovernorWeb como evidência
No controle de revisão de acessos privilegiados, as métricas de revisão sugeridas pelas normas (ISO A.5.18 e PCI DSS 7.2.4) e as revisões encerradas no GovernorWeb aguardando a análise do auditor, com o resumo e o hash.

<img src="docs/screenshots/controle-revisao-acesso.png" alt="Controle de revisão de acessos com métricas sugeridas pelas normas e evidências de revisão de acesso importadas do GovernorWeb em análise" width="100%">

<details>
<summary><b>Registro de teste do controle</b></summary>
<br>

O testador informa resultado, método, período, procedimento, amostra e conclusão. Teste reprovado abre um achado para o responsável, e o registro não pode ser editado depois.

<img src="docs/screenshots/controle-teste.png" alt="Formulário de registro de teste reprovado com severidade do achado, procedimento, amostra e conclusão" width="100%">

</details>

### Registro de riscos
Mapa de calor 5×5 com visão inerente ou residual (clicar numa célula filtra a lista), nível de cada risco, tratamento, situação do aceite e controles que mitigam.

<img src="docs/screenshots/riscos.png" alt="Registro de riscos com mapa de calor 5×5 e lista com risco inerente, residual, tratamento e controles" width="100%">

<details>
<summary><b>Histórico de aceites de um risco</b></summary>
<br>

<img src="docs/screenshots/riscos-aceites.png" alt="Histórico de aceite vencido com justificativa e aprovador" width="100%">

</details>

### Achados e planos de ação
Achados abertos por teste reprovado, controle vencido ou registro manual, com severidade, prazo (estourado em destaque) e andamento do plano. O painel lateral reúne o tratamento, a causa raiz, as ações corretivas e preventivas e o encerramento.

<img src="docs/screenshots/achados.png" alt="Lista de achados com severidade, prazo e andamento do plano de ação" width="100%">

<img src="docs/screenshots/achado-plano.png" alt="Painel do achado com tratamento, causa raiz e plano de ação com uma ação concluída e outra pendente" width="100%">

### Evidências
O envio pede o controle, o arquivo, **o que ele comprova** e o período de referência. A lista separa as evidências por status (**Em análise**, **Aprovada**, **Rejeitada**, **Substituída** e **Expirada**), com contagem em cada filtro. Os arquivos ficam fora da pasta pública e só abrem para usuários autenticados.

<img src="docs/screenshots/evidencias.png" alt="Envio de evidência com descrição e lista filtrada por status" width="100%">

### Revisão com segregação de funções
O auditor abre a evidência num painel lateral, confere a descrição, o período e os comentários do remetente e aprova ou rejeita com parecer. Quem enviou a evidência não vê os botões de revisão.

<img src="docs/screenshots/evidencia-revisao.png" alt="Painel lateral de revisão com parecer, botões de aprovar e rejeitar e comentários" width="100%">

<details>
<summary><b>Histórico de uma evidência rejeitada</b></summary>
<br>

A rejeição e o parecer ficam no histórico, junto com a resposta de quem enviou:

<img src="docs/screenshots/evidencia-historico.png" alt="Histórico com rejeição do auditor e resposta do remetente" width="100%">

</details>

<details>
<summary><b>Normas e requisitos</b></summary>
<br>

<img src="docs/screenshots/normas.png" alt="Cadastro e lista de normas" width="100%">

<img src="docs/screenshots/requisitos.png" alt="Cadastro e lista de requisitos por norma" width="100%">

</details>

<details>
<summary><b>Painel administrativo: usuários, logs, importação e notificações</b></summary>
<br>

**Usuários e perfis**, com indicação de quem já ativou o MFA:

<img src="docs/screenshots/admin-usuarios.png" alt="Gestão de usuários com perfis e status de MFA" width="100%">

**Trilha de auditoria:**

<img src="docs/screenshots/admin-logs.png" alt="Logs de auditoria com ação, usuário e detalhes" width="100%">

**Importação de normas e requisitos por CSV:**

<img src="docs/screenshots/admin-importar.png" alt="Importação de planilha CSV com pré-visualização" width="100%">

**Motor de notificações** (SMTP, frequência e destinatários):

<img src="docs/screenshots/admin-notificacoes.png" alt="Configuração de SMTP e lista de destinatários dos alertas" width="100%">

**Integração com o GovernorWeb** (endereço do ambiente, token cifrado e última sincronização):

<img src="docs/screenshots/admin-integracoes.png" alt="Aba de integrações com endereço do GovernorWeb, prefixo do token, última sincronização e catálogo" width="100%">

</details>

<details>
<summary><b>Login e ativação do MFA</b></summary>
<br>

<p align="center">
  <img src="docs/screenshots/login.png" alt="Tela de login" width="48%">
  &nbsp;
  <img src="docs/screenshots/mfa.png" alt="Ativação do MFA com QR Code" width="40%">
</p>

</details>

## 🎯 Casos de uso

#### Preparação para auditoria (ISO 27001, PCI DSS, SOC 2)
Cadastre os controles, mapeie para os requisitos da norma auditada e acompanhe quais ainda não têm evidência válida. No dia da auditoria, filtre pelo framework e exporte o relatório em PDF.

#### Programa de adequação à LGPD
Registre controles como ROPA, nomeação do encarregado, medidas de segurança (Art. 46) e plano de comunicação de incidentes (Art. 48), com evidência e prazo de revisão para cada um.

#### Várias normas, um único esforço
A empresa precisa atender ISO 27001, CIS Controls e NIST CSF ao mesmo tempo. O cross-walking mostra que uma revisão trimestral de acessos já cobre requisitos das três, evitando trabalho e evidência duplicados.

#### Auditoria interna com controle de quatro olhos
Os donos dos controles enviam as evidências e a auditoria interna aprova ou devolve com parecer. Cada decisão fica com autor, data e justificativa, que é exatamente o que um auditor externo pede para confiar no processo.

#### Gestão contínua de controles
Controles com periodicidade (mensal, trimestral, anual) entram no painel quando faltam 7 dias para vencer, e o responsável recebe o aviso por e-mail. Nada depende de alguém lembrar de olhar a planilha.

#### Gestão de riscos ligada aos controles
O registro de riscos mostra o mapa de calor inerente e residual e quais controles mitigam cada risco. Quando a empresa decide aceitar um risco, o aceite tem justificativa, aprovador diferente de quem registrou e data de validade; vencido, ele volta ao painel.

#### Teste de efetividade e plano de ação
A auditoria interna testa os controles por ciclo, com método e amostra. Um teste reprovado abre um achado para o dono do controle, que monta o plano de ação; o achado só é encerrado quando o plano termina e outra pessoa verifica a correção.

#### Consultorias e áreas de GRC compartilhadas
Com o white-label, cada instância leva o nome e a logo do cliente, e os perfis separam quem administra, quem audita e quem só envia evidência.

### Quem faz o quê

| Perfil | Uso típico |
| --- | --- |
| **ADMIN** | Área de GRC ou de SI: cadastra normas, requisitos e controles, gerencia usuários, importa planilhas, configura alertas, aprova aceites de risco e consulta os logs. |
| **AUDITOR** | Auditoria interna: consulta tudo, aprova ou rejeita evidências de outras pessoas, registra riscos, testa controles de que não é dono, encerra achados depois de verificar a correção e responde aos pedidos do auditor externo. |
| **AUDITOR_EXTERNO** | Auditor da certificadora ou QSA: só a área do auditor, só a auditoria em que recebeu acesso, só dentro da janela. Consulta controles, SoA, evidências aprovadas e testes do escopo, abre pedidos, sorteia amostras e aceita ou devolve respostas. |
| **USER** | Donos de controle (Infra, Dev, RH, Jurídico): enviam as evidências dos controles sob sua responsabilidade, respondem ao auditor e tocam o plano de ação dos achados que recebem. |

## ⚙ Como funciona

```mermaid
flowchart LR
    N["📚 Norma<br/>ISO 27001, LGPD, CIS..."] --> R["📋 Requisito<br/>A.8.8, Art. 46, 7.1..."]
    R <-->|"N:N (cross-walking)"| C["🛡️ Controle<br/>responsável + periodicidade"]
    U["👤 Dono do controle"] -->|"envia arquivo + o que comprova"| E["📎 Evidência<br/>Em análise"]
    E --> V{"🔍 Auditor<br/>(não pode ser quem enviou)"}
    V -->|"aprova"| A["✅ Aprovada<br/>substitui a vigente"]
    V -->|"rejeita com parecer"| X["❌ Rejeitada"]
    X -.->|"reenvio"| U
    A -->|"renova o prazo"| C
    C -->|"vence em 7 dias ou venceu"| L["✉️ Alerta por e-mail<br/>+ painel"]
```

1. **Norma e requisitos:** cadastro manual ou importação por CSV.
2. **Controle:** descrição, responsável, periodicidade de revisão em dias e vínculo com um ou mais requisitos.
3. **Envio:** o dono do controle envia o arquivo, explica o que ele comprova e informa o período. A evidência entra como **Em análise** e ainda não mexe no prazo do controle.
4. **Revisão:** um AUDITOR ou ADMIN, que não seja quem enviou, aprova ou rejeita. A aprovação torna a evidência **Aprovada**, marca a anterior como **Substituída** e renova a próxima revisão do controle. A rejeição exige parecer e volta para o remetente pelo histórico.
5. **Vencimento:** se o prazo passa sem nova evidência aprovada, o controle aparece como vencido no painel, a rotina do agendador marca a evidência vigente como **Expirada** (com registro na trilha de auditoria) e o alerta é disparado.

### Teste, achado e risco

```mermaid
flowchart LR
    C["🛡️ Controle"] --> T{"🧪 Teste por ciclo<br/>(testador ≠ dono)"}
    T -->|"passou"| OK["✅ Controle efetivo"]
    T -->|"falhou"| F["🔎 Achado<br/>prazo pela severidade"]
    C -->|"venceu sem evidência"| F
    F --> P["📝 Plano de ação<br/>corretivas e preventivas"]
    P -->|"todas concluídas"| V{"Verificação de eficácia<br/>(≠ responsável)"}
    V -->|"encerra"| FIM["✔️ Achado encerrado"]
    R["⚠️ Risco<br/>inerente → residual"] <-->|"mitigado por"| C
    R -->|"aceite com validade"| AC["🧾 Aceite<br/>até 12 meses"]
```

6. **Teste:** AUDITOR ou ADMIN que não seja o dono do controle registra o resultado do ciclo (passou, falhou, não testado), com método, amostra e conclusão. O teste não pode ser alterado depois.
7. **Achado:** teste reprovado ou controle vencido abre um achado para o responsável, com prazo sugerido pela severidade. O responsável monta o plano de ação; cada ação é concluída por quem a executou.
8. **Encerramento:** com todas as ações concluídas, outro AUDITOR ou ADMIN descreve como verificou a correção e encerra. Tudo aparece na linha do tempo do controle.
9. **Riscos:** cada risco tem probabilidade × impacto inerente e residual e fica ligado aos controles que o mitigam. Aceitar um risco exige justificativa, um ADMIN que não o registrou e validade de até 12 meses.

> [!NOTE]
> Equipes de uma pessoa só podem ligar `EVIDENCIA_AUTOAPROVACAO=true` para que um ADMIN aprove o próprio envio, teste o próprio controle, encerre o próprio achado ou aceite um risco que registrou. A segregação de funções fica enfraquecida, e cada uso é registrado no log como autoaprovação.

### Formato do CSV de importação

Separador `;`, com cabeçalho. Um modelo pode ser baixado direto do painel administrativo.

```csv
norma;descricao_norma;codigo;descricao
ISO 27001:2022;Sistema de Gestao da Seguranca da Informacao;A.5.1;Politicas de seguranca da informacao devem ser definidas e revisadas.
LGPD;Lei Geral de Protecao de Dados Pessoais;Art. 46;Medidas de seguranca tecnicas e administrativas.
```

> [!TIP]
> O texto integral da ISO/IEC 27001 e do PCI DSS é protegido por direitos autorais. Importe os requisitos a partir da sua cópia licenciada da norma.

## 🔒 Segurança

Por ser uma ferramenta que guarda evidências de auditoria, o GRCWeb foi revisado como alvo de ataque. Os controles implementados e os riscos residuais estão em **[SECURITY.md](SECURITY.md)**, o modelo de ameaças STRIDE em **[docs/threat-model.md](docs/threat-model.md)** e as pendências com prazo em **[docs/security-exceptions.md](docs/security-exceptions.md)**. As correções da última revisão estão no **[CHANGELOG.md](CHANGELOG.md)**.

| Camada | Controles |
| --- | --- |
| **Autenticação** | bcrypt, MFA TOTP obrigatório com proteção contra reuso de código, códigos de recuperação com hash, limite de tentativas por conta e por IP, compartilhado entre instâncias pelo Redis |
| **Login corporativo** | OIDC com Entra ID (tenant fixo, perfil pelo grupo) e Google Workspace (e-mail verificado e domínio permitido). Conta SSO não entra por senha |
| **Sessão** | JWT assinado, revogação ao trocar a senha ou resetar o MFA, papel conferido no banco a cada requisição |
| **Autorização** | RBAC no servidor em todas as rotas de API, com 401 sem sessão e 403 sem permissão. O auditor externo fica fora da lista de leitura: toda rota interna o recusa por padrão, e o portal confere a cada requisição o acesso ativo, a auditoria aberta e a janela pelo relógio do banco. As rotas públicas do Trust Center só existem com a página publicada, têm limite por IP e por e-mail e só entregam documento público ou liberado pelo link vigente |
| **Integridade** | Segregação de funções na aprovação de evidências, no teste de controle, no encerramento de achados e no aceite de risco; decisões condicionais contra operações simultâneas; testes imutáveis por trigger; achados de auditoria que não podem ser apagados |
| **Auditoria** | Log só de inclusão (UPDATE e DELETE recusados pelo banco), hash SHA-256 encadeado, data do relógio do banco e verificação de integridade |
| **CSRF** | Rotas de escrita só aceitam requisições da própria origem (`Origin` e `Sec-Fetch-Site`) |
| **Dados** | Semente do MFA e senha do SMTP cifradas com AES-256-GCM; validação de entrada com Zod; Prisma sem SQL bruto |
| **Arquivos** | Evidências fora de `public/`, download só autenticado e registrado em log, checagem de extensão e da assinatura do arquivo, limite de 20 MB |
| **Navegador** | CSP com nonce por requisição, HSTS, `X-Frame-Options`, `Referrer-Policy` e `Permissions-Policy` |
| **Pipeline** | Lint sem avisos, typecheck e build; `npm audit` e OSV-Scanner (SCA); CodeQL e Semgrep (SAST); gitleaks (segredos); Trivy; SBOM CycloneDX; OpenSSF Scorecard; actions fixadas por SHA e Dependabot com cooldown |

<details>
<summary><b>Matriz de permissões</b></summary>
<br>

| Ação | USER | AUDITOR | ADMIN |
| --- | :---: | :---: | :---: |
| Consultar normas, requisitos, controles e evidências | ✓ | ✓ | ✓ |
| Baixar evidências | ✓ | ✓ | ✓ |
| Enviar evidência | ✓ | ✓ | ✓ |
| Comentar em evidências | ✓ | ✓ | ✓ |
| Aprovar ou rejeitar evidência enviada por outra pessoa | | ✓ | ✓ |
| Aprovar a própria evidência (só com `EVIDENCIA_AUTOAPROVACAO=true`) | | | ✓ |
| Excluir evidência | | | ✓ |
| Consultar riscos, achados e a linha do tempo dos controles | ✓ | ✓ | ✓ |
| Incluir ações no achado de que é responsável e concluir as próprias ações | ✓ | ✓ | ✓ |
| Registrar e editar riscos | | ✓ | ✓ |
| Registrar teste de controle de que não é responsável | | ✓ | ✓ |
| Registrar, editar e encerrar achado de que não é responsável | | ✓ | ✓ |
| Aceitar e revogar aceite de risco registrado por outra pessoa | | | ✓ |
| Excluir risco ou achado registrado manualmente | | | ✓ |
| Criar, editar e excluir normas, requisitos e controles | | | ✓ |
| Consultar a biblioteca de frameworks | | ✓ | ✓ |
| Adicionar e atualizar frameworks da biblioteca | | | ✓ |
| Importar CSV, usuários, branding, SMTP, logs e reset | | | ✓ |
| Criar auditoria externa, responder pedidos, revogar auditor e encerrar | | ✓ | ✓ |
| Dar acesso de auditor externo | | | ✓ |
| Consultar o Trust Center e os pedidos de acesso | | ✓ | ✓ |
| Aprovar, recusar e revogar pedidos de documentos sob NDA | | ✓ | ✓ |
| Publicar a página, editar o termo de NDA, documentos, certificações e subprocessadores | | | ✓ |

O visitante da página pública do Trust Center (v0.15.0) não tem conta: vê só o que foi publicado e baixa documentos sob NDA pelo link que recebeu. O **AUDITOR_EXTERNO** (v0.14.0) não aparece na tabela porque não usa nenhuma dessas rotas: só o portal da auditoria dele, onde consulta o escopo, abre pedidos, sorteia amostras e aceita ou devolve respostas.

</details>

Encontrou uma vulnerabilidade? Siga as orientações de reporte no [SECURITY.md](SECURITY.md) em vez de abrir uma issue pública.

## 🧱 Stack

| Camada | Tecnologia |
| --- | --- |
| Front-end e API | [Next.js 16](https://nextjs.org/) (App Router), React 19, TypeScript |
| Autenticação | [NextAuth.js 4](https://next-auth.js.org/) (credenciais + MFA, Entra ID e Google), [otplib](https://github.com/yeojz/otplib) |
| Banco de dados | [PostgreSQL](https://www.postgresql.org/) com [Prisma ORM](https://www.prisma.io/) |
| Limite de tentativas | Memória ou [Redis](https://redis.io/) (opcional, para várias instâncias) |
| Validação | [Zod](https://zod.dev/) |
| Interface | Tailwind CSS, Chart.js |
| Relatórios e e-mail | jsPDF, Nodemailer |

<details>
<summary><b>Estrutura do projeto</b></summary>

```text
GRCWeb/
├── prisma/
│   ├── schema.prisma          # modelo de dados
│   ├── migrations/            # histórico do banco
│   └── seed.ts                # cria o primeiro administrador
├── src/
│   ├── app/
│   │   ├── (painel)/          # telas autenticadas: painel, controles, evidências, normas, requisitos, admin
│   │   ├── login/
│   │   └── api/               # rotas de API (auth, controles, evidências, normas, requisitos, admin, cron)
│   ├── components/
│   ├── lib/                   # auth, sessão, cripto, TOTP, rate limit, storage, alertas, relatório PDF
│   └── proxy.ts               # CSP com nonce e proteção das rotas
├── docs/                      # banner e capturas de tela
├── .github/                   # CI, CodeQL e Dependabot
├── SECURITY.md
└── CHANGELOG.md
```

</details>

## 🚀 Como rodar localmente

**Pré-requisitos:** Node.js 22.12 ou superior e um PostgreSQL acessível.

```bash
git clone https://github.com/palexandrino/GRCWeb.git
cd GRCWeb
npm install

cp .env.example .env
# Preencha o .env. Para gerar cada segredo: openssl rand -base64 32

npx prisma generate        # gera o cliente em src/generated/prisma
npx prisma migrate deploy

# Primeiro administrador (e-mail e senha vêm do .env ou da linha de comando)
ADMIN_EMAIL="voce@empresa.com" ADMIN_NOME="Seu Nome" ADMIN_SENHA="uma-senha-com-12-ou-mais-caracteres" npm run db:seed

npm run dev
```

Acesse http://localhost:3000. No primeiro login, o GRCWeb abre **Configurações > Segurança** para você ativar o MFA, que é obrigatório para todos os perfis.

**Com Docker:**

```bash
cp .env.example .env        # preencha os segredos e POSTGRES_PASSWORD
docker compose up -d --build
docker compose run --rm migracao node_modules/.bin/tsx prisma/seed.ts   # primeiro administrador
```

O `compose.yaml` sobe o PostgreSQL, aplica as migrations e só então inicia a aplicação, com usuário sem privilégio, sistema de arquivos somente leitura e as evidências no volume `/app/storage`. O banco não fica exposto fora do Docker.

<details>
<summary><b>Variáveis de ambiente</b></summary>
<br>

| Variável | Obrigatória | Para que serve |
| --- | :---: | --- |
| `DATABASE_URL` | ✓ | Conexão com o PostgreSQL |
| `NEXTAUTH_URL` | ✓ | URL pública da aplicação (`https://` em produção) |
| `NEXTAUTH_SECRET` | ✓ | Assinatura das sessões. A aplicação não sobe sem ele |
| `APP_ENCRYPTION_KEY` | ✓ | Chave AES-256 que cifra a semente do MFA e a senha do SMTP |
| `CRON_SECRET` | ✓ | Segredo do agendador de alertas |
| `EVIDENCIA_AUTOAPROVACAO` | | `true` permite que um ADMIN aprove o próprio envio (equipes de uma pessoa só). Padrão `false` |
| `TRUST_PROXY` | | `true` só atrás de proxy reverso confiável |
| `TRUST_PROXY_HOPS` | | Quantos proxies confiáveis ficam na frente da aplicação (padrão 1). O IP do cliente é lido da direita do `X-Forwarded-For` |
| `REDIS_URL` | | Limite de tentativas compartilhado entre instâncias (`rediss://` em produção; senha codificada com `encodeURIComponent`) |
| `REDIS_PASSWORD` | | Senha do Redis do `docker compose` (perfil `redis`) |
| `UPLOAD_DIR` | | Pasta das evidências (padrão `./storage/uploads`) |
| `NEXT_PUBLIC_APP_NAME` | | Nome exibido no autenticador e nos e-mails |
| `ADMIN_EMAIL`, `ADMIN_NOME`, `ADMIN_SENHA` | | Usadas só pelo seed do primeiro administrador |
| `POSTGRES_PASSWORD` | | Senha do PostgreSQL do `docker compose` |
| `AZURE_AD_*`, `GOOGLE_*`, `SSO_*` | | Login corporativo (opcional). Roteiro em [docs/sso.md](docs/sso.md) |

O modelo completo, com comentários, está em [`.env.example`](.env.example).

</details>

### Agendamento dos alertas

O agendador (cron do servidor, Azure Functions, GitHub Actions ou similar) chama a rota com o segredo no cabeçalho:

```bash
curl -X POST https://seu-dominio/api/cron/disparar-alertas \
  -H "Authorization: Bearer $CRON_SECRET"
```

A mesma chamada abre um achado para cada controle vencido (no máximo um aberto por controle) e avisa os responsáveis por aceites de risco e achados perto do prazo. O segredo não é aceito na URL. O administrador também pode disparar a rotina pelo painel, sem conhecer o segredo.

### Integração com o GovernorWeb

1. No GovernorWeb, crie um token em **Configurações → Integração com o GRCWeb** (só leitura, com validade).
2. Defina `GOVERNORWEB_URL` no ambiente do GRCWeb (HTTPS; HTTP só para `localhost` fora de produção). A URL nunca vem do painel, para o painel não conseguir apontar a aplicação para outro endereço.
3. Em **Administração → Integrações**, cole o token (fica cifrado no banco e nunca volta para a tela) e clique em **Sincronizar agora**. O catálogo de métricas aparece nos controles.
4. Em cada controle, mapeie as métricas com o limiar esperado. O controle sugere as métricas cujas referências normativas batem com os requisitos dele, já com o limiar do catálogo.
5. Agende a sincronização diária com o mesmo segredo dos alertas:

```bash
curl -X POST https://seu-dominio/api/cron/sincronizar-governorweb \
  -H "Authorization: Bearer $CRON_SECRET"
```

Cada sincronização confere o hash de cada métrica e grava uma leitura por mapeamento ativo: valor, data do dado, hash, versão do catálogo e o JSON da métrica como veio (que recalcula o hash depois). A leitura não pode ser alterada nem apagada no banco; remover o mapeamento só o desativa, e o histórico sai apenas com a exclusão do controle, como os testes. Abre um achado de origem *Métrica do GovernorWeb* (no máximo um aberto por mapeamento) quando a métrica sai do limiar, vem indeterminada (sem dado suficiente), tem dado com mais de 72 horas ou some do GovernorWeb. Fechar o achado continua manual, com a eficácia verificada, mesmo que a métrica volte ao limiar. Leitura com mais de 48 horas aparece como desatualizada no controle. Um token de outra organização do GovernorWeb para a sincronização até ser cadastrado de novo.

**Revisões de acesso (v0.10.0, GovernorWeb v0.3.0-alpha.4 ou mais novo).** Quando algum controle mapeia `access.days_since_last_review` ou `access.revocations_not_applied`, a sincronização também lê as revisões de acesso encerradas no GovernorWeb (só agregados, sem login nem nome de pessoa), confere o hash de cada uma e cria, uma única vez por revisão e controle, uma evidência *Em análise* com um arquivo de texto: escopo, datas, contas revisadas, decisões, situação das revogações e o JSON que recalcula o hash.

- Entram só as revisões encerradas depois da última importada naquele controle; na primeira vez, só a mais recente (histórico antigo não renova o controle).
- A evidência sai **em nome do ADMIN que cadastrou o token**, e a segregação de funções de sempre impede que ele a aprove: outro auditor ou administrador decide. Token cadastrado antes da v0.10.0 precisa ser cadastrado de novo para as revisões entrarem.
- Ao aprovar, o prazo do controle conta a partir do **encerramento da revisão**, e uma revisão mais antiga não substitui uma mais nova já aprovada.
- Revisão com item sem decisão ou revogação não aplicada vem com aviso na descrição. No máximo 20 evidências novas por sincronização. Evidência excluída não volta sozinha.
- O GRCWeb aceita do GovernorWeb exatamente os campos agregados da versão 1, com números e datas coerentes e no máximo 4 KB por revisão. Campo a mais, hash adulterado ou GovernorWeb antigo (sem a rota) viram aviso em Integrações, sem desfazer as leituras das métricas.

### Comandos

| Comando | O que faz |
| --- | --- |
| `npm run dev` | Servidor de desenvolvimento |
| `npm run build` | Gera o cliente Prisma e compila para produção |
| `npm run start` | Sobe o build de produção |
| `npm run lint` / `npm run typecheck` | ESLint e verificação de tipos |
| `npm test` | Testes unitários (Vitest) |
| `npm run test:db` | Testes de integração contra PostgreSQL real (use um banco descartável em `DATABASE_URL`) |
| `npm run audit:prod` | Procura dependências de produção com vulnerabilidade alta ou crítica |
| `npm run prisma:deploy` | Aplica as migrations no banco |
| `npm run db:seed` | Cria o primeiro administrador |

### Implantação em produção

- Sirva somente por HTTPS e defina `NEXTAUTH_URL` com `https://`.
- Guarde `NEXTAUTH_SECRET`, `CRON_SECRET` e `APP_ENCRYPTION_KEY` em cofre (Azure Key Vault, GitHub Secrets), nunca no repositório.
- Use `TRUST_PROXY=true` apenas atrás de um proxy reverso confiável.
- Faça backup do diretório de evidências (`UPLOAD_DIR`) e mantenha-o fora de `public/`.
- Com mais de uma instância, configure `REDIS_URL` (de preferência `rediss://`) para o limite de tentativas valer entre todas. No Docker Compose, há o perfil `redis` (veja o `compose.yaml`).

## 🗺 Roadmap

Planejamento das próximas versões, organizado em fases. As ideias vêm da rotina de uma área de GRC e da comparação com plataformas consolidadas do mercado (Vanta, Drata, eramba e CISO Assistant). Sugestões e contribuições são bem-vindas pelas [issues](https://github.com/palexandrino/GRCWeb/issues).

> [!TIP]
> **GRCWeb e GovernorWeb:** o [GovernorWeb](https://github.com/palexandrino/GovernorWeb) **mede** (coleta somente leitura de identidades, acessos e postura de nuvem no Microsoft 365, Azure e Google Workspace) e o GRCWeb **julga** (controles, normas, evidências, testes e riscos). Por isso os conectores e as revisões de acesso ficam no GovernorWeb, e o GRCWeb recebe as métricas dele como evidência de controle.

### ✅ Fase 1 — Evidências com contexto e aprovação (v0.3.0, entregue)
- [x] Campo "O que este arquivo comprova?" e período de referência no envio.
- [x] Histórico e comentários por evidência, entre quem envia e quem revisa.
- [x] Aprovação ou rejeição com parecer, com segregação de funções (quem envia não aprova).
- [x] Fila de revisão no painel e filtros por status com contagem.

### ✅ Fase 2 — Login corporativo (v0.4.0 e v0.5.0, entregue)
- [x] **SSO com Microsoft Entra ID e Google Workspace (OIDC)**, com o perfil (USER, AUDITOR, ADMIN) definido pelo grupo do diretório (v0.5.0).
- [x] **MFA obrigatório** para todos os perfis (v0.4.0).
- [x] Aceitar o MFA do provedor de identidade quando o login for por SSO (v0.5.0).
- [x] **Desligamento refletido no acesso:** conta desativada no diretório perde o acesso ao GRCWeb no próximo login (v0.5.0).

### ✅ Fase 3 — Testes de controle, achados e integração com o GovernorWeb (v0.6.0, v0.7.0, v0.9.0 e v0.10.0, entregue)
- [x] **Testes de controle** (v0.7.0) com resultado (passou, falhou, não testado), separando "tem evidência" de "o controle funciona", com histórico por ciclo.
- [x] **Achados e planos de ação (CAPA)** (v0.7.0): controle vencido ou teste reprovado abre um achado com responsável, prazo e acompanhamento.
- [x] **Exceções e aceite de risco com validade:** justificativa, aprovador e data de expiração (v0.6.0).
- [x] **Monitoramento contínuo pelo GovernorWeb** (v0.9.0): cada controle pode ser ligado a métricas do catálogo do GovernorWeb (ex.: "administradores sem MFA = 0"). O valor coletado vira evidência automática, o desvio do limiar abre um achado e a divergência com o último teste aparece no controle.
- [x] **Revisões de acesso do GovernorWeb como evidência** (v0.10.0) de controles como ISO A.5.18 e PCI DSS 7.2.4, com o hash conferido e a aprovação do auditor.
- [x] **Sugestão de métricas pelas normas** (v0.10.0): o controle sugere as métricas do GovernorWeb que atendem aos requisitos dele.

### 🤖 Fase 4 — Agente de IA para pré-avaliação
- [ ] **Parecer preliminar da evidência:** confere se o arquivo combina com o controle (período, escopo, aprovação, completude), sugere requisitos atendidos e avisa sobre dado pessoal ou segredo exposto no arquivo.
- [ ] **A IA só recomenda:** o parecer entra na fila de revisão e quem decide continua sendo o auditor. Cada parecer guarda o modelo usado.
- [ ] **Privacidade e segurança:** opção de modelo local (Ollama) ou no próprio tenant (Azure OpenAI); conteúdo da evidência tratado como entrada não confiável (proteção contra prompt injection), sem ferramentas e com saída estruturada.

### 🧭 Fase 5 — GRC completo (registro de riscos na v0.6.0, Declaração de Aplicabilidade na v0.11.0, gestão de políticas na v0.12.0, fornecedores, ativos e incidentes na v0.13.0, área do auditor externo na v0.14.0 e Trust Center na v0.15.0)
- [x] **Registro de riscos (o "R" do GRC)** (v0.6.0): ativo ou processo, ameaça, probabilidade × impacto, risco inerente e residual, tratamento e mapa de calor 5×5, com cada risco ligado aos controles que o mitigam.
- [x] **Gestão de políticas** (v0.12.0): versões, aprovação com segregação de funções, publicação e registro de "li e concordo" dos colaboradores, ligadas aos controles.
- [x] **Declaração de Aplicabilidade (SoA) e análise de gap** (v0.11.0) por norma: decisão com justificativa por requisito, situação pelos controles mapeados, versões aprovadas imutáveis com hash e exportação em PDF e Excel (CSV).
- [x] **Área do auditor externo** (v0.14.0): acesso temporário restrito a uma auditoria (escopo, período e janela), pedidos de evidência com segregação e amostragem reprodutível calculada pelo banco.
- [x] **Riscos de fornecedores (TPRM)** (v0.13.0): questionário pelo perfil do fornecedor, evidências com hash, conclusão segregada e reavaliação pela criticidade. Próximo passo: portal para o próprio fornecedor responder.
- [x] **Inventário de ativos, BIA e registro de incidentes** (v0.13.0) ligados a riscos e controles, com os prazos de comunicação da LGPD.
- [x] **Trust Center** (v0.15.0): página pública com certificações, conformidade por norma e subprocessadores, e documentos sensíveis liberados sob aceite de NDA por link com prazo, limite de downloads e revogação.

### 🇧🇷 Fase 6 — Regulação brasileira (biblioteca de frameworks na v0.16.0)
- [x] **Frameworks prontos** para o setor financeiro e de pagamentos (v0.16.0): Resolução CMN 4.893 (com as alterações da CMN 5.274/2025) e Resolução BCB 85 (com as da BCB 368/2024, 538/2025 e 552/2026), na biblioteca, adicionadas pelo ADMIN, com texto travado e atualização por diferença.
- [ ] **Módulo LGPD:** registro das operações de tratamento (ROPA), relatório de impacto (RIPD), pedidos de titulares com prazo e registro de incidentes com o prazo de comunicação à ANPD.
- [ ] **Biblioteca de frameworks públicos** pré-carregada (NIST CSF 2.0, CIS Controls) com os mapeamentos oficiais entre eles.

### 🔌 Integrações
- [ ] **API com token e webhooks** para que scripts de CSPM, scanners e pipelines enviem evidências direto para o controle.
- [ ] **Servidor MCP** para que agentes de IA consultem o GRCWeb com as permissões do usuário.
- [ ] **Alertas no Microsoft Teams, Google Chat e Slack**, além do e-mail.
- [ ] **Armazenamento no Azure Blob ou S3** com varredura antivírus no upload (a interface já existe em `src/lib/storage.ts`).

### 🧱 Arquitetura e qualidade
- [x] **Docker Compose** com aplicação e PostgreSQL para subir tudo com um comando (v0.5.0).
- [x] **Testes automatizados:** Vitest para `src/lib` e testes de integração contra PostgreSQL real (v0.4.0).
- [x] **Imagem Docker** com usuário sem privilégio, varrida pelo Trivy no CI (v0.4.0).
- [x] **Trilha de auditoria encadeada por hash**, com verificação de integridade (v0.4.0).
- [x] **Proteção contra CSRF:** rotas de escrita só aceitam requisições da própria origem (v0.4.0).
- [ ] **Âncora externa da cadeia:** publicar o último hash num armazenamento imutável.
- [ ] **Camada de serviços** (`src/server/services`) separando as regras de negócio das rotas.
- [x] **Expiração de evidências em job agendado**, em vez de acontecer durante a leitura (v0.7.2).
- [x] **Enums no Prisma e no banco** para perfis, estados e categorias, e **Redis** para o limite de tentativas com várias instâncias (v0.8.0).

### 🎨 Experiência de uso
- [x] Telas que escondem o que o perfil não pode fazer (v0.5.0).
- [x] Modais e notificações no lugar de `confirm()`, `prompt()` e `alert()` (v0.5.0).
- [x] Paginação e busca nas listas de controles, requisitos, evidências e logs (v0.5.0).
- [x] Linha do tempo de cada controle, com todas as evidências e decisões (v0.7.0).
- [ ] Pré-visualização do arquivo dentro do painel da evidência.
- [x] Notificação por e-mail ao remetente quando a evidência for aprovada ou rejeitada (v0.5.0).
- [ ] Relatório de erros da importação linha a linha, com planilha para download.
- [ ] Tema claro e escuro, e versão responsiva para celular.

## 📄 Licença

Distribuído sob a licença MIT. Veja [LICENSE](LICENSE).

## 👤 Autor

**Patrick Figueiredo Alexandrino** · Analista de Segurança da Informação (SecOps, Cloud Security e GRC)

[![LinkedIn](https://img.shields.io/badge/LinkedIn-pfalexandrino-0A66C2?logo=linkedin&logoColor=white)](https://www.linkedin.com/in/pfalexandrino)
[![GitHub](https://img.shields.io/badge/GitHub-palexandrino-181717?logo=github&logoColor=white)](https://github.com/palexandrino)
