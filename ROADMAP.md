# 🗺️ ROADMAP OFICIAL — `docgov-engine` (v2.0.11)

> **Memória Histórica:** Marcos concluídos de `v1.0.0` a `v1.7.16` foram consolidados em [`docs/ROADMAP_ARCHIVE.md`](docs/ROADMAP_ARCHIVE.md) e no [`CHANGELOG.md`](CHANGELOG.md).
> **Propósito & Natureza Standalone:** Fonte da verdade sobre o planejamento ativo do motor, operável de forma autônoma via CLI ou MCP (`--domain=all|docs|market|juris|audit`).
> **Política de Versionamento (Lockstep `DocGov` ↔ `docgov-engine`) & Corte Limpo `v2.0.0`:** A tag `v1.7.18` (`main @ 9ee84d5`) permanece intacta como ponto limpo de regressão e *rollback*. Sem release `v1.8.0` intermediária, o projeto concluiu o *Clean Cut* diretamente em `v2.0.0` (absorvendo a antiga frente `v1.7.22` de Otimização Markdown e realocando o antigo Ciclo 3 para `v2.1.x+`), conforme [`docs/RFC_V2_ENGINE.md`](docs/RFC_V2_ENGINE.md).

---

### 📊 Matriz de Gerações Pareadas (Lockstep DocGov ↔ docgov-engine)

