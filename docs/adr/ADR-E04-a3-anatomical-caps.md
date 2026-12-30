# ADR-E04 — Caps Anatômicos A3 em `state/`

- **Status:** Ativo (`v2.0.12`)
- **Contexto:** Artefatos Markdown gerados em `state/` (`mapa_estrutural_*.md`, `radar_hotspots_*.md`, `indice_mestre_caso.md`, `inteiro_teor_anatomico.md`) ultrapassavam tetos práticos de leitura única (`read_file` ~45 KB).
- **Decisão:** Impor caps determinísticos em disco com offload transparente do conteúdo integral:
  - `mapa_estrutural_<stem>.md <= 18.432 B` (espelho estrutural puro, sem Bloco 1.3; offload para `conteudo_integral_<stem>.md` com índice panorâmico `1..N`, `MD:L<n>` `offset_zero`, cabeçalho original do Bloco 2 preservado e proteção dos blocos forenses — `ADR-E17`);
  - `radar_hotspots_<stem>.md <= 18.432 B` (Radar `Z1..Z14` + janelas `±12L`, cobrindo também `.docx`; omitido quando `includeRadar: false`; pref. `dossie_` exclusivo de `juris`);
  - `indice_mestre_caso.md <= 16.384 B` (com telemetria de volume na Tabela 1 + `TOTAL CONSOLIDADO`, legenda `state/` e Seção 3.2 por densidade forte — `ADR-E17`; offload `radar_zonas_caso.md` quando `> 40` hits; re-hidratável sem reabrir `inputs/` via `radarOnly: true` / `--radar-only`);
  - `inteiro_teor_anatomico.md <= 10.240 B`;
  - sínteses/ondas compactas de busca (`juris`/`pncp`) em `<= 1.800 chars`.
- **Invariante Protegida:** Todo artefato principal em `state/` cabe em leitura única determinística sem perda dos dados integrais em disco.
- **Onde Vive (`src` + `test`):** `src/tools/inspect/audit_view_split.ts`, `src/tools/inspect/audit_view_index.ts`, `src/tools/bootstrap/master_index_sections.ts`, `src/tools/bootstrap/radar_only.ts`, `src/tools/juris/anatomical_markdown.ts`, `test/docs/a3_audit_view_and_hotspots.test.ts`, `test/docs/audit_view_panoramic_273p.test.ts`, `test/docs/a3_master_index_caps.test.ts`, `test/docs/master_index_volume_telemetry.test.ts`, `test/docs/bootstrap_radar_only.test.ts`, `test/juris/a3_anatomical_caps_and_index.test.ts`.
- **Critério de Revogação:** Recalibração de valores apenas se limites de leitura dos hosts mudarem, preservando a garantia de offload sem truncamento silencioso.
