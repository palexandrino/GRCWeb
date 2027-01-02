# Changelog

## 0.16.0 — Biblioteca de frameworks (janeiro de 2027)

- **Biblioteca** (em *Frameworks* → *Biblioteca de frameworks*, ADMIN e AUDITOR):
  - **Conteúdo:** Resolução CMN nº 4.893/2021, compilada com as Resoluções CMN nº 5.117/2024 e 5.274/2025, e Resolução BCB nº 85/2021, compilada com as Resoluções BCB nº 368/2024, 538/2025 e 552/2026 (que incluiu as prestadoras de serviços de ativos virtuais). São 145 requisitos em cada uma, em seis temas (política e governança, controles de segurança, Pix/STR/RSFN, incidentes e continuidade, nuvem e terceiros, relatórios e registros), com os dispositivos incluídos ou alterados em dezembro de 2025 marcados.
  - **Texto:** cada requisito traz o dispositivo (ex.: "Art. 3º, § 9º, III") e um resumo fiel, com o link para o texto oficial no site do Banco Central. Ficam de fora os dispositivos sem obrigação para a instituição (definições, transição, vigência). Só atos oficiais entram no catálogo (sem direito autoral, Lei nº 9.610/1998, art. 8º, IV); ISO/IEC 27001 e PCI DSS continuam pela importação de planilha.
  - **Adicionar:** nada entra no ambiente sem que um ADMIN adicione. A norma é criada com origem, versão e hash do conteúdo, e cada requisito com uma chave estável. Norma cadastrada à mão com o mesmo nome bloqueia a adição, com aviso.
  - **Atualizar:** quando o catálogo traz redação nova, a tela mostra o que muda antes de aplicar. Requisito com texto alterado perde a decisão da SoA; requisito que saiu fica revogado (some da SoA e não recebe decisão, mas mantém os mapeamentos de controles); requisito que voltou é restaurado. Tudo numa transação, com a norma travada, histórico da SoA e log.
- **Texto travado:** requisito de norma da biblioteca não é criado, editado, movido nem excluído à mão, e a planilha não carrega nessa norma (409 na aplicação e SQLSTATE GR005 no banco, que só libera a rotina da biblioteca, dentro da própria transação). O nome da norma também não muda. A decisão de aplicabilidade e o mapeamento de controles continuam livres.
- **Telas:** selo "Biblioteca" com a versão em *Frameworks*, requisitos revogados marcados em *Requisitos* e sem edição para os da biblioteca.
- **Testes:** 12 testes de integração (permissões, adição, conflito de nome, travas na aplicação e no banco, atualização com alteração, revogação, código reaproveitado e restauração) e 13 testes unitários do catálogo e da comparação.

## 0.15.0 — Trust Center (janeiro de 2027)

- **Página pública** (`/trust`, sem login):
  - **Publicação:** só aparece depois que um ADMIN publica. Despublicada, a página e todas as rotas públicas respondem 404.
  - **Conteúdo:** título, apresentação e contato de segurança; certificações dentro da validade (vencidas somem sozinhas); percentual de controles implementados por norma escolhida, calculado da SoA; subprocessadores escolhidos entre os fornecedores (nome, serviço e país, nada da avaliação); documentos públicos para download direto.
  - **Limites:** 120 consultas por minuto por IP e cada download público registrado.
- **Documentos sob NDA:**
  - **Cadastro:** cada documento tem categoria (certificado, relatório, política, questionário, outro) e acesso público ou sob NDA. O arquivo segue as regras das evidências (extensão, assinatura, 20 MB, fora de `public/`, SHA-256) e não pode ser trocado depois do upload. O acesso não muda depois que o documento foi pedido ou baixado.
  - **Pedido:** o interessado informa nome, e-mail, empresa e motivo, escolhe os documentos e aceita o termo de NDA vigente. O banco grava a versão e o hash do termo, a data e o IP. Campo isca contra robôs, 5 pedidos por hora por IP e 3 por dia por e-mail (acima disso, a resposta é a mesma e nada é gravado).
  - **Termo:** só um ADMIN cria versões. O número e o hash vêm do banco, e a versão não muda nem se apaga.
  - **Decisão:** ADMIN ou AUDITOR aprova (o link vale de 1 a 30 dias e tem limite de downloads), recusa com motivo ou revoga um link aprovado. O token tem 32 bytes aleatórios, só o hash fica no banco, vai por e-mail (ou aparece uma vez na tela sem SMTP) e chega à página no fragmento da URL, que não vai para o servidor nem para logs.
  - **Download:** o contador sobe numa única instrução condicional (vigente, dentro do prazo e abaixo do limite), então downloads simultâneos nunca passam do limite. Cada download fica registrado com IP.
  - **Retenção:** pedidos concluídos (recusados, revogados ou vencidos) podem ser apagados depois de um prazo mínimo de 30 dias. O registro de downloads fica.
- **Regras no banco (SQLSTATE GR004):** termo imutável e numerado pelo banco; pedido só com o termo vigente e com documentos sob NDA publicados, na mesma transação; transições de situação controladas (só ADMIN ou AUDITOR decide); downloads só avançam de um em um dentro do prazo e do limite; arquivo do documento imutável; registro de downloads só de inclusão.
- **Gestão** (em *Trust Center*): fila de pedidos com o total pendente no painel, configuração da página e do termo, documentos, certificações e subprocessadores.
- **Testes:** 16 testes de integração das regras do banco e das rotas (inclusive 5 downloads simultâneos com limite 2) e 5 testes unitários.

## 0.14.0 — Área do auditor externo (janeiro de 2027)

- **Auditoria externa** (em *Auditorias externas*, ADMIN e AUDITOR):
  - **Cadastro:** a auditoria tem título, empresa auditora, tipo (certificação, manutenção, recertificação, PCI DSS), as normas do escopo, o período auditado e uma janela de acesso de até 180 dias. Recebe o código AUD-AAAA-NNN.
  - **Edição:** enquanto aberta, a auditoria pode ser editada. O período auditado trava depois da primeira amostra.
  - **Exclusão:** só a auditoria que nunca teve acesso, pedido nem amostra pode ser excluída.
  - **Encerramento:** encerrar exige uma conclusão, revoga todos os acessos de auditor (as sessões caem na hora) e congela a auditoria, os pedidos, a linha do tempo, as amostras e o escopo.