| Geração | Versão Pareada | Foco Funcional Estratégico no Motor | Status |
| :--- | :--- | :--- | :--- |
| **Gerações 1–7.16** | `v1.0.x`–`v1.7.16` | Núcleo OpenXML/PDF/XLSX, Gen5 (Contratos/ARP/PAS), Gen6/6.5 (TIC, Direta, DEMO, Obras), Gen7.0 (Forense), Lei 2 Bimodal, Guard Duplo, `--dump-spec-dir` e Ondas 3–4 JURIS (`12/12` cortes Live-First) — ver [`docs/ROADMAP_ARCHIVE.md`](docs/ROADMAP_ARCHIVE.md) | `[CONCLUÍDO]` |
| **Geração 7.17** | `v1.7.17` | Buffer de Estabilização Onda 4 JURIS (`TCE-PR`, `TCE-SP`, `TCE-PA`, `TCE-MG`, `TCM-PA`, `TCU`, `STJ` + `canonical_id`/`Relator`) & Faxina Documental (`ROADMAP`/`README`) | `[CONCLUÍDO]` |
| **Geração 7.18** | `v1.7.18` | Hotfix Final Onda 4 JURIS (`P0.1`–`P2.6`: `TCE-PR`, `TCE-SP` acórdão PDF, `TCM-PA`, `STF`, `TCE-MG`) & Sinais Factuais Puros (`truncated_layers`, `decision_year`, `age_years`, `adverse_hits_count`) — **ponto limpo de rollback em `main @ 9ee84d5`** | `[CONCLUÍDO]` |
| ~~**Geração 7.22**~~ | ~~`v1.7.22`~~ | Otimização de `cases/*/state/*.md` e visões Markdown dos conectores — **absorvida integralmente pela `v2.0.0`** | `[ABSORVIDO -> v2.0.0]` |
| **Major `v2.0.0`** | `v2.0.0` | **Clean Cut Arquitetural (4 Domínios, Higiene Anti-`45,2 KB`, Testes Seletivos, `juris:probe`, `unpdf@^3.1.0` & `user_agents.ts`)** — binário único `--domain=<slug>`, 4 servidores MCP, corte de 4 acoplamentos, tetos em `state/` e manifesto de testes (ver [`docs/RFC_V2_ENGINE.md`](docs/RFC_V2_ENGINE.md)) | `[CONCLUÍDO]` |
| **Patch `v2.0.2`** | `v2.0.2` | **Sanitização Pós-OCR, `bootstrap_case` (`size_bytes` + Fim do Falso `active`), Equalização Integral `#11`–`#16` (`status`/`decision`, `warning_tags`, Guards Recursivos, Zero Phantom Paths) & `check:lines` Compacto** | `[CONCLUÍDO]` |
| **Patch `v2.0.3`** | `v2.0.3` | **Higienizador / Anonimizador de Metadados OpenXML (`.docx`)** — perfis `clean`/`institutional`, renovação `w:rsidRoot` + limpeza `w:rsid*`, `TotalTime` real (`state/`, `output/`, `context.json`, clamp `[1, 480]`) e `comments_policy` (`keep|anonymize|strip`) nos compiladores `.docx` existentes (zero nova tool MCP; `ADR-E16`) | `[CONCLUÍDO]` |
| **Patch `v2.0.4`** | `v2.0.4` | **Fundação `#17 docgov_audit_contract_lifecycle` (`act_issuance`, `Assert 38`, zero `.docx` hardcoded), Recalibração `ADR-E02` (`docs: 8k`, `market: 4k`, `juris: 4,5k`, `audit: 16,5k`, `all <= 30k`), `specs/audit_lifecycle.md` & Teste de Lote em `fill_docx_template`** | `[CONCLUÍDO]` |
| **Patch `v2.0.5`** | `v2.0.5` | **Hotfix Pós-Smoke ACT (`ENG-10` em `inspect_doc` fora de `cases/`, Regra `3.4a` Consórcio Warning & Scanner `TABLE_COLUMN_COUNT_MISMATCH`)** — zero nova tool MCP (`0` bytes em `tools/list`) | `[CONCLUÍDO]` |
| **Patch `v2.0.6`** | `v2.0.6` | **Refactor Puro de Higiene Documental** — corte limpo para `mapa_estrutural_*.md` (sem Bloco 1.3), Radar `Z1..Z14` exclusivo em `dossie_hotspots_*.md` (incl. `.docx`), unificação `structural_map_path`/`dossie_hotspots_path`, `includeRadar`/`--no-radar` (`autoInspect: false` para radar) e fix determinístico `tcdf_wave3` | `[CONCLUÍDO]` |
| **Patch `v2.0.7`** | `v2.0.7` | **Onda 1 — Cartografia Agnóstica de Precisão (`ADR-E17`), Índice Panorâmico `18 KB` (`MD:L` `offset_zero`), Densidade Forte `Seção 3.2`, Telemetria de Volume em `Seção 1`, Ingestão `.md`/`.txt` no `bootstrap_case` & `smoke:real` Multi-Órgão (`17/17`)** — `0 chars` de delta em `tools/list` (`24.793`) | `[CONCLUÍDO]` |
| **Patch `v2.0.8`** | `v2.0.8` | **Onda 1.5 — Saneamento Determinístico do Motor (Bugs A–F):** filtro físico de papel timbrado RGBA/XObject, OCR page-scoped (`ObjStm` guard + `TJ` coeso + sanity guard), higiene estrutural `outline_headings` & zero rótulo fantasma, orçamento balanceado `18 KB` em `dossie_hotspots`, tabelas aninhadas + mídia `word/media/*` em DOCX & `isPostCompile` em `integrity_scanner` (`0 chars` de delta em `tools/list`: `24.793`) | `[CONCLUÍDO]` |
| **Patch `v2.0.9`** | `v2.0.9` | **Lockstep Onda 2 (Fila de Prioridade Multimodal `cap=20`, Gate Nativo `tools/list` `ADR-E02` & Pareamento Fan-Out `DocGov`)** — Tier 1 (`FULL_PAGE_SCAN` / `HYBRID_HEADER_SCAN_TRAP`) > Tier 2 (`EMBEDDED_VISUAL_ASSET`) antes do teto `20`, checagem nativa dos 4 domínios + `all` em `release:verify(:fast)` e `0 chars` de delta em `tools/list` (`24.793`) | `[CONCLUÍDO]` |
| **Patch `v2.0.10`** | `v2.0.10` | **Moeda Única `est_tokens_total` (`Tile-512` texto + mídia) + Legenda `state/` na Tabela 1, Compilação Direta `MD -> DOCX` em `generate_audit_docx` (`AUDIT_REPORT` + `COMPETITIVE_INTEL`) & Omissão Limpa de `<dc:title>`** — `+179 chars` em `tools/list` (`all = 24.972`, `docs = 7.045`) | `[CONCLUÍDO]` |
| **Patch `v2.0.11`** | `v2.0.11` | **Higiene & Rebatismo Semântico (`state/laudo_*.{json,md}` sem aliases, `radar_hotspots_*`/`radar_zonas_caso.md`/`radar_hotspots_path`, `state/context.json` zero fallback + `PROTECTED_ROOT_FILES` `26 -> 21`, `docx_size_bytes`/`pdf_size_bytes` em `SUMMARY < 1.024 B` com poda defensiva & `bun run tools:budget`)** — `all = 24.970`, `docs = 7.043` (`-2 chars`) | `[CONCLUÍDO]` |
| **Série `v2.0.12+`** | `v2.0.12+` *(antigo Ciclo 3)* | **Travas Legais Binárias do Pregoeiro (`Assert 39`, `audit`) & Prova de Conceito `PoC` Dual-Mode (`Assert 40`, `audit`)** | `[PLANEJADO]` |
| **Minor `v2.1.0`** | `v2.1.0` | **Ciclo de Vida Contratual Consolidado (`Assert 41`, `src/contract_lifecycle/` 100% puro de pós-contratação: `act_issuance`, `closure_trd`, `mutability_readjustment`, reajuste)** — `SICX` alocado em `#14` (contratação direta) e `PCA` em planejamento | `[PLANEJADO]` |
| **Patch `v2.1.1`** | `v2.1.1` | **Ponte Open-Data Econômico (`Assert 42`, `fetch_official_economic_indices` — `BACEN`/`IBGE`)** | `[PLANEJADO]` |
| **Série `v2.2.x`** | `v2.2.x` | **Open Data (`fetch_supplier_integrity`, `fetch_cnpj_profile`) & Expansão `market` (`CATMAT/CATSER` + Preços Homologados 12m) — `Asserts 43–45`** | `[PLANEJADO]` |
| **Série `v2.3.x`** | `v2.3.x` | **Antifraude `ALERT-ONLY` (`docgov_audit_antifraud_and_integrity` + Radar Antifraude v2) — `Asserts 46–47`** | `[PLANEJADO]` |
| **Série `v2.4.x+`** | `v2.4.x+` | **Verticais Setoriais Profundas (`Assert 48+`)** — iniciando por **Cloud FinOps & Licenciamento Enterprise de TIC** | `[PLANEJADO]` |

