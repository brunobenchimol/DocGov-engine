# ADR-E01 — Lei 2 Bimodal (`INLINE` / `POINTER` `P1/P2/P3` / `SUMMARY`)

- **Status:** Ativo (`v2.0.2`)
- **Contexto:** Payloads MCP extensos estouravam limites de contexto do host ou perdiam tags críticas sob truncamento ad hoc de `< 900 B` / `< 1024 B` (e cortes legados `920/990/1015 B` no `bootstrap_case`).
- **Decisão:** Padronizar três modos determinísticos e minificados com paridade estrita CLI/MCP:
  - `INLINE` (`<= 8.192 B` via `MCP_INLINE_MAX_BYTES`): entrega `inline_markdown` integral (`\n`), `read_file_required: false` e *write-behind* (`enqueueWrite` drenado por `flushPendingWrites()`).
  - `POINTER` (`<= 2.048 B`, margem segura `<= 1.800 B`): exige `await` síncrono no artefato principal e `companionWrites`/`syncCompanionWrites`, `read_file_required: true`, e ordem explícita de poda **`P1` (intocável) / `P2` (compactável) / `P3` (podável primeiro)** preservando `[+N_TAGS_NO_DOSSIE]`.
  - `SUMMARY` (`< 1.024 B`): exclusivo dos 4 compiladores binários (`build_docx_template`, `fill_docx_template`, `generate_audit_docx`, `generate_technical_note_docx`), com gravação síncrona e `read_file_required: false`.
- **Invariante Protegida:** Nenhum retorno excede o teto do seu modo; nenhuma tag crítica é descartada silenciosamente sem sentinela `[+N_TAGS_NO_DOSSIE]`.
- **Onde Vive (`src` + `test`):** `src/config/mcp_limits.ts`, `src/utils/mcp_hybrid_output.ts`, `src/tools/juris/juris_hybrid_envelopes.ts`, `test/core/a3_pointer_priority.test.ts`.
- **Critério de Revogação:** Apenas se o protocolo MCP / hosts consumidores padronizarem streaming paginado nativo que substitua envelopes `INLINE`/`POINTER`, com atualização coordenada de `mcp_limits.ts` e suítes de contrato.
