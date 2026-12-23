# ADR-E06 — Guardrails Estruturais OpenXML (`<w:tc>`, `vMerge`, Guarda `C2` & PDF Híbrido)

- **Status:** Ativo (`v2.0.1`)
- **Contexto:** Manipulação OpenXML em templates reais sofre com células mescladas (`<w:gridSpan>`, `<w:vMerge>`), resets de numeração Word (`1.1/1.1.1`) e tabelas Markdown injetadas como texto bruto.
- **Decisão:** Garantir paridade físico-virtual `<w:tc>`/`gridSpan`/`vMerge`, `loop_table_rows` sem fusão horizontal, `remove_table_rows` bottom-up preservando `vMerge restart`, conversão automática Markdown → `<w:tbl>`, **Guarda `C2`** real de checkbox curto (`C_k` com `colSpan <= 2` seguido de `C_{k+1}` com **`colSpan >= 3` ou `cells.length <= 3`**), e exportação DOCX → PDF em 2 níveis (**Word COM (primário)** / **Pure-JS (fallback)**).
- **Invariante Protegida:** Integridade estrutural ECMA-376 em tabelas, listas e exportações PDF sem depender de Office instalado no fallback.
- **Onde Vive (`src` + `test`):** `src/tools/openxml/markdown_table_converter.ts`, `src/tools/openxml/table_slot_builder.ts`, `src/tools/inspect/toc_and_compactor.ts`, `src/utils/pdf_exporter.ts`, `src/utils/pdf/purejs_docx_renderer.ts`, `test/docs/checkbox_redirect_orphans.test.ts`.
- **Critério de Revogação:** Somente mediante evidência de regressão em documentos reais que exija refinamento geométrico da heurística `C2` ou substituição do backend Pure-JS.