---

## 🔌 TRILHA CONTÍNUA DE CONECTORES JURISPRUDENCIAIS SOB DEMANDA (On-Demand Track — Patch `+0.0.1`)

> **Protocolo Operacional:** Homologação incremental seguindo o playbook em [`docs/JURIS_CONNECTOR_PLAYBOOK.md`](docs/JURIS_CONNECTOR_PLAYBOOK.md) (Live-First + Cache TTL 24h + Triagem Nativa).

| Nível / Onda | Tribunais / Cortes | Cobertura e Estratégia | Status |
| :--- | :--- | :--- | :--- |
| **1. Base Homologada (12/12)** | **Federais:** `TCU`, `STJ`, `STF`, `TST`, `AGU/CGU`<br>**Estaduais / DF:** `TCE-PA`, `TCE-CE`, `TCDF`, `TCE-SP`, `TCE-MG`, `TCE-PR`<br>**Municipal:** `TCM-PA` | Arquitetura Live-First + Cache TTL 24h + Triagem Nativa em 6 blocos (`tst_triage`, `agu_triage`, `tcu_triage`, `stf_triage`, `stj_triage`, `tc_triage`), coexistência por `sphere` (`STATE`/`MUNICIPAL`/`ALL`) e roteamento plug-and-play. | `[x] HOMOLOGADO` |
| **2. Tribunais Municipais (1/5)** | `[x] TCM-PA`<br>`[ ] TCM-SP`, `[ ] TCM-RIO`, `[ ] TCM-BA`, `[ ] TCM-GO` | **Alta Prioridade:** Coexistência por `sphere` e higiene anti-colisão com TCEs homônimos. | `[ ] PRIORIDADE 1` |
| **3. Grandes Cortes Estaduais (6 TCEs)** | `[ ] TCE-RJ`, `[ ] TCE-RS`, `[ ] TCE-PE`, `[ ] TCE-BA`, `[ ] TCE-SC`, `[ ] TCE-AM` | **Alta Prioridade:** Busca Live-First, extração estruturada e triagem nativa para os maiores tribunais estaduais restantes. | `[ ] PRIORIDADE 2` |
| **4. Demais 15 TCEs Estaduais** | `GO`, `ES`, `MT`, `MS`, `MA`, `RN`, `PB`, `AL`, `SE`, `PI`, `RO`, `AC`, `AP`, `RR`, `TO` | **Graceful Fallback Ativo:** Acionamento automático da camada federal com aviso amigável; homologáveis sob demanda via patch `+0.0.1`. | `[ ] SOB DEMANDA` |
| **5. Justiça Federal (`TRF-1` e `TRF-2..6`)** | `[ ] TRF-1` (Prioridade Complementar) · `[ ] TRF-2` a `TRF-6` (Sob Demanda) | **Opt-In (`defaultFederal: false`):** Acionamento explícito ou citação direta para contencioso federal de licitações e contratos. | `[ ] PRIORIDADE 3` |

