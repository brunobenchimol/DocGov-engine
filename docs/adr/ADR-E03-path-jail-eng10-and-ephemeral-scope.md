# ADR-E03 — Path Jail (`ENG-10`) & Escopos Efêmeros Isolados

- **Status:** Ativo (`v2.0.1`)
- **Contexto:** Chamadas MCP oriundas de IDEs podem executar com `process.cwd()` fora do repositório, além do risco de *path traversal* ou symlink escape fora da pasta do caso.
- **Decisão:** Resolver caminhos de forma independente de `process.cwd()` (`resolveWorkspacePath`), confinar gravações de caso em `cases/<slug>/`, bloquear inicialização acidental na raiz Git (`bootstrap_case`), e isolar inspeções/buscas fora de caso em `%TEMP%/docgov_ephemeral_inspect/` (identificador diagnóstico legado: `ENG-10`).
- **Invariante Protegida:** Zero escrita acidental em pastas da IDE, repositórios de código-fonte ou fora da árvore permitida.
- **Onde Vive (`src` + `test`):** `src/utils/paths.ts`, `src/utils/workspace_paths.ts`, `src/tools/bootstrap.ts`, `test/core/workspace_paths.test.ts`, `test/docs/bootstrap_guardrails.test.ts`.
- **Critério de Revogação:** Nunca revogado para traversal/symlink; eventuais novos escopos controlados exigem atualização explícita da allowlist de raízes permitidas.
