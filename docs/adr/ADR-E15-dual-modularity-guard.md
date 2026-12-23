# ADR-E15 — Guard Duplo de Modularidade (`<= 500L` e `<= 43 KB`)

- **Status:** Ativo (`v2.0.1`)
- **Contexto:** Arquivos monolíticos degradam leitura cirúrgica, aumentam custo de contexto e dificultam micro-commits atômicos e revisões seguras.
- **Decisão:** Impor `scripts/check_lines.ts` (allowlist zerada: `LEGACY_CONTEXT_ALLOWLIST = new Set()`) exigindo **`<= 500` linhas (`content.split("\n").length`) e `<= 43 KB` (`44.032 B` UTF-8)** em 100% dos arquivos `.ts` de `src/`, `test/`, `tests_live/` e `scripts/`.
- **Invariante Protegida:** `FAIL=0 | WARN=0` obrigatório em `check:lines`, `release:verify` e CI de release.
- **Onde Vive (`src` + `test`):** `scripts/check_lines.ts`, `scripts/check_lines_helpers.ts`, `scripts/release_verify.ts`, `.github/workflows/release.yml`.
- **Critério de Revogação:** Qualquer exceção exige ADR substitutiva explícita; preferir sempre fatiamento modular em submódulos coesos.