---

## 🛠️ MARCOS PLANEJADOS (DETALHAMENTO)

### MARCO `v2.0.0` — Clean Cut Arquitetural (4 Domínios, Higiene Anti-`45,2 KB`, Testes Seletivos, `juris:probe` & `unpdf@^3.1.0`) `[CONCLUÍDO]`
> **Especificação Canônica:** [`docs/RFC_V2_ENGINE.md`](docs/RFC_V2_ENGINE.md) *(absorve integralmente a antiga Otimização Markdown `v1.7.22`; `v1.7.18` em `main @ 9ee84d5` preservada intacta como rollback)*.
- [x] **2.0.1. Partição em 4 Domínios em 1 Binário Único (`--domain=all|docs|market|juris|audit`):** Manutenção de 1 binário/OS (`SHA256SUMS.txt` único, `install.{sh,ps1}` e `updater.ts` intactos), 4 servidores MCP padrão (`docgov_engine_{docs,market,juris,audit}`), lazy `import()`, `attachMcpBgSyncLifecycle` restrito a `juris`/`all` e corte dos 4 acoplamentos cruzados (`tactical_compiler`, `shared/errors`, `utils/text`, `utils/paths` + ciclo em `src/types/`).
- [x] **2.0.2. Higiene Determinística Anti-`45,2 KB` & Correção de 3 Bugs Ocultos:** Caps em `dossie_juris_*.md <= 10 KB` (alvo `<= 7,2 KB` -> `INLINE`), índice single-pass em `inteiro_teor_anatomico.md` (`offset_zero: true`), emissão por onda/delta (`juris_search_wave_NN.md`, `pncp_search_wave_NN.md`), split `visao_auditoria_<stem>.md <= 18 KB` + `conteudo_integral_<stem>.md` (corrigindo `audit_view_formatter.ts:351`) e `indice_mestre_caso.md <= 16 KB`.
- [x] **2.0.3. Testes Seletivos, CI & `bun run juris:probe`:** `scripts/domain_manifest.ts`, `test/{docs,market,juris,audit,core}/` (`117` suítes), scripts `*:domain:*`, `ci.yml` filtrado em PRs (100% integral em `main`/`release`) e `scripts/juris_probe.ts` (`<= 2 KB`, zero escrita no repo).
- [x] **2.0.4. Limpeza de Breaking Changes, `unpdf@^3.1.0` & `user_agents.ts`:** Remoção de `inspect_docx` e chaves duplicadas Gen6 (`-1,5k` chars em `audit`), `--dump-spec-dir` (`schema_version: 2`), `POINTER 1800/2048 B`, `unpdf@^3.1.0` + hardening `pdf.ts`, `src/config/user_agents.ts` sem versão e atualização de `docs/ARCHITECTURE_AND_MODULES.md`.

### MARCO `v2.0.3` — Higienizador / Anonimizador de Metadados OpenXML (`.docx`) `[CONCLUÍDO]`
- [x] **2.0.3. Pós-processamento OpenXML Opcional (`ADR-E16`):** `metadata_hygiene` nos compiladores `fill_docx_template`, `generate_audit_docx` e `generate_technical_note_docx` (+ paridade CLI `--hygiene-*`), perfis `clean`/`institutional`, renovação `w:rsidRoot` único, limpeza de `w:rsid*` residuais e `docProps/custom.xml`, `TotalTime` explícito ou derivado de `state/`/`output/`/`context.json` (`[1, 480]`) e `comments_policy` (`keep|anonymize|strip` fail-fast em conflito + `"Revisor"`/`"RV"`), além de identidade visual (`docs/assets/logo.png` no `README.md` e `assets/icon.ico` embutido no `.exe` `windows-x64`).

