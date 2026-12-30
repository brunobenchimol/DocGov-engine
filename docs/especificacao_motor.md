# Especificação Técnica do Motor docgov-engine (v2.0.12)

Documento normativo e especificação canônica do motor standalone `docgov-engine` (`docgov-engine v2.0.12`) e servidor MCP para o ecossistema DocGov. Consulte os registros arquiteturais completos em `docs/adr/README.md` (`ADR-E01`..`ADR-E17`).

---

## 1. Diretrizes de Comunicação e Resiliência MCP

1. **Lei 2 Bimodal — MCP Híbrido `<= 8 KB` & Paridade Estreita CLI/MCP (`ADR-E01`):** Todo retorno das 17 ferramentas via `stdio` MCP (`JSON.stringify` minificado) e CLI segue contrato determinístico único (`src/config/mcp_limits.ts` + `src/utils/mcp_hybrid_output.ts`) com `engine_version`, `delivery_mode` (`"INLINE" | "POINTER" | "SUMMARY"`), `read_file_required`, `next_step_hint`, `artifact_path`, `artifact_size_kb` e `artifact_lines`:
   - **Modo `INLINE` (`Buffer.byteLength(finalJson, "utf8") <= MCP_INLINE_MAX_BYTES`, padrão `8192 B`):** inclui `inline_markdown` integral (`\n`), define `read_file_required: false` e usa *write-behind* (`enqueueWrite`) drenado por `flushPendingWrites()` no encerramento.
   - **Modo `POINTER` (`> MCP_INLINE_MAX_BYTES`):** realiza **`await` síncrono obrigatório** em disco do arquivo principal e de todos os `companionWrites`/`syncCompanionWrites` (ex.: `radar_hotspots_*.md`, `inteiro_teor_anatomico.md`, `conteudo_integral_<stem>.md`, `radar_zonas_caso.md`) antes de responder, omite `inline_markdown`, define `read_file_required: true` e compacta o JSON final em `<= MCP_POINTER_MAX_BYTES` (`2048 B`, margem segura `<= 1800 B`) com prioridade explícita de poda **`P1` (intocável) / `P2` (compactável) / `P3` (podável primeiro)** preservando `[+N_TAGS_NO_DOSSIE]`.
   - **Modo `SUMMARY` (`< 1024 B`, exclusivo dos 4 compiladores binários):** `build_docx_template`, `fill_docx_template`, `generate_audit_docx` e `generate_technical_note_docx` gravam de forma síncrona e retornam `read_file_required: false`.
2. **Padrão Exact Copy-Paste Error (Zero Silent No-Op e Fail-Fast Estrito)** (`ADR-E05`): É proibido retornar sucesso silencioso (`applied_slots_count === 0`) ou criar aliases implícitos para chaves inválidas. Falhas de schema reportam `unknown_keys` explícitos e fornecem snippet JSON canônico pronto para copiar e colar.
3. **Neutralidade Institucional Absoluta:** O motor e seus contratos utilizam exclusivamente identificadores canônicos genéricos: `ORGAO_CONTRATANTE`, `MUNICIPIO_GENERICO`, `ORGAO_A`, `ORGAO_B`, `AGU`, `MGI`, `TCU`.
4. **Resiliência e Cache Global (core/registry/templates/):** Matching 1-para-N contra o cache global com rastreabilidade temporal (`created_at`, `updated_at`, `age_days`, `cache_date_status`, `engine_version`, `slots_count`), retrocompatibilidade com caches legados sem datas, reancoragem automática de coordenadas (`Auto-Offset`) em drift 75%–99% e `Sanity Check` descartando entradas corrompidas.
### Invariantes do Motor, Lei 2 Bimodal & Orçamento `tools/list`
- **Telemetria `tools/list` Certificada (`v2.0.12` — `ADR-E02` / `ADR-E13` / `ADR-E16` / `ADR-E17`):** `all = 25.063 chars (17 tools, teto <= 30.000) | docs = 7.136 (6, <= 8.000) | market = 1.553 (2, <= 4.000) | juris = 3.704 (2, <= 4.500) | audit = 12.673 (7, <= 16.500)`; poda `POINTER` (`<= 2048 B`, margem `<= 1800 B`) segue ordem **`P1` (intocável) / `P2` (compactável) / `P3` (podável primeiro)**.
- **Isolamento de 4 Domínios MCP & Agregado (`ADR-E02`):** Um único binário por SO expõe os 4 servidores lógicos via `--domain=docs|market|juris|audit` (`serverInfo.name = docgov_engine_<slug>`) e o agregado `docgov_engine_all` (`--domain=all`, 17 ferramentas), com `ALLOWED_CROSS_DOMAIN_RUNTIME_EDGES = []` e carregamento tardio (`import()`).
- **Guardrail de Escopo DocGov & Path Jail (`ADR-E03`, ex-`ENG-10`):** Resolução canônica independente de `process.cwd()` (`resolveWorkspacePath`), confinamento em `cases/<slug>/`, modo efêmero isolado em `%TEMP%/docgov_ephemeral_inspect/` (com defesa anti-traversal/anti-symlink) e **Blindagem de Governança, Paths Locais & Teto MCP** no `bootstrap_case` (denylist preservando arquivos de governança e código-fonte).
- **Caps Anatômicos A3 em `state/` (`ADR-E04` / `ADR-E17`):** `mapa_estrutural_<stem>.md <= 18.432 B` (com offload `conteudo_integral_<stem>.md`, índice panorâmico `1..N`, `MD:L<n>` `offset_zero` e cabeçalho original do Bloco 2 preservado), `radar_hotspots_<stem>.md <= 18.432 B`, `indice_mestre_caso.md <= 16.384 B` (telemetria física de volume + `TOTAL CONSOLIDADO`), `inteiro_teor_anatomico.md <= 10.240 B` e sínteses/ondas compactas em `<= 1.800 chars`.
- **Handshake & Exportadores (`ADR-E13`):** `DOCX_ENGINE_INSTRUCTIONS <= 4.096 B`; exportação única via `--dump-spec` (`docs/especificacao_motor.md`) e modular via `--dump-spec-dir` (`manifest.json` `schema_version: 2`, `skill_spec.md` e `specs/*.md`).

### OpenXML, Engenharia Tabular, Diff & Scanners Pós-Compilação
- **Motor Híbrido de Lista Multinível Nativa (v0.7.0) & `Herança Nativa de <w:numPr>`:** Listas decimais simples fora de tabelas utilizam `word/numbering.xml` com `<w:numPr>` e `<w:startOverride>`; cláusulas multi-decimais e listas em tabelas usam injeção literal com `<w:tab/>`, *Hanging Indent* (`<w:ind w:left w:hanging>`) e **`Parent Section Prefix Resolver`** prevenindo resets `1.1/1.1.1` (`MULTILEVEL_NUMBERING_RESET`).
- **Parametrização, `Sanitização de Tags JS` & Destaque (`ADR-E08`):** `slots` canônicos em `snake_case`, conversão de ponto numérico (`itens.0.qtd -> itens[0].qtd`), rejeição léxica precoce de identificadores inválidos, `highlightPlaceholders: true` por padrão (`CT_RPr` estrito `<w:highlight>`) e suporte a `word/comments.xml`.
- **Guardrails Estruturais Tabulares (`ADR-E06`):** Paridade físico-virtual `<w:tc>` / `<w:vMerge>` / `<w:gridSpan>`, `loop_table_rows` sem fusão horizontal, operador `remove_table_rows` bottom-up preservando `vMerge restart`, conversão automática de tabelas Markdown para `<w:tbl>` e **Guarda C2** de redirecionamento de checkbox (`C_k` curto com `colSpan <= 2` seguido de `C_{k+1}` amplo com `colSpan >= 3` ou `cells.length <= 3`).
- **Scanners de Integridade Pós-Compilação (`ADR-E07`):** `post_compile_alerts` detectando `MULTILEVEL_NUMBERING_RESET`, `SECTION_PREFIX_MISMATCH`, `DUPLICATE_CLAUSE_NUMBER`, `PARTIAL_ITEM_ROW_CONTAMINATION`, `UNCALCULATED_TOTAL_ROW`, `DUPLICATE_CONFLICTING_SLA_TABLES`, placeholders residuais e contaminação de vocabulário de doador.
- **Reancoragem Contextual Multinível & Diff:** `structure_fingerprint` + `Auto-Offset` (drift 75%–99%) e **`Diff Semântico Granular em Nível de Token`** (`compareWithPath` / `--diff`) com delta de zonas `INTRODUCED`/`RESOLVED`/`RETAINED`.
- **Pipeline Híbrido de Conversão DOCX para PDF / Pipeline Híbrido de Exportação DOCX para PDF:** Seleção automática via `outputFormat: "docx" | "pdf" | "both"` entre **Word COM (primário)** no Windows/WSL Interop e **Pure-JS (fallback)** standalone (`pdf-lib` + `@xmldom/xmldom` + `jszip`), com fechamento determinístico liberando *file locks*.

### PDF, Multimodal, Planilhas & Forense Tri-Formato
- **Pipeline PDF `unpdf@^3.1.0` (`ADR-E10`):** Classificação em 5 classes via `inspectPages` (`BORN_DIGITAL`, `FULL_PAGE_SCAN`, `HYBRID_HEADER_SCAN_TRAP`, `EMBEDDED_VISUAL_ASSET`, `OCR_LAYER_EMBEDDED`) sem dependências nativas de canvas, reconstrução colunar por eixo Y e materialização multimodal filtrada (anti-brasão SHA-256) em `assets/<stem>/pag_XXX_img_YY.png`.
- **Ingestão & Normalização (`ADR-E14`):** **`Classificador Estrutural libmagic msooxml`** (containers ZIP OOXML/ODF vs. arquivos compactados), descompactação transparente (`.zip`, `.tar`, `.tar.gz`, `.tgz`) com defesa Anti-Zip Slip, normalização universal Unicode `NFD -> NFC` e ingestão nativa `.xlsx`/`.csv`/`.md`/`.txt`.
- **Cartografia Estrutural Sem IA (`ADR-E17`):** Hierarquia agnóstica em 3 camadas aditivas (`outline` / `struct_tree` / `typography` / `docx_style` PT-BR `Ttulo1` / `lexical` purificado sem ruído de alíneas, datas, prosa quebrada ou tabelas), Seção 3.2 com densidade forte (`strongDistinct >= 1`) e compactação `PAG_004–PAG_011`. Gera **`Índice Cartográfico Mestre Unificado`** (`state/indice_mestre_caso.md`), espelho estrutural puro **`mapa_estrutural`** (`state/mapa_estrutural_<stem>.md`, sem Bloco 1.3, com `MD:L<n>` e índice panorâmico `1..N`), **`Radar de Hotspots`** (`state/radar_hotspots_<stem>.md`, DOCX/PDF/XLSX/MD/TXT com Radar `Z1..Z14` e janelas `±12L`; opcional via `includeRadar`/`--no-radar`).
- **Aritmética Determinística em Centavos Inteiros (`ADR-E09`):** Cálculos monetários, orçamentários, de DEMO e de engenharia usam exclusivamente **centavos inteiros e *basis points* via `number` + `Math.round`** (sem ponto flutuante livre em comparações e sem aritmética de inteiros arbitrários), persistindo `state/auditoria_orcamentaria_<stem>.json`.
- **Perícia Forense Dual PDF/DOCX/XLSX:** Validação `PKCS#7/CMS/PAdES` e `/ByteRange` (hierarquia `Gov.br` em Pure-JS `ASN.1/DER/BER`), validador Módulo 11 de NF-e 44 dígitos, detecção de clones `w:rsidRoot`/`w:rsidR` em `.docx` e metadados `docProps` em `.xlsx` com alertas de conluio cruzado.

### Jurisprudência Live-First & Triagem Nativa (12/12 Cortes)
- **Ciclo Global Live-First + TTL 24h (`ADR-E11`):** Todos os 12 conectores (`TCU`, `STJ`, `STF`, `TST`, `AGU`, `TCE-PA`, `TCM-PA`, `TCE-CE`, `TCDF`, `TCE-SP`, `TCE-MG`, `TCE-PR`) herdam `BaseJurisdictionProvider` e usam `juris_ttl_cache.ts` (Live-First -> Cache TTL 24h -> `CACHE_TTL_FALLBACK` -> `LIVE_FAILED`), sem catálogos estáticos congelados e sem acionamento implícito por palavras-chave.
- **Normalizadores Puros de ID:** `tst_catalog.ts`, `tce_sp_catalog.ts` e `tcm_pa_catalog.ts` operam exclusivamente como normalizadores puros de identificadores/aliases (zero texto normativo congelado).
- **Triagem Nativa em 6 Blocos:** Blocos dedicados para `TST`, `AGU` (contrato relacional `client_sphere` / `client_regime`), `TCU`, `STF`, `STJ` (**`PUIL` em `precedentes_qualificados` vs. `SIRDR` em `nao_classificado`**) e `TC` (7 cortes de contas com `scope_note` territorial), além de `PORTAL_USER_AGENT` e `GITHUB_API_USER_AGENT` sem versão semver hardcoded (`ADR-E12`).

### Motores de Auditoria Gen5/Gen6/Lifecycle & Contratos Equalizados
- **7 Ferramentas em `audit` (`ADR-E05` / `ADR-E09`):** `docgov_audit_contract_execution`, `docgov_govern_arp`, `docgov_evaluate_bidding_proposals`, `docgov_audit_direct_contracting`, `docgov_audit_demo_regime`, `docgov_audit_engineering_works` e `docgov_audit_contract_lifecycle` (substância pura de ACT, sem compilação DOCX) com schemas `snake_case` equalizados, `workspace_dir` único (`--workspace-dir` / `-w`, diretório de saída direto), sem campos redundantes/no-op removidos na `v2.0.1` e com detecção estrita de `unknown_keys`.

### Qualidade, Modularidade & Índice ADR
- **`Modularidade Estrita, Decomposição em Submódulos e Economia de Tokens` (`ADR-E15`):** Guard Duplo `scripts/check_lines.ts` exigindo **`<= 500L` e `<= 43 KB` (`44.032 B`)** em 100% dos `.ts` de `src/`, `test/`, `tests_live/` e `scripts/` (allowlist zerada), além de testes seletivos por domínio e `scripts/juris_probe.ts`.
- **Mapa de ADRs (`docs/adr/`):** `ADR-E01` (Lei 2 Bimodal), `ADR-E02` (4 Domínios MCP), `ADR-E03` (Path Jail), `ADR-E04` (Caps A3), `ADR-E05` (Lei 3 Equalizada), `ADR-E06` (Guardrails OpenXML), `ADR-E07` (Scanners Pós-Compilação), `ADR-E08` (Highlight Default), `ADR-E09` (Centavos Inteiros), `ADR-E10` (`unpdf@^3.1.0`), `ADR-E11` (JURIS Live-First & STJ), `ADR-E12` (User-Agents sem versão), `ADR-E13` (Handshake & Spec Exporter v2), `ADR-E14` (Unicode NFC), `ADR-E15` (Guard Duplo), `ADR-E16` (Higiene OpenXML `.docx`) e `ADR-E17` (Cartografia Agnóstica 3 Camadas, Índice Panorâmico & Telemetria).

---

## 2. Ferramentas MCP Nativas (17 Tools)

