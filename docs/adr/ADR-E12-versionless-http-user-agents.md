# ADR-E12 — Perfis HTTP `User-Agent` sem Versão SemVer do Motor

- **Status:** Ativo (`v2.0.1`)
- **Contexto:** Espalhar strings `User-Agent` com `docgov-engine/vX.Y.Z` exigia alterações desnecessárias a cada bump e acoplava clientes HTTP à versão do binário.
- **Decisão:** Centralizar todos os perfis HTTP em `src/config/user_agents.ts`:
  - `PORTAL_USER_AGENT` (compatível com portais públicos PNCP/JURIS, sem referenciar `docgov-engine` nem sua versão);
  - `GITHUB_API_USER_AGENT = "docgov-engine"` (sem versão semver hardcoded).
- **Invariante Protegida:** Zero acoplamento de bumps SemVer aos clientes HTTP e consistência de headers em todos os 11 módulos consumidores.
- **Onde Vive (`src` + `test`):** `src/config/user_agents.ts`, `src/core/updater.ts`, `src/tools/juris/providers/`, `src/tools/pncp/`, `test/core/user_agents.test.ts`.
- **Critério de Revogação:** Somente se uma API oficial exigir explicitamente versão no `User-Agent` por contrato documentado.