- **Conta de auditor externo** (papel novo `AUDITOR_EXTERNO`):
  - **Criação:** só um ADMIN cria, dentro da auditoria. A conta é sempre local (nunca SSO), tem MFA obrigatório no primeiro acesso e não pode ser criada nem convertida pelo cadastro geral de usuários.
  - **Acesso:** vale para uma auditoria por vez, só dentro da janela e só enquanto ela estiver aberta. Fora disso, o login é recusado e o portal responde 403, com a data do banco.
  - **Revogação:** tem efeito na hora e não se desfaz (dá para conceder de novo, inclusive em outra auditoria).
  - **Isolamento:** o papel fica fora da lista de leitura, então todas as rotas internas o recusam por padrão, e o proxy redireciona qualquer outra página para o portal. Ele não entra na adesão às políticas internas.
- **Portal do auditor** (`/auditor`):
  - **O que aparece:** só a auditoria dele. São os controles do escopo com o tamanho de amostra sugerido pela frequência (anual 1, trimestral 2, mensal 2, semanal 5, diária 25), os requisitos com a decisão da SoA, as evidências aprovadas do período (download com o SHA-256 no cabeçalho), os testes do período e o texto das políticas vigentes ligadas.
  - **Fora do escopo:** controle ou evidência de fora responde 404, sem revelar que existe. Riscos, incidentes, fornecedores, usuários e logs não aparecem.
  - **Trilha:** cada visualização e cada download ficam registrados.
- **Pedidos de evidência (PBC):**
  - **Quem faz o quê:** o auditor abre pedidos com prazo, ligados ou não a um controle do escopo. A equipe interna responde com texto, anexos (mesmas regras das evidências, SHA-256 gravado) e evidências aprovadas do repositório (o SHA-256 do arquivo fica na citação, e o download confere). O auditor aceita, devolve (com motivo) ou cancela (com motivo).
  - **Linha do tempo:** só recebe acréscimos e é o único jeito de mudar a situação do pedido.
  - **Prazos e exportação:** os atrasados aparecem na auditoria e no painel, e os pedidos exportam em CSV (com proteção contra fórmula) dos dois lados.
- **Amostragem reprodutível:**
  - **Sorteio:** o auditor escolhe o controle e o tamanho, e a semente vem de `crypto.randomBytes`. O banco calcula a população (evidências aprovadas do controle no período), o hash dela e os itens, que são os n menores SHA-256(semente:id).
  - **Conferência:** o portal mostra a semente, o hash e a lista da população, confere de novo e explica como refazer fora do sistema.
  - **Registro:** a amostra abre o pedido com os itens, não muda nem se apaga, e cada novo sorteio fica registrado com o seu número.
- **Regras no banco (SQLSTATE GR003):**
  - **Segregação:** só o auditor com acesso vigente abre, aceita, devolve, cancela e sorteia, e só ADMIN ou AUDITOR interno responde.
  - **Papel:** o papel de auditor externo nunca muda, e a conta dele nunca é SSO. Só um ADMIN concede o acesso.
  - **Imutabilidade:** o status do pedido só muda pela linha do tempo, e anexos só entram na transação da resposta. Pedido, linha do tempo, amostra e acesso não se apagam, e a auditoria encerrada não muda. Norma em escopo de auditoria não pode ser excluída.
  - **Registro:** numeração, nomes e datas são carimbados pelo banco, então excluir a conta do auditor mantém os nomes nos registros.
- **Painel:** novo atalho para as auditorias externas (ADMIN e AUDITOR), que destaca os pedidos atrasados.
- **Endurecimento fora do bloco:** as rotas que tratavam como gestão "qualquer papel diferente de USER" passaram a usar a lista explícita de gestão, para um papel novo nunca herdar permissão por engano.
- **Testes:** 21 testes de banco (cada regra com o caso negado, na aplicação e direto no banco, inclusive proxy, login fora da janela e revogação com sessão aberta) e 8 unitários (sorteio igual ao do banco, hash, conferência, prazos e validação).
- **Atualização:** `npx prisma migrate deploy` aplica `20270110090000_auditoria_externa`.

## 0.13.0 — Riscos de fornecedores, inventário de ativos com BIA e registro de incidentes (janeiro de 2027)

- **Riscos de fornecedores (TPRM)** (em *Fornecedores*, só ADMIN e AUDITOR):
  - **Cadastro:** o fornecedor tem criticidade e um perfil (acessa os nossos sistemas, trata dados pessoais, dados sensíveis, dados de cartão), além de serviço, responsável, contato e os riscos e controles ligados. Aceita o CNPJ numérico e o alfanumérico (em vigor desde julho de 2026), com os dígitos conferidos (ASCII − 48, módulo 11).
  - **Questionário versionado (tprm-v1):** as perguntas vêm do perfil (ISO 27001:2022 A.5.19–A.5.23, LGPD arts. 37, 39 e 46, PCI DSS 4.0.1 12.8). Há peso por pergunta, perguntas críticas, observação obrigatória em Parcial, Não e Não se aplica, e pergunta crítica não aceita Não se aplica. A pontuação vai de 0 a 100 e sugere o resultado; "Não" em pergunta crítica torna o fornecedor não apto.
  - **Evidências do fornecedor:** relatório SOC 2, certificado ISO 27001, AOC PCI DSS e contrato seguem as regras dos arquivos de evidência (tipo e assinatura conferidos, fora de public/), com SHA-256 conferido no download e acesso restrito ao fornecedor dono do arquivo.
  - **Fluxo:** a avaliação vai de rascunho para em análise e daí para concluída, e pode ser devolvida, com o motivo registrado nela. No envio, o conteúdo congela com hash: o fornecedor como estava, as perguntas, as respostas (inclusive as fora do perfil atual), os anexos e a pontuação.
  - **Conclusão:** quem preencheu, anexou, enviou ou mudou o perfil do fornecedor não conclui; a aplicação e o banco conferem, e a autoconclusão só vale por configuração, marcada e registrada. O resultado nunca é melhor que o calculado pelas respostas. A próxima avaliação segue a criticidade (crítica 180 dias, alta 365, média 730, baixa 1095), com no máximo 180 dias se houver ressalvas e 90 se o fornecedor for não apto.
  - **Imutabilidade:** a avaliação concluída não se altera, a enviada uma vez não se apaga e o fornecedor avaliado não se exclui. O painel avisa dos fornecedores sem avaliação em dia.