### 2.1. bootstrap_case
Inicializa a governança de pastas do caso (`inputs/`, `state/`, `templates/`, `output/`, `assets/`), descompacta e ingere automaticamente arquivos compactados (`.zip`, `.tar`, `.tar.gz`, `.tgz`) presentes em `uploadsDir`, na raiz do caso ou em `inputs/` (com classificação `libmagic msooxml`, defesa Anti-Zip Slip e achatamento de pastas), preserva nomes legíveis, move e deduplica automaticamente documentos soltos na raiz para `inputs/` (ignorando `.json` soltos na raiz por extensão), infere extensões por magic bytes (`PK\x03\x04` para .docx e `%PDF` para .pdf), aceita `fileRenameMap` opcional, realiza auto-batismo de uploads anônimos (`media_*` -> `<TIPO>_<ORGAO>_<hash4>.<ext>`), inspeciona também `.md`/`.txt` em `inspectedText` (sem alterar `inspectedDocx` nem `other_files`), detecta páginas escaneadas e híbridas (`scanned_pages_detected`, `hybrid_scan_pages` via `unpdf@^3.1.0` `inspectPages`), materializa imagens visuais elegíveis em `assets/<stem>/pag_XXX_img_YY.png`, extrai metadados forenses tri-formato PDF/DOCX/XLSX (`forensic_meta`, incluindo `pades_signatures`, `rsid_root` e `rsid_sample`) e consolida o inventário cruzado em `state/indice_mestre_caso.md` (`<= 16.384 B`, com legenda de 5 linhas dos artefatos de `state/`, moeda única `est_tokens_total` = texto + mídia `Tile-512` na Tabela 1 com breakdown compacto `txt+img` quando houver imagens, `assets/` preservado, `OCR` e `TOTAL CONSOLIDADO` — e detecção de conluio `[BID_RIGGING_SHARED_AUTHOR_METADATA_ALERT]`, `[PRICE_QUOTATION_SHARED_METADATA_SIMULATION_BLOCK]` e `[FORENSIC_DOCX_RSID_CLONE_COLLUSION_BLOCK]`), além de gravar `state/estrutura_<stem>.json`, `state/mapa_estrutural_<stem>.md` (espelho estrutural puro, sem Bloco 1.3, índice panorâmico `1..N` e marcos `MD:L<n>` `offset_zero`), `state/radar_hotspots_<stem>.md` (Radar Z1..Z14 para DOCX/PDF/XLSX/CSV; omitido se `includeRadar: false`) e `state/auditoria_orcamentaria_<stem>.json`. Retorna envelope JSON bimodal (`INLINE <= 8192 B` com `inline_markdown` integral ou `POINTER <= 2048 B`, margem segura `<= 1800 B`, com `read_file_required: true`; cortes legados `920/990/1015 B` aposentados em `v2.0.2`) contendo `master_index_path`, `indice_mestre_size_bytes`, `matrix_offload_size_bytes` (quando houver offload), `structural_map_path` nos itens inspecionados, `text_inspected` (quando houver `.md`/`.txt`), `artifact_path`, `size_bytes` exatos em `inputs/*` e `state/*`, `background_copy.status` (`"idle" | "started" | "completed" | "partial_error"`), `unpacked_archives_count` e `extracted_files_count`. Aceita `includeRadar?: boolean` (`--no-radar`) omitindo `radar_hotspots_`, Seção 2 e `radar_zonas_caso.md`, e `radarOnly?: boolean` (`--radar-only`) para re-hidratar `radar_hotspots_<stem>.md`, `radar_zonas_caso.md` e `indice_mestre_caso.md` exclusivamente de `state/estrutura_*.json` (sem reabrir `inputs/` nem re-executar `unpdf`/OCR/PNG; **fail-fast** com `includeRadar: false`, `uploadsDir` ou ausência de `estrutura_*.json`; usa `source_size_bytes` persistido com fallback leve `statSync` para casos legados).

### 2.2. inspect_doc
Engenharia reversa estrutural completa de documentos individuais Word (`.docx`), PDF (`.pdf`), planilhas (`.xlsx`, `.csv`) e textos/markdown (`.md`, `.txt`) recebendo como parâmetro principal `filePath` (com suporte ao alias `docxPath`), `outputPath` (opcional, caminho de saída do JSON), `compact` (opcional), `compareWithPath` (opcional, diff documental) e `includeRadar` (opcional, padrão `true`; CLI `--no-radar`; quando `false`, omite apenas `radar_hotspots_<stem>.md` preservando `impugnation_zones` no JSON para `--diff`), com guardrail fail-fast amigável que rejeita pacotes compactados (`.zip`, `.tar`, etc.) orientando o uso de `bootstrap_case`. Isolamento `ENG-10` (`v2.0.5`): fora de `cases/<slug>/` (incluindo `templates/`, `fixtures/`, `work/` e `tests/` avulsos) e sem `outputPath` em `cases/<slug>/`, todos os artefatos são redirecionados para `%TEMP%/docgov_ephemeral_inspect/`. Scanner pós-compilação (`scanPostCompileIntegrityAlerts`) inclui `TABLE_COLUMN_COUNT_MISMATCH` (`CRITICAL` para achatamento `rowLogical > baselineLogical`, ex.: `6 -> 11/26`; `HIGH` para truncamento `rowLogical < baselineLogical && rowPhysical > 1`; imune a `w:gridSpan`, `w:vMerge`, `w:gridBefore`/`w:gridAfter`, divisórias 1-célula e linhas puras de comando `{{FOR}}/{{END-FOR}}/{{IF}}/{{END-IF}}`). Em PDFs, executa agrupamento por eixo Y com separação de colunas por ` | `, classificação em 5 classes via `inspectPages` (`BORN_DIGITAL`, `FULL_PAGE_SCAN`, `HYBRID_HEADER_SCAN_TRAP`, `EMBEDDED_VISUAL_ASSET`, `OCR_LAYER_EMBEDDED`), materialização multimodal filtrada em `assets/<stem>/pag_XXX_img_YY.png` (ou `%TEMP%/docgov_ephemeral_inspect/assets/<stem>/` fora de caso) com âncoras `[PAG_XXX | ASSET_IMG_YY | tipo=... | coverage=NN% | WxHpx | path="..."]`, perícia criptográfica `PKCS#7/CMS/PAdES` e `/ByteRange` (`pades_signatures`, `[FORENSIC_UNTRUSTED_OR_SELF_SIGNED_CERT_BLOCK]`, `[FORENSIC_PDF_INCREMENTAL_TAMPERING_AFTER_SIGNATURE_BLOCK]`) e metadados forenses PDF/DOCX/XLSX (`forensic_meta`, `rsid_root`/`rsid_sample` em `.docx`, `docProps` em `.xlsx` e rastros `Canva/iLovePDF/Sejda` -> `[PDF_EDITOR_MANIPULATION_TRACE]`). Constrói no topo do JSON o índice estrutural rápido (`toc_map`), a Cartografia Estrutural agnóstica em 3 camadas aditivas (`ADR-E17`: `outline` / `struct_tree` / `typography` / `word/styles.xml` PT-BR `Ttulo1` / `lexical` purificado + `page_signals` com densidade forte `strongDistinct >= 1` + `impugnation_zones` Z1..Z14), gera `mapa_estrutural_<stem>.md <= 18.432 B` (preservando cabeçalho do Bloco 2 e blocos forenses, índice panorâmico `1..N` e `MD:L<n>` `offset_zero` no split), calcula `structure_fingerprint`, realiza busca 1-para-N no cache global (`core/registry/templates/`) e devolve no MCP/CLI envelope bimodal (`INLINE <= 8192 B` com `inline_markdown` e *write-behind* em `enqueueWrite`, ou `POINTER <= 2048 B`, margem segura `<= 1800 B`, com `await` síncrono inclusive em `radar_hotspots`) com `toc_summary`, `assets_extracted_count`, `hybrid_scan_pages_count`, `artifact_path`, `structural_map_path`, `radar_hotspots_path`, `budget_audit` e `diff_summary`.

### 2.3. build_docx_template
Transforma documento Word (.docx) bruto em template parametrizado com tags `{{...}}` preservando 100% da formatação OpenXML (<w:pPr>, <w:rPr>, estilos, cabeçalhos e tabelas).
- **Resiliência de Diretórios e Zero ENOENT (v0.7.3):** Garante a criação recursiva automática de qualquer pasta pai de `outputPath` antes da gravação do arquivo.
- **Sanitização de Tags JS e Validação Léxica Precoce (v0.7.2):** Converte automaticamente notação de ponto numérico (ex.: `itens.0.qtd` -> `itens[0].qtd`). Valida a sintaxe léxica das tags antes de gravar o template: identificadores com hífen (kebab-case, ex.: `{{meu-slot}}`) ou iniciando por dígito (`{{1_item}}`) são barrados com Exact Copy-Paste Error sugerindo a forma canônica snake_case.
- **Validação Fail-Fast e Exact Copy-Paste Error (v0.6.2):** Proíbe chaves inventadas (ex.: `loop_var`, `items_expr`, `cell_slots`, `row_index` em `loop_table_rows`) e rejeita manifestos com 0 regras ou que resultem em 0 slots aplicados.
- **Contrato Canônico de `slots_manifest.json`:**
```json
{
  "slots": [
    { "coord": "P3", "tag": "{{estudo.necessidade}}" },
    { "coord": "T0.R0.C1", "tag": "{{metadados.unidade}}" },
    { "find": "Texto Antigo Fixo", "replace": "{{metadados.orgao}}" }
  ],
  "loop_table_rows": [
    {
      "table_index": 1,
      "header_row_index": 0,
      "template_row_index": 1,
      "remove_from_row": 2,
      "remove_to_row": 6,
      "for_open_tag": "{{FOR item IN lista_itens}}",
      "for_close_tag": "{{END-FOR item}}",
      "cell_tags": [
        "{{$item.numero}}",
        "{{$item.descricao}}",
        "{{$item.valor}}"
      ]
    }
  ]
}
```
- **Formato Canônico Detalhado com Arrays na Raiz:**
```json
{
  "replace_paragraphs": [
    { "start_p": 3, "end_p": 5, "tag": "{{estudo.necessidade}}" }
  ],
  "replace_table_cells": [
    { "table_index": 0, "row_index": 0, "cell_index": 1, "tag": "{{metadados.unidade}}" }
  ],
  "loop_table_rows": [
    {
      "table_index": 1,
      "header_row_index": 0,
      "template_row_index": 1,
      "remove_from_row": 2,
      "remove_to_row": 6,
      "for_open_tag": "{{FOR item IN lista_itens}}",
      "for_close_tag": "{{END-FOR item}}",
      "cell_tags": ["{{$item.numero}}", "{{$item.descricao}}", "{{$item.valor}}"]
    }
  ],
  "remove_table_rows": [
    { "table_index": 0, "from_row": 27, "to_row": 44 }
  ],
  "replace_inline": [
    { "find": "Texto Antigo Fixo", "replace": "{{metadados.orgao}}" }
  ]
}
```

### 2.4. fill_docx_template
Injeta os dados de `estado_caso.json` no template .docx gerado.
- Desaninhamento (*unflatten*) automático e expansão de arrays indexados (ex.: `"etp.necessidade"`, `"itens.0.qtd"` ou `"itens[0].qtd"`).
- Auto-sanitização prévia de templates legados contendo tags com pontos numéricos antes da compilação pelo `docx-templates`.
- Negrito seletivo: strings com `**texto**` são convertidas em runs <w:b/> sem contaminação de estilo.
- Destaque visual e placeholders (`CT_RPr` estrito): `==texto==` / `==[cor]texto==` (16 cores oficiais do Word, fallback `yellow`) e placeholders `[A DEFINIR...]` / `[INSERIR...]` (`highlightPlaceholders: true` por padrão, removendo backticks externos) recebem `<w:highlight w:val="..."/>`.
- Comentários nativos (`word/comments.xml`): aceita `comments` na tool e/ou `_comments` no `estado_caso.json`, ancorando por `slot_key` e `anchor_text` (com `maxId + 1` sobre doadores e reporte *fail-safe* de `comments_unmatched`).
- Quebras de linha: `\n` em variáveis geram múltiplos parágrafos <w:p> preservando estilos de corpo.
- **Motor Híbrido de Lista Multinível Nativa (v0.7.0) & Parent Section Prefix Resolver (v1.3.9):**
  - Reancora automaticamente itens multinível pelo prefixo da seção ativa (`4.4.1.`, `5.1.1.`, `6.1.`) e previne colisão com subseções irmãs (convertendo para Bullet '• ').
  - Cláusulas multi-decimais utilizam injeção literal determinística com `<w:tab/>`, Hanging Indent (`<w:ind w:left w:hanging>`) e `<w:spacing w:after="120"/>` sem nós `<w:numPr>` órfãos, eliminando resets indesejados para 1.1/1.1.1 do Word.
  - Listas decimais simples de 1 nível fora de tabelas continuam utilizando `word/numbering.xml` com sequenciamento estrito.
- **Pipeline Híbrido de Exportação DOCX para PDF (v0.9.5 / v1.0.0):** Suporta `outputFormat: "docx" | "pdf" | "both"` com conversão de alta fidelidade visual (Word COM primário / Pure-JS fallback).
- **Auto-Inspeção Integrada:** Salva automaticamente `state/inspecao_<stem>.json` e o mapa estrutural puro `state/mapa_estrutural_<stem>.md` na pasta `state/` do caso (auto-inspecionando o PDF gerado caso `outputFormat: "pdf"`, sempre com `includeRadar: false` — zero ruído Z1..Z14 e zero `radar_hotspots_<stem>.md` silencioso), dispensando rodar `inspect_doc` novamente.
- **Higienizador / Anonimizador OpenXML Opcional (`metadata_hygiene`, `ADR-E16`):** Quando omitido, preserva 100% do comportamento legado. Quando informado (`profile: "clean" | "institutional"`, `creator?`, `company?`, `total_time_minutes?` em `[0, 525_600]`, `comments_policy?: "keep" | "anonymize" | "strip"`), remove `docProps/custom.xml`, limpa `Application`/`Template`/`Manager` (sem falsificar MS Word), renova `w:rsidRoot` HEX8 único, remove `w:rsid*` residuais, deriva `TotalTime` apenas de `state/` (incluindo `state/context.json`) e `output/` (clamp `[1, 480]`, fallback `1`, zero fallback na raiz), e trata comentários de forma determinística (`strip` falha rápido com `comments` explícito não-vazio ou expurga 100% do doador + suprime `_comments`; `anonymize` remove `word/people.xml` e grava `"Revisor"`/`"RV"` em `clean`). Em CLI: `--hygiene-profile`, `--hygiene-creator`, `--hygiene-company`, `--hygiene-total-time`, `--hygiene-comments`.
- **Retorno `SUMMARY` MCP (< 1024 B, `read_file_required: false`):** Devolve `status`, `engine_version`, `outputPath`, `pdf_path` (se gerado), `docx_size_bytes`/`pdf_size_bytes` (somente se o arquivo existir em disco), `inspection_path`, `structural_map_path`, `metadata_hygiene_profile`/`metadata_hygiene_total_time_minutes` (somente quando ativo) e `next_step_hint` que orienta o acionamento direto do auditor externo sobre o mapa estrutural gerado.

### 2.5. generate_audit_docx
Compila parecer técnico em DOCX/PDF A4 em dois modos **mutuamente exclusivos** (`auditJsonPath` legado vs. `markdownPath` direto — falha rápida se ambos ou nenhum forem enviados):
- **Modo JSON legado (`auditJsonPath` / `--audit-json`):** layout vertical A4 (ZERO tabelas <w:tbl>, 100% largura útil), com sanitização de crases e enums, fichas verticais e transcrições em blocos de citação recuados. Campos obrigatórios `processo_id`, `resumo_executivo` e array `apontamentos` (Exact Copy-Paste Error).
- **Modo Markdown direto (`markdownPath` / `--markdown`, v2.0.10):** aceita `documentType: "AUDIT_REPORT" | "COMPETITIVE_INTEL"` (default `"AUDIT_REPORT"`), `processoId?`, `perspective?: "ATAQUE" | "DEFESA"` (enum estrito) e `title?`. Gera capa própria por `documentType`, cabeçalho/rodapé (`PAGE`/`NUMPAGES`), títulos `#..####`, listas com recuo, citações literais, badges (`BLOQUEANTE`, `ALERTA`, `RECOMENDAÇÃO`, `CONFORME`), tabelas Markdown reais (`<w:tbl>` via `markdown_table_converter.ts`) e `docProps/core.xml` sem `<dc:title>` nem `<dc:subject>` mesmo sem `metadata_hygiene`.
- **Exportação para PDF (v0.9.5 / v1.0.0):** Suporta `outputFormat: "docx" | "pdf" | "both"` com conversão via Pipeline Híbrido.
- **Higiene OpenXML Opcional (`ADR-E16`):** Suporta `metadata_hygiene` (`profile`, `creator?`, `company?`, `total_time_minutes?` — rejeita `comments_policy` via `unknown_keys`, omitindo `<dc:title>` em `clean` e `institutional`) e flags CLI `--hygiene-*`.
- **Retorno `SUMMARY` MCP (< 1024 B, `read_file_required: false`):** Devolve JSON sintético com `status`, `engine_version`, `outputPath`, `pdf_path` (se gerado), `docx_size_bytes`/`pdf_size_bytes` (somente se o arquivo existir em disco), `metadata_hygiene_profile`/`metadata_hygiene_total_time_minutes` (se ativo), `message` e `next_step_hint`.
- **Contrato JSON Legado Retrocompatível — `relatorio_auditoria.json` (`auditJsonPath`, mantido para retrocompatibilidade ao lado do fluxo principal `MD -> DOCX`):**
```json
{
  "processo_id": "08000.001234/2026-00",
  "orgao_entidade": "ORGAO_CONTRATANTE",
  "artefato_auditado": "Estudo Técnico Preliminar (ETP)",
  "regime_juridico": "Lei Federal nº 14.133/2021",
  "status_global": "APROVADO_COM_RESSALVAS",
  "contagem": {
    "bloqueantes": 0,
    "alertas": 2,
    "conformes": 8
  },
  "resumo_executivo": "A auditoria técnica identificou 2 alertas preventivos e 0 apontamentos bloqueantes...",
  "apontamentos": [
    {
      "id": "AUD-01",
      "severidade": "ALERTA",
      "titulo_apontamento": "Necessidade de refinamento da estimativa de quantidades",
      "base_legal": "Art. 18, § 1º, IV da Lei nº 14.133/2021",
      "trechos_documento": [
        {
          "rotulo": "Item 4.1 da Minuta",
          "texto": "Texto literal transcrito entre aspas...",
          "origem": "minuta_etp.docx"
        }
      ],
      "risco_controle_externo": "Risco de sobrepreço ou dimensionamento inadequado da contratação.",
      "redacao_saneadora_sugerida": "Incluir memória de cálculo detalhada com base no histórico de consumo."
    }
  ]
}
```

