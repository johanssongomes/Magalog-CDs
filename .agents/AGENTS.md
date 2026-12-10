# Regras do Projeto

- Sempre que finalizar alterações de código, executar automaticamente:
  `git status; git add .; git commit -m "alteração realizada"; git push origin main`
- Sempre que criar uma nova página ou subpágina no sistema, incluir automaticamente seus IDs em `AVAILABLE_SUBPAGES` (`src/lib/authContext.tsx`) e conectar o controle de permissões (`hasPermission`) na página correspondente para aparecer em **Gestão de Usuários → Dados de Acesso & Permissões por Cargo**.