### MARCO `v2.0.4` — Fundação `#17 docgov_audit_contract_lifecycle` (ACT), Recalibração `ADR-E02` & Lote em `fill_docx_template` `[CONCLUÍDO]`
- [x] **2.0.4 (`Assert 38` — Fundação `src/contract_lifecycle/` & Módulo `act_issuance`):** Nova 17ª ferramenta MCP `docgov_audit_contract_lifecycle` (variante compacta `838 B`, zero alias sem prefixo, `module` obrigatório fail-fast, zero compilação `.docx` hardcoded; CLI `audit-contract-lifecycle` em `src/cli/contracts_cli.ts`). Regras `3.1–3.7` (teto executado global e multi-item `items[]`, vigência/cronologia/data futura com `reference_date` opcional, CNPJ Módulo 11 + Matriz × Filial sem bloqueio conforme Acórdãos TCU 3.056/2008-P, 1.277/2015-P e 652/2022-P, consórcio `share_bps` + `member_cap_value_cents`/`member_cap_quantity`, lastro OS/medições/NFs global e por item, `execution_status` e modo declarativo `APPROVED_WITH_WARNINGS` + `manual_check_items`).
- [x] **Recalibração `ADR-E02` & Spec Modular:** Tetos centralizados em `src/config/mcp_limits.ts` (`docs: 8.000`, `market: 4.000`, `juris: 4.500`, `audit: 16.500`, `all <= 30.000`; telemetria `v2.0.4`: `audit = 12.673`, `all = 24.612`). Novo módulo `specs/audit_lifecycle.md` (`9` arquivos no `--dump-spec-dir`, `7` em `specs/*.md`). Teste `test/docs/fill_template_batch_act.test.ts` comprovando reuso de 1 template com `state/act_01..act_03.json` sem acoplamento a `state/estado_caso.json`.

### PATCH `v2.0.5` — Hotfix Pós-Smoke ACT (`ENG-10`, Consórcio `3.4a` & `TABLE_COLUMN_COUNT_MISMATCH`) `[CONCLUÍDO]`
- [x] **2.0.5. Isolamento `ENG-10` em `inspect_doc` fora de `cases/`:** `isInsideDocGovCaseDir` + `isValidInspectExplicitOutputScope` (`cases/<slug>/...` + harnesses `docgov_test_*`/`docgov-real-smoke-*`/`DocGov.EngineTests`/`case_assert`) aplicados em `paths.ts`, `ephemeral_scope.ts`, `inspect.ts`, `non_docx_pipeline.ts` e `text_markdown_pipeline.ts`, redirecionando `templates/`, `fixtures/`, `work/` e `tests/` avulsos para `%TEMP%/docgov_ephemeral_inspect/`.
- [x] **2.0.5. Regra `3.4a` de Consórcio em `#17 docgov_audit_contract_lifecycle`:** `declared_members` vazio/omitido não bloqueia mais; retorna `APPROVED_WITH_WARNINGS` com `[ACT_ISSUANCE_CONSORTIUM_MEMBERS_UNVERIFIED_WARNING]` e item `CONSORTIUM_CONSTITUTION_TERM_CHECK` em `manual_check_items`. `declared_members` informado sem beneficiário mantém `REJECTED` (`[ACT_ISSUANCE_CONSORTIUM_NON_MEMBER_BLOCK]`).
- [x] **2.0.5. Scanner `TABLE_COLUMN_COUNT_MISMATCH` (`src/tools/inspect/table_column_scanner.ts`):** política conservadora por largura lógica (`sum(colSpan) + gridBefore + gridAfter`): `rowLogical > baselineLogical` -> `CRITICAL` (`6 -> 11/26`), `rowLogical < baselineLogical && rowPhysical > 1` -> `HIGH`, silenciando divisórias 1-célula legadas, `w:gridSpan`/`w:vMerge`/`w:gridBefore`/`w:gridAfter` válidos, banner `R0` e linhas de comando `{{FOR}}/{{END-FOR}}/{{IF}}/{{END-IF}}` de templates crus.