- **Inventário de ativos com BIA** (em *Ativos*): o ativo tem dono, classificação, dados pessoais e fornecedor que o hospeda, além dos riscos e controles ligados. A BIA (RTO, RPO e impactos financeiro, operacional, legal e reputacional de 1 a 5) é tudo ou nada, guarda quem revisou e vence em um ano. A criticidade é calculada: o maior impacto manda, e RTO de até 4 horas eleva o ativo a pelo menos alta. Todos leem o inventário; o fornecedor e os incidentes ligados só aparecem para ADMIN e AUDITOR.
- **Registro de incidentes** (em *Incidentes*):
  - **Registro:** qualquer pessoa registra o que aconteceu e quando percebeu, com limite por pessoa. O relato original não muda; a análise da equipe fica à parte. Quem registrou acompanha só o andamento dos próprios incidentes, sem o código sequencial nem a análise interna.
  - **Tratamento:** o status só avança (aberto, contido, resolvido, encerrado). O incidente guarda datas, vínculos com os ativos afetados, os riscos materializados e os controles que falharam, além da causa raiz e das lições aprendidas. A linha do tempo só recebe acréscimos e registra cada mudança.
  - **LGPD (Resolução CD/ANPD 15/2024):** o incidente registra desde quando se sabe do dado pessoal afetado; esse início não muda depois e, por padrão, é a detecção. O prazo para comunicar a ANPD e os titulares é de 3 dias úteis, e o do complemento, de 20, em dobro para agente de pequeno porte. O prazo é calculado sem descontar feriados, então nunca sai mais longo que o legal. Comunicações registradas não se desfazem. A suspeita de dado pessoal indicada por quem registrou precisa ser confirmada ou descartada com justificativa.
  - **Encerramento:** só incidente resolvido se encerra, e só por quem não o registrou, com causa raiz, lições aprendidas e, se houve dado pessoal, a avaliação do risco relevante e as comunicações feitas. O encerrado fica imutável. O incidente não se apaga (o registro é guardado por no mínimo cinco anos), e ativo, risco ou controle ligados a incidente não se excluem. O painel avisa dos prazos da LGPD em aberto.
- **Painel:** atalhos para Ativos, Incidentes e Fornecedores (este só para ADMIN e AUDITOR), e avisos de prazo da LGPD e de reavaliação vencida.
- **Correções fora do bloco:** o reset global passou a apagar só os arquivos das evidências (os anexos das avaliações ficam) e responde 409 quando há registros que precisam ficar. O componente de indicadores do GovernorWeb usava `window.confirm` e passou ao diálogo do sistema.
- **Trilha de auditoria:** há registro de cada passo (`FORNECEDOR_*`, `ATIVO_*`, `INCIDENTE_*`, com `AUTOAPROVACAO_AVALIACAO_FORNECEDOR` e `AUTOAPROVACAO_INCIDENTE`), sem texto livre nem dado pessoal. Os valores de cada mudança do incidente ficam na linha do tempo dele. Modelo de ameaças: T28, T29 e T30.
- **Revisão de segurança independente antes da publicação**, com os achados corrigidos e cobertos por teste:
  - **Alta:** quem não preencheu podia tirar do perfil do fornecedor a condição de uma pergunta crítica respondida "Não" (por exemplo, "trata dados de cartão"), enviar e concluir como apto. Agora, com a avaliação aberta, quem muda o perfil vira autor, e em análise o perfil não muda. Quem envia também vira autor, e o banco confere. O conteúdo congelado guarda as respostas fora do perfil e amarra o fornecedor e o número da avaliação.
  - **Médios:**
    - o reset global apagava os anexos das avaliações concluídas;
    - o prazo da LGPD de incidente registrado pela gestão começava no registro, sem poder ser corrigido;
    - a suspeita de dado pessoal relatada se perdia e o incidente encerrava sem decisão;
    - o relato original podia ser reescrito, e quem registrou via a análise interna;
    - qualquer pessoa podia inundar o registro, que não se apaga.
  - **Baixos:**
    - excluir risco ou controle ligado a incidente dava 500;
    - o código sequencial revelava ao relator o volume de incidentes do ano;
    - os triggers aceitavam encerrar direto de aberto, marca de autoaprovação indevida, mais de um registro de encerramento e troca de quem enviou na avaliação em análise;
    - o descarte de avaliação devolvida reaproveitava o número;
    - o log guardava texto livre e dados de contato.
  - Os testes pegaram também duas colisões de nome nos triggers, que teriam quebrado a exclusão de usuário e o registro na linha do tempo.

## 0.12.0 — Gestão de políticas (janeiro de 2027)