### 2.6. generate_technical_note_docx
Gera Nota Técnica Comparativa de Evolução Documental ('Antes vs. Depois', Marco 6) em formato Word (.docx) e PDF em layout editorial vertical A4 (ZERO tabelas <w:tbl>, 100% largura útil), com destaque visual colorido por cards com bordas laterais (verde para inclusão, vermelho para supressão, azul para alteração), diff inline em nível de token e fundamentação técnica/jurídica individualizada por cláusula.
- **Modos Híbridos:** Suporta modo direto via `noteJsonPath` ou modo comparativo automático derivado a partir de `oldPath` e `newPath` (com enriquecimento opcional via `noteJsonPath`).
- **Validação Fail-Fast e Exact Copy-Paste Error:** Validação estrita de contrato impedindo geração com campos obrigatórios ausentes.
- **Exportação para PDF:** Suporta `outputFormat: "docx" | "pdf" | "both"` via Pipeline Híbrido (Word COM primário / Pure-JS fallback).
- **Higiene OpenXML Opcional (`ADR-E16`):** Suporta `metadata_hygiene` (`profile`, `creator?`, `company?`, `total_time_minutes?` — rejeita `comments_policy` via `unknown_keys`) e flags CLI `--hygiene-*`.
- **Retorno `SUMMARY` MCP (< 1024 B, `read_file_required: false`):** Devolve `status`, `engine_version`, `document_type: "TECHNICAL_NOTE"`, `outputPath`, `pdf_path` (se gerado), `docx_size_bytes`/`pdf_size_bytes` (somente se o arquivo existir em disco), `total_changes`, `metadata_hygiene_profile`/`metadata_hygiene_total_time_minutes` (se ativo), `message` e `next_step_hint`.
- **Contrato Canônico de `nota_tecnica.json`:**
```json
{
  "document_type": "TECHNICAL_NOTE",
  "processo_id": "08000.001234/2026-00",
  "orgao_entidade": "ORGAO_CONTRATANTE",
  "artefato_auditado": "Termo de Referência (TR)",
  "versao_anterior": "Minuta Original v1.0",
  "versao_nova": "Minuta Saneada v2.0",
  "regime_juridico": "Lei Federal nº 14.133/2021",
  "resumo_executivo": "A presente Nota Técnica demonstra as alterações saneadoras promovidas no Termo de Referência...",
  "quadro_evolucao": [
    {
      "id": "EVO-01",
      "slot_id": "P14",
      "coordenada": "[P14]",
      "secao_titulo": "Cláusula 5ª — Do Prazo de Entrega e Garantia",
      "tipo_alteracao": "MODIFICACAO",
      "redacao_anterior": "O prazo de entrega será impreterivelmente de 10 dias corridos...",
      "redacao_nova": "O prazo de entrega será de até 30 (trinta) dias úteis nos termos do Art. 111...",
      "justificativa_tecnica": "Adequação ao prazo de fabricação apurado na pesquisa de mercado...",
      "fundamentacao_juridica": "Art. 18, inc. X e Art. 40, § 1º da Lei nº 14.133/2021; Acórdão TCU nº 1234/2023-Plenário",
      "apontamento_origem_id": "AUD-02",
      "impacto_risco": "Eliminação de risco de direcionamento e restrição indevida (Zona Z8)"
    }
  ],
  "conclusao_encaminhamento": "Submete-se à Consultoria Jurídica com parecer favorável ao prosseguimento."
}
```

### 2.7. fetch_pncp
Busca e ingere de forma determinística os metadados e todos os arquivos públicos de uma contratação de referência no Portal Nacional de Contratações Públicas (PNCP), com isolamento estrito na subpasta `inputs/pncp_<shortname>/`, descompactação in-place transparente (`.zip`, `.tar`, `.tar.gz`) via libmagic e catalogação leve para benchmarking técnico e pesquisa de mercado (IN SEGES/ME nº 65/2021).
- **Isolamento Físico Estrito:** Todos os arquivos externos baixados e seus membros extraídos residem exclusivamente em `inputs/pncp_<shortname>/`, sem nunca se misturarem com os documentos originais do usuário na raiz de `inputs/`.
- **Catalogação de Referência sem Auditoria:** Realiza extração estrutural leve de tópicos/seções em memória sem poluir `state/` com dossiês de auditoria ou Radar das 14 Zonas, gerando exclusivamente `state/pncp_<shortname>_meta.json` e `state/indice_pncp_<shortname>.md`.
- **Parsing Universal de Identificadores (3 Formatos + Redirects):** Suporta número de controle em edital (`00394460000141-1-000015/2026`), URLs do portal/API web, tupla simplificada (`00394460000141/2026/15`) e resolução nativa de URLs de redirecionamento do Google Grounding (`vertexaisearch.cloud.google.com/grounding-api-redirect/...`).
- **Validação Fail-Fast e Exact Copy-Paste Error:** Identificadores inválidos interrompem a execução imediatamente com mensagem canônica pronta para copiar e colar.
- **Retorno Bimodal MCP/CLI (`INLINE <= 8192 B` / `POINTER <= 2048 B`, margem segura `<= 1800 B`):** Devolve `status`, `engine_version`, `pncp_ref`, `target_dir`, `meta_path`, `index_path`, `files_downloaded`, `unpacked_archives_count`, `extracted_files_count`, `inspected_count` e `next_step_hint`.
- **Exemplo Canônico de Chamada para `fetch_pncp`:**
```json
{
  "caseDir": "cases/meu_caso_referencia",
  "pncpIdOrUrl": "00394460000141-1-000015/2026",
  "shortname": "orgao_referencia"
}
```

### 2.8. search_pncp
Realiza busca textual multi-query no endpoint oficial `/api/search/` do Portal Nacional de Contratações Públicas (PNCP) para descoberta de editais, termos de referência e contratações públicas de referência para benchmarking técnico e pesquisa de mercado (IN SEGES/ME nº 65/2021).
- **Multi-Query em Paralelo:** Permite fornecer termos múltiplos separados por pipe `|` (ex.: `"fábrica de software | sustentação de sistemas"`), executando as consultas simultaneamente via `Promise.all`.
- **Desduplicação Automática e Acumulação no Caso:** Normaliza e desduplica candidatos por `CNPJ/ANO/SEQUENCIAL` (`pncp_id`), acumulando os resultados em `cases/<slug>/state/pncp_search_results.json` e `state/pncp_search_results.md` sem perder buscas anteriores da mesma sessão.
- **Tabela Markdown com Objeto Integral:** O artefato `state/pncp_search_results.md` preserva o objeto completo de cada contratação sem truncamento, permitindo avaliação precisa de aderência sem estourar o contexto da LLM.
- **Suporte a URLs de Redirecionamento:** Aceita links de busca opacos do Google Grounding (`vertexaisearch.cloud.google.com/grounding-api-redirect/...`), resolvendo-os para inclusão imediata como candidato estruturado.
- **Retorno Bimodal MCP/CLI (`INLINE <= 8192 B` / `POINTER <= 2048 B`, margem segura `<= 1800 B`):** Devolve `status`, `engine_version`, `queries_executed`, `results_count`, `total_accumulated`, `results_md_path`, `results_json_path`, `top_candidates` e `next_step_hint`.
- **Exemplo Canônico de Chamada para `search_pncp`:**
```json
{
  "caseDir": "cases/meu_caso_referencia",
  "query": "fábrica de software | sustentação de sistemas",
  "status": "todas",
  "uf": "DF",
  "modalidade": "Pregão",
  "limit": 10
}
```

