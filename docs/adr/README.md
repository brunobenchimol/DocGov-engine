# Registro de Decisões Arquiteturais (ADRs) — `docgov-engine`

Catálogo canônico das decisões arquiteturais e invariantes vivas do motor standalone `docgov-engine` (`v2.0.12`).

> **Índice Mestre Cross-Repo:** consulte `DocGov/docs/adr/README.md` (no repositório irmão `DocGov`) para a visão integrada entre o motor determinístico (`ADR-E01..E17`) e a camada cognitiva/operacional.

## Índice de ADRs (`ADR-E01` .. `ADR-E17`)

| ID | Título | Status | Módulo Principal |
| :--- | :--- | :---: | :--- |
| [ADR-E01](ADR-E01-lei2-bimodal-pointer-budget.md) | Lei 2 Bimodal (`INLINE` / `POINTER` `P1/P2/P3` / `SUMMARY`) | Ativo | `src/config/mcp_limits.ts`, `src/utils/mcp_hybrid_output.ts` |
| [ADR-E02](ADR-E02-mcp-domain-isolation-and-all-server.md) | Isolamento de 4 Domínios MCP, Tetos por Domínio (`all <= 30.000`) & `docgov_engine_all` | Ativo | `src/bin.ts`, `src/config/mcp_limits.ts`, `src/mcp/server.ts`, `scripts/domain_manifest.ts` |
| [ADR-E03](ADR-E03-path-jail-eng10-and-ephemeral-scope.md) | Path Jail (`ENG-10`) & Escopos Efêmeros Isolados | Ativo | `src/utils/paths.ts`, `src/utils/workspace_paths.ts` |
| [ADR-E04](ADR-E04-a3-anatomical-caps.md) | Caps Anatômicos A3 em `state/` & Hidratação `radarOnly` | Ativo | `src/tools/inspect/audit_view_split.ts`, `src/tools/bootstrap/radar_only.ts`, `src/tools/juris/anatomical_markdown.ts` |
| [ADR-E05](ADR-E05-lei3-strict-schemas-and-equalization.md) | Lei 3, `unknown_keys`, Equalização Gen5/Gen6 & Auto-Roteamento `state/ -> ../output/` | Ativo | `src/contracts/gen5_contract_errors.ts`, `src/utils/forensics/gen6_contract_guard.ts`, `src/utils/ephemeral_scope.ts` |
| [ADR-E06](ADR-E06-openxml-structural-guardrails.md) | Guardrails Estruturais OpenXML (`<w:tc>`, `vMerge`, Guarda `C2`) | Ativo | `src/tools/openxml/markdown_table_converter.ts`, `src/tools/openxml/table_slot_builder.ts` |
| [ADR-E07](ADR-E07-post-compilation-integrity-scanners.md) | Scanners de Integridade Pós-Compilação | Ativo | `src/tools/inspect/integrity_scanner.ts` |
| [ADR-E08](ADR-E08-placeholder-highlight-default.md) | Destaque Padrão de Placeholders (`highlightPlaceholders: true`) | Ativo | `src/tools/openxml/docx_comments_injector.ts`, `src/tools/openxml/rich_text_highlight.ts` |
| [ADR-E09](ADR-E09-integer-cents-arithmetic.md) | Aritmética em Centavos Inteiros (`number` + `Math.round`) | Ativo | `src/core/budget_auditor.ts`, `src/demo_costs/`, `src/engineering/` |
| [ADR-E10](ADR-E10-pdf-five-classes-unpdf-v3.md) | Pipeline PDF em 5 Classes sobre `unpdf@^3.1.0` | Ativo | `src/utils/pdf.ts`, `src/utils/pdf/` |
| [ADR-E11](ADR-E11-juris-live-first-and-stj-triage.md) | Jurisprudência Live-First (TTL 24h) & Triagem `STJ` (`PUIL`/`SIRDR`) | Ativo | `src/tools/juris/providers/base_provider.ts`, `src/tools/juris/stj_precedent_triage.ts` |
| [ADR-E12](ADR-E12-versionless-http-user-agents.md) | Perfis HTTP `User-Agent` sem Versão SemVer do Motor | Ativo | `src/config/user_agents.ts` |
| [ADR-E13](ADR-E13-handshake-cap-and-spec-exporter-v2.md) | Teto de Handshake (`<= 4 KB`) & Exportador Modular v2 | Ativo | `src/constants/instructions.ts`, `src/mcp/spec_exporter.ts` |
| [ADR-E14](ADR-E14-unicode-nfc-ingestion.md) | Normalização Universal Unicode `NFD -> NFC` na Ingestão | Ativo | `src/utils/text.ts`, `src/utils/archives.ts` |
| [ADR-E15](ADR-E15-dual-modularity-guard.md) | Guard Duplo de Modularidade (`<= 500L` e `<= 43 KB`) | Ativo | `scripts/check_lines.ts`, `scripts/check_lines_helpers.ts` |
| [ADR-E16](ADR-E16-openxml-metadata-hygiene.md) | Higienizador / Anonimizador OpenXML (`.docx`, omissão de `<dc:title>` em `v2.0.10`, `state/context.json` em `v2.0.11`) | Ativo | `src/utils/openxml/metadata_sanitizer.ts`, `src/utils/openxml/metadata_hygiene_contract.ts` |
| [ADR-E17](ADR-E17-agnostic-cartography-and-panoramic-index.md) | Cartografia Agnóstica 3 Camadas, Índice Panorâmico `18 KB`, `est_tokens_total` (`Tile-512`) & `radarOnly` / `source_size_bytes` | Ativo | `src/utils/pdf/pdf_outline.ts`, `src/tools/inspect/docx_styles_parser.ts`, `src/core/cartography_headings.ts`, `src/tools/bootstrap/bootstrap_metrics.ts`, `src/tools/bootstrap/radar_only.ts` |

