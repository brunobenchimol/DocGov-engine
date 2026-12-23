# ADR-E02 — Isolamento de 4 Domínios MCP & `docgov_engine_all`

- **Status:** Ativo (`v2.0.1`)
- **Contexto:** Um servidor monolítico de 16 ferramentas concentrava acoplamentos cruzados e custo elevado de `tools/list` em cada sessão do agente.
- **Decisão:** Manter um único binário compilado por OS expondo 4 servidores lógicos isolados via `--domain=docs|market|juris|audit` (`serverInfo.name = docgov_engine_<slug>`) e o agregado explícito `--domain=all` (`serverInfo.name = docgov_engine_all`), com `import()` tardio, `attachMcpBgSyncLifecycle` restrito a `juris`/`all` e `ALLOWED_CROSS_DOMAIN_RUNTIME_EDGES = []`.
- **Telemetria Certificada (`tools/list`):** `all = 22.825 chars (16) | docs = 5.737 (6) | market = 1.553 (2) | juris = 3.704 (2) | audit = 11.834 (6)`.
- **Invariante Protegida:** Zero arestas de runtime entre domínios e estabilidade de `serverInfo.name` por perfil.
- **Onde Vive (`src` + `test`):** `src/bin.ts`, `src/mcp/server.ts`, `src/mcp/domains.ts`, `scripts/domain_manifest.ts`, `test/core/mcp_domain_isolation.test.ts`.
- **Critério de Revogação:** Revisão formal da topologia de distribuição em caso de migração de binário único para múltiplos artefatos por domínio.
