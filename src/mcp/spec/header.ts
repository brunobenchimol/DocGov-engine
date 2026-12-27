import { VERSION } from "../../constants/index.ts";

export function buildSpecGlobalRulesSection(): string {
  return `# Especificação Técnica do Motor docgov-engine (v${VERSION})

Documento normativo e especificação canônica do motor standalone \`docgov-engine\` (\`docgov-engine v${VERSION}\`) e servidor MCP para o ecossistema DocGov. Consulte os registros arquiteturais completos em \`docs/adr/README.md\` (\`ADR-E01\`..\`ADR-E16\`).

---

## 1. Diretrizes de Comunicação e Resiliência MCP

1. **Lei 2 Bimodal — MCP Híbrido \`<= 8 KB\` & Paridade Estreita CLI/MCP (\`ADR-E01\`):** Todo retorno das 17 ferramentas via \`stdio\` MCP (\`JSON.stringify\` minificado) e CLI segue contrato determinístico único (\`src/config/mcp_limits.ts\` + \`src/utils/mcp_hybrid_output.ts\`) com \`engine_version\`, \`delivery_mode\` (\`"INLINE" | "POINTER" | "SUMMARY"\`), \`read_file_required\`, \`next_step_hint\`, \`artifact_path\`, \`artifact_size_kb\` e \`artifact_lines\`:
   - **Modo \`INLINE\` (\`Buffer.byteLength(finalJson, "utf8") <= MCP_INLINE_MAX_BYTES\`, padrão \`8192 B\`):** inclui \`inline_markdown\` integral (\`\\n\`), define \`read_file_required: false\` e usa *write-behind* (\`enqueueWrite\`) drenado por \`flushPendingWrites()\` no encerramento.
   - **Modo \`POINTER\` (\`> MCP_INLINE_MAX_BYTES\`):** realiza **\`await\` síncrono obrigatório** em disco do arquivo principal e de todos os \`companionWrites\`/\`syncCompanionWrites\` (ex.: \`dossie_hotspots_*.md\`, \`inteiro_teor_anatomico.md\`, \`conteudo_integral_<stem>.md\`, \`matriz_zonas_caso.md\`, aliases \`.md\` Gen6) antes de responder, omite \`inline_markdown\`, define \`read_file_required: true\` e compacta o JSON final em \`<= MCP_POINTER_MAX_BYTES\` (\`2048 B\`, margem segura \`<= 1800 B\`) com prioridade explícita de poda **\`P1\` (intocável) / \`P2\` (compactável) / \`P3\` (podável primeiro)** preservando \`[+N_TAGS_NO_DOSSIE]\`.
   - **Modo \`SUMMARY\` (\`< 1024 B\`, exclusivo dos 4 compiladores binários):** \`build_docx_template\`, \`fill_docx_template\`, \`generate_audit_docx\` e \`generate_technical_note_docx\` gravam de forma síncrona e retornam \`read_file_required: false\`.
2. **Padrão Exact Copy-Paste Error (Zero Silent No-Op e Fail-Fast Estrito)** (\`ADR-E05\`): É proibido retornar sucesso silencioso (\`applied_slots_count === 0\`) ou criar aliases implícitos para chaves inválidas. Falhas de schema reportam \`unknown_keys\` explícitos e fornecem snippet JSON canônico pronto para copiar e colar.
3. **Neutralidade Institucional Absoluta:** O motor e seus contratos utilizam exclusivamente identificadores canônicos genéricos: \`ORGAO_CONTRATANTE\`, \`MUNICIPIO_GENERICO\`, \`ORGAO_A\`, \`ORGAO_B\`, \`AGU\`, \`MGI\`, \`TCU\`.
4. **Resiliência e Cache Global (core/registry/templates/):** Matching 1-para-N contra o cache global com rastreabilidade temporal (\`created_at\`, \`updated_at\`, \`age_days\`, \`cache_date_status\`, \`engine_version\`, \`slots_count\`), retrocompatibilidade com caches legados sem datas, reancoragem automática de coordenadas (\`Auto-Offset\`) em drift 75%–99% e \`Sanity Check\` descartando entradas corrompidas.`;
}