### PATCH `v2.0.6` — Refactor Puro de Higiene Documental `[CONCLUÍDO]`
- [x] **2.0.6. Desacoplamento do Radar `Z1..Z14` & Corte Limpo `mapa_estrutural_*.md`:** `state/visao_auditoria_<stem>.md` renomeado sem alias para `state/mapa_estrutural_<stem>.md` (Blocos 1.1/1.2 + `forensic_meta` + alertas pós-compilação + Bloco 2 / offload `conteudo_integral_<stem>.md`). Bloco 1.3 consolidado exclusivamente em `state/dossie_hotspots_<stem>.md` (incluindo `.docx` via `src/tools/inspect/docx_radar_artifact.ts`) + `state/matriz_zonas_caso.md` (`> 40` hits). Chaves JSON unificadas para `structural_map_path` e `dossie_hotspots_path`.
- [x] **2.0.6. Controle `includeRadar` (`--no-radar`) & Quiet `autoInspect`:** Flag opcional `includeRadar?: boolean` em `inspect_doc` e `bootstrap_case` (default `true`; mantém `impugnation_zones` no JSON bruto para `--diff`); `fill_docx_template` (`autoInspect: true`) passa `includeRadar: false` internamente.
- [x] **2.0.6. Fixes Cirúrgicos & `tcdf_wave3`:** Drenagem determinística em `src/tools/juris/search_juris.ts` (sem alterar `tcdf_wave3.test.ts:369`), `bracket_coord` em MD/TXT (`text_markdown_pipeline.ts`), preservação de `dossie_hotspots_path`/`full_content_path` em `compactInspectionResult`, preenchimento de `structural_map_path` em `formatBootstrapCaseSyntheticResult` e aposentadoria do trimmer legado `< 900 B` em `document_pipelines.ts`.

### PATCH `v2.0.7` — Onda 1: Cartografia Agnóstica (`ADR-E17`), Índice Panorâmico `18 KB`, Telemetria `Seção 1` & `.md`/`.txt` `[CONCLUÍDO]`
- [x] **2.0.7:** 3 camadas aditivas de headings, índice panorâmico `18.432 B` (`MD:L`), saneamento `Seção 3.2`, telemetria de volume em `Seção 1`, ingestão `.md`/`.txt` no `bootstrap_case` e `smoke:real` multi-órgão (`17/17`).

### PATCH `v2.0.8` — Onda 1.5: Saneamento Determinístico do Motor (Bugs A–F) `[CONCLUÍDO]`
- [x] **2.0.8 (Bugs A–F):** filtro físico de papel timbrado RGBA/XObject (`background_filter.ts`), OCR page-scoped + `/ObjStm` guard + `TJ` coeso + guard anti-pulverização (`ocr.ts`), filtros estruturais `dot-leader`/listas de anexos/número quebrado (`cartography_heading_filters.ts`) + fim de rótulo fantasma em `matriz_zonas_caso.md`, orçamento balanceado round-robin `>= 85%` em `dossie_hotspots_*.md` (`cartography_hotspots_budget.ts`), tabelas aninhadas + extração filtrada `word/media/*` (`docx_media_extractor.ts`) + limpeza dos 2 blocos mortos do `file_ingestion_worker.ts`, fix `vMerge` em `subtable_checkbox_detector.ts` e gate `isPostCompile` em `integrity_donor_rules.ts`. `0 chars` de delta em `tools/list` (`docs = 6.866`, `all = 24.793`).

### PATCH `v2.0.9` — Lockstep Onda 2 (Fila de Prioridade Multimodal `cap=20`, Gate Nativo `tools/list` `ADR-E02` & Pareamento Fan-Out `DocGov`) `[CONCLUÍDO]`
- [x] **2.0.9:** fila determinística Tier 1 (`FULL_PAGE_SCAN` / `HYBRID_HEADER_SCAN_TRAP`) > Tier 2 (`EMBEDDED_VISUAL_ASSET`) após dedup cross-page e antes do corte `MAX_EXTRACTED_IMAGES_PER_DOC = 20` (`image_extractor.ts` + `regression_v209_image_priority.test.ts`), gate nativo fail-fast `tools:list (ADR-E02)` cobrindo os 4 domínios + `all` em `scripts/release_verify.ts` (`release:verify` e `release:verify:fast`), atualização do `ADR-E10` e interpolação `v${VERSION}` em `src/mcp/spec/header.ts`. `0 chars` de delta em `tools/list` (`all = 24.793`, `docs = 6.866`).

