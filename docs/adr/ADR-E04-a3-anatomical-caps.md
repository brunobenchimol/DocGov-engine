# ADR-E04 — Caps Anatômicos A3 em `state/`

- **Status:** Ativo (`v2.0.1`)
- **Contexto:** Artefatos Markdown gerados em `state/` (`visao_auditoria_*.md`, `indice_mestre_caso.md`, `inteiro_teor_anatomico.md`) ultrapassavam tetos práticos de leitura única (`read_file` ~45 KB).
- **Decisão:** Impor caps determinísticos em disco com offload transparente do conteúdo integral:
  - `visao_auditoria_<stem>.md <= 18.432 B` (offload para `conteudo_integral_<stem>.md`);
  - `indice_mestre_caso.md <= 16.384 B`;
  - `inteiro_teor_anatomico.md <= 10.240 B`;
  - sínteses/ondas compactas de busca (`juris`/`pncp`) em `<= 1.800 chars`.
- **Invariante Protegida:** Todo artefato principal em `state/` cabe em leitura única determinística sem perda dos dados integrais em disco.
- **Onde Vive (`src` + `test`):** `src/tools/inspect/audit_view_split.ts`, `src/tools/bootstrap/master_index_sections.ts`, `src/tools/juris/anatomical_markdown.ts`, `test/docs/a3_audit_view_and_hotspots.test.ts`, `test/docs/a3_master_index_caps.test.ts`, `test/juris/a3_anatomical_caps_and_index.test.ts`.
- **Critério de Revogação:** Recalibração de valores apenas se limites de leitura dos hosts mudarem, preservando a garantia de offload sem truncamento silencioso.
