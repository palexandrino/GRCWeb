# Configuração do repositório no GitHub

Estas configurações não ficam no código: o mantenedor faz à mão, uma vez. Elas alimentam a nota do OpenSSF Scorecard.

## Settings > General

- [ ] Descrição e tópicos atualizados (`grc`, `compliance`, `iso27001`, `pci-dss`, `audit`, `nextjs`, `typescript`, `security`)
- [ ] Desmarcar Wikis e Projects se não forem usados

## Settings > Rules (ruleset) para `main`

- [ ] Bloquear force push e exclusão da branch
- [ ] Checks obrigatórios só quando todo merge passar por pull request (com push direto pelo GitHub Desktop, eles bloqueiam o push)

## Settings > Code security

- [ ] Dependency graph
- [ ] Dependabot alerts, malware alerts e Dependabot security updates
- [ ] Secret scanning com **push protection**
- [ ] Code scanning (CodeQL), configurado pelo workflow do repositório
- [ ] **Private vulnerability reporting** (é o canal do SECURITY.md)

## Settings > Actions > General

- [ ] Workflow permissions: **Read repository contents**
- [ ] Desmarcar "Allow GitHub Actions to create and approve pull requests"

## Releases

- [ ] Cada versão publicada com tag (`v0.4.0`…) e notas copiadas do CHANGELOG