### 2.9. search_juris
Realiza busca multi-query sob demanda de jurisprudência em cortes de contas e superiores (TCU, STJ, STF, TST, AGU/CGU, TCE-PA, TCM-PA, TCE-CE, TCDF, TCE-SP, TCE-MG, TCE-PR) com acumulação concorrente protegida por mutex + lockfile (`juris_search.lock`, stale timeout 5s) + escrita atômica em `state/juris_search_results.json`, `state/juris_search_results.md` e delta compacto da rodada em `state/juris_search_wave_NN.md`.
- **Acumulação, Modo 0 Determinístico & Desduplicação (`v1.7.3` / `v1.7.15`):** Mescla buscas sequenciais/paralelas pela chave `${court}-${id}` preservando o maior `relevance_score`, acumulando `matched_queries[]`, `queries_executed[]` e `queries_history[]` sem truncar `results[]`, mantendo `query`, `total_hits`, `court_diagnostics` e `tst_triage` no topo estritamente da rodada atual e expondo `total_accumulated`. Em Modo 0 fora de `cases/`, um slug simples/relativo em `caseDir` (sem `..`, `/` ou `\`) mapeia deterministicamente para `%TEMP%/docgov_ephemeral_inspect/<slug_sanitizado>/` com acumulação concorrente via `juris_search.lock`; quando omitido (ou bloqueado por `ADR-E03 — Path Jail & Escopos Efêmeros`, código diagnóstico `ENG-10`), cria pasta isolada `<prefix>_<ts>_<rand>`.
- **Roteamento Estrito, Resiliência & Calibragem (`v1.7.15`):** Quando `courts` é informado explicitamente, aplica precedência estrita sobre `uf` (ex.: `courts: ["STF","STJ"]` + `uf: "DF"` -> `executed_courts: ["STF","STJ"]`); quando omitido, preserva o auto-roteamento por `uf + sphere` (inclusive `uf: "DF"` + `sphere: "MUNICIPAL"` -> `TCDF`). Em `STJ`, `colegiado` aplica filtro real sobre `orgao_julgador` (retornando `0` hits com aviso em `live_degraded` e `scope_note` orientando Modo Sniper / `--sync-stj` quando o colegiado não constar na cobertura local), além de fallback FTS5 controlado removendo stopwords/termos genéricos em queries `AND` com `>= 4` termos; no `STF`, aplica piso mínimo de aderência lexical na sub-base `sumulas` antes do merge com `acordaos`. `live_degraded` deriva exclusivamente de `court_diagnostics` final (priorizando `live_failed`/`circuit_open` e `STJ(backfilling:...)` sobre `ttl_cache`); em multi-query `|`, o circuit breaker abre somente se todas as sub-queries falharem ou após `>= 2` rodadas completas consecutivas, consultando TTL cache antes de devolver `0` hits com `circuit_open`. `juris_search_results.md` expõe a coluna `Processo / Relator / Data`, `> **Escopo:**` na seção STJ e títulos `${processo}: ${ementa_resumida}` sem vazar `LEG:FED`.
- **Neutralidade Estrita & Rebalanceamento `0..100` (`v1.7.3`):** Defaults `stance: "NEUTRAL"` e `regime: "AUTO"`. Em consultas livres sem contexto licitatório (`NEUTRAL`/`AUTO`), redistribui os pontos entre `lexical (0..65)`, `quorum (0..20)` e `recency (0..15)` (zero penalidade `-15`, zero viés licitatório e `outcome` judicial neutro). `Statutory Bridge` (`SB-01..SB-10`) só expande quando houver evidência temática na query, e `isStateItEntity()` valida word-boundary estrito exclusivamente sobre o campo estruturado `entidade`.
- **Cache Dinâmico Live-Backed TTL 24h no TST (`v1.7.3`):** O conector `TST` não utiliza texto normativo estático congelado e não injeta termos administrativos na query. Opera ao vivo para `SUM`, `OJ` e `ACORDAO` com cache persistente TTL de 1 dia (`86_400_000 ms`) em `os.tmpdir()/docgov_juris_cache/tst` ou sob `DOCGOV_JURIS_CACHE_DIR` (inclusive quando `DOCGOV_JURIS_CACHE_DIR` estiver definido em Mock Mode), formato mínimo `{ fetched_at, ttl_ms, key, payload }`. Sem cache válido `< 24h`, falhas HTTP retornam `LIVE_FAILED` / `total_hits: 0` sem fallback congelado. Todos os 12 conectores herdam `BaseJurisdictionProvider` e compartilham o ciclo global Live-First + TTL 24h (`juris_ttl_cache.ts`).
- **Triagem Nativa (`12/12` Cortes em 6 Blocos) & Contrato Relacional AGU (`v1.7.8` / `v1.7.14` / `v1.7.16` — `triage_mode` / `client_sphere` / `client_regime`):** Aceita `triage_mode` (`"triaged"` padrão, `"raw"`, `"compare"`) para os 6 blocos nativos cobrindo todas as 12 cortes:
  - `tst_triage` (4 baldes: `erga_omnes`, `orientativas`, `inter_partes`, `unclassified`);
  - `agu_triage` (5 baldes: `vinculante_adm_federal`, `vinculante_juridico_agu`, `orientacao_consultiva`, `referencial_doutrinario`, `nao_classificado`; ativa eficácia vinculante/orientativa apenas quando `client_sphere="FEDERAL"` e `client_regime="DIREITO_PUBLICO"`, com *downgrade* fundamentado na Lei 13.303/Art. 173 CF, Pacto Federativo/PGE-PGDF-PGM Art. 132 CF ou *fail-safe* de não presunção; 4 espécies live + TTL 24h + hidratação *eager* via `unpdf`);
  - `tcu_triage` (5 baldes: `sumulas_plenario_paradigma`, `plenario`, `camaras`, `decisoes_monocraticas`, `nao_classificado`; cobre `/sumula/documento` ao vivo com flag `VIGENTE`);
  - `stf_triage` (5 baldes: `vinculante_erga_omnes`, `sumulas_plenario`, `turmas`, `decisoes_monocraticas`, `nao_classificado`, sinalizando `[SÚMULA CANCELADA/SUPERADA/SUSPENSA]`);
  - `stj_triage` (5 baldes: `precedentes_qualificados`, `corte_especial_secoes`, `turmas`, `decisoes_monocraticas`, `nao_classificado`, expondo `corpus_status` e `coverage_summary`);
  - `tc_triage` (5 baldes: `sumulas_prejulgados_consultas`, `plenario`, `camaras`, `decisoes_singulares`, `nao_classificado`, generalizado para as 7 cortes de contas estaduais/distrital/municipal: `TCDF`, `TCE-CE`, `TCE-PR`, `TCM-PA`, `TCE-PA`, `TCE-SP` e `TCE-MG` — sem Câmaras no `TCDF` e `TCM-PA`, com filtro anti-inflação de notícias no `TCE-PA`/`TCM-PA` e `scope_note` territorial).
- **Conectores Live-First Onda 3 & Onda 4 (`v1.7.14` / `v1.7.16`):**
  - `STF`: consulta multi-base Elasticsearch em `jurisprudencia.stf.jus.br/api/search/search` (`sumulas` + `acordaos` em paralelo na busca), guarda anti-WAF/HTML e cache TTL 24h;
  - `TCE-CE`: `POST contexto-api.tce.ce.gov.br/documentos/buscar-jurisprudencia` com paginação `searchAfterSort`, filtro determinístico e cache TTL 24h;
  - `TCDF` (Roteamento Distrital Cumulativo): `GET api-busca-publica.tc.df.gov.br/jurisprudencia/`; por `handlesMunicipalSphere: true`, `uf: "DF"` roteia para `TCDF` em `sphere: "STATE"`, `"MUNICIPAL"` e `"ALL"` (competência cumulativa estadual e municipal no DF — Art. 32 §1º e Art. 75 CF, nos Tribunais de Contas Estaduais, Distrital e Municipais);
  - `STJ` (SQLite WAL/FTS5 + CKAN): índice local permanente em `DOCGOV_JURIS_CACHE_DIR/stj/stj_corpus.sqlite` (ou `%LOCALAPPDATA%/docgov-engine/juris_cache/stj/` / `$XDG_CACHE_HOME|~/.cache/docgov-engine/juris_cache/stj/`) com **bootstrap automático P1** (`precedentes-qualificados`: Temas, IAC, PUIL), sincronização CKAN P2/P3 retomável (`DEFAULT_STJ_PUBLIC_ORGANS`: 1ª/2ª Turmas, 1ª Seção e Corte Especial; `ALL_STJ_ORGAO_SLUGS`: 10 órgãos), CLI `--sync-stj` (`--status`, `--dry-run`, `--verify`, `--clean-staging`, `--orgao <slug|all>`, `--json`) e background sync MCP (`1500ms` pós-`oninitialized`, opt-out `DOCGOV_DISABLE_BG_SYNC=1`). Expõe `stj_corpus_status` (`"COMPLETE" | "BACKFILLING" | "UNINITIALIZED"`) e avisos não-fatais em `live_degraded` (`STJ(backfilling:...)`, `STJ(uninitialized:...)`, `STJ(colegiado_nao_sincronizado:...)`).
  - `TCE-PR` (Onda 4): timeout dedicado (`searchTimeoutMs >= 20s`, `fetchTimeoutMs = 10s`), parser HTML ViaJuris (com decodificação segura em `html_entities.ts`, cabeçalho prioritário `span.blue-info`, Ficha Técnica preservada sem corte ganancioso do botão `Copiar Ementa`, `#divRelator` com irmão sem retornar literal `"Relator"`), busca `IdCampoPesquisa=EMENTA` com fallback full-text (`tc_triage` preserva hits full-text quando filtro lexical zeraria 100%) e `Visualizar` estruturado (`dsResumo`, `dsTema`, PDF oficial `a.btnUrlPDF[data-url]` via `unpdf` com `DOCGOV_TCE_PR_PDF_TIMEOUT_MS=6000ms` e fallback limpo) + cache TTL 24h (`index`) com validação estrita de `numero`/`ano` (descartando entrada antiga contaminada);
  - `TCM-PA` (Onda 4): WordPress REST (`legislacao-e-atos` + `posts` em paralelo, sub-timeout `8500ms` em `searchTimeoutMs = 10s` e `coverage_warning` se `legislacao-e-atos` degradar) com priorização de atos oficiais, suporte a `|` em chamadas diretas, extração de espécie/número/ano reais do título (`processo: "WP-<id>"`), `canonical_id` `RESOLUCAO-TCM-PA-{num}-{ano}-...`, todos `TCM-PA-ATO-*` (exceto `ACORDAO`) em `sumulas_prejulgados_consultas`, títulos reais em `tc_triage` (inclusive `TCM-PA-WP-*`), `camaras = 0` e `outcome: "NOTICIA_PORTAL"` (`stance_alignment: "NEUTRAL"`) para notícias de portal;
  - `TCE-SP` (Onda 4): `GET /jurisprudencia/pesquisar` enviando `tipoDocumento=3&tipoDocumento=7` (Acórdãos/Sentenças) + `tipoDocumento=1000` (Súmulas) em paralelo (excluindo `Boletim` `tipoDocumento=0`, `searchTimeoutMs = 15s`), emitindo `TCE-SP-TC-{proc}` e `SUMULA-TCESP-{N}` (`canonical_id` `SUMULA-TCE-SP-{N}`, sem `Ministro Relator` nem repetição verbatim nas Camadas 4–5), com cache TTL 24h (`.payload`) do `pdfUrl` exato. No `fetch` de acórdãos (`exibir?proc=...`), remove formulários/tabela `Download` da Camada 5 e extrai o PDF oficial (`arqs_juri/pdf/...`, validando host do `baseUrl` ou `*.tce.sp.gov.br`) via `unpdf` com `DOCGOV_TCE_SP_PDF_TIMEOUT_MS`, promovendo `colegiado`, `dataSessao` ISO, ementa completa, dispositivo e quórum com fallback limpo para a ficha HTML;
  - `TCE-PA` (Onda 4): Joomla `com_finder` (`GET /pesquisa?q=`) parseando `.result__item`, datas `YYYY-MM-DD`, cache TTL 24h (`.payload`), `relator: "NAO_INFORMADO"` quando ausente, `canonical_id` sem duplicação `ACORDAO-TCE-PA-TCE-PA-`, rebaixamento de `/comunicacao/noticias/` para `nao_classificado` (com `outcome: "NOTICIA_PORTAL"` e `stance_alignment: "NEUTRAL"`) e guarda F5 Shape (`/TSPD/` sem conteúdo -> `LIVE_FAILED` / `[LIVE_UNAVAILABLE]`);
  - `TCE-MG` (Onda 4 — reCAPTCHA v2 sem bypass): a busca pública `POST /Home/Busca` exige reCAPTCHA v2; ao detectar o bloqueio, emite degradação controlada não-fatal em `live_degraded` (`TCE-MG(search_blocked_recaptcha: use fetch_juris TCE-MG-<procId> ou consulta manual)`, preservada inclusive em `POINTER <= 1800 B`) e `tc_triage.scope_note`, **sem** abrir `circuit_open` e com circuito de `fetch` desacoplado do `search`. No `fetch`, detecta o placeholder `TCJURIS - EMENTA SEM FORMATAÇÃO`, remove o residual da Camada 4 quando o PDF assumir e promove `Procedência` (`unidadeJurisdicionada` sem `|`), `dataSessao` (`YYYY-MM-DD`), Ementa, Dispositivo e Quórum (sem vírgula solta) diretamente do PDF oficial quando extraído via `unpdf`.
- **Normalização `TCU`/`STF`, Sinais Factuais Puros & Expansão Lexical (`v1.7.17` / `v1.7.18`):** `TcuProvider` normaliza `DATASESSAO`/`DATASESSAOFORMATADA` (`DD/MM/YYYY` -> `YYYY-MM-DD`); no `STJ`, `[STJ_CORPUS_INCOMPLETE]` explicita `(corpus padrão COMPLETE; órgão secundário PENDING)`; no `STF`, Súmulas/Súmulas Vinculantes emitem `relator` `"Tribunal Pleno (Súmula [Vinculante])"` e Camada 6 limpa sem duplicar `NAO_INFORMADO`. Em `juris_search_results.md`, o bloco `statutory_bridge_applied` é rotulado como **expansão lexical pura de busca** (não constitui precedente verificado nem tese aplicável), mantendo a chave JSON intacta; `search_juris` expõe `adverse_hits_count: number` (contagem factual pura de `ADVERSE_DISTINGUISHING_REQUIRED`, preservada em `POINTER <= 1800 B` quando `> 0` e omitida apenas em corte extremo quando `=== 0`). Truncamentos em `tese_short` e Camada 5 respeitam fronteiras limpas de palavra.
- **Retorno Bimodal MCP/CLI (`INLINE <= 8192 B` no JSON final / `POINTER <= 1800 B` margem segura de `2048 B`):** Devolve `status`, `engine_version`, `delivery_mode`, `read_file_required`, `artifact_path` (`juris_search_wave_NN.md`), `wave_number`, `companion_results_path` (`juris_search_results.md`), `source_mode` (`"LIVE" | "CACHE_TTL_FALLBACK" | "CIRCUIT_OPEN_FALLBACK" | "LIVE_FAILED"`), `artifact_size_kb`, `artifact_lines`, `inline_markdown` (somente em `INLINE`, promovendo para `POINTER` se o JSON final exceder `8192 B`), `queries_executed`, `stance`, `regime`, `client_sphere`, `client_regime`, `total_hits` (rodada atual), `total_accumulated`, `adverse_hits_count`, `statutory_bridge_applied`, `jurisdiction_routing`, `stj_corpus_status`, `live_degraded` (quando aplicável), `top_hits` (rodada atual, sem jamais truncar enums de `outcome` no meio da palavra), `tst_triage` / `agu_triage` / `tcu_triage` / `stf_triage` / `stj_triage` / `tc_triage` (quando aplicáveis), `results_md` e `next_step_hint`.
- **Exemplo Canônico de Chamada para `search_juris`:**
```json
{
  "query": "lote único indivisibilidade software | adjudicação por preço global TI",
  "caseDir": "cases/meu_caso",
  "courts": ["TCU", "TCE-PA"],
  "uf": "PA",
  "stance": "DEFENSE",
  "regime": "13303",
  "limit": 10
}
```

### 2.10. fetch_juris
Verificador de autenticidade anti-alucinação e fatiador anatômico de acórdãos, súmulas e pareceres em 6 Macro-Partes / 10 Sub-Camadas semânticas (Cabeçalho, Ementa, Relatório, Fundamentação/Voto, Dispositivo e Fecho com Quórum).
- **Trava Anti-Alucinação Estrita, Roteamento Estrito (`court`), Prefixos Canônicos, Modo Sniper & Resiliência Ondas 3/4 (`v1.7.8` / `v1.7.14` / `v1.7.15` / `v1.7.16`):** Valida existência real na fonte oficial ou mock server (`[ANTI_HALLUCINATION_BLOCK]` em HTTP 404 ou divergência de espécie Súmula Vinculante vs. Súmula comum no STF). Aceita parâmetro opcional `court` (CLI `--court`) para desambiguar IDs numéricos puros; quando ausente e nenhum padrão explícito (`STJ-<id>`, `SUMULA-TCU-<N>`, `STF-SV-<N>`, `STF-SUM-<N>`, `SUMULA-TCESP-<N>`, `TCE-MG-<procId>`, classes processuais) casar, falha rápido com `[JURIS_ID_COURT_UNRESOLVED]` sem fallback silencioso para `TCU`. No `STJ`, emite e resolve `STJ-<id>`, aceita **Modo Sniper** via `colegiado` e `date_hint` (`YYYY` ou `YYYY-MM-DD`; CLI `--colegiado` / `--date-hint`) para busca mensal direcionada no CKAN (`fetchSniperMonth`), e preserva o erro tipado `[STJ_CORPUS_INCOMPLETE]` quando o corpus local estiver parcial/não inicializado ou possuir órgãos secundários `PENDING` (sem mascarar como `[ANTI_HALLUCINATION_BLOCK]`). No `STF`, consulta `sumulas`, `acordaos` e `decisoes`; no `TCE-CE`, busca determinística por `iddocumento` / `nrdocumento`+`nranodocumento`; no `TCDF`, suporta extração opcional de PDF oficial do `e-TCDF` via `unpdf` (budget `9s`). Na **Onda 4 (`v1.7.16`)**: `TCE-SP` resolve `SUMULA-TCESP-{N}` via download PDF oficial + extração `unpdf` (priorizando `pdfUrl` do cache TTL `index`, validação `200 OK` + `application/pdf` + `%PDF-`, `404` -> `[ANTI_HALLUCINATION_BLOCK]`, fallback limpo de leitura quando `unpdf` exceder budget) e acórdãos em `/jurisprudencia/exibir?proc={proc}&offset=0`; `TCE-PR` resolve via `Visualizar` (`fetchTimeoutMs = 10s`); `TCM-PA` valida match estrito de espécie+número/ano em `legislacao-e-atos`/`posts`; `TCE-PA` aceita URLs restritas a `tcepa.tc.br` (ou host configurado) e IDs do `com_finder` com extração HTML/PDF (`unpdf`) e degradação honesta F5 Shape (`/TSPD/`); `TCE-MG` opera diretamente em `GET /Home/Detalhes/{procId}` (`fetch_juris("TCE-MG-<procId>")`, `fetchTimeoutMs >= 12s`, circuito independente do `search`), validando `<input id="Processo">` compatível com `procId` e tentando `/Home/BaixarArquivoArq` (HTML ou PDF via `unpdf`) sob sub-budget controlado com fallback limpo para a ficha `Detalhes`. Aceita `client_sphere` e `client_regime` para refletir na Camada `6A` e no Markdown a eficácia AGU vs. *downgrade* para `referencial_doutrinario`, propagando `revogado` (AGU) e `VIGENTE` (Súmulas TCU via `SUMULA-TCU-<N>`). No `AGU`, aproveita hidratação *eager* do TTL 24h (salvo `force_live: true`). Classifica `regime_detected` em `"LEI_13303_ESTATAIS" | "LEI_14133_ADM_DIRETA" | "NAO_APLICAVEL" | "NAO_IDENTIFICADO"`.
- **Migração para `state/`, Ordenação `1 -> 6` e Corte Limpo:** Grava exclusivamente o Dossiê Fatiado em `state/dossie_juris_<shortname>.md` e o Inteiro Teor Estruturado em `state/juris_<shortname>/inteiro_teor_anatomico.md` (sem criar pastas em `inputs/`), em ordem sequencial `1 -> 2 -> 3 -> 4 -> 5 -> 6`, com `truncateCleanBoundary` em fronteira limpa, contagem de caracteres truncados e links Markdown diretos para `juris_<shortname>/inteiro_teor_anatomico.md`.
- **Retorno Bimodal MCP/CLI (`INLINE <= 8192 B` no JSON final com `write-behind` / `POINTER <= 2048 B` com `await` síncrono inclusive em `inteiro_teor_anatomico.md`):** Devolve `status`, `engine_version`, `delivery_mode`, `read_file_required`, `artifact_path`, `artifact_size_kb`, `artifact_lines`, `inline_markdown` (somente em `INLINE`, promovendo para `POINTER` se o JSON final exceder `8192 B`), `verified_authentic`, `source`, `canonical_id`, `court`, `colegiado`, `relator`, `regime_detected`, `outcome` (preservado íntegro sem corte no meio da palavra), `layers_extracted`, `topics_matched`, `truncated_layers` (booleano factual indicando se o dossiê resumido truncou camadas apontando para `inteiro_teor_anatomico.md`), `decision_year` (`number | null`), `age_years` (`number | null`, aritmética pura `anoAtual - decision_year` sem booleano de obsolescência), `dossie_sliced_md`, `inteiro_teor_full_md` e `next_step_hint`.
- **Exemplo Canônico de Chamada para `fetch_juris`:**
```json
{
  "acordaoIdOrUrl": "Acórdão 1234/2024-TCU-Plenário",
  "caseDir": "cases/meu_caso",
  "shortname": "acordao_1234_2024",
  "topicFilter": "parcelamento | lote único",
  "stance": "DEFENSE"
}
```

### 2.11. docgov_audit_contract_execution (CLI: audit-contract)
Auditoria determinística e fiscalização contínua de contratos administrativos, termos aditivos, processo administrativo sancionador (PAS), adequação federativa, dosimetria LINDB Art. 22, glosa ANS/IMR, garantias e pesquisa de preços (Gen5 Marco 8, Gen5.5 Marco 8.5 & Gen5.6 Marco 8.6).
- **Parâmetros MCP / CLI:** `contract_json_path` (CLI: `--input` / `--contract-json`), `workspace_dir` (CLI: `--workspace-dir` / `-w`, **diretório de laudos direto** — quando termina em `state`, auto-roteia peças `.docx`/`.pdf` para o irmão `../output/` sob `ENG-10`, criado sob demanda somente quando há compilação; fora de `state/`, grava tudo no mesmo diretório), `compilation_mode` (`"NONE"` | `"PAS_NOTIFICATION"` | `"SANCTION_DOSIMETRY_OPINION"` | `"DOSIMETRY_OPINION"` | `"BOTH"`), `output_format` (`"docx"` | `"pdf"` | `"both"`). *(Chaves `camelCase` legadas e o antigo no-op `auditType`/`audit_type` foram removidos e são rejeitados via `unknown_keys` / erro explícito).*
- **Limites Rígidos de Aditamento:** Validação de 25% (compras, serviços e obras em geral) e 50% (reforma de edifícios e equipamentos) calculados isoladamente sobre o valor inicial atualizado (Art. 125 Lei 14.133 / Art. 81 Lei 13.303).
- **Vedação de Compensação:** Proibição de compensar supressões com acréscimos para mascarar estouro de limite (`[ADDENDUM_COMPENSATION_FORBIDDEN]`).
- **Bloqueio de Aditivo em ARP:** Bloqueio determinístico imediato se o instrumento alvo de aditamento for uma ARP (`[ILLEGAL_ARP_ADDENDUM_BLOCK]`).
- **Consensualidade em Estatais:** Bloqueio de aditivo unilateral na Lei 13.303/2016 (`[STATE_ENTERPRISE_UNILATERAL_ADDENDUM_BLOCK]`).
- **Batimento Quadripartite:** Cruzamento TR <-> Proposta <-> ARP <-> Contrato/Fatura contra sobrepreço unitário ou quantitativo (`[TRIPARTITE_OVERPRICING_DETECTED]`).
- **Reajuste e Repactuação:** Validação do interregno de 12 meses e exigência de CCT em mão de obra (`[READJUSTMENT_INTERREGNUM_VIOLATION_12M]`).
- **PAS, Glosa ANS/IMR vs. Multa e Seguro-Garantia (Marco 8.5):** Segregação entre ajuste remuneratório ANS/IMR e multa sancionatória (`[SLA_GLOSA_MISCLASSIFIED_AS_PENALTY_BLOCK]`), piso/teto legal de 0,5% a 30% (`[MULTA_BELOW_LEGAL_FLOOR_0_5PCT_OR_ABOVE_30PCT_BLOCK]`), dosimetria graduada (`ADVERTENCIA`, `MULTA`, `IMPEDIMENTO_LICITAR_CONTRATAR`, `DECLARACAO_INIDONEIDADE`), prazo mínimo de 15 dias úteis para contraditório (`[PAS_CONTRADICTORY_15_DAYS_VIOLATION_BLOCK]`) e notificação formal à seguradora em Seguro-Garantia (`[SURETY_INSURER_NOTIFICATION_REQUIRED_BLOCK]`).
- **Adequação Federativa do PAS & Dosimetria LINDB Art. 22 (Marco 8.6):** Alcance territorial estrito do impedimento (`[PAS_SANCTION_TERRITORIAL_SCOPE_MISMATCH_BLOCK]`), regime sancionatório estrito das Estatais <= 24m sem inidoneidade (`[PAS_STATE_ENTERPRISE_SANCTION_REGIME_MISMATCH_BLOCK]`), competência exclusiva e parecer conclusivo para inidoneidade (`[PAS_INCOMPETENT_AUTHORITY_FOR_DEBARMENT_BLOCK]`), resolução determinística do Tribunal de Contas competente (`competent_audit_court`: `TCU`/`TCDF`/`TCE-<UF>`/`TCM-<UF>`) e remessa obrigatória CEIS/CNEP/PNCP (`[PAS_EXTERNAL_CONTROL_REGISTRY_OMISSION_ALERT]`), além de ancoragem jurisprudencial da dosimetria (`[PAS_ARBITRARY_UNANCHORED_DOSIMETRY_ALERT]`) e bloqueio de outliers desproporcionais sem agravantes comprovadas (`[PAS_DISPROPORTIONATE_SANCTION_OUTLIER_BLOCK]`).
- **Cesta de Preços IN 65/2021 e Álea Extraordinária (Marco 8.5):** Cálculo determinístico de média aritmética, mediana, desvio padrão, coeficiente de variação (CV%), limites de expurgo e média saneada, bloqueando média simples sob alta dispersão (`CV > 25%` -> `[PRICE_BASKET_HIGH_DISPERSION_USE_MEDIAN]`), além de validação de matriz de risco em reequilíbrios (`[EXTRAORDINARY_RISK_ALLOCATED_TO_CONTRACTOR_BLOCK]`).
- **Schema de Entrada JSON (Objetos Aninhados + Aliases Naturais / Flat):**
  - *Raiz:* `contract_id`, `legal_regime` (`"LEI_14133"` | `"LEI_13303"`), `object_type` (`"SERVICE"` | `"WORK"` | `"ENGINEERING_REFORM"` | `"SUPPLY"`), `target_instrument` (`"CONTRACT"` | `"ARP"`), `sphere` (`"FEDERAL"` | `"STATE"` | `"MUNICIPAL"`), `uf`, `municipality`, `initial_value` (ou `updated_initial_value` / `original_value` / `initial_value_cents`), `signing_authority_role`, `has_conclusive_legal_opinion`, `has_surety_bond`, `insurer_notified`.
  - *`addendums[]` (alias `aditivos[]`):* `id` (`numero`), `type`, `value_increase` (`valueIncrease`, `increase_pct`, `gross_increase_pct`), `value_decrease` (`valueDecrease`, `decrease_pct`, `gross_decrease_pct`), `compensated_attempt` (`compensatedAttempt`), `is_unilateral` (`isUnilateral`, `unilateral`) / `is_consensual` (`isConsensual`), `justification`. *(Chaves divergentes como `addenda`, `addition_value`, `suppression_value`, `attempts_compensation` ou `compensation_attempted` são reportadas em `unknown_keys` sem alias silencioso).*
  - *`tripartite_items[]` (aliases `tripartite[]`, `items[]`):* `item_id`, `description`, `tr_unit_price` (`edital_tr.unit_price`), `proposal_unit_price` (`winning_proposal.unit_price`), `arp_unit_price` (`arp.unit_price`), `contract_unit_price`, `invoice_unit_price` (`contract_or_invoice.unit_price`), `homologated_qty` (`contract_qty`), `invoiced_qty` (`attested_qty`), `overpricing_detected`, `advance_payment_without_guarantee`.
  - *`readjustments[]` (alias `reajustes[]`, ou objeto singular `readjustment` / `reajuste`):* `id`, `type` (`"REAJUSTE_INDICE"` | `"REPACTUACAO_CCT"`), `index_name` (`index`), `base_date` (`budget_base_date`), `request_date` (`grant_date`), `months_elapsed` (`interregnum_months`), `applied_percentage`, `has_cct_proof` (`hasCctProof`, `cct_attached`, `cctAttached`).
  - *`pas_sanctions[]` (aliases `pas_processes[]`, `pas_evaluation`, `pas[]`, `sanctions[]` ou campos na raiz):* `process_id`, `legal_regime` próprio por item (`"LEI_14133"` | `"LEI_13303"`, permitindo coexistência em auditorias multi-processo), `sanction_type` / `penalty_type` (`"ADVERTENCIA"` | `"MULTA"` | `"IMPEDIMENTO_LICITAR_CONTRATAR"` | `"DECLARACAO_INIDONEIDADE"`), `sanction_scope_claimed` (`"OWN_ENTITY"` | `"FEDERATIVE_ENTITY"` | `"NATIONAL"` | `"ALL_SPHERES"`), `duration_months` (`debarment_months` / `debarment_years`), `fine_pct` (`fine_percentage`, `multa_pct`, `multa_percentual`, `multa_sancionatoria_proposta.percentual`), `opened_formal_pas`, `prior_notification_sent`, `defense_deadline_business_days` (`defense_business_days`, `defense_deadline_days`, `defense_period_days`, `contradictory_days`, `prazo_defesa_dias_uteis`, `prazo_defesa_dias`, `defense_days_type`), `sla_glosa_misclassified` (`is_imr_classified_as_sanction`, `is_sla_glosa` + `classified_as_penalty`, `glosa_ans_como_multa`, `ans_imr.classificado_como_multa`, `treated_as_penalty`), `has_surety_bond` / `seguro_garantia`, `insurer_notified` / `seguradora_notificada` (`garantia.seguradora_notificada`, `surety_bond.insurer_notified`), `signing_authority_role`, `has_conclusive_legal_opinion`, `registries_commanded` (`["CEIS", "CNEP", "PNCP", "TCE-<UF>"]`) e flags `register_pncp`, `register_ceis_cnep`, `notify_audit_court` / `external_control_court_notified`, além de `dosimetry_benchmark` / `dosimetry_evaluation` (ou direto no item: `juris_precedent_id`, `benchmark_precedents`, `jurisprudential_precedents`, `precedentes_citados`, `benchmark_range_pct`, `precedent_range_pct`, `precedent_min_pct`, `precedent_max_pct`, `benchmark_median_pct`, `precedent_median_pct`, `historical_average_fine_pct`, `precedent_fines_pct[]`, `benchmark_max_pct`, `lindb_art22_weighed`, `art156_par1_weighed`, `has_jurisprudential_calibration`, `aggravating_factors_proven`, `is_primary_offender`, `concrete_damage_proven`).
  - *`price_basket` (aliases `price_basket_items`, `cesta_precos`, `pesquisa_precos`):* array `[{ item_id, quotes | cotacoes | prices | values: [...], selected_method: "MEAN" | "MEDIAN" | "SANITIZED_MEAN", claimed_reference_price }]` ou objeto direto na raiz `{ cotacoes | quotes | prices | values: [...] }` (números ou objetos `{ valor | value | price | preco }`).
  - *`risk_matrix_events[]` (aliases `rebalance_requests[]`, `rebalance_events[]`, `reequilibrio`):* `id`, `event_description`, `event_nature` (`"EXTRAORDINARY_UNFORESEEN"` | `"ORDINARY_INFLATION"`), `risk_allocated_to` (`alocacao_matriz_riscos` / `risco_alocado`: `"CONTRACTOR"` | `"CONTRATADA"` | `"ADMINISTRATION"`), `is_extraordinary_unforeseeable`, `request_accepted`.
- **Detector Determinístico de `unknown_keys` (Lei 3):** Qualquer chave desconhecida na raiz ou nos arrays principais (`addendums[]`, `pas_sanctions[]`, `tripartite_items[]`, `readjustments[]`, `price_basket`, `risk_matrix_events[]`) é reportada em `unknown_keys` e `schema_warnings` no dossiê JSON em disco e no campo compacto `unknown_keys` do envelope bimodal (somente quando não vazio, respeitando `<= 1800B` em `POINTER`).
- **Compilação OpenXML (`compilation_mode` / `--mode` & `output_format` / `--format`):** Gera `Notificacao_Previa_Descumprimento_e_PAS.docx/.pdf` (`PAS_NOTIFICATION`) e/ou `Parecer_Dosimetria_Sancao_ou_Glosa_ANS.docx/.pdf` (`SANCTION_DOSIMETRY_OPINION`, alias `DOSIMETRY_OPINION`, ou `BOTH`) com Quadro de Enquadramento Jurisdicional e Quadro de Calibragem Jurisprudencial da Dosimetria (LINDB Art. 22).
- **Retorno Bimodal MCP/CLI (`INLINE <= 8192 B` / `POINTER <= 1800 B`):** Grava `laudo_execucao_contratual.json` e `laudo_execucao_contratual.md`. Devolve `status` (`"success" | "error"`), `decision` (`"APPROVED" | "APPROVED_WITH_WARNINGS" | "REJECTED"`), `engine_version`, `delivery_mode`, `read_file_required`, `artifact_path`, `artifact_size_kb`, `artifact_lines`, `inline_markdown` (em `INLINE`), `contract_id`, `legal_regime`, `blocking_tags` (bloqueios reais, com sentinela `[+N_TAGS_NO_DOSSIE]`), `warning_tags` (alertas não-bloqueantes: `[PAS_EXTERNAL_CONTROL_REGISTRY_OMISSION_ALERT]`, `[PAS_ARBITRARY_UNANCHORED_DOSIMETRY_ALERT]`, `[PRICE_BASKET_HIGH_DISPERSION_USE_MEDIAN]`), `unknown_keys` (opcional), `adherence_summary`, `compiled_artifacts`, `report_json_path`, `dossier_md_path` e `next_step_hint`.
- **Exemplo Canônico de Entrada para `docgov_audit_contract_execution`:**
```json
{
  "contract_id": "CT-001/2026",
  "legal_regime": "LEI_14133",
  "object_type": "SERVICE",
  "target_instrument": "CONTRACT",
  "sphere": "FEDERAL",
  "initial_value": 1000000,
  "addendums": [
    { "id": "TA-01", "value_increase": 200000, "value_decrease": 0 }
  ],
  "tripartite_items": [],
  "readjustments": [],
  "pas_sanctions": [],
  "price_basket": [],
  "risk_matrix_events": []
}
```

### 2.12. docgov_govern_arp (CLI: govern-arp)
Motor determinístico de governança de Ata de Registro de Preços e gestão de caronas (Gen5 Marco 8.4).
- **Parâmetros MCP / CLI:** `arp_json_path` (CLI: `--input` / `--arp-json`), `workspace_dir` (CLI: `--workspace-dir` / `-w`, **diretório de laudos direto** — quando termina em `state`, auto-roteia peças `.docx`/`.pdf` para `../output/` sob `ENG-10`, criado sob demanda; fora de `state/`, grava tudo no mesmo diretório), `compilation_mode` (`"ARP_ADHESION_GRANT_NOTE"` | `"ARP_ADVANTAGE_STUDY"` | `"NONE"`), `output_format` (`"docx"` | `"pdf"` | `"both"`). *(Chaves `camelCase` legadas e `case_dir`/`output_dir` foram removidas e são rejeitadas).*
- **Livro-Razão e Travas Matemáticas:** Trava individual de 50% por item (`[ARP_INDIVIDUAL_LIMIT_EXCEEDED_50PCT]`) e trava global acumulada de 200% do quantitativo registrado (`[ARP_GLOBAL_LIMIT_EXCEEDED_200PCT]`), preservando o saldo próprio intacto.
- **Matriz de Compatibilidade:** Simetria de regime (14.133 vs 13.303 - `[ARP_REGIME_ASYMMETRY_BLOCK]`) e vedação de carona ascendente (`[ARP_FEDERATIVE_ASCENDING_BLOCK]`).
- **Condicionantes de TIC:** Bloqueio de carona em lote único sem memória técnica (`[ARP_ICT_UMBRELLA_LOT_BLOCK]`).
- **Vigência e Desacoplamento:** Auditoria de vigência (12+12m), renovação no 2º ano (`[ARP_RENEWAL_WITHOUT_EDITAL_CLAUSE_BLOCK]`) e desacoplamento de contratos derivados (até 5 anos).
- **Schema de Entrada JSON (Objetos Aninhados + Normalização Flat):**
  - *Raiz:* `arp_number`, `managing_organ` (`{ name, sphere, legal_regime, is_state_enterprise }`), `adherent_sphere` / `manager_sphere`, `adherent_regime` / `manager_regime`, `is_tic` / `is_ict_arp`, `is_umbrella_or_single_lot`, `has_granulated_calculation_memory`.
  - *`validity` (alias `vigencia`):* `validity_months` (`arp_months`), `is_renewed_year_2` (`is_second_year_renewal`), `renew_quantities_second_year`, `has_edital_renewal_clause`, `has_advantage_proof`, `derived_contract_duration_months`.
  - *`items[]` e `adhesion_request` (ou flat na raiz):* `items[]` (`item_id`, `registered_quantity` / `registered_qty`, `unit_price`, `consumed_by_managing_and_participants` / `own_balance` / `manager_own_qty` + `participants_qty`, `previous_carona_adhesions` / `prior_adhesions_qty`, `requested_adhesion_qty` / `requestedQty`), `adhesion_request` (`requesting_organ: { name, sphere, legal_regime, is_state_enterprise }` ou alias `adherent_organ`, `items_requested[]`, `supplier_consent`, `market_price_comparison[]`, `etp_pdtic_alignment_summary`, `justification_no_bidding`).
- **Detector Determinístico de `unknown_keys` (Lei 3):** Chaves não reconhecidas na raiz ou estruturas aninhadas (`items[]`, `validity`, `managing_organ`, `adhesion_request` / `adhesions[]`, ou `requesting_organ` enviado como string em vez de objeto estruturado) são registradas em `unknown_keys` e `schema_warnings` no dossiê JSON em disco e expostas em `unknown_keys` no envelope bimodal (somente quando não vazio, `<= 1800B` em `POINTER`).
- **Compilação Nativa OpenXML DOCX/PDF:** Modos `ARP_ADHESION_GRANT_NOTE` (`Nota_Tecnica_Anuencia_ou_Negativa_Adesao_ARP.docx/.pdf`) e `ARP_ADVANTAGE_STUDY` (`Estudo_Tecnico_Vantajosidade_Adesao_ARP.docx/.pdf`). Em `output_format="pdf"`, remove o DOCX intermediário de forma síncrona (`await safeUnlink`) e omite `docx_path` / `compiled_document_path`.
- **Retorno Bimodal MCP/CLI (`INLINE <= 8192 B` / `POINTER <= 1800 B`):** Grava `laudo_governanca_arp.json` e `laudo_governanca_arp.md`. Devolve `status` (`"success" | "error"`), `decision` (`"APPROVED" | "REJECTED"`), `engine_version`, `delivery_mode`, `read_file_required`, `artifact_path`, `artifact_size_kb`, `artifact_lines`, `inline_markdown` (em `INLINE`), `arp_number`, `blocking_tags`, `unknown_keys` (opcional), `ledger_summary` (incluindo `preserved_own_balance_intact: boolean`), `dossier_json_path`, `dossier_md_path`, caminhos compilados e `next_step_hint`.
- **Exemplo Canônico de Entrada para `docgov_govern_arp`:**
```json
{
  "arp_number": "ARP-001/2026",
  "managing_organ": {
    "name": "ORGAO_CONTRATANTE",
    "sphere": "FEDERAL",
    "legal_regime": "LEI_14133",
    "is_state_enterprise": false
  },
  "adherent_sphere": "FEDERAL",
  "adherent_regime": "LEI_14133",
  "validity": { "validity_months": 12, "is_renewed_year_2": false },
  "items": [
    {
      "item_id": "IT-01",
      "registered_quantity": 100,
      "unit_price": 500,
      "consumed_by_managing_and_participants": 20,
      "previous_carona_adhesions": 0,
      "requested_adhesion_qty": 30
    }
  ],
  "adhesion_request": {
    "requesting_organ": { "name": "ORGAO_A", "sphere": "FEDERAL", "legal_regime": "LEI_14133" },
    "supplier_consent": true
  }
}
```

### 2.13. docgov_evaluate_bidding_proposals (CLI: evaluate-proposals)
Motor determinístico da Fase Externa, Conluio Forense, Exequibilidade (75%/85%), Jogo de Planilha e Fase Recursal (Gen6 Marco 9 — `v2.0.12`).
- **Parâmetros MCP / CLI:** `bidding_json_path` (CLI: `--input` / `--bidding-json`), `workspace_dir` (CLI: `--workspace-dir` / `-w`, **diretório de laudos direto** — quando termina em `state`, auto-roteia peças `.docx`/`.pdf` para `../output/` sob `ENG-10`, criado sob demanda; fora de `state/`, grava tudo no mesmo diretório), `evaluation_stance` (`"DEFENSE"` | `"ATTACK"`), `compilation_mode` (`"PROPOSAL_JUDGMENT_OPINION"` | `"ACT_DILIGENCE_LETTER"` | `"JUDGMENT_OPINION"` | `"ACT_DILIGENCE_REPORT"` | `"BOTH"` | `"APPEAL_REASONS"` | `"APPEAL_COUNTER_REASONS"` | `"PREGOEIRO_DECISION"` | `"APPEALS_BUNDLE"` | `"ALL"` | `"NONE"`), `output_format` (`"docx"` | `"pdf"` | `"both"`). *(As chaves `case_dir` e `output_dir` foram removidas e são rejeitadas).*
- **Modelos TIC sem DEMO, Inexequibilidade (75%/85%), Jogo de Planilha & Súmula TCU 262:** Bloqueia descaracterização para alocação de postos (`[ICT_HIDDEN_LABOR_DEDICATION_DEMO_TRAP_BLOCK]`), UST = Hora-Homem pura (`[ICT_UST_RAW_HOUR_EQUIVALENCE_SUMULA269_BLOCK]`), HST sem teto em OS (`[ICT_UNBOUNDED_TECHNICAL_HOUR_PARADOX_BLOCK]`), PF/SQUAD sem vínculo com ANS, inexequibilidade < 75% (Art. 59 § 4º -> `[INEXEQUIBILITY_75_PCT_PRESUMPTION_DILIGENCE_REQUIRED]`), garantia adicional < 85% (Art. 59 § 5º -> `[INEXEQUIBILITY_ADDITIONAL_GUARANTEE_85_PCT_REQUIRED]`), sobrepreço unitário / Jogo de Planilha (`[UNIT_PRICE_OVERPRICING_JOGO_DE_PLANILHA_BLOCK]`) e desclassificação sumária sem diligência (`[SUMULA_262_DILIGENCE_REQUIRED_BLOCK]`).
- **Conluio entre Propostas Concorrentes (`competing_proposals_meta[]`) & Motor Forense Anti-Fraude de ACT (7 Vetores + Pilares 1 e 5 `v1.7.0`):** Auto-hidratação por `act_pdf_path`/`act_structure_json_path`, divergência > 180 dias ou autoria coincidente (`[ACT_FORENSIC_SIGNATURE_DATE_MISMATCH]`), rastros `Canva/iLovePDF/Sejda` (`[ACT_PDF_EDITING_SOFTWARE_TRACE_SUSPICION]`), perícia criptográfica Pure-JS `PKCS#7/CMS/PAdES` e `/ByteRange` (`[FORENSIC_SIGNER_IDENTITY_MISMATCH_BLOCK]`, `[FORENSIC_UNTRUSTED_OR_SELF_SIGNED_CERT_BLOCK]`, `[FORENSIC_PDF_INCREMENTAL_TAMPERING_AFTER_SIGNATURE_BLOCK]`), validador algorítmico Módulo 11 de NF-e 44 dígitos em diligências ACT Via B (`[FORENSIC_NFE_44_DIGIT_CHECK_DIGIT_INVALID_BLOCK]`, `[FORENSIC_NFE_KEY_CNPJ_OR_DATE_MISMATCH_BLOCK]`), detecção de clones `w:rsidRoot` / `w:rsidR` em `.docx` mesmo com `Author` apagado (`[FORENSIC_DOCX_RSID_CLONE_COLLUSION_BLOCK]`) e detecção de autoria compartilhada/criação simultânea em propostas PDF/DOCX/XLSX (`[BID_RIGGING_SHARED_AUTHOR_METADATA_ALERT]`). Todas as 6 tags `[FORENSIC_*_BLOCK]` e `[ICT_PROPOSAL_BELOW_PROFILE_FLOOR_INEXEQUIBLE]` elevam `decision` para `"REJECTED"`.
- **Contrato Unificado `status` vs. `decision` & Allowlist (`v2.0.2`):** `status` indica apenas execução (`"success" | "error"`); `decision` é obrigatório no JSON e envelope MCP (`"APPROVED" | "DILIGENCE_REQUIRED" | "REJECTED"`). Dispatcher aplica allowlist estrita (`bidding_json_path` ou chaves raiz canônicas).
- **Artefatos de Laudo:** grava `laudo_julgamento_tic.json` e `laudo_julgamento_tic.md` (zero aliases).
- **Detector Determinístico de `unknown_keys` (Lei 3 — Zero Silent Aliases):** Chaves não reconhecidas na raiz ou nos arrays `act_forensic_items[]`, `diligence_nfe_keys[]` e `competing_proposals_meta[]` são reportadas em `unknown_keys` e `schema_warnings` no dossiê e no envelope bimodal MCP/CLI (`<= 1800B` em `POINTER`) quando não vazio.
- **Fase Recursal Determinística (Art. 165, Art. 168 & Acórdão TCU 1.211/2021 via `appeal_context`):** Validação de intenção imediata (`[APPEAL_IMMEDIATE_INTENT_PRECLUSION_BLOCK]`), vedação de rejeição sumária de mérito da intenção (`[APPEAL_INTENTION_SUMMARY_REJECTION_ILLEGAL_BLOCK]`), prazo peremptório mínimo/máximo de 3 dias úteis (`[APPEAL_UNTIMELY_3_BUSINESS_DAYS_BLOCK]`, `[APPEAL_DEADLINE_3_BUSINESS_DAYS_VIOLATION]`), vinculação temática (`[APPEAL_THEMATIC_INNOVATION_OUTSIDE_INTENT_BLOCK]`), exceção para documento preexistente (`[NEW_DOCUMENT_PRECLUSION_EXCEPTION_ACORDAO_1211_2021]`), remessa hierárquica em 10 dias úteis (`[HIERARCHICAL_REMISSION_10_DAYS_MANDATORY]`) e efeito suspensivo automático, compilando `Peca_Razoes_ou_Contrarrazoes_Recurso_Administrativo.docx/.pdf` e `Decisao_Pregoeiro_e_Encaminhamento_Autoridade_Superior.docx/.pdf`.
- **Schema de Entrada JSON (Objetos Aninhados + Normalização Dual Flat):**
  - *Raiz:* `process_id`, `bidder_name`, `bidder_cnpj`, `legal_regime` (`"LEI_14133"` | `"LEI_13303"`), `evaluation_stance`, `estimated_total_value`, `object_category`; aceita flags flat de topo (`metric_type`, `has_hidden_labor_dedication_trap`, `ust_equals_raw_hour_without_catalog`, `unbounded_technical_hour_os`, `below_profile_floor`, `offered_unit_value`, `parametric_profile_floor_value`, `sumula_262_diligence_opened`, `summary_disqualification_attempted`, `rejects_equivalent_metric_conversion`, `forbids_certificate_summation_without_justification`, `requires_cumulative_capital_and_equity`, `required_min_equity_or_capital_pct`, `issuer_porte`, `issuer_cnae_primary`, `issuer_cnpj_status`, `issuer_opening_date`, `execution_start_date`, `act_issue_date`, `pncp_contract_verified`, `attested_volume`, `execution_months`, `pdf_creation_date`, `digital_signature_date`).
  - *`ict_execution_model` (objeto):* `metric_type` (avalia **1 modelo por chamada**: `UST`, `USM`, `UNS`, `HST`, `HORA_TECNICA`, `PF`, `SQUAD`), `is_demo_regime`, `requires_fixed_schedule_or_timeclock`, `requires_named_individuals_in_os`, `has_direct_hierarchical_subordination`, `has_fixed_monthly_payment_without_deliverables`, `has_complexity_weighted_activity_catalog`, `is_ust_equal_to_raw_hour`, `has_prior_closed_os_hour_ceiling`, `has_exceptional_hst_justification`, `links_payment_to_sprint_throughput_and_ans`, `disables_linked_account_and_uses_ict_index`.
  - *`proposal_exequibility` + Inexequibilidade 75%/85% & Jogo de Planilha (`inexequibility_evaluator.ts`):* `offered_unit_value`, `parametric_profile_floor_value`, `profiles_breakdown[]` (`profile_name`, `salary_floor`, `social_charges_pct`, `taxes_and_admin_pct`, `monthly_productive_units`), `summary_disqualification_attempted` (raiz ou aninhado), `prior_diligence_opportunity_granted` (alias raiz `sumula_262_diligence_opened`), `diligence_viability_proven`. Para Obras/Engenharia (< 75% / 75%..85%) e Jogo de Planilha: na raiz ou em `proposal_exequibility`, lê `is_engineering_or_works`, `object_category` (`/OBRA|ENGENHARIA/i`), `estimated_budget_value` (`estimated_total_value`), `offered_proposal_value` (`offered_total_value`), `additional_guarantee_offered`, flags booleanas `has_unit_price_overpricing` / `jogo_de_planilha_detected` / `unit_price_overpricing_detected` e arrays `unit_items[]` / `spreadsheet_items[]` / `items[]` (`{ item_id, description, estimated_unit_price | reference_unit_price, offered_unit_price | unit_price, quantity, estimated_quantity, offered_quantity }`). Tags: `[SUMULA_262_DILIGENCE_REQUIRED_BLOCK]`, `[INEXEQUIBILITY_75_PCT_PRESUMPTION_DILIGENCE_REQUIRED]`, `[INEXEQUIBILITY_ADDITIONAL_GUARANTEE_85_PCT_REQUIRED]` e `[UNIT_PRICE_OVERPRICING_JOGO_DE_PLANILHA_BLOCK]`.
  - *`technical_qualification` (objeto):* `edital_metric`, `requires_identical_metric_only`, `allows_certificate_summation`, `indivisibility_technically_justified`, `required_parcels[]` (`description`, `estimated_item_value`, `total_quantity`, `required_minimum_quantity`), `presented_certificates[]` (`certificate_id`, `metric`, `quantity`, `conversion_factor_to_edital_metric`).
  - *`financial_qualification` (objeto):* `ativo_circulante`, `realizavel_longo_prazo`, `ativo_total`, `passivo_circulante`, `passivo_nao_circulante`, `patrimonio_liquido`, `capital_social`, `required_min_equity_or_capital_pct`, `requires_cumulative_capital_and_equity`.
  - *`act_forensic_items[]` (array — 7 Vetores + Pilares 1 e 5):* `certificate_id`, `issuer_name`, `issuer_cnpj`, `issuer_type` (`PUBLIC` | `STATE_ENTERPRISE` | `PRIVATE`), `issuer_porte`, `issuer_cnae_primary`, `issuer_cnae_compatible_with_ict`, `issuer_capital_social`, `issuer_cnpj_status`, `issuer_opening_date`, `issuer_status_date`, `execution_start_date`, `execution_end_date`, `act_issue_date`, `pncp_contract_verified`, `pncp_reference_id`, `issuer_qsa_partners[]`, `bidder_qsa_partners[]`, `same_address_or_cep`, `shared_or_free_email_domain`, `issuer_official_email`, `act_description_text`, `edital_tr_reference_text`, `attested_volume`, `execution_months`, `max_plausible_monthly_capacity`, `pdf_creation_date`, `pdf_mod_date`, `digital_signature_date`, `pdf_author`, `pdf_creator_tool`, `pdf_producer`, `editing_software_traces[]`, `act_pdf_path`, `act_structure_json_path`, `is_second_copy_declared`, `expected_signer_name`, `expected_signer_cpf_cnpj`, `pades_signatures[]`, `nfe_access_key`, `nfe_declared_issue_date`, `diligence_nfe_keys[]` (`string` ou `{ access_key, expected_cnpj, declared_issue_date }`, confrontando CNPJ contra `expected_cnpj || bidder_cnpj`).
  - *`competing_proposals_meta[]` (array — Conluio entre Propostas Concorrentes):* cada item aceita `bidder_name`, `bidder_cnpj`, `proposal_file_name`, `proposal_pdf_path` (extrai metadados de `.pdf`, `.docx` ou `.xlsx`), `structure_json_path` (lê `forensic_meta` persistido) e `forensic_meta` (`DocumentForensicMeta` direto: `author`, `last_modified_by`, `creator_tool`, `producer`, `creation_date_iso`, `rsid_root`, `editing_software_traces?: string[]` opcional). Dispara `[BID_RIGGING_SHARED_AUTHOR_METADATA_ALERT]` por colisão de autoria (`author`/`last_modified_by`) ou proximidade temporal `<= 120s` em `creation_date_iso` com mesma ferramenta (`creator_tool`/`producer`), e `[FORENSIC_DOCX_RSID_CLONE_COLLUSION_BLOCK]` por `w:rsidRoot` / `w:rsidR` compartilhado em `.docx`.
  - *`appeal_context` (objeto + aliases flat opcionais na raiz — Fase Recursal Art. 165 & Acórdão TCU 1.211/2021):* `appeal_type` (`"RAZOES"` | `"CONTRARRAZOES"` | `"DECISAO_PREGOEIRO"`), `appellant_name`, `appellant_cnpj`, `counter_appellant_name`, `session_or_decision_date`, `reasons_filed_date`, `counter_reasons_filed_date`, `summary_reasons`, `summary_counter_reasons`; `intent_manifested_timely: false` -> `[APPEAL_IMMEDIATE_INTENT_PRECLUSION_BLOCK]`; `intent_summary_rejection_attempted: true` | `summary_merit_rejection_of_intent: true` -> `[APPEAL_INTENTION_SUMMARY_REJECTION_ILLEGAL_BLOCK]`; `reasons_business_days_elapsed > 3` | `counter_reasons_business_days_elapsed > 3` -> `[APPEAL_UNTIMELY_3_BUSINESS_DAYS_BLOCK]` + `[APPEAL_DEADLINE_3_BUSINESS_DAYS_VIOLATION]`; `deadline_less_than_3_business_days: true` | `edital_appeal_deadline_days < 3` -> `[APPEAL_DEADLINE_3_BUSINESS_DAYS_VIOLATION]`; `innovation_outside_intent: true` ou ausência de sobreposição léxica entre `declared_intent_scope` e `appeal_reasons_scope` -> `[APPEAL_THEMATIC_INNOVATION_OUTSIDE_INTENT_BLOCK]`; `pre_existing_document_submitted_on_appeal: true` | `acordao_1211_2021_applicable: true` | `new_document_for_preexisting_fact: true` -> `[NEW_DOCUMENT_PRECLUSION_EXCEPTION_ACORDAO_1211_2021]`; `reconsider_decision: false | "MANTER_E_ENCAMINHAR"` | `maintained_decision_without_hierarchical_remission: true` | `requires_hierarchical_remission: true` | `hierarchical_decision_days_elapsed > 10` -> `[HIERARCHICAL_REMISSION_10_DAYS_MANDATORY]`.
- **Compilação OpenXML DOCX/PDF:** Gera `Parecer_Julgamento_Proposta_Habilitacao_e_Diligencia.docx/.pdf`, `Oficio_e_Email_Diligencia_Veracidade_ACT.docx/.pdf` (Via A ao Emissor na RFB e Via B à Licitante exigindo NF-e/NFS-e 44 dígitos, Contrato, OS e SEFIP/eSocial), `Peca_Razoes_ou_Contrarrazoes_Recurso_Administrativo.docx/.pdf` e `Decisao_Pregoeiro_e_Encaminhamento_Autoridade_Superior.docx/.pdf`.

### 2.14. docgov_audit_direct_contracting (CLI: audit-direct-contracting)
Motor determinístico de Contratação Direta e Oportunidade Estatal (Gen6 Marco 9 — `v2.0.12`).
- **Parâmetros MCP / CLI:** `direct_json_path` (CLI: `--input` / `--direct-json`), `workspace_dir` (CLI: `--workspace-dir` / `-w`, **diretório de laudos direto** — quando termina em `state`, auto-roteia peças `.docx`/`.pdf` para `../output/` sob `ENG-10`, criado sob demanda; fora de `state/`, grava tudo no mesmo diretório), `compilation_mode` (`"DIRECT_CONTRACTING_OPINION"` | `"NONE"`), `output_format` (`"docx"` | `"pdf"` | `"both"`). *(As chaves `case_dir` e `output_dir` foram removidas e são rejeitadas).*
- **Inexigibilidade (Art. 74 Lei 14.133 / Art. 30 Lei 13.303):** Bloqueio de atestado de exclusividade genérico (Súmula TCU 255 -> `[INVALID_EXCLUSIVITY_CERTIFICATE_BLOCK]`), exigência de mínimo de 3 NFs/contratos do fornecedor (`[INEXIGIBILITY_PRICE_PROOF_INSUFFICIENT_BLOCK]`), validador algorítmico Módulo 11 de NF-e 44 dígitos em `supplier_market_price_proofs[]` (`[FORENSIC_NFE_44_DIGIT_CHECK_DIGIT_INVALID_BLOCK]`, `[FORENSIC_NFE_KEY_CNPJ_OR_DATE_MISMATCH_BLOCK]`), detecção de sobrepreço acima da mediana saneada das NFs/contratos (`[INEXIGIBILITY_OVERPRICING_ABOVE_SUPPLIER_MARKET_PROOF_BLOCK]`) e verificação forense cruzada `quotations_forensic_meta[]` em PDF/DOCX/XLSX (`[PRICE_QUOTATION_SHARED_METADATA_SIMULATION_BLOCK]` e `[FORENSIC_DOCX_RSID_CLONE_COLLUSION_BLOCK]`).
- **Dispensa por Valor (Art. 75 / Art. 29):** Controle anual anti-fracionamento por UG e ramo `PDM / CATMAT / CATSER` (`[EXPENSE_FRAGMENTATION_BLOCK]`).
- **Oportunidade de Negócio Estatal (Art. 28, § 3º, II Lei 13.303/2016):** Validação de objeto social, singularidade do parceiro, inviabilidade concorrencial e matriz de riscos/receitas (`[STATE_ENTERPRISE_PARTNERSHIP_UNJUSTIFIED_BLOCK]`).
- **Detector Determinístico de `unknown_keys` (Lei 3 — Zero Silent Aliases):** Chaves não reconhecidas na raiz ou nos arrays `supplier_market_price_proofs[]` e `quotations_forensic_meta[]` são reportadas em `unknown_keys` e `schema_warnings` no dossiê e no envelope bimodal MCP/CLI (`<= 1800B` em `POINTER`) quando não vazio. Dispatcher aplica allowlist estrita (`direct_json_path` ou chaves raiz canônicas).
- **Contrato Unificado `status` vs. `decision` & Artefatos (`v2.0.2`):** `status: "success" | "error"`; `decision: "APPROVED" | "REJECTED"` no JSON e envelope MCP. Grava `laudo_contratacao_direta.json` e `laudo_contratacao_direta.md` (zero aliases).
- **Schema de Entrada JSON (Objetos Aninhados + Normalização Dual Flat):**
  - *Raiz:* `process_id`, `contracting_modality` / `modality` (avalia **1 modalidade por chamada**: `INEXIGIBILIDADE` | `INEXIGIBILITY` | `DISPENSA_VALOR` | `DISPENSATION_BY_VALUE` | `OPORTUNIDADE_NEGOCIO_ESTATAL` | `STATE_ENTERPRISE_OPPORTUNITY`), `legal_regime`, `contracted_amount`, `supplier_cnpj`, `offered_unit_price`, `proposed_unit_price`, `unit_price`, `unit_quantity`, `object_category`; aceita flags flat (`exclusivity_certificate_valid`, `price_proof_invoices_count`, `competition_infeasibility_proven`, `pdm_catmat_catser`, `prior_accumulated_spend_in_branch`, `current_proposed_spend`, `legal_annual_limit`, `has_partner_uniqueness_justification`, `is_ordinary_commodity_disguised`, `has_risk_and_revenue_sharing_matrix`).
  - *`inexigibility_details` (objeto):* `legal_hypothesis`, `competition_infeasibility_proven`, `notorious_specialization_proven`, `exclusivity_certificate` (`provided`, `issuer_entity`, `is_generic_or_self_declared`, `covers_only_local_scope_without_technical_justification`, `sumula_255_tcu_verified`), `supplier_market_price_proofs[]` (`type`, `identifier`, `unit_price`, `buyer`, `issue_date`, `pdf_path`, `structure_json_path`, `nfe_access_key`, `issuer_cnpj`).
  - *`dispensation_by_value_details` (objeto):* `managing_unit_code`, `financial_year`, `activity_branch_code` (`pdm_catmat_catser`), `is_engineering_or_maintenance`, `legal_annual_limit`, `prior_accumulated_spend_in_branch`, `current_proposed_spend`.
  - *`state_enterprise_opportunity_details` (objeto):* `is_linked_to_corporate_purpose`, `partner_competitive_singularity_proven`, `competitive_procedure_infeasibility_proven`, `has_risk_and_revenue_sharing_matrix`, `is_ordinary_commodity_disguised`.
  - *`quotations_forensic_meta[]` (array):* `{ quotation_id?, file_name?, supplier_name?, supplier_cnpj?, pdf_path?, structure_json_path?, forensic_meta?: { author?, creator_tool?, creation_date_iso?, rsid_root?, editing_software_traces?: string[] } }`.
- **Compilação OpenXML DOCX/PDF:** Gera `Parecer_Instrucao_Inexigibilidade_Dispensa_ou_Oportunidade_Estatal.docx/.pdf`.

### 2.15. docgov_audit_demo_regime (CLI: audit-demo-regime)
Motor determinístico em centavos inteiros e basis points para modelagem, julgamento de planilhas de custos e governança contratual no Regime de Dedicação Exclusiva de Mão de Obra (DEMO — Gen6.5 Marco 9.5.1 — `v2.0.12`).
- **Parâmetros MCP / CLI:** `demo_json_path` (CLI: `--input <path_or_json>`), `workspace_dir` (CLI: `--workspace-dir` / `-w`, **diretório de laudos direto** — quando termina em `state`, auto-roteia peças `.docx`/`.pdf` para `../output/` sob `ENG-10`; fora de `state/`, grava tudo no mesmo diretório), `output_format` (`"docx"` | `"pdf"` | `"both"`) ou propriedades estruturadas do `DemoRegimeAuditInput` direto no payload.
- **Auditoria dos Módulos 1 a 6 (Anexo VII-D da IN SEGES nº 05/2017) & 16 Tags Bloqueantes (`[DEMO_*]`):**
  - *Módulo 1:* Salário-base vs. piso CCT (`[DEMO_MOD1_CCT_FLOOR_BELOW_NORMATIVE]`), periculosidade 30%, insalubridade (10%/20%/40%), laudo LTCAT e Súmula nº 448, II do TST em banheiros públicos de grande circulação (`[DEMO_MOD1_SUMULA448_TST_INSALUBRITY_VIOLATION]`).
  - *Módulo 2:* Submódulo 2.1 (13º `8,33%` + Férias/1/3 `12,10%`) e base CPP 20% + FGTS 8% (`[DEMO_MOD2_SUB21_CPP_FGTS_13TH_VACATION_ERROR]`), SAT/RAT × FAP (`[DEMO_MOD2_SUB22_SAT_RAT_FAP_MISMATCH]`) e Benefícios VT após desconto legal de 6% + VA mínimo CCT (`[DEMO_MOD2_SUB23_VT_6PCT_DEDUCTION_OR_VA_ERROR]`).
  - *Módulo 3:* Provisão rescisória (API, multa FGTS e APT de até `1,94%` no 1º ano -> `[DEMO_MOD3_RESCISAO_APT_FIRST_YEAR_OR_FGTS_PENALTY_ERROR]`).
  - *Módulo 4 & Módulo 5:* Reposição de profissional ausente (`[DEMO_MOD4_AUSENTES_REPLACEMENT_CALC_ERROR]`) e insumos/EPIs/depreciação (`[DEMO_MOD5_INSUMOS_EPI_DEPRECIATION_INCONSISTENT]`).
  - *Módulo 6:* Gross-Up por dentro `Total = (M1..M5 + CI + Lucro) / (1 - Tributos)` (`[DEMO_MOD6_GROSS_UP_FORMULA_MATH_ERROR]`), alíquota efetiva EFD-Contribuições no Lucro Real conforme Acórdão TCU 1.214/2013 (`[DEMO_MOD6_LUCRO_REAL_EFFECTIVE_RATE_ACORDAO_1214_VIOLATION]`) e vedação ao Simples Nacional Art. 17, XII LC 123/2006 salvo Anexo IV Limpeza/Vigilância com CPP 20% (`[DEMO_MOD6_SIMPLES_NACIONAL_ART17_XII_FORBIDDEN]`).
  - *Anexo VI-B & Decreto Federal nº 12.174/2024:* Faixas referenciais por m² (`INTERNA 800..1200`, `EXTERNA 1800..2700`, `ESQUADRIAS 300..380`, `FACHADA_VIDRO 130..160`, `HOSPITALAR 330..450` -> `[DEMO_ANEXO_VIB_M2_PRODUCTIVITY_OUT_OF_BOUNDS]`), vedação de corte salarial na redução de jornada 44h -> 40h (`[DEMO_DEC12174_WORKING_HOURS_REDUCTION_44_TO_40_SALARY_CUT_VIOLATION]`) e reserva de vagas/cláusulas para mulheres vítimas de violência doméstica (`[DEMO_DEC12174_DOMESTIC_VIOLENCE_QUOTA_OR_LABOR_CLAUSE_MISSING]`).
  - *Governança Contratual (Acórdão TCU 1.586/2018, Anexo XII & Art. 135):* Expurgo obrigatório de 90% do APT na 1ª prorrogação (`1,94% -> 0,194%` -> `[DEMO_EXEC_APT_FIRST_RENEWAL_PURGE_ACORDAO_1586_MISSING]`), retenção na Conta-Depósito Vinculada (`29,50%..31,33%`) vs. comprovação no Fato Gerador e interregno/limites de Repactuação CCT (`[DEMO_EXEC_LINKED_ACCOUNT_FATO_GERADOR_OR_REPACTUATION_BREACH]`).
- **Contrato Unificado `status` vs. `decision` & `unknown_keys` Recursivo (`v2.0.2`):** `status: "success" | "error"`; `decision: "APPROVED" | "REJECTED"` no JSON e envelope MCP. Qualquer chave desconhecida na raiz ou subobjetos (`module1..6`, `productivity_m2`, `decree_12174_compliance`, `execution_governance`, `repactuation`) falha rápido via `unknown_keys` (ex.: grafia antiga `module5_reajusted_by_cct_salary_index` é rejeitada).
- **Schema de Entrada JSON (`DemoRegimeAuditInput` — Chaves Estritas):**
  - *Raiz:* `workspace_dir`, `case_id`, `contract_regime` (`"LEI_14133"|"LEI_13303"`), `service_category` (`"LIMPEZA"|"VIGILANCIA"|"APOIO_ADMINISTRATIVO"|"OUTROS_DEMO"`), `tax_regime` (`"LUCRO_REAL"|"LUCRO_PRESUMIDO"|"SIMPLES_NACIONAL"`), `simples_anexo_iv_compliant?`, `output_format?` (`"docx"|"pdf"|"both"`).
  - *`module1_remuneration` (obrig.):* `base_salary_cents`, `cct_floor_cents`, `insalubrity_degree?` (`"NONE"|"MIN_10"|"MED_20"|"MAX_40"`), `is_high_traffic_public_restroom?`, `has_technical_ltcat_report?`, `danger_pay_30pct?`, `night_shift_additional_cents?`.
  - *`module2_charges_benefits` (obrig.):* `sub21_13th_vacation_bps`, `sub22_inss_sistema_s_fgts_base_bps`, `rat_pct`, `fap_factor`, `declared_rat_x_fap_bps`, `vt_daily_tariff_cents`, `working_days`, `vt_employer_net_cents`, `va_monthly_cents`, `cct_min_va_cents`.
  - *`module3_termination` (obrig.):* `api_bps`, `fgts_penalty_bps`, `apt_first_year_bps`, `sub22_incidence_on_m3_bps`.
  - *`module4_replacement` (obrig.):* `sub41_ausentes_bps`, `sub22_incidence_on_m4_bps`, `declared_module4_cents`.
  - *`module5_inputs` (obrig.):* `uniforms_epi_materials_depreciation_cents`, `is_manifestly_inconsistent_or_missing?`.
  - *`module6_indirect_profit_taxes` (obrig.):* `indirect_costs_bps`, `profit_bps`, `pis_declared_bps`, `cofins_declared_bps`, `iss_declared_bps`, `efd_effective_pis_bps?`, `efd_effective_cofins_bps?`, `declared_gross_up_total_cents`.
  - *`productivity_m2?`:* `area_type`, `proposed_m2_per_worker`, `has_technical_justification?`.
  - *`decree_12174_compliance?`:* `weekly_hours_reduced_44_to_40?`, `nominal_salary_reduced?`, `has_domestic_violence_victim_quota_and_protective_clauses?`.
  - *`execution_governance?`:* `is_first_renewal_or_after_12m?`, `renewal_apt_bps?`, `mitigation_mechanism` (`"CONTA_VINCULADA"|"FATO_GERADOR"`), `linked_account_retained_bps?`, `fato_gerador_unproven_events_paid_cents?`, `repactuation?` (`months_since_last_cct_date_base`, `module5_readjusted_by_cct_salary_index?`, `indirect_or_profit_rate_increased?`).
- **Exemplo Canônico DEMO:**
```json
{"workspace_dir":"cases/ex/state","case_id":"DEMO-01","service_category":"LIMPEZA","tax_regime":"LUCRO_REAL","module1_remuneration":{"base_salary_cents":160000,"cct_floor_cents":155000},"module2_charges_benefits":{"sub21_13th_vacation_bps":2043,"sub22_inss_sistema_s_fgts_base_bps":3380,"rat_pct":2,"fap_factor":1,"declared_rat_x_fap_bps":200,"vt_daily_tariff_cents":900,"working_days":22,"vt_employer_net_cents":10200,"va_monthly_cents":60000,"cct_min_va_cents":55000},"module3_termination":{"api_bps":42,"fgts_penalty_bps":400,"apt_first_year_bps":194,"sub22_incidence_on_m3_bps":84},"module4_replacement":{"sub41_ausentes_bps":450,"sub22_incidence_on_m4_bps":161,"declared_module4_cents":13686},"module5_inputs":{"uniforms_epi_materials_depreciation_cents":12000},"module6_indirect_profit_taxes":{"indirect_costs_bps":500,"profit_bps":600,"pis_declared_bps":90,"cofins_declared_bps":420,"iss_declared_bps":500,"declared_gross_up_total_cents":592220},"execution_governance":{"mitigation_mechanism":"CONTA_VINCULADA","repactuation":{"months_since_last_cct_date_base":12,"module5_readjusted_by_cct_salary_index":false}}}
```
- **Artefatos em `workspace_dir` & Guarda Bimodal (`INLINE <= 8192 B` / `POINTER <= 1800B`):** Grava `laudo_demo.json`, `laudo_demo.md`, e somente o(s) formato(s) solicitado(s) (`laudo_pericial_planilha_demo.docx` / `.pdf`; omite `pdf_path` quando `output_format="docx"` e `docx_path` quando `"pdf"`). Devolve envelope bimodal com `status`, `decision`, `artifact_path`, `inline_markdown` e sentinela `[+N_TAGS_NO_DOSSIE]` em `POINTER`.

### 2.16. docgov_audit_engineering_works (CLI: audit-engineering-works)
Motor determinístico para auditoria de Obras e Serviços de Engenharia (Geração 6.5 — Eixo 2 — `v2.0.12`).
- **Parâmetros MCP / CLI:** `engineering_json_path` (CLI: `--input <path_or_json>`), `workspace_dir` (CLI: `--workspace-dir` / `-w`, **diretório de laudos direto** — quando termina em `state`, auto-roteia peças `.docx`/`.pdf` para `../output/` sob `ENG-10`; fora de `state/`, grava tudo no mesmo diretório), `output_format` (`"docx"` | `"pdf"` | `"both"`) ou propriedades estruturadas de `EngineeringWorksAuditInput` direto no payload. *(Chaves de diretório removidas como `output_dir` são rejeitadas fail-fast via `unknown_keys`)*
- **Auditoria de BDI & Súmulas TCU (Acórdão TCU 2.622/2013, Súmulas 253 e 254):**
  - *Fórmula Algébrica & Quartis por Tipologia:* Validação matemática de `BDI = ((1 + AC + S + R) * (1 + DF) * (1 + L)) / (1 - I) - 1` (`[ENG_BDI_FORMULA_ALGEBRAIC_MISMATCH_BLOCK]`) e confronto contra os quartis referenciais do Acórdão TCU nº 2.622/2013 (`CONSTRUCAO_EDIFICIOS`, `RODOVIARIA`, `REDES_AGUA_ESGOTO`, `REDES_ENERGIA_ELETRICA`, `PORTUARIA_MARITIMA`, `FORNECIMENTO_MATERIAIS_EQUIPAMENTOS` -> `[ENG_BDI_ABOVE_TCU_2622_Q3_CEILING_BLOCK]`).
  - *BDI Diferenciado & Vedações:* Exigência de BDI Diferenciado reduzido (3ºQ `16,80%`) para fornecimento relevante de materiais/equipamentos conforme Súmula TCU nº 253 (`[ENG_BDI_SUMULA253_DIFFERENTIATED_MISSING_OR_EXCEEDED_BLOCK]`), bloqueio de *bis in idem* de Administração Local/Canteiro/Mobilização no BDI (`[ENG_BDI_ADMIN_LOCAL_CANTEIRO_MOBILIZACAO_BIS_IN_IDEM_BLOCK]`), vedação de IRPJ/CSLL conforme Súmula TCU nº 254 (`[ENG_BDI_SUMULA254_IRPJ_CSLL_FORBIDDEN_BLOCK]`) e medição proporcional de Administração Local ao avanço físico (`[ENG_ADMIN_LOCAL_NON_PROPORTIONAL_MEASUREMENT_BLOCK]`).
- **Curva ABC SINAPI/SICRO, Desoneração CPRB (Lei 14.973/2024), Cronograma & Contratação Integrada:**
  - *Curva ABC (Decreto nº 7.983/2013):* Classificação nas Faixas A (`<= 80%`), B (`80%..95%`) e C e confronto unitário contra medianas `SINAPI`/`SICRO` (`[ENG_CURVA_ABC_SINAPI_SICRO_MEDIAN_OVERPRICING_BLOCK]`).
  - *Simetria Tributária CPRB (Lei nº 14.973/2024):* Validação de consistência entre tabela `DESONERADO`/`NAO_DESONERADO`, alíquota transicional de CPRB e INSS sobre folha (`2024..2028+` -> `[ENG_CPRB_DESONERACAO_TAX_ASYMMETRY_LEI14973_BLOCK]`).
  - *Cronograma & Matriz de Riscos:* Detecção de *front-loading* (`> 5%` de antecipação financeira -> `[ENG_SCHEDULE_FRONT_LOADING_CASHFLOW_MANIPULATION_BLOCK]`), exigência de Matriz de Alocação de Riscos em `CONTRATACAO_INTEGRADA`/`CONTRATACAO_SEMI_INTEGRADA` (`[ENG_INTEGRATED_CONTRACTING_RISK_MATRIX_MISSING_BLOCK]`) e bloqueio de aditivo por erro de projeto (`[ENG_INTEGRATED_CONTRACTING_ILLEGAL_DESIGN_ADDENDUM_BLOCK]`).
  - *Reaproveitamento de `inexequibility_evaluator.ts`:* Emissão integrada de `[INEXEQUIBILITY_75_PCT_PRESUMPTION_DILIGENCE_REQUIRED]`, `[INEXEQUIBILITY_ADDITIONAL_GUARANTEE_85_PCT_REQUIRED]`, `[SUMULA_262_DILIGENCE_REQUIRED_BLOCK]` e `[UNIT_PRICE_OVERPRICING_JOGO_DE_PLANILHA_BLOCK]` (Art. 59 §§ 4º e 5º e Súmulas TCU 259 e 262).
- **Contrato Unificado `status` vs. `decision` & `unknown_keys` Recursivo Estrito (`v2.0.2`):** `status: "success" | "error"`; `decision: "APPROVED" | "REJECTED"` no JSON e envelope MCP. Validação recursiva falha rápido em qualquer chave desconhecida ou alias PT-BR/flat removido (`bdi_evaluation`, `tax_desoneracao_cprb`, `curva_abc_items[]`, `unit_price_items[]`, `schedule_and_risk`, `schedule_stages[]`). Zero aliases silenciosos (Lei 3).
- **Schema de Entrada JSON (`EngineeringWorksAuditInput` — Chaves Canônicas Estritas):**
  - *Raiz:* `case_id`, `workspace_dir`, `contract_regime`, `work_typology`, `execution_regime`, `estimated_budget_cents` / `estimated_budget_value`, `offered_proposal_cents` / `offered_proposal_value`, `additional_guarantee_offered`, `summary_disqualification_attempted`, `prior_diligence_opportunity_granted`, `diligence_viability_proven`, `has_unit_price_overpricing`, `output_format`.
  - *`bdi_evaluation`:* `central_admin_bps`/`_pct`, `insurance_and_guarantee_bps`/`_pct`, `risk_bps`/`_pct`, `financial_expenses_bps`/`_pct`, `profit_bps`/`_pct`, `pis_bps`/`_pct`, `cofins_bps`/`_pct`, `iss_bps`/`_pct`, `cprb_bps`/`_pct`, `irpj_bps`/`_pct`, `csll_bps`/`_pct`, `declared_bdi_bps`/`_pct`, `justification_above_q3_proven`, `includes_admin_local_in_bdi`, `includes_canteiro_or_mobilizacao_in_bdi`, `admin_local_in_bdi_bps`, `includes_irpj_or_csll`, `has_relevant_equipment_supply`, `relevant_equipment_share_bps`/`_pct`, `differentiated_equipment_bdi_bps`/`_pct`, `differentiated_bdi_justification_proven`, `admin_local_proportional_to_physical_progress`, `physical_progress_bps`/`_pct`, `admin_local_measured_bps`/`_pct`.
  - *`tax_desoneracao_cprb`:* `reference_year` (`2024..2028+`), `sinapi_sicro_table_regime` (`"DESONERADO"|"NAO_DESONERADO"`), `bdi_includes_cprb`, `applied_cprb_bps`/`_pct`, `payroll_inss_bps`/`_pct`.
  - *`curva_abc_items[]`:* `item_id`, `description`, `reference_source` (`"SINAPI"|"SICRO"|"COTACAO_MERCADO"`), `quantity`, `sinapi_sicro_median_unit_cents`, `offered_unit_cents`, `specificity_justification_approved`.
  - *`unit_price_items[]`:* `item_id`, `description`, `estimated_unit_price`, `offered_unit_price`, `quantity`.
  - *`schedule_and_risk`:* `front_loading_detected`, `schedule_stages[]` (`stage_number`, `description`, `reference_physical_cumulative_bps`/`_pct`, `financial_disbursement_cumulative_bps`/`_pct`), `has_risk_allocation_matrix`, `has_anteprojeto_or_basic_design`, `attempts_design_error_addendum_without_legal_exception`.
- **Artefatos em `workspace_dir` & Guarda Bimodal (`INLINE <= 8192 B` / `POINTER <= 1800B`):** Grava `laudo_obras.json`, `laudo_obras.md`, e somente o(s) formato(s) solicitado(s) (`laudo_pericial_obras_engenharia.docx` / `.pdf`; omite `pdf_path` quando `output_format="docx"` e `docx_path` quando `"pdf"`). Devolve envelope bimodal com `status`, `decision`, `artifact_path`, `inline_markdown` e sentinela `[+N_TAGS_NO_DOSSIE]` em `POINTER`.
- **Exemplo Canônico de Entrada para `docgov_audit_engineering_works`:**
```json
{
  "workspace_dir": "cases/meu_caso/state",
  "case_id": "PROC-OBRAS-2026-001",
  "contract_regime": "LEI_14133",
  "work_typology": "CONSTRUCAO_EDIFICIOS",
  "execution_regime": "CONTRATACAO_SEMI_INTEGRADA",
  "estimated_budget_cents": 1000000000,
  "offered_proposal_cents": 820000000,
  "additional_guarantee_offered": true,
  "bdi_evaluation": {
    "central_admin_bps": 400,
    "insurance_and_guarantee_bps": 80,
    "risk_bps": 100,
    "financial_expenses_bps": 100,
    "profit_bps": 600,
    "pis_bps": 65,
    "cofins_bps": 300,
    "iss_bps": 200,
    "cprb_bps": 270,
    "declared_bdi_bps": 2359,
    "includes_admin_local_in_bdi": false,
    "includes_irpj_or_csll": false,
    "has_relevant_equipment_supply": true,
    "differentiated_equipment_bdi_bps": 1402,
    "admin_local_proportional_to_physical_progress": true
  },
  "tax_desoneracao_cprb": {
    "reference_year": 2026,
    "sinapi_sicro_table_regime": "DESONERADO",
    "bdi_includes_cprb": true,
    "applied_cprb_bps": 270,
    "payroll_inss_bps": 1000
  },
  "curva_abc_items": [
    {
      "item_id": "SINAPI-92775",
      "description": "Concreto Estrutural FCK 30MPa",
      "reference_source": "SINAPI",
      "quantity": 1000,
      "sinapi_sicro_median_unit_cents": 45000,
      "offered_unit_cents": 44500
    }
  ],
  "schedule_and_risk": {
    "front_loading_detected": false,
    "schedule_stages": [
      {
        "stage_number": 1,
        "reference_physical_cumulative_bps": 2000,
        "financial_disbursement_cumulative_bps": 2000
      }
    ],
    "has_risk_allocation_matrix": true,
    "attempts_design_error_addendum_without_legal_exception": false
  }
}
```

### 2.17. docgov_audit_contract_lifecycle (CLI: audit-contract-lifecycle)
Fundação permanente de auditoria determinística do ciclo de vida contratual (`src/contract_lifecycle/`), inaugurada na `v2.0.4` pelo módulo `act_issuance` (`Assert 38`) e desenhada para absorver `closure_trd` e `mutability_readjustment` na `v2.1.0` sem migração de domínio.
- **Separação Estrita Substância × Forma:** Esta ferramenta valida exclusivamente a substância determinística (`JSON` + resumo `.md` em `workspace_dir`, envelope Lei 2 Bimodal `INLINE <= 8192 B` / `POINTER <= 2048 B`, margem `<= 1800 B`). Não há compilação `.docx` hardcoded em TypeScript; no fluxo padrão com o molde institucional pré-marcado (`templates/padrao_act/ACT_Padrao_Institucional.docx`), a geração formal do ACT usa diretamente `fill_docx_template` (domínio `docs`, suportando lote `state/act_01.json..act_N.json`), reservando `build_docx_template` apenas para molde `.docx` próprio do cliente sem tags `{{...}}`.
- **Nome MCP & CLI (Zero Alias):** Expor exclusivamente `docgov_audit_contract_lifecycle` no MCP (sem alias sem prefixo `docgov_`). CLI em `src/cli/contracts_cli.ts`: `audit-contract-lifecycle --input <lifecycle.json> --workspace-dir <dir> [--module <act_issuance>]`. Flags legadas (`--case-dir`, `--output-dir`, `--workspace`) e de compilação (`--format`, `--output-format`, `--compilation-mode`, `--mode`) são rejeitadas com exit `1`.
- **Parâmetros MCP (Variante Compacta `838 B`, `additionalProperties: false`):** `lifecycle_json_path` (obrigatório), `workspace_dir` (obrigatório, diretório de saída direto sem acrescentar `/state`), `module` (`"act_issuance"`, opcional no arg MCP quando já presente no JSON; **fail-fast** se ausente em ambos ou divergente entre arg e JSON).
- **Regras Determinísticas de `act_issuance` (3.1–3.7):**
  - **3.1 Teto Executado (Global + Multi-Item):** `attested + previously_attested <= contracted (+ aditivos)` em centavos inteiros (`number + Math.round`, `ADR-E09`) e quantidades (escala `1e-6`), tanto no total global quanto por item em `act_request.items[]` (`[ACT_ISSUANCE_UNEXECUTED_BALANCE_BLOCK]` / `REJECTED`).
  - **3.2 Vigência & Cronologia:** Período atestado contido em `[start_date, effective_end_date]`, sem inversão de datas e sem data futura face a `reference_date` (opcional `YYYY-MM-DD`, fallback UTC ISO corrente) (`[ACT_ISSUANCE_TERM_OR_CHRONOLOGY_BLOCK]`, `[ACT_ISSUANCE_FUTURE_DATE_BLOCK]`).
  - **3.3 CNPJ Módulo 11 & Matriz × Filial (Acórdãos TCU 3.056/2008-P, 1.277/2015-P e 652/2022-P):** Validação de DV Módulo 11 em todos os CNPJs (`[ACT_ISSUANCE_INVALID_CNPJ_CHECK_DIGIT_BLOCK]`). Raiz de 8 dígitos distinta sem consórcio nem sucessão declarada compatível bloqueia (`[ACT_ISSUANCE_CNPJ_MISMATCH_BLOCK]`). Mesma raiz de 8 dígitos com estabelecimento distinto **nunca bloqueia**: emite `[ACT_ISSUANCE_BRANCH_ESTABLISHMENT_NOTICE]` (`WARNING`) e registra item em `manual_check_items` confirmando o estabelecimento faturador.
  - **3.4 Consórcio (Art. 67, § 10 Lei 14.133/2021):** **3.4a** — quando `declared_members[]` estiver vazio ou omitido (Termo de Constituição não anexado), **não bloqueia**: retorna `APPROVED_WITH_WARNINGS`, emite `[ACT_ISSUANCE_CONSORTIUM_MEMBERS_UNVERIFIED_WARNING]` (`WARNING`) e adiciona `CONSORTIUM_CONSTITUTION_TERM_CHECK` em `manual_check_items[]` (percentuais e repartição de escopo antes da assinatura). **3.4b** — quando `declared_members[]` for informado (não-vazio), beneficiário deve constar na lista (filial de mesma raiz gera aviso de estabelecimento sem bloquear) (`[ACT_ISSUANCE_CONSORTIUM_NON_MEMBER_BLOCK]`) e respeitar `share_bps`, `member_cap_value_cents` e `member_cap_quantity` (`[ACT_ISSUANCE_CONSORTIUM_QUOTA_EXCEEDED_BLOCK]`).
  - **3.5 Lastro de Evidências (Global + Multi-Item):** Quando `evidence_items[]` ou `items[].evidenced_*` forem informados, exige `attested <= evidenced` (`[ACT_ISSUANCE_EVIDENCE_SHORTFALL_BLOCK]`).
  - **3.6 Status Estruturado pela Vigência:** Deriva `execution_status: "PARTIAL_IN_PROGRESS" | "CONCLUDED"` comparando `reference_date` com `effective_end_date`; alerta se `declared_execution_status` ou `declared_execution_text` divergir (`[ACT_ISSUANCE_EXECUTION_STATUS_MISMATCH_WARNING]`).
  - **3.7 Modo Declarativo (Sem Evidências):** Executa 3.1–3.4 e 3.6 normalmente, **nunca bloqueia** por ausência de OS/medições/NFs, emite `[ACT_ISSUANCE_DECLARATIVE_NO_EVIDENCE_WARNING]`, retorna `decision: "APPROVED_WITH_WARNINGS"` e lista `manual_check_items[]`.
- **Saída em Lote & Guard Recursivo `unknown_keys`:** Artefatos persistidos como `laudo_ciclo_vida_<stem>.json` e `laudo_ciclo_vida_<stem>.md` (sem colisão entre `act_01..act_N` no mesmo `workspace_dir`). Qualquer chave desconhecida em qualquer nível (incluindo `additives[]`, `declared_members[]`, `items[]` e `evidence_items[]`) falha rápido com `unknown_keys` e snippet canônico:

```json
{
  "module": "act_issuance",
  "case_id": "CASO-EXEMPLO-001",
  "reference_date": "2026-06-30",
  "contract": {
    "contract_number": "CT-001/2025",
    "contract_regime": "LEI_14133",
    "contractor_cnpj": "11222333000181",
    "contractor_legal_name": "ORGAO_A",
    "start_date": "2025-01-01",
    "end_date": "2026-12-31",
    "contracted_value_cents": 10000000,
    "contracted_quantity": 100,
    "unit_label": "UN",
    "additives": [],
    "consortium": { "is_consortium": false, "declared_members": [] }
  },
  "act_request": {
    "act_id": "act_01",
    "beneficiary_cnpj": "11222333000181",
    "attested_start_date": "2025-01-01",
    "attested_end_date": "2025-12-31",
    "attested_value_cents": 5000000,
    "attested_quantity": 50,
    "evidence_items": []
  }
}
```

---

## 3. Cache Global, Rastreabilidade Temporal e Sanity Check (core/registry/templates/)
- Os templates homologados são armazenados em `core/registry/templates/<template_id>.json` com `created_at`, `updated_at`, `engine_version` e `slots_count`.
- Ao atualizar um template já existente no disco, o `created_at` original é preservado e `updated_at` é renovado.
- Caches legados sem `created_at` ou `updated_at` são aceitos sem erro e sem usar `mtime` do disco, reportando `"NÃO DISPONÍVEL"`, `age_days: null` e `cache_date_status: "UNKNOWN"` para informar ao usuário no Gate 1.
- O método `loadAllRegistryTemplates` executa normalização automática em cada entrada e descarta silenciosamente manifestos corrompidos com 0 regras.