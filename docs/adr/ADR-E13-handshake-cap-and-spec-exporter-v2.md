# ADR-E13 — Teto de Handshake (`<= 4 KB`) & Exportador Modular v2

- **Status:** Ativo (`v2.0.1`)
- **Contexto:** Instruções de handshake extensas e especificações monolíticas elevam o custo fixo por sessão e dificultam leitura sob demanda por domínio.
- **Decisão:** Limitar `DOCX_ENGINE_INSTRUCTIONS` em `<= 4.096 B` UTF-8 (validado em `release:verify` e `mcp_spec.test.ts`), manter `--dump-spec` (`docs/especificacao_motor.md`) como saída determinística gerada automaticamente, e expor `--dump-spec-dir` gerando `manifest.json` (`schema_version: 2`), `skill_spec.md` e 6 módulos em `specs/*.md` (cada um `<= 38.912 B`).
- **Invariante Protegida:** Zero crescimento silencioso do handshake MCP e paridade integral entre código, `tools/list`, `--dump-spec` e `--dump-spec-dir`.
- **Onde Vive (`src` + `test`):** `src/constants/instructions.ts`, `src/mcp/spec_exporter.ts`, `src/mcp/spec/`, `test/core/mcp_spec.test.ts`, `test/core/spec_dir_exporter.test.ts`.
- **Critério de Revogação:** Revisão dos tetos exige aprovação explícita e atualização lockstep de `release_verify.ts` e `spec_dir_exporter.test.ts`.
