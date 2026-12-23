# ADR-E05 — Lei 3, `unknown_keys` & Equalização Gen5/Gen6

- **Status:** Ativo (`v2.0.1`)
- **Contexto:** Aliases implícitos (`camelCase` misturado com `snake_case`), campos no-op (`auditType`) e múltiplas chaves de diretório (`caseDir`/`outputDir`/`output_dir`) causavam falhas silenciosas e inflavam schemas.
- **Decisão:** Fail-fast estrito com snippets canônicos prontos para copiar/colar (zero `status: "success"` quando `applied_slots_count === 0`), reporte determinístico de `unknown_keys`, padronização Gen5/Gen6 em `snake_case` único, parâmetro único `workspace_dir` (CLI `--workspace-dir` / `-w`, diretório de saída direto) e remoção de `proposal_decision`, `auditType` e chaves de diretório legadas.
- **Invariante Protegida:** Zero *silent no-op* e paridade exata entre JSON Schema MCP, CLI e documentação de spec.
- **Onde Vive (`src` + `test`):** `src/contracts/errors.ts`, `src/contracts/gen5_contract_errors.ts`, `src/utils/forensics/gen6_contract_guard.ts`, `test/core/mcp_spec.test.ts`, `test/audit/nfe_key_validator.test.ts`.
- **Critério de Revogação:** Mudanças de contrato exigem nova versão SemVer minor/major com atualização lockstep em `spec/`, `workflow_guide.ts` e suítes de contrato.