## Tabela De-Para do Motor (Termos Legados → Contratos Atuais `v2.0.12`)

| Termo / Referência Legada | Contrato / Referência Atual (`v2.0.12`) | ADR |
| :--- | :--- | :---: |
| `Itens 5..33` (`core_protocol.md`) | Seções semânticas organizadas por domínio técnico | [ADR-E13](ADR-E13-handshake-cap-and-spec-exporter-v2.md) |
| `ENG-01..08`, `ENG-11..16` (códigos soltos) | Contratos descritos em `specs/core_protocol.md` e `ADR-E01..E17` | [ADR-E06](ADR-E06-openxml-structural-guardrails.md) |
| `ENG-09` | Normalização Unicode `NFD -> NFC` na ingestão | [ADR-E14](ADR-E14-unicode-nfc-ingestion.md) |
| `ENG-10` | Path Jail (`cases/<slug>/`) & escopo efêmero `%TEMP%/docgov_ephemeral_inspect/` | [ADR-E03](ADR-E03-path-jail-eng10-and-ephemeral-scope.md) |
| `Leis 4, 5, 6, 8, 9` (numeração antiga em prose de specs) | Estatuto atual de 9 Leis (`AGENTS.md`) + `ADR-E01..E17` | [ADR-E15](ADR-E15-dual-modularity-guard.md) |
| `Tier 1 / Tier 2` (conversão DOCX→PDF) | `Word COM (primário)` / `Pure-JS (fallback)` | [ADR-E06](ADR-E06-openxml-structural-guardrails.md) |
| `Tier 1 / Tier 2 / Tier 3` (poda `POINTER`) | Prioridade explícita **`P1` (intocável) / `P2` (compactável) / `P3` (podável)** | [ADR-E01](ADR-E01-lei2-bimodal-pointer-budget.md) |
| `BigInt` (em descrições de auditoria orçamentária/DEMO) | Centavos inteiros e *basis points* via `number` + `Math.round` | [ADR-E09](ADR-E09-integer-cents-arithmetic.md) |
| `880 B` / `900 B` / `1024 B` (teto único de retorno) | `INLINE <= 8192 B` / `POINTER <= 2048 B` (margem `<= 1800 B`) / `SUMMARY < 1024 B` | [ADR-E01](ADR-E01-lei2-bimodal-pointer-budget.md) |
| `unpdf@2.1+` / `unpdf@2.1.0+` | `unpdf@^3.1.0` (zero dependências nativas de canvas) | [ADR-E10](ADR-E10-pdf-five-classes-unpdf-v3.md) |
| `colSpan >= 4` (regra `C2` antiga em changelog) | `C_k` (`colSpan <= 2`) → `C_{k+1}` (`colSpan >= 3` ou `cells.length <= 3`) | [ADR-E06](ADR-E06-openxml-structural-guardrails.md) |
| `autoTriggerKeywords` / catálogos curados congelados | Roteamento explícito + Live-First TTL 24h; `{tst,tce_sp,tcm_pa}_catalog.ts` só normalizam IDs | [ADR-E11](ADR-E11-juris-live-first-and-stj-triage.md) |
| `proposal_decision` (Gen6) | Campo podado na equalização `v2.0.1` (`unknown_keys` rejeita) | [ADR-E05](ADR-E05-lei3-strict-schemas-and-equalization.md) |
| `auditType` / `audit_type` (Gen5) | Antigo no-op removido na equalização `v2.0.1` (`unknown_keys` rejeita) | [ADR-E05](ADR-E05-lei3-strict-schemas-and-equalization.md) |
| `raw.output_dir` / `outputDir` / `caseDir` (Gen5/Gen6) | Parâmetro único `workspace_dir` (CLI `--workspace-dir` / `-w`, saída direta) | [ADR-E05](ADR-E05-lei3-strict-schemas-and-equalization.md) |
| `docgov_engine` (servidor agregado `--domain=all`) | **`docgov_engine_all`** (`--domain=all`, 17 ferramentas) | [ADR-E02](ADR-E02-mcp-domain-isolation-and-all-server.md) |
| `module5_reajusted_by_cct_salary_index` (`#15` DEMO) | **`module5_readjusted_by_cct_salary_index`** (`unknown_keys` rejeita typo antigo) | [ADR-E05](ADR-E05-lei3-strict-schemas-and-equalization.md) |
| `status: "CONFORME" \| "NAO_CONFORME" \| "blocked"` (`#11`–`#16`) | `status: "success" \| "error"` + **`decision`** (`APPROVED` / `APPROVED_WITH_WARNINGS` / `DILIGENCE_REQUIRED` / `REJECTED`) | [ADR-E05](ADR-E05-lei3-strict-schemas-and-equalization.md) |
| `background_copy.status: "started" \| "active"` (MCP `bootstrap_case`) | **`"completed"`** (ou `"idle"` quando vazio; `"started"` apenas em `detachedCli`) | [ADR-E01](ADR-E01-lei2-bimodal-pointer-budget.md) |
| Cortes legados `920 / 990 / 1015 B` (`bootstrap_case`) | Orçamento bimodal Lei 2 (`INLINE <= 8192 B` / `POINTER <= 1800 B` margem / `2048 B` hard) | [ADR-E01](ADR-E01-lei2-bimodal-pointer-budget.md) |
| `visao_auditoria_<stem>.md` / `audit_view_path` / `visao_auditoria_path` / `dossie_path` | **`mapa_estrutural_<stem>.md` / `structural_map_path`** (corte limpo `v2.0.6`, zero alias) | [ADR-E04](ADR-E04-a3-anatomical-caps.md) |
| `dossie_hotspots_<stem>.md` / `dossie_hotspots_path` / `matriz_zonas_caso.md` | **`radar_hotspots_<stem>.md` / `radar_hotspots_path` / `radar_zonas_caso.md`** (`v2.0.11`; `dossie_` exclusivo de `juris`) | [ADR-E17](ADR-E17-agnostic-cartography-and-panoramic-index.md) |
| `relatorio_fiscalizacao_contratual.*` / `dossie_fiscalizacao_contratual.md` | **`laudo_execucao_contratual.{json,md}`** (`v2.0.11`) | [ADR-E05](ADR-E05-lei3-strict-schemas-and-equalization.md) |
| `dossie_governanca_arp.json` / `visao_governanca_arp.md` | **`laudo_governanca_arp.{json,md}`** (`v2.0.11`) | [ADR-E05](ADR-E05-lei3-strict-schemas-and-equalization.md) |
| `dossie_julgamento_proposta_tic.json` / `visao_julgamento_proposta_tic.md` (+ aliases `relatorio_julgamento_tic.json`, `dossie_julgamento_tic.md`) | **`laudo_julgamento_tic.{json,md}`** (`v2.0.11`, zero aliases) | [ADR-E05](ADR-E05-lei3-strict-schemas-and-equalization.md) |
| `dossie_contratacao_direta.json` / `visao_contratacao_direta.md` (+ aliases `relatorio_contratacao_direta.json`, `dossie_contratacao_direta.md`) | **`laudo_contratacao_direta.{json,md}`** (`v2.0.11`, zero aliases) | [ADR-E05](ADR-E05-lei3-strict-schemas-and-equalization.md) |
| `demo_regime_audit.{json,md}` / `engineering_works_audit.{json,md}` / `contract_lifecycle_<stem>.{json,md}` | **`laudo_demo.{json,md}` / `laudo_obras.{json,md}` / `laudo_ciclo_vida_<stem>.{json,md}`** (`v2.0.11`) | [ADR-E05](ADR-E05-lei3-strict-schemas-and-equalization.md) |
| `cases/<slug>/context.json` (fallback raiz em `TotalTime`) | **`cases/<slug>/state/context.json`** (`v2.0.11`, zero fallback na raiz) | [ADR-E16](ADR-E16-openxml-metadata-hygiene.md) |
