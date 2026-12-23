# ADR-E14 — Normalização Universal Unicode `NFD -> NFC` na Ingestão

- **Status:** Ativo (`v2.0.1`)
- **Contexto:** Arquivos oriundos de macOS/ZIP ou portais públicos frequentemente apresentam nomes e textos acentuados em forma decomposta (`NFD`), causando falhas de matching, busca e deduplicação em Windows/Linux.
- **Decisão:** Aplicar normalização universal Unicode **`NFC`** na ingestão de arquivos, extração de arquivos compactados e resolução resiliente `NFC/NFD` no filesystem (identificador histórico legado: `ENG-09`).
- **Invariante Protegida:** Igualdade determinística de caminhos, chaves e textos acentuados entre macOS, Windows e Linux.
- **Onde Vive (`src` + `test`):** `src/utils/text.ts`, `src/utils/archives.ts`, `test/docs/bootstrap_archives.test.ts`.
- **Critério de Revogação:** Não aplicável enquanto houver interoperabilidade multi-OS.