- **Políticas com versões** (em *Políticas*): cada política tem código, título, descrição, periodicidade de revisão (30 a 1095 dias, padrão 365) e os controles que ela fundamenta. ADMIN e AUDITOR criam a política, que nasce como rascunho da versão 1, e abrem o rascunho da próxima versão a partir do texto vigente.
- **Aprovação com segregação de funções:** só ADMIN aprova, e quem escreveu ou editou o rascunho, ou mudou o título ou a periodicidade, não aprova. A autoaprovação usa a mesma chave das evidências (`EVIDENCIA_AUTOAPROVACAO=true`), fica marcada na versão e é registrada como `AUTOAPROVACAO_POLITICA`. A aprovação leva o hash da revisão que o aprovador tem na tela (texto, resumo das mudanças, título e periodicidade): se algo mudou, é recusada. A versão anterior passa a substituída.
- **Texto imutável:** o banco calcula o SHA-256 do texto, congela na versão o título e a periodicidade aprovados, grava as datas com o próprio relógio e recusa alterar, apagar ou truncar versão publicada. Título e periodicidade da política publicada só mudam com um rascunho aberto. A segregação também é conferida pelo banco: ele recusa aprovação sem aprovador, por um autor do rascunho (salvo autoaprovação marcada) ou que tire alguém da lista de autores, e só deixa uma versão virar substituída se uma mais nova for publicada na mesma transação. Política publicada não pode ser excluída.
- **"Li e concordo":** cada usuário registra a ciência da versão vigente, uma vez por versão, com o hash do texto que leu (se uma nova versão sair enquanto ele lê, o registro é recusado). Data, nome e e-mail são fixados pelo banco a partir do cadastro e ficam guardados mesmo se o usuário for excluído, e a ciência não se altera nem se apaga.
- **Painel e lista:** adesão por política (só usuários atuais; ciências de excluídos aparecem à parte), próxima revisão e revisão vencida, aviso de políticas pendentes de leitura e de revisão vencida no painel inicial. Quem só lê (USER) vê apenas as políticas publicadas, sem rascunho.
- **Lista de ciência em Excel (CSV)** por ADMIN e AUDITOR, com todos os usuários (ciente ou pendente), data, IP e o hash lido, e o rodapé com a versão e o hash. Fórmulas neutralizadas (CWE-1236) e nome de arquivo saneado.
- **Trilha de auditoria:** `POLITICA_CRIADA`, `POLITICA_ATUALIZADA` (com o valor antigo e o novo), `POLITICA_RASCUNHO`, `POLITICA_RASCUNHO_EDITADO`, `POLITICA_RASCUNHO_DESCARTADO`, `POLITICA_APROVADA` (com o hash), `POLITICA_CIENCIA`, `POLITICA_CIENCIAS_EXPORTADAS` e `POLITICA_EXCLUIDA`. Modelo de ameaças: T27.
- **Revisão de segurança independente antes da publicação**, sem achado de severidade alta, com os achados corrigidos e cobertos por teste:
  - o hash da aprovação cobria só o texto, e o autor podia trocar o resumo das mudanças depois da revisão (médio): agora cobre texto, resumo, título e periodicidade;
  - quem só lê via título, descrição e controles de política nunca publicada e o número do rascunho: agora não vê a política nem o rascunho;
  - título e periodicidade da política publicada mudavam sem nova versão (estender a periodicidade escondia uma revisão vencida) e o log não dizia o que mudou: agora só mudam com rascunho, quem muda vira autor, a versão guarda os valores aprovados e o log traz antes e depois;
  - a adesão contava ciências de usuários excluídos sobre o total de usuários atuais: agora só conta os atuais;
  - o banco não impunha o aprovador, as datas nem a substituição: agora impõe, e fixa data, nome e e-mail da ciência;
  - corridas entre aprovar, editar e descartar respondiam 500: agora respondem 409, com o rascunho relido depois da trava;
  - caractere NUL no texto dava 500 e corpo inválido ao abrir rascunho copiava a vigente em silêncio: agora dão 400;
  - o detalhe carregava o texto de todas as versões: agora só o da vigente e o do rascunho;
  - a API reconhecia a recusa da ciência pelo texto da mensagem: agora pelo SQLSTATE próprio (PL002); e o TRUNCATE tem tratamento explícito no trigger.
  - Os testes da revisão pegaram também uma colisão de nomes no trigger da ciência que impediria excluir um usuário que já deu ciência.

## 0.11.0 — Declaração de Aplicabilidade e análise de gap (janeiro de 2027)

- **Declaração de Aplicabilidade (SoA) por norma** (em *Normas → Declaração de Aplicabilidade*): cada requisito recebe a decisão, aplicável ou excluído, sempre com justificativa de 10 a 2000 caracteres (ISO 27001:2022 6.1.3 d). ADMIN e AUDITOR decidem.
- **Análise de gap sem digitação:** a situação de cada requisito aplicável sai dos controles mapeados. É *implementado* quando todos estão efetivos (evidência aprovada vigente, revisão no prazo, último teste sem reprovação e nenhum achado alto ou crítico aberto), *parcial* quando só parte está, e *não implementado* sem controle ou sem nenhum efetivo. Cada lacuna vem com o motivo e o controle, e o resumo mostra o percentual implementado sobre os aplicáveis. Códigos em ordem natural (A.5.2 antes de A.5.10).
- **Versões aprovadas:** só ADMIN aprova, só com todos os requisitos decididos, só se algo mudou desde a versão anterior e só o conteúdo que ele tem na tela (a aprovação leva a assinatura do que foi revisado; se a declaração mudou depois, é recusada). Quem mexeu na declaração desde a última versão (qualquer decisão, ou mover, editar, excluir ou importar requisito da norma) não aprova a nova: segregação de funções pelo histórico só de acréscimo `HistoricoSoa`, não só pelo último autor de cada item. A autoaprovação usa a mesma chave das evidências (`EVIDENCIA_AUTOAPROVACAO=true`) e é registrada como `AUTOAPROVACAO_SOA`. O conteúdo fica congelado em JSON com hash SHA-256, conferido a cada leitura e exportação, e o banco recusa alterar, apagar ou truncar a versão. Norma com versão aprovada não pode ser excluída.
- **Decisão que não viaja:** requisito que muda de norma, de código ou de texto perde a decisão (trigger no banco, vale para a edição e para a importação), e quem decidir de novo fica registrado.
- **Exportação:** PDF (gerado no navegador) e CSV para o Excel (BOM e ponto e vírgula), do rascunho atual ou de uma versão aprovada, com número, data, quem aprovou e o hash no rodapé. O CSV neutraliza fórmulas (injeção de fórmula, CWE-1236) e tem nome de arquivo saneado.
- **Revisão de segurança independente antes da publicação**, sem achado de severidade alta, com os achados corrigidos e cobertos por teste:
  - mover para a norma um requisito já decidido em outra (ou editar o texto de um requisito decidido) contornava a segregação: agora o banco apaga a decisão e o histórico registra quem mexeu;
  - a segregação olhava só o último autor de cada decisão e a data vinha do relógio da aplicação, fora de transação: agora decisão, aprovação e edição de requisitos travam a norma, usam o relógio do banco e a aprovação consulta o histórico inteiro;
  - o ADMIN podia aprovar um conteúdo alterado depois de abrir a tela: agora a aprovação exige a assinatura do que foi revisado;
  - excluir a norma tirava as versões aprovadas do alcance da aplicação e a numeração recomeçava: agora a exclusão é recusada;
  - versão com hash divergente saía em CSV e PDF: agora a exportação é recusada;
  - um teste "não testado" depois de uma reprovação tornava o controle efetivo: agora vale o último teste conclusivo;
  - a versão guarda também o e-mail de quem aprovou (nomes iguais), e o CSV neutraliza também fórmulas em largura total ou depois de espaços.
