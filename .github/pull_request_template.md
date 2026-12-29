## O que muda

<!-- Descreva a mudança em poucas linhas. -->

## Checklist de segurança

- [ ] Toda rota nova chama `exigirSessao` (ou checa papel) e valida entrada com Zod
- [ ] Ações de auditor e admin respeitam a segregação de funções (quem envia não aprova)
- [ ] Nenhum segredo, token, evidência real ou dado pessoal no diff, em logs ou em mensagens de erro
- [ ] Uploads continuam com validação de tipo e tamanho
- [ ] Ação relevante gera registro em `LogAtividade`
- [ ] `docs/threat-model.md` atualizado, se a mudança cria ou altera uma fronteira de confiança
- [ ] CHANGELOG atualizado
