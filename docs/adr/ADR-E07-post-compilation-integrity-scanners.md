# ADR-E07 — Scanners de Integridade Pós-Compilação

- **Status:** Ativo (`v2.0.1`)
- **Contexto:** Mesmo após preenchimento OpenXML válido, erros silenciosos de conteúdo (reset de numeração, prefixos trocados, cláusulas duplicadas, linhas parciais, totais não calculados e tabelas SLA conflitantes) podem escapar à revisão visual.
- **Decisão:** Executar `post_compile_alerts` automaticamente na inspeção pós-compilação sinalizando: `MULTILEVEL_NUMBERING_RESET`, `SECTION_PREFIX_MISMATCH`, `DUPLICATE_CLAUSE_NUMBER`, `PARTIAL_ITEM_ROW_CONTAMINATION`, `UNCALCULATED_TOTAL_ROW` e `DUPLICATE_CONFLICTING_SLA_TABLES`.
- **Invariante Protegida:** Toda anomalia estrutural pós-compilação gera alerta explícito e rastreável em `state/visao_auditoria_<stem>.md` e no JSON de inspeção.
- **Onde Vive (`src` + `test`):** `src/tools/inspect/integrity_scanner.ts`, `test/docs/numbering_anomaly_scanners.test.ts`.
- **Critério de Revogação:** Regras individuais só podem ser relaxadas com casos de teste demonstrando falso positivo sistêmico e zero perda de detecção em defeitos reais.
