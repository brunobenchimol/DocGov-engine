# ADR-E02 — Isolamento de 4 Domínios MCP, Tetos por Domínio & `docgov_engine_all`

- **Status:** Ativo (`v2.0.4` — recalibrado sobre a baseline `v2.0.3`)
- **Contexto:** Um servidor monolítico concentrava acoplamentos cruzados e o antigo teto único congelado em `24.350` chars sobre `--domain=all` bloqueava novas ferramentas mesmo com folga real por domínio (`audit`, `market`) e abaixo do gatilho `Lazy` do host (`30.000` chars).
- **Decisão:** Manter um único binário compilado por OS expondo 4 servidores lógicos isolados via `--domain=docs|market|juris|audit` (`serverInfo.name = docgov_engine_<slug>`) e o agregado explícito `--domain=all` (`serverInfo.name = docgov_engine_all`), com `import()` tardio, `attachMcpBgSyncLifecycle` restrito a `juris`/`all` e `ALLOWED_CROSS_DOMAIN_RUNTIME_EDGES = []`. Os limites de `tools/list` (`JSON.stringify(tools).length`) ficam centralizados em `src/config/mcp_limits.ts`:
  - **Por domínio (`MCP_DOMAIN_TOOLS_LIST_MAX_CHARS`):** `docs <= 8.000` | `market <= 4.000` | `juris <= 4.500` | `audit <= 16.500` chars.
  - **Guarda de segurança agregada (`MCP_ALL_TOOLS_LIST_MAX_CHARS`):** `all <= 30.000` chars (`30.010` com wrapper `{"tools":...}`).
- **Telemetria Certificada (`tools/list` — `v2.0.11`, com `#17` compacta `838 B`, modo MD em `generate_audit_docx` e `radar_hotspots` / `mapa/radar.` `-2 chars`):** `all = 24.970 chars (17) | docs = 7.043 (6) | market = 1.553 (2) | juris = 3.704 (2) | audit = 12.673 (7)`. Atalho DX rápido: `bun run tools:budget` (`--breakdown`).
- **Invariante Protegida:** Zero arestas de runtime entre domínios, estabilidade de `serverInfo.name` por perfil e disciplina de orçamento `tools/list` por domínio + `all <= 30.000` chars.
- **Onde Vive (`src` + `test`):** `src/bin.ts`, `src/config/mcp_limits.ts`, `src/mcp/server.ts`, `src/mcp/domain_router.ts`, `src/mcp/domain_loaders.ts`, `scripts/domain_manifest.ts`, `test/core/mcp_domain_isolation.test.ts`, `test/core/spec_dir_exporter.test.ts`.
- **Critério de Revogação:** Revisão formal da topologia de distribuição em caso de migração de binário único para múltiplos artefatos por domínio ou mudança do gatilho `Lazy` do host.