export function buildSpecCoreProtocolSection(): string {
  return `### Invariantes do Motor, Lei 2 Bimodal & Orçamento \`tools/list\`
- **Telemetria \`tools/list\` Certificada (\`v2.0.6\` — \`ADR-E02\` / \`ADR-E13\` / \`ADR-E16\`):** \`all = 24.793 chars (17 tools, teto <= 30.000) | docs = 6.866 (6, <= 8.000) | market = 1.553 (2, <= 4.000) | juris = 3.704 (2, <= 4.500) | audit = 12.673 (7, <= 16.500)\`; poda \`POINTER\` (\`<= 2048 B\`, margem \`<= 1800 B\`) segue ordem **\`P1\` (intocável) / \`P2\` (compactável) / \`P3\` (podável primeiro)**.
- **Isolamento de 4 Domínios MCP & Agregado (\`ADR-E02\`):** Um único binário por SO expõe os 4 servidores lógicos via \`--domain=docs|market|juris|audit\` (\`serverInfo.name = docgov_engine_<slug>\`) e o agregado \`docgov_engine_all\` (\`--domain=all\`, 17 ferramentas), com \`ALLOWED_CROSS_DOMAIN_RUNTIME_EDGES = []\` e carregamento tardio (\`import()\`).
- **Guardrail de Escopo DocGov & Path Jail (\`ADR-E03\`, ex-\`ENG-10\`):** Resolução canônica independente de \`process.cwd()\` (\`resolveWorkspacePath\`), confinamento em \`cases/<slug>/\`, modo efêmero isolado em \`%TEMP%/docgov_ephemeral_inspect/\` (com defesa anti-traversal/anti-symlink) e **Blindagem de Governança, Paths Locais & Teto MCP** no \`bootstrap_case\` (denylist preservando arquivos de governança e código-fonte).
- **Caps Anatômicos A3 em \`state/\` (\`ADR-E04\`):** \`mapa_estrutural_<stem>.md <= 18.432 B\` (com offload \`conteudo_integral_<stem>.md\`), \`dossie_hotspots_<stem>.md <= 18.432 B\`, \`indice_mestre_caso.md <= 16.384 B\`, \`inteiro_teor_anatomico.md <= 10.240 B\` e sínteses/ondas compactas em \`<= 1.800 chars\`.
- **Handshake & Exportadores (\`ADR-E13\`):** \`DOCX_ENGINE_INSTRUCTIONS <= 4.096 B\`; exportação única via \`--dump-spec\` (\`docs/especificacao_motor.md\`) e modular via \`--dump-spec-dir\` (\`manifest.json\` \`schema_version: 2\`, \`skill_spec.md\` e \`specs/*.md\`).

### OpenXML, Engenharia Tabular, Diff & Scanners Pós-Compilação
- **Motor Híbrido de Lista Multinível Nativa (v0.7.0) & \`Herança Nativa de <w:numPr>\`:** Listas decimais simples fora de tabelas utilizam \`word/numbering.xml\` com \`<w:numPr>\` e \`<w:startOverride>\`; cláusulas multi-decimais e listas em tabelas usam injeção literal com \`<w:tab/>\`, *Hanging Indent* (\`<w:ind w:left w:hanging>\`) e **\`Parent Section Prefix Resolver\`** prevenindo resets \`1.1/1.1.1\` (\`MULTILEVEL_NUMBERING_RESET\`).
- **Parametrização, \`Sanitização de Tags JS\` & Destaque (\`ADR-E08\`):** \`slots\` canônicos em \`snake_case\`, conversão de ponto numérico (\`itens.0.qtd -> itens[0].qtd\`), rejeição léxica precoce de identificadores inválidos, \`highlightPlaceholders: true\` por padrão (\`CT_RPr\` estrito \`<w:highlight>\`) e suporte a \`word/comments.xml\`.
- **Guardrails Estruturais Tabulares (\`ADR-E06\`):** Paridade físico-virtual \`<w:tc>\` / \`<w:vMerge>\` / \`<w:gridSpan>\`, \`loop_table_rows\` sem fusão horizontal, operador \`remove_table_rows\` bottom-up preservando \`vMerge restart\`, conversão automática de tabelas Markdown para \`<w:tbl>\` e **Guarda C2** de redirecionamento de checkbox (\`C_k\` curto com \`colSpan <= 2\` seguido de \`C_{k+1}\` amplo com \`colSpan >= 3\` ou \`cells.length <= 3\`).
- **Scanners de Integridade Pós-Compilação (\`ADR-E07\`):** \`post_compile_alerts\` detectando \`MULTILEVEL_NUMBERING_RESET\`, \`SECTION_PREFIX_MISMATCH\`, \`DUPLICATE_CLAUSE_NUMBER\`, \`PARTIAL_ITEM_ROW_CONTAMINATION\`, \`UNCALCULATED_TOTAL_ROW\`, \`DUPLICATE_CONFLICTING_SLA_TABLES\`, placeholders residuais e contaminação de vocabulário de doador.
- **Reancoragem Contextual Multinível & Diff:** \`structure_fingerprint\` + \`Auto-Offset\` (drift 75%–99%) e **\`Diff Semântico Granular em Nível de Token\`** (\`compareWithPath\` / \`--diff\`) com delta de zonas \`INTRODUCED\`/\`RESOLVED\`/\`RETAINED\`.
- **Pipeline Híbrido de Conversão DOCX para PDF / Pipeline Híbrido de Exportação DOCX para PDF:** Seleção automática via \`outputFormat: "docx" | "pdf" | "both"\` entre **Word COM (primário)** no Windows/WSL Interop e **Pure-JS (fallback)** standalone (\`pdf-lib\` + \`@xmldom/xmldom\` + \`jszip\`), com fechamento determinístico liberando *file locks*.

### PDF, Multimodal, Planilhas & Forense Tri-Formato
- **Pipeline PDF \`unpdf@^3.1.0\` (\`ADR-E10\`):** Classificação em 5 classes via \`inspectPages\` (\`BORN_DIGITAL\`, \`FULL_PAGE_SCAN\`, \`HYBRID_HEADER_SCAN_TRAP\`, \`EMBEDDED_VISUAL_ASSET\`, \`OCR_LAYER_EMBEDDED\`) sem dependências nativas de canvas, reconstrução colunar por eixo Y e materialização multimodal filtrada (anti-brasão SHA-256) em \`assets/<stem>/pag_XXX_img_YY.png\`.
- **Ingestão & Normalização (\`ADR-E14\`):** **\`Classificador Estrutural libmagic msooxml\`** (containers ZIP OOXML/ODF vs. arquivos compactados), descompactação transparente (\`.zip\`, \`.tar\`, \`.tar.gz\`, \`.tgz\`) com defesa Anti-Zip Slip, normalização universal Unicode \`NFD -> NFC\` e ingestão nativa \`.xlsx\`/\`.csv\`/\`.md\`/\`.txt\`.
- **Cartografia Estrutural Sem IA:** Gera **\`Índice Cartográfico Mestre Unificado\`** (\`state/indice_mestre_caso.md\`), espelho estrutural puro **\`mapa_estrutural\`** (\`state/mapa_estrutural_<stem>.md\`, sem Bloco 1.3), **\`Dossiê de Hotspots\`** (\`state/dossie_hotspots_<stem>.md\`, DOCX/PDF/XLSX/MD/TXT com Radar \`Z1..Z14\` e janelas \`±12L\`; opcional via \`includeRadar\`/\`--no-radar\`).
- **Aritmética Determinística em Centavos Inteiros (\`ADR-E09\`):** Cálculos monetários, orçamentários, de DEMO e de engenharia usam exclusivamente **centavos inteiros e *basis points* via \`number\` + \`Math.round\`** (sem ponto flutuante livre em comparações e sem aritmética de inteiros arbitrários), persistindo \`state/auditoria_orcamentaria_<stem>.json\`.
- **Perícia Forense Dual PDF/DOCX/XLSX:** Validação \`PKCS#7/CMS/PAdES\` e \`/ByteRange\` (hierarquia \`Gov.br\` em Pure-JS \`ASN.1/DER/BER\`), validador Módulo 11 de NF-e 44 dígitos, detecção de clones \`w:rsidRoot\`/\`w:rsidR\` em \`.docx\` e metadados \`docProps\` em \`.xlsx\` com alertas de conluio cruzado.

### Jurisprudência Live-First & Triagem Nativa (12/12 Cortes)
- **Ciclo Global Live-First + TTL 24h (\`ADR-E11\`):** Todos os 12 conectores (\`TCU\`, \`STJ\`, \`STF\`, \`TST\`, \`AGU\`, \`TCE-PA\`, \`TCM-PA\`, \`TCE-CE\`, \`TCDF\`, \`TCE-SP\`, \`TCE-MG\`, \`TCE-PR\`) herdam \`BaseJurisdictionProvider\` e usam \`juris_ttl_cache.ts\` (Live-First -> Cache TTL 24h -> \`CACHE_TTL_FALLBACK\` -> \`LIVE_FAILED\`), sem catálogos estáticos congelados e sem acionamento implícito por palavras-chave.
- **Normalizadores Puros de ID:** \`tst_catalog.ts\`, \`tce_sp_catalog.ts\` e \`tcm_pa_catalog.ts\` operam exclusivamente como normalizadores puros de identificadores/aliases (zero texto normativo congelado).
- **Triagem Nativa em 6 Blocos:** Blocos dedicados para \`TST\`, \`AGU\` (contrato relacional \`client_sphere\` / \`client_regime\`), \`TCU\`, \`STF\`, \`STJ\` (**\`PUIL\` em \`precedentes_qualificados\` vs. \`SIRDR\` em \`nao_classificado\`**) e \`TC\` (7 cortes de contas com \`scope_note\` territorial), além de \`PORTAL_USER_AGENT\` e \`GITHUB_API_USER_AGENT\` sem versão semver hardcoded (\`ADR-E12\`).

### Motores de Auditoria Gen5/Gen6/Lifecycle & Contratos Equalizados
- **7 Ferramentas em \`audit\` (\`ADR-E05\` / \`ADR-E09\`):** \`docgov_audit_contract_execution\`, \`docgov_govern_arp\`, \`docgov_evaluate_bidding_proposals\`, \`docgov_audit_direct_contracting\`, \`docgov_audit_demo_regime\`, \`docgov_audit_engineering_works\` e \`docgov_audit_contract_lifecycle\` (substância pura de ACT, sem compilação DOCX) com schemas \`snake_case\` equalizados, \`workspace_dir\` único (\`--workspace-dir\` / \`-w\`, diretório de saída direto), sem campos redundantes/no-op removidos na \`v2.0.1\` e com detecção estrita de \`unknown_keys\`.

### Qualidade, Modularidade & Índice ADR
- **\`Modularidade Estrita, Decomposição em Submódulos e Economia de Tokens\` (\`ADR-E15\`):** Guard Duplo \`scripts/check_lines.ts\` exigindo **\`<= 500L\` e \`<= 43 KB\` (\`44.032 B\`)** em 100% dos \`.ts\` de \`src/\`, \`test/\`, \`tests_live/\` e \`scripts/\` (allowlist zerada), além de testes seletivos por domínio e \`scripts/juris_probe.ts\`.
- **Mapa de ADRs (\`docs/adr/\`):** \`ADR-E01\` (Lei 2 Bimodal), \`ADR-E02\` (4 Domínios MCP), \`ADR-E03\` (Path Jail), \`ADR-E04\` (Caps A3), \`ADR-E05\` (Lei 3 Equalizada), \`ADR-E06\` (Guardrails OpenXML), \`ADR-E07\` (Scanners Pós-Compilação), \`ADR-E08\` (Highlight Default), \`ADR-E09\` (Centavos Inteiros), \`ADR-E10\` (\`unpdf@^3.1.0\`), \`ADR-E11\` (JURIS Live-First & STJ), \`ADR-E12\` (User-Agents sem versão), \`ADR-E13\` (Handshake & Spec Exporter v2), \`ADR-E14\` (Unicode NFC), \`ADR-E15\` (Guard Duplo) e \`ADR-E16\` (Higiene OpenXML \`.docx\`).

---
`;
}

export function buildSpecHeaderSection(): string {
  return `${buildSpecGlobalRulesSection()}\n${buildSpecCoreProtocolSection()}`;
}