- **Trilha de auditoria:** `SOA_DECISAO` (sem a justificativa no log), `SOA_APROVADA` (com o hash) e `SOA_EXPORTADA`.
- **Testes:** o apoio dos testes de banco criava controles com a próxima revisão fixa em 01/01/2027, que venceu e quebrava um teste da rotina de expiração; agora a data é relativa ao dia.

## 0.10.0 — Revisões de acesso do GovernorWeb como evidência (janeiro de 2027)

- **Revisões de acesso como evidência:** nos controles que medem a revisão de acesso (mapeiam `access.days_since_last_review` ou `access.revocations_not_applied`), cada revisão encerrada no GovernorWeb (v0.3.0-alpha.4 ou mais novo) vira, uma única vez por controle, uma evidência *Em análise* com um resumo em texto: escopo, datas, contas revisadas, decisões, revogações aplicadas e o JSON que recalcula o hash. O auditor aprova ou rejeita pelo fluxo de sempre. Revisão com item sem decisão ou revogação não aplicada vem com aviso na descrição. No máximo 20 por sincronização.
- **Sugestão de métricas pelas normas:** no controle, as métricas do catálogo do GovernorWeb cujas referências (ISO 27001, PCI DSS, CIS, LGPD, NIST CSF) batem com os requisitos mapeados aparecem como sugestão, com o motivo e o limiar do catálogo, para mapear com um clique. A comparação tolera as variações de escrita das normas e dos itens.
- **Evidências:** a evidência importada sai em nome do ADMIN que cadastrou o token, marcada como "via GovernorWeb". Entram só as revisões mais novas que a última importada no controle (na primeira vez, só a mais recente). Ao aprovar, o prazo do controle conta do encerramento da revisão, e uma revisão mais antiga não substitui uma mais nova já aprovada.
- **Segurança:** só agregados do GovernorWeb (sem login nem nome de pessoa); hash de cada revisão conferido na chegada; registro da importação imutável no banco (só perde a evidência se o ADMIN a excluir, e então a revisão não volta sozinha); índice único por revisão e controle (sincronizações em paralelo não duplicam); arquivo gerado pelo próprio GRCWeb, em texto, pelo mesmo armazenamento das evidências; falha na leitura das revisões vira aviso sem desfazer as métricas; a rota só é consultada quando algum controle mede a revisão de acesso. Modelo de ameaças: T25 atualizado.
- **Revisão de segurança independente antes da publicação**, sem achado de severidade alta, com os achados corrigidos:
  - a evidência importada não tinha remetente, e um ADMIN sozinho podia cadastrar um token de um GovernorWeb dele, importar uma revisão fabricada e aprovar: agora a evidência sai em nome de quem cadastrou o token, que não a aprova;
  - campos extras do GovernorWeb iam inteiros para o arquivo e para o banco (um produtor com bug podia mandar login e motivo, ou encher o disco): agora só os campos da versão 1, com números e datas coerentes e até 4 KB por revisão;
  - caracteres de controle, de direção de texto e separadores de linha Unicode no nome da revisão, e um id de organização que não fosse UUID, forjavam linhas no resumo: agora são removidos, o JSON do arquivo sai só em ASCII e a organização precisa ser UUID;
  - o registro da importação podia ser apagado (e a revisão voltava duplicada) ou truncado: agora o banco recusa, salvo na exclusão do controle;
  - até 730 dias de revisões antigas entravam para análise e a aprovação de uma antiga renovava o controle: agora só entram as novas e o prazo conta do encerramento;
  - a sugestão de métricas confundia versões da mesma norma (ISO 27001:2013 e 2022, PCI DSS 3.2.1 e 4.0.1): agora a versão faz parte da comparação;
  - revisões repetidas na resposta são recusadas, e a contagem de evidências vale mesmo se a importação falhar no meio.

## 0.9.0 — Monitoramento contínuo pelo GovernorWeb (janeiro de 2027)

