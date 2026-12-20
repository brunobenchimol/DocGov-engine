# Estatuto de Governança — `docgov-engine`

**9 Leis Invioláveis de Engenharia** obrigatórias em todas as sessões e contribuições do motor standalone `docgov-engine`.

## Lei 1: Runtime Bun & Portabilidade
- Runtime oficial: Bun (`bun test`, `bun run build:linux`, `bun run build:windows`), adaptado ao shell/ambiente disponível (nativo, WSL ou container).
- Proibido commitar caminhos absolutos locais em código, testes ou docs.

## Lei 2: Teto Bimodal MCP & Paridade CLI/MCP
- Retornos JSON minificados (CLI e MCP) seguem `src/config/mcp_limits.ts` e `src/utils/mcp_hybrid_output.ts`:
  - `INLINE` (`<= 8192 B` via `MCP_INLINE_MAX_BYTES`): entrega `inline_markdown` integral (`\n`), `read_file_required: false`, *write-behind* (`enqueueWrite`) drenado por `flushPendingWrites()`;
  - `POINTER` (`<= 2048 B`, margem `<= 1800 B` com `[+N_TAGS_NO_DOSSIE]`): exige `await` síncrono no artefato principal e `companionWrites` antes de responder (`read_file_required: true`);
  - `SUMMARY` (`<= 1024 B`): retorno sintético dos 4 compiladores binários com gravação síncrona (`read_file_required: false`).
- `toc_map`, `dossie_hotspots_*.md` e `visao_auditoria_*.md` persistem em `state/` via `artifact_path`.

## Lei 3: Padrão Exact Copy-Paste Error (Zero Silent No-Op)
- Proibido retornar `status: "success"` se `applied_slots_count === 0` ou criar auto-conversões mágicas de chaves inválidas.
- Falhas de validação falham rápido usando os snippets canônicos mantidos em `src/contracts/errors.ts`, `src/contracts/gen5_contract_errors.ts` e `src/constants/workflow_guide.ts`.

## Lei 4: Sincronia de Self-Discovery
- Toda alteração de versão, tool, flag ou contrato sincroniza em lockstep: `--dump-spec` (`docs/especificacao_motor.md`), `--dump-spec-dir`, `DOCX_ENGINE_INSTRUCTIONS`, `DOCX_WORKFLOW_GUIDE_TEXT`, `getMcpToolsDefinition()`, `next_step_hint`, `README.md`, `ROADMAP.md`, `CHANGELOG.md`, `docs/ARCHITECTURE_AND_MODULES.md` e `docs/CAPABILITIES_EVOLUTION_HISTORY.md`.

## Lei 5: Neutralidade Institucional Absoluta
- Proibido citar órgãos, entes, estados ou municípios reais em código, testes, fixtures ou docs. Use apenas `ORGAO_CONTRATANTE`, `MUNICIPIO_GENERICO`, `ORGAO_A`, `ORGAO_B`, `AGU`, `MGI` e `TCU`.

## Lei 6: Resiliência de Caminhos & Cache Global
- Resolução independente de `process.cwd()`, priorizando `DOCGOV_REGISTRY_DIR` e busca ascendente; *sanity check* descarta templates do cache com `0` regras válidas.

## Lei 7: Ritual de Qualidade e Release Automatizada via Pipeline Externo
- Toda release exige: bump SemVer exclusivamente em `package.json` e `src/constants/meta.ts` (`VERSION`), `bun run test` verde, `--dump-spec` / `--dump-spec-dir`, commit convencional, tag anotada `vX.Y.Z` e push explícito.
- **Autodescoberta de Pipeline Externo:** existindo CI/CD para tags (`.github/workflows/`), o push da tag é o único gatilho canônico; é **TERMINANTEMENTE PROIBIDO** upload manual local ou `gh release create`.
- **Protocolo Observador & Dupla Defesa de Release Notes:** (1) a CI extrai título/corpo do `CHANGELOG.md` via `scripts/extract_release_notes.ts`; (2) após o push, acompanhe `gh run watch` e audite `gh release view vX.Y.Z`, ajustando apenas metadados via `gh release edit` se necessário (sem tocar nos binários).

## Lei 8: Micro-Commits Atômicos, Árvore Limpa & Memória Evolutiva
- Proibidos commits "Big Bang": fatiar em micro-commits semânticos (`feat`, `fix`, `refactor`, `test`, `docs`, `chore`) 100% verdes e reversíveis, fechando com `git status` limpo.
- **Comandos Canônicos:** proibidos `ps:inline_script`, `ps:inventory` e `bun -e` exploratórios quando existir comando canônico (`repo:probe`, `release:verify`, `release:bump`, `check:lines`).
- Atualizar autonomamente `CHANGELOG.md`, `ROADMAP.md` e o resumo em `docs/CAPABILITIES_EVOLUTION_HISTORY.md`.

## Lei 9: Modularidade, Guard Duplo & Economia de Contexto
- **Guard Duplo (`scripts/check_lines.ts`):** 100% dos `.ts` em `src/`, `test/`, `tests_live/` e `scripts/` respeitam `<= 500L` e `<= 43 KB` (`44.032 B`), allowlist zerada (`FAIL=0 | WARN=0`); `est_tokens` é apenas telemetria em `--report`. Testes modulares por domínio (`<= 500L`).
- **Passo 0 *Read-Only* & Leitura Cirúrgica:** delegação obrigatória via subagente *read-only* sempre que a descoberta inicial exigir leitura de `>= 3` arquivos desconhecidos (dispensada em ajustes cirúrgicos de 1–2 arquivos conhecidos). Proibido `read_file` integral em `ROADMAP.md`, `CHANGELOG.md` e `README.md` (use `repo:probe` ou `grep_search` + intervalo de linhas); leia arquivos `> 43 KB` por faixas de linha.
- **Testes Cirúrgicos:** rode apenas os testes afetados nos micro-commits intermediários; reserve `bun run test` e `bun run smoke:real` para o fechamento.

## Conectores Jurisdicionais
- Siga [`docs/JURIS_CONNECTOR_PLAYBOOK.md`](docs/JURIS_CONNECTOR_PLAYBOOK.md) (Fase 1 `/plan` + sondagem real; Fase 2 em 4 micro-commits).