### PATCH `v2.0.11` — Higiene & Rebatismo Semântico de `state/`, `state/context.json`, `SUMMARY` & `tools:budget` `[CONCLUÍDO]`
- [x] **2.0.11:** Padronização `state/laudo_<modulo>.{json,md}` nos 7 módulos `audit` (zero duplicatas byte-a-byte em TIC e Direta), desambiguação `radar_hotspots_<stem>.md` / `radar_zonas_caso.md` / `radar_hotspots_path` (`dossie_` exclusivo de `juris`), migração `state/context.json` (zero fallback na raiz) + limpeza `PROTECTED_ROOT_FILES` (`26 -> 21`) + `".json"` em `NON_ARCHIVE_EXTENSIONS`, telemetria `docx_size_bytes`/`pdf_size_bytes` em `SUMMARY < 1.024 B` (`DEFAULT_MCP_SUMMARY_MAX_BYTES`, `measureOutputArtifactSizes`, `enforceSummaryByteCeiling`), DX `bun run tools:budget` (`--tools-only`/`--breakdown`) e `tools/list` `-2 chars` (`docs = 7.043`, `all = 24.970`).

### SÉRIE `v2.0.12+` — Realocação do Antigo Ciclo 3 (Pregoeiro & PoC) `[PLANEJADO]`
- [ ] **2.0.12 (`Assert 39` — Pregoeiro em `audit`):**
  - **Impedimentos Objetivos (Art. 14 Lei 14.133/2021 & Art. 38 Lei 13.303/2016):** Sanção vigente no CNPJ ou sócio majoritário, autoria de projeto (básico/executivo/TR) e vínculo funcional impeditivo.
  - **Travas Aritméticas ME/EPP (Art. 4º, §§ 1º–2º Lei 14.133/2021 & LC 123/2006):** Bloqueio quando valor estimado do lote ou soma de contratos declarados no ano-calendário exceder `R$ 4.800.000,00`.
  - **Consistência do Balanço Patrimonial (Art. 69 Lei 14.133/2021):** Equação fundamental em centavos inteiros (`number` + `Math.round`: `Ativo == Passivo + Patrimônio Líquido`) e autenticação documental (`ECD` ou Junta Comercial sem falso positivo tributário).
  - **Subcontratação Ilícita (Art. 122) & `audit_coverage` em `state/`:** Bloqueio sobre parcela principal habilitatória, impedimento do subcontratado (Art. 122, § 3º) e relatório em disco preservando MCP `POINTER <= 1800/2048 B`.
- [ ] **2.0.12 (`Assert 40` — `PoC` Dual-Mode em `audit`):** Visão do Órgão e Inteligência Competitiva/Defesa no edital; seleção exclusiva do 1º colocado provisório na fase externa com `Roteiro_e_Laudo_Pericial_PoC.docx/.pdf`; travas TCU `[POC_ALL_BIDDERS_BURDEN_BLOCK]` e `[POC_SUBJECTIVE_CRITERIA_BLOCK]`.

### SÉRIE `v2.1.x` — Ciclo de Vida Contratual Consolidado (Pós-Contratação Pura) & Ponte Open-Data Econômico `[PLANEJADO]`
- [ ] **2.1.0 (`Assert 41` — Ciclo de Vida Contratual Consolidado em `src/contract_lifecycle/`):** Expansão estritamente **pós-contratação** (sem migração): além de `act_issuance`, absorve `closure_trd` (Encerramento/TRD) e `mutability_readjustment` (Repactuação DEMO em centavos inteiros Art. 135, Fato do Príncipe Tributário Objetivo `ISS`/`PIS`/`COFINS`/`CPRB` Art. 134, Revisão/Reequilíbrio Híbrido e Reajuste interregno 12 meses).
  - *Nota de Fronteira:* **`SICX`** (Art. 75, § 7º, `[SICX_COMPLEX_OR_CUSTOM_OBJECT_MISUSE_BLOCK]`) pertence à **contratação direta (`#14 docgov_audit_direct_contracting`)** e **`PCA` Cross-Caso** (Art. 12, VII) pertence à fase de **planejamento** — ambos explicitamente fora de `src/contract_lifecycle/`.