- **Integração com o GovernorWeb:** o GovernorWeb mede (catálogo versionado de métricas de identidade e postura, só agregados, por API com token só leitura) e o GRCWeb julga. Em cada controle, AUDITOR e ADMIN mapeiam métricas com limiar (=, ≤, ≥) e severidade do desvio; o catálogo sugere o ponto de partida.
- **Sincronização** diária pelo agendador (`/api/cron/sincronizar-governorweb`, mesmo `CRON_SECRET`) ou sob demanda pelo ADMIN. Cada sincronização grava uma leitura por mapeamento (valor, data do dado, hash do snapshot, versão do catálogo), append-only no banco.
- **Achado automático** de origem *Métrica do GovernorWeb* quando a métrica sai do limiar ou vem indeterminada (sem dado suficiente), com prazo pela severidade e no máximo um aberto por mapeamento. O encerramento continua manual, com eficácia verificada.
- **Divergência visível:** se o último teste do controle diz "passou" e uma métrica está fora do limiar, o detalhe do controle avisa.
- **Administração → Integrações:** token cifrado (nunca volta para a tela), situação da última sincronização e botão para sincronizar.
- **Segurança:** URL só do ambiente (sem SSRF pelo painel), HTTPS, sem redirecionamento, tempo limite, resposta limitada a 1 MB e validada por esquema, mensagens de erro próprias e token fora de log e trilha. Modelo de ameaças: T25.
- **Revisão de segurança independente antes da publicação**, com os achados corrigidos:
  - a URL de chamada era montada como referência relativa e um caminho `//host` trocaria o servidor (pego pelo teste): agora sai da origem e é conferida;
  - o hash guardado não podia ser conferido: agora é recalculado na chegada (mesmo JSON canônico do GovernorWeb) e o JSON bruto da métrica fica na leitura;
  - o monitoramento podia parar e continuar verde: dado com mais de 72 horas, métrica que some e campo `indeterminado` ausente contam como desvio, e leitura com mais de 48 horas aparece como desatualizada;
  - remover um mapeamento apagava o histórico de leituras: agora só desativa, e a leitura também não pode ser apagada no banco;
  - organização do GovernorWeb fixada (token de outro ambiente para a sincronização), aviso quando o catálogo muda de versão, mapeamento só depois da primeira sincronização e limite global da sincronização manual.

## 0.8.0 — Enums no banco e limite de tentativas no Redis (janeiro de 2027)