- [ ] **2.1.1 (`Assert 42` — Ponte Open-Data Econômico & `fetch_official_economic_indices`):** `Shared Open-Data Kernel` (`src/tools/open_data/`), coleta ao vivo `BACEN SGS/Olinda` & `IBGE SIDRA` (`IPCA`, `INPC`, `ICTI`, `IST`, `INCC`) com cache TTL e números-índice plugados no motor em centavos inteiros (`number` + `Math.round`) de Reajuste.

### SÉRIE `v2.2.x` — Expansão Open Data, Conectores Governamentais & `market` (`Asserts 43–45`)
> **Padrão:** Live API Primary + Cache Dual (`state/open_data/`), suíte hermética offline e validação real `test:live --connector=<ID>`. Credencial CGU não-bloqueante (`[INTEGRITY_PARTIAL_COVERAGE_NO_CGU_KEY_WARNING]`). Sem scraping de certidões ou Diários Oficiais.
- [ ] **2.2.0 (`Assert 43` — `fetch_supplier_integrity` / `--check-integrity`):** Certidão Consolidada TCU (*zero-key*) + APIs CGU opcionais (`CEIS`/`CNEP`/`CEPIM`).
- [ ] **2.2.1 (`Assert 44` — `fetch_cnpj_profile` / `--fetch-cnpj`):** Cascata `BrasilAPI -> MinhaReceita -> ReceitaWS` (QSA, abertura, endereço/CEP, CNAE, porte, situação cadastral).
- [ ] **2.2.2 (`Assert 45` — Expansão `market`: `CATMAT/CATSER` & Preços Homologados 12m):** Aproveitamento da folga em `docgov_engine_market` (`<= 4.000` chars) para catálogo `CATMAT/CATSER` flexível (`WARNING`, Top-3 PDM/CATMAT/CATSER) + série histórica 12m integrada à cesta `IN SEGES 65/2021`.

### SÉRIE `v2.3.x` — Pilar Antifraude Dedicado `ALERT-ONLY` (`Asserts 46–47`)
> **Diretriz:** Zero `REJECTED` automático; exclusivamente `ATTENTION_SIGNAL` para diligência humana/cognitiva.
- [ ] **2.3.0 (`Assert 46` — `docgov_audit_antifraud_and_integrity` / `audit-antifraud`):** Grafo QSA/contato, Art. 160 sucessora (`TCU/CEIS/CNEP`), padrões de propostas, "coelho", fusão Gen7.0 e `audit_coverage`.
- [ ] **2.3.1 (`Assert 47` — Radar Antifraude v2):** Grafo expandido opcional, sinais contábeis avançados, *screening* multi-certame (CADE/OCDE) e `Relatorio_Sinais_Integridade_e_Antifraude.docx/.pdf`.

### SÉRIE `v2.4.x+` — Verticais Setoriais Profundas (`Assert 48+`)
- [ ] **2.4.0 (`Assert 48+`):** Vertical inicial **Cloud FinOps & Licenciamento Enterprise de TIC** (`USN`, reservas plurianuais vs. sob demanda, travas *upfront*, *True-Up* e *egress fees*).

---

## 🎯 POLÍTICA DE EVOLUÇÃO PÓS-`v2.0.0`
- Após o *Clean Cut* `v2.0.0`, novas expansões funcionais e conectores retornam ao fluxo incremental aditivo sobre seus respectivos domínios (`docs`, `market`, `juris`, `audit`), preservando `v1.7.18` como referência histórica de regressão da série `v1.x`.

## 🛡️ Estatuto de Governança para Agentes IA
Todo desenvolvimento rege-se estritamente pelas **9 Leis Invioláveis de Engenharia** consolidadas em [`AGENTS.md`](AGENTS.md).