- **Enums no PostgreSQL e no Prisma (#44):** perfil (`Role`), origem da conta, tipo de comentário, frequência dos alertas, tratamento e status de risco e achado, resultado e método do teste, severidade, origem do achado e tipo de ação deixam de ser texto. O banco recusa valor fora da lista em qualquer caminho de escrita, e o código passa a ser tipado pelos enums gerados.
- **Migração sem perda de dados:** antes de converter, a migração confere todas as colunas e, se encontrar valor fora da lista, para sem alterar nada e mostra tabela, coluna e valores para correção. Regra de encerramento do achado e índice de vencimento aberto recriados sobre o novo tipo.
- **Limite de tentativas no Redis (#44):** com `REDIS_URL`, login, MFA, troca de senha, upload e comentários contam de forma compartilhada entre todas as instâncias. Contagem atômica (script Lua), chaves com HMAC-SHA256 (sem e-mail ou IP em claro), tempo máximo de 1 segundo por comando. Sem Redis, ou com ele fora do ar, cada instância conta em memória: o limite nunca é desligado.
- **Docker Compose:** perfil `redis` opcional, com senha obrigatória, usuário sem root, teto de memória, sem persistência, sem porta publicada e com sistema de arquivos só leitura.
- **Correção (IP do cliente, anterior a esta versão):**
  - sem `TRUST_PROXY`, todo cliente aparecia como "desconhecido" e 20 tentativas de qualquer pessoa bloqueavam o login de todas por 15 minutos; agora vale só o limite por conta;
  - com `TRUST_PROXY=true`, o IP vinha do primeiro valor do `X-Forwarded-For`, que o cliente controla. Agora vem da direita (`TRUST_PROXY_HOPS`, padrão 1) e é validado como IP.
- **Segurança:** exceção E5 (limite em memória) encerrada. Revisão de segurança independente antes da publicação, com os achados corrigidos:
  - `REDIS_URL` com senha não codificada derrubava o login sem log;
  - Redis fora do ar desde o início fazia cada login esperar segundos;
  - chaves com hash simples, reversíveis para IP e e-mail (agora HMAC);
  - memória sem teto no modo memória;
  - Redis do compose como root.
- **Dependência:** `js-yaml` 4.3.2 → 4.3.3 (GHSA-2xrw-5p2q-h55j, alta, só desenvolvimento, via ESLint), apontado pelo OSV-Scanner no PR.
- **Atenção ao atualizar:** a migração de enums falha se houver uma view criada por fora (por exemplo, de BI) que dependa dessas colunas. Remova a view, aplique e recrie; se o deploy já tiver falhado, use `prisma migrate resolve`.
- **Testes:** enums recusando valor fora da lista por SQL direto; login por senha com bloqueio, liberação e IP; limite com duas instâncias contra Redis real no CI, inclusive 40 pedidos simultâneos sem passar do limite, expiração da janela, recurso à memória sem esperar nem expor a URL, URL malformada e teto de memória.

## 0.7.2 — Fuso do banco e expiração agendada (dezembro de 2026)

- **Correção (fuso):** a conexão com o PostgreSQL fixa `TimeZone=UTC` na aplicação e no seed. As colunas de data são `TIMESTAMP` sem fuso e o padrão `CURRENT_TIMESTAMP` usa o fuso da sessão; num servidor configurado com outro fuso, qualquer gravação feita pelo banco (SQL direto, trigger ou ferramenta externa) ficaria deslocada ao ser lida pelo Prisma. O Prisma preenche `@default(now())` no próprio cliente, então os dados atuais não foram afetados; a mudança é preventiva e tem teste de regressão. Azure e a imagem oficial do Docker já usam UTC.
- **Expiração de evidências em rotina agendada (#43):** a listagem `GET /api/evidencias` não altera mais dados. A rotina do agendador (`/api/cron/disparar-alertas`) expira as evidências de controles vencidos antes de abrir os achados de vencimento e de disparar os alertas, e cada execução que expira algo deixa registro na trilha de auditoria (`EVIDENCIAS_EXPIRADAS`).
- **Testes:** regressão de fuso e rotina de expiração contra PostgreSQL real.

## 0.7.1 — Correção de sobreposição e prints (dezembro de 2026)

- **Correção:** os modais e o painel lateral das telas de riscos, achados e detalhe do controle abriam por baixo do cabeçalho fixo, que escondia o título. Passam a usar a mesma camada do painel de evidências.
- **README:** prints novos (com dados fictícios) do painel, do registro de riscos, do detalhe do controle com a linha do tempo, do registro de teste e dos achados, e as seções de casos de uso, perfis, fluxo, segurança e permissões atualizadas com riscos, testes e achados.

## 0.7.0 — Testes de controle, achados e linha do tempo (dezembro de 2026)

- **Testes de controle:** resultado (passou, falhou, não testado), método (inspeção, observação, reexecução, indagação), período testado, procedimento, amostra, conclusão e, opcionalmente, a evidência aprovada analisada. Histórico por ciclo na tela do controle. Só AUDITOR e ADMIN testam, e o responsável pelo controle não testa o próprio controle (salvo `EVIDENCIA_AUTOAPROVACAO=true`, registrado no log). O banco recusa alterar ou apagar um teste; correções entram como novo teste.
- **Achados e planos de ação (CAPA):** teste reprovado abre achado na mesma transação; controle vencido abre achado pela rotina do agendador (índice único parcial garante um só aberto por controle, mesmo com execuções simultâneas); AUDITOR e ADMIN registram achados manuais. Prazo sugerido pela severidade (crítica 7, alta 15, média 30, baixa 60 dias). Ações corretivas e preventivas com responsável e prazo: o responsável pelo achado inclui ações e o responsável pela ação a conclui, descrevendo o que fez. Encerrar exige ao menos uma ação, todas concluídas, a verificação de eficácia descrita e alguém que não seja o responsável pelo achado. Achado encerrado não muda; só achado manual pode ser excluído.
- **Linha do tempo do controle:** nova tela `/controles/[id]` com último teste, achados abertos, riscos que o controle mitiga e todos os eventos (evidências enviadas e decididas, testes, achados, ações concluídas, vínculos com riscos).
- **Painel e alertas:** card de achados, aviso de achados com prazo estourado ou de severidade alta/crítica; e-mail ao responsável quando o prazo do achado chega em 7 dias ou estoura. O disparo manual do painel admin roda a mesma sequência do agendador.
- **Reset global** passa a apagar também riscos, testes e achados.
- **Testes:** unitários de prazos, encerramento, validação do teste e linha do tempo; de banco para independência do testador, achado automático, evidência aceita no teste, imutabilidade, permissões no plano de ação, segregação e corrida no encerramento, exclusão e rotina de vencimento concorrente.

Ao atualizar uma instalação existente, rode `npx prisma migrate deploy`.

## 0.6.0 — Registro de riscos (dezembro de 2026)

- **Registro de riscos:** ativo ou processo, ameaça, vulnerabilidade, categoria, responsável e próxima revisão. Probabilidade e impacto de 1 a 5, com risco inerente e residual (o residual não pode passar do inerente, conferido na API e no banco). Níveis: baixo (até 4), médio (5 a 9), alto (10 a 16) e crítico (17 a 25).
- **Mapa de calor 5×5** com visão inerente ou residual; clicar numa célula filtra a lista.
- **Riscos ligados aos controles** que os mitigam (N:N).
- **Aceite de risco com validade:** justificativa obrigatória e validade de até 365 dias. Só ADMIN aceita, e quem registrou o risco não aprova o aceite dele (salvo `EVIDENCIA_AUTOAPROVACAO=true`, registrado no log como autoaprovação). Um aceite vigente por vez. A revogação exige motivo, fica no histórico e devolve o risco para mitigação.
- **Painel e alertas:** novo card de riscos, aviso de riscos altos ou críticos e de aceites vencidos; o alerta por e-mail passa a avisar o responsável quando um aceite vence em 7 dias ou venceu sem renovação.
- **Auditoria:** criação, alteração (com a reavaliação de inerente e residual), exclusão, aceite e revogação vão para a trilha encadeada.
- **Testes:** unitários de nível, residual e validade; de banco para papéis, segregação no aceite, aceite duplicado, revogação e residual maior que o inerente.

- **Dependências:** `minimatch` 11.0.25 fixado por override no `typescript-eslint` (GHSA-p9q2-3w37-w9wr, ReDoS, só em desenvolvimento).

Ao atualizar uma instalação existente, rode `npx prisma migrate deploy`.

## 0.5.0 — Login corporativo e acabamento (dezembro de 2026)

- **Login corporativo (SSO):** Microsoft Entra ID e Google Workspace via OIDC. No Entra, só o tenant configurado entra, o perfil vem dos grupos do diretório a cada login (mudança de perfil encerra as sessões antigas) e um grupo de acesso pode restringir quem entra. No Google, só e-mail verificado e domínio do Workspace permitido. Conta local com o mesmo e-mail é vinculada no primeiro login e deixa de entrar por senha. Roteiro de configuração em `docs/sso.md`.
- **MFA do provedor:** login pelo Entra com `mfa` no claim `amr` (ou com acesso condicional declarado em `SSO_ENTRA_MFA_GARANTIDO`) cumpre o MFA obrigatório; nos demais casos vale o TOTP do GRCWeb.
- **Experiência de uso:** modais de confirmação e avisos no lugar de `confirm()`, `prompt()` e `alert()` (o "apagar tudo" exige digitar o próprio e-mail); busca sem acento e paginação nas listas de controles, requisitos, evidências e logs; e-mail ao remetente quando a evidência é aprovada ou rejeitada; selo de conta SSO na lista de usuários.
- **Docker Compose:** aplicação, migração e PostgreSQL em um comando, com sistema de arquivos somente leitura, sem capacidades extras e banco sem porta exposta. A imagem de migração também roda o seed do primeiro administrador.

## 0.4.0 — Segurança e qualidade alinhadas ao GovernorWeb (dezembro de 2026)

- **MFA obrigatório para todos os perfis:** sem segundo fator ativo, o painel só abre a tela de ativação e as APIs respondem 403 (`MFA_OBRIGATORIO`). O usuário não desativa o próprio MFA; para trocar de aparelho, o administrador redefine. Sessões antigas são atualizadas a partir do banco, sem novo login.
- **Trilha de auditoria à prova de adulteração:** o banco recusa alterar ou apagar registros, cada registro carrega o hash SHA-256 do anterior, a data vem do relógio do banco e o painel (Admin > Logs) mostra se a cadeia está íntegra. Os registros existentes foram encadeados na migração.
- **CSRF:** rotas de API que alteram dados só aceitam requisições da própria origem.
- **Docker:** imagens da aplicação (Next.js standalone, usuário sem privilégio) e da migração, com teste de fumaça e varredura do Trivy no CI. Dependabot passa a atualizar a imagem base.
- **Testes:** Vitest com testes unitários (cifragem AES-GCM, esquemas Zod, TOTP com bloqueio de replay, rate limit, escape de HTML) e testes de integração contra PostgreSQL real, que chamam as rotas de verdade: papel exigido, segregação de funções, revisões simultâneas, autoaprovação, revogação de sessão e usuário excluído. Novo job "Testes de banco" no CI.
- **Prisma 7:** migração do Prisma 5.22 para o 7.10.1, no mesmo padrão do GovernorWeb: gerador `prisma-client` com saída em `src/generated/prisma`, conexão pelo adaptador `@prisma/adapter-pg` e configuração do CLI em `prisma.config.ts`. Overrides de `effect` e `mysql2` para fechar alertas altos do CLI. Node.js 22.12 passa a ser o mínimo.
- **Dependências:** next 16.5.3, chart.js 4.6.3 e nodemailer 11.1.0 (PRs do Dependabot); `eslint-config-next` 16.5.3, `@types/react`, tsx e `@types/node` 22. O Dependabot deixa de propor TypeScript 7 e ESLint 10 até o `eslint-config-next` suportá-los.
- **CI e cadeia de suprimentos:** actions fixadas por SHA, `persist-credentials: false` e permissões mínimas por job; novos jobs de Semgrep, Trivy e SBOM (CycloneDX); workflows de OSV-Scanner e OpenSSF Scorecard; `npm ci --ignore-scripts`; Dependabot com grupos e cooldown de 7 dias; CODEOWNERS e templates de PR e issue.
- **Qualidade:** lint com `--max-warnings=0` e `no-explicit-any` como erro. Os 33 avisos herdados foram corrigidos com tipos reais (sessão tipada em `src/types/next-auth.d.ts`, `mensagemDeErro` para erros em `catch`) e os efeitos da tela de evidências passaram a descartar respostas antigas. Removido `src/lib/report-generator.ts`, que não era usado.
- **Segurança:** a decifragem AES-256-GCM (`src/lib/cripto.ts`) passa a exigir tag de autenticação de 16 bytes e IV de 12 bytes. Antes, uma tag truncada seria aceita, o que facilita forjar valores cifrados (achado do Semgrep, `gcm-no-tag-length`). Valores já gravados continuam válidos.
- **Documentação:** `CLAUDE.md`, modelo de ameaças STRIDE, registro de exceções de segurança com prazo e roteiro de configuração do repositório.
- **Roadmap:** papéis divididos com o [GovernorWeb](https://github.com/palexandrino/GovernorWeb). Conectores e revisões de acesso passam a ser dele; o GRCWeb recebe as métricas como evidência de controle (Fase 3). A Fase 2 passa a cobrir só o login corporativo (SSO, MFA obrigatório e desligamento).

## 0.3.0 — Aprovação e comentários em evidências (dezembro de 2026)

- **Aprovação com segregação de funções:** a evidência enviada entra como *Em análise*. Um AUDITOR ou ADMIN aprova ou rejeita, e quem enviou não pode revisar o próprio envio. Só a aprovação substitui a evidência vigente e renova o prazo do controle.
- **Contexto no envio:** campo obrigatório "O que este arquivo comprova?" e período de referência opcional.
- **Histórico e comentários por evidência:** conversa entre quem envia e quem revisa, com a aprovação ou a rejeição (e o parecer) registradas no mesmo histórico.
- **Painel lateral de detalhes** na tela de evidências, filtros por status com contagem e aviso de fila de revisão no painel principal.
- **Relatórios em PDF** passam a listar só as evidências aprovadas e vigentes.
- **Removido:** a alteração livre de status (`PATCH /api/evidencias`), que permitia contornar o fluxo de aprovação.
- **Novo:** variável `EVIDENCIA_AUTOAPROVACAO` para equipes de uma pessoa só (desligada por padrão).

Ao atualizar uma instalação existente, rode `npx prisma migrate deploy`. As evidências antigas continuam com o status atual e aparecem sem descrição.

## 0.2.0 — Revisão de segurança (dezembro de 2026)

Revisão completa do código com correção de 15 problemas:

- **Críticos:** `.env` versionado; rotas de normas, requisitos e evidências sem autenticação; segredo do cron escrito no front-end; seed com e-mail e senha fixos do administrador.
- **Altos:** evidências públicas em `public/uploads`; sem limite de tentativas no login e no MFA; qualquer usuário alterava controles; dependências não declaradas e vulneráveis (12 avisos do `npm audit`, 2 críticos); senha do SMTP devolvida ao navegador e guardada em texto puro.
- **Médios:** segredo do cron aceito na URL e comparado sem tempo constante; enumeração de usuários por tempo de resposta; IP de auditoria forjável; erros internos devolvidos ao cliente; injeção de HTML nos e-mails de alerta; CSP com `unsafe-inline` em scripts e CORS desnecessário.

Detalhes dos controles em [SECURITY.md](SECURITY.md).

Mudanças que exigem ação ao atualizar uma instalação existente:

1. Rodar `npx prisma migrate deploy` (novas colunas `mfaUltimoPasso` e `credenciaisAlteradasEm`).
2. Definir `APP_ENCRYPTION_KEY` e `CRON_SECRET` (veja `.env.example`) e trocar o `NEXTAUTH_SECRET`.
3. Mover os arquivos de `public/uploads/` para o novo diretório (`storage/uploads/` ou `UPLOAD_DIR`).
4. O agendador do cron passa a enviar o segredo no cabeçalho `Authorization: Bearer`.
