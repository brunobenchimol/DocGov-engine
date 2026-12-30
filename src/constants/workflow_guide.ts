import { VERSION } from "./meta.ts";

export const DOCX_WORKFLOW_GUIDE_TEXT = `
# Guia de Arquitetura e Engenharia de Documentos (.pdf e .docx) — docgov-engine (v${VERSION})

Este guia orienta agentes de IA e clientes MCP no ciclo completo de tratamento e auditoria de documentos (.pdf e .docx) do ecossistema DocGov.

---

## 1. Pipeline Canônico das 17 Ferramentas Nativas

### Passo 1: Inicialização do Caso (bootstrap_case)
- **Chamada:** \`bootstrap_case({ caseDir: "cases/<nome_caso>", uploadsDir: ".user_uploaded", fileRenameMap: { "media_179...": "ETP_Modelo.docx" } })\`
- **Efeito:**
  - Cria as pastas \`inputs/\`, \`state/\`, \`templates/\` e \`output/\`.
  - Descompacta e ingere automaticamente arquivos compactados (\`.zip\`, \`.tar\`, \`.tar.gz\`, \`.tgz\`) presentes em \`uploadsDir\`, na raiz do caso ou em \`inputs/\`, com classificação \`libmagic msooxml\`, defesa Anti-Zip Slip e achatamento de pastas.
  - Resolve nomes legíveis: preserva nomes originais humanos, aceita \`fileRenameMap\` explícito ou realiza auto-batismo semântico de anexos opacos (\`media_*\` -> \`<TIPO>_<ORGAO>_<hash4>.<ext>\`) com inferência de extensão via magic bytes (\`PK\\x03\\x04\` para .docx e \`%PDF\` para .pdf).
  - Copia e inspeciona instantaneamente todos os arquivos \`.docx\` e \`.pdf\` (validando Magic Bytes \`%PDF-\`) em \`inputs/\`, detectando páginas escaneadas como imagem (\`scanned_pages_detected\`), gravando \`state/estrutura_<stem>.json\` (com \`outline_headings\`, \`page_signals\`, \`impugnation_zones\` Z1..Z14 e \`toc_map\`), \`state/mapa_estrutural_<stem>.md\` (espelho estrutural puro: metadados forenses, Blocos 1.1/1.2 e Bloco 2 paginado \`[PAG_XXX | LYYYY]\` ou \`[P...]\`, sem Bloco 1.3), \`state/radar_hotspots_<stem>.md\` (Radar Z1..Z14 + contexto expandido cirúrgico ±12 linhas; omitido quando \`includeRadar: false\`) e o consolidado multipeça \`state/indice_mestre_caso.md\` (inventário, matriz cruzada Z1..Z14 se \`includeRadar !== false\` e alertas globais).
  - Retorna envelope JSON bimodal (\`delivery_mode: "INLINE"\` com \`inline_markdown\` se JSON final \`<= 8192 B\` ou \`"POINTER"\` compactado \`<= 2048 B\` com margem \`<= 1800 B\` e \`read_file_required: true\`) com status, contadores, \`artifact_path\`, \`master_index_path\`, \`ingested_files\` e referências. Aceita \`radarOnly: true\` (CLI \`--radar-only\`) para re-hidratar \`radar_hotspots_<stem>.md\`, \`radar_zonas_caso.md\` e \`indice_mestre_caso.md\` a partir de \`state/estrutura_*.json\` sem reabrir \`inputs/\` nem re-executar \`unpdf\`/OCR/PNG (incompatível com \`includeRadar: false\` / \`uploadsDir\`).

### Passo 2: Mapeamento Estrutural, Cartografia PDF/DOCX e Cache Global (inspect_doc)
- **Chamada:** \`inspect_doc({ filePath: "cases/<nome_caso>/inputs/edital_licitacao.pdf", outputPath: "cases/<nome_caso>/state/estrutura_edital.json", compact: true })\`
- **Efeito:**
  - Suporta transparentemente documentos individuais \`.docx\`, \`.pdf\`, \`.xlsx\`, \`.csv\`, \`.md\` e \`.txt\`. Emite erro fail-fast instrutivo caso receba pacotes compactados (\`.zip\`, \`.tar\`, etc.), orientando o uso de \`bootstrap_case\`. Em PDFs, executa agrupamento Y (tolerância 2.5pt) e separação de colunas \` | \`. Aceita também \`docxPath\` para compatibilidade retroativa.
  - Executa a Cartografia Estrutural Determinística em 3 camadas (\`outline_headings\`, \`page_signals\` e Radar das 14 Zonas de Impugnação \`impugnation_zones\` Z1..Z14).
  - Em arquivos \`.docx\`, extrai a impressão digital estrutural (\`structure_fingerprint\`) e compara contra todos os templates salvos em \`core/registry/templates/\`, expondo rastreabilidade temporal (\`created_at\`, \`updated_at\`, \`age_days\`, \`cache_date_status\`, \`engine_version\`, \`slots_count\`) com retrocompatibilidade para caches legados:
    - **EXACT (100%):** Devolve \`template_match: { status: "EXACT", registry_path: "...", created_at, updated_at, age_days, slots_count }\`.
    - **MODIFIED (75% a 99%):** Calcula deslocamento de linhas (*Auto-Offset*), gera automaticamente \`state/adapted_slots_manifest_<stem>.json\` e devolve \`status: "MODIFIED"\`.
    - **NEW (< 75%):** Devolve \`status: "NEW"\`.
  - Gera em \`state/\` o espelho estrutural puro \`mapa_estrutural_<nome_base>.md\` (metadados forenses, alertas pós-compilação, Blocos 1.1/1.2 e Bloco 2: Conteúdo Integral, sem Bloco 1.3) e, quando \`includeRadar !== false\` (padrão \`true\`), o radar executivo cirúrgico \`radar_hotspots_<nome_base>.md\` (DOCX/PDF/XLSX/CSV/MD/TXT com Bloco 1.3 Radar Z1..Z14 e contexto expandido ±12 linhas; se \`false\`, omite apenas o Markdown mantendo \`impugnation_zones\` no JSON para \`--diff\`).
  - Retorna envelope JSON bimodal no MCP/CLI (\`INLINE <= 8192 B\` com \`inline_markdown\` e \`write-behind\` em \`enqueueWrite\`, ou \`POINTER <= 2048 B\` com margem \`<= 1800 B\` e \`await\` síncrono inclusive em \`radar_hotspots\`) contendo \`toc_summary\`, \`template_match\`, \`artifact_path\`, \`structural_map_path\` e \`radar_hotspots_path\`.

### Passo 3: Parametrização do Template (build_docx_template)
- **Chamada:** \`build_docx_template({ sourcePath: "cases/<nome_caso>/inputs/modelo_etp.docx", manifestPath: "cases/<nome_caso>/state/slots_manifest.json", outputPath: "cases/<nome_caso>/templates/template_etp.docx", saveToRegistry: true })\`
- **Resiliência de Diretórios (Zero ENOENT v0.7.3):** Garante a criação recursiva automática de qualquer pasta pai de \`outputPath\` antes da gravação do arquivo.
- **Padrão Exact Copy-Paste Error (v0.6.2):** Se o manifesto contiver chaves inválidas (como \`loop_var\`, \`items_expr\`, \`cell_slots\` em \`loop_table_rows\` ou chaves desconhecidas na raiz) ou se 0 slots forem aplicados, o motor interrompe imediatamente com o padrão imperativo:
  *"NÃO faça leituras exploratórias no repositório. Reescreva imediatamente o arquivo utilizando estritamente o contrato abaixo:"*
  acompanhado do snippet canônico pronto para copiar e colar.
- **Normalização Universal & Coordenadas Compactas (v0.6.1):** Aceita coordenadas compactas diretamente do \`toc_map\` (ex.: \`"coord": "T0.R1.C1"\` ou \`"coord": "P3"\`, com ou sem colchetes \`[T0.R1.C1]\`), array raiz unificado \`slots: [...] \` ou array puro na raiz.
- **Validação Fail-Fast (Zero Silent No-Op v0.6.1):** Se o manifesto tiver 0 regras reconhecidas ou se 0 slots forem aplicados no OpenXML, a execução falha imediatamente com erro detalhado. O arquivo de saída não é gravado e o cache não é corrompido.
- **Tolerância a JSON:** Se o \`slots_manifest.json\` contiver trailing commas ou quebras em strings, o motor repara automaticamente o arquivo e o regrava limpo.
- **Homologação Global:** Com \`saveToRegistry: true\`, persiste o manifesto e a impressão digital no registro global \`core/registry/templates/<template_id>.json\` para reuso futuro.
- **Estruturas Suportadas de slots_manifest.json:**
  - *Estilo Compacto (Recomendado):*
\`\`\`json
{
  "slots": [
    { "coord": "P3", "tag": "{{estudo.descricao_necessidade}}" },
    { "coord": "T0.R0.C1", "tag": "{{metadados.unidade_requisitante}}" },
    { "find": "Texto Antigo Fixo", "replace": "{{metadados.orgao}}" }
  ]
}
\`\`\`
  - *Estilo Canônico Detalhado:*
\`\`\`json
{
  "replace_paragraphs": [
    { "start_p": 3, "end_p": 5, "tag": "{{estudo.descricao_necessidade}}" }
  ],
  "replace_table_cells": [
    { "table_index": 0, "row_index": 0, "cell_index": 1, "tag": "{{metadados.unidade_requisitante}}" }
  ],
  "loop_table_rows": [
    {
      "table_index": 1,
      "header_row_index": 0,
      "template_row_index": 1,
      "remove_from_row": 2,
      "remove_to_row": 6,
      "for_open_tag": "{{FOR r IN gestao_riscos}}",
      "for_close_tag": "{{END-FOR r}}",
      "cell_tags": ["{{$r.risco}}", "{{$r.mitigacao}}"]
    }
  ],
  "replace_inline": [
    { "find": "Texto Antigo Fixo", "replace": "{{metadados.orgao}}" }
  ]
}
\`\`\`

### Passo 4: Injeção de Dados e Auto-Inspeção Integrada (fill_docx_template)
- **Chamada:** \`fill_docx_template({ templatePath: "cases/<nome_caso>/state/template_etp.docx", statePath: "cases/<nome_caso>/state/estado_caso.json", outputPath: "cases/<nome_caso>/output/ETP_Final.docx", outputFormat: "docx" | "pdf" | "both" })\`
- **Recursos Nativos:**
  - Auto-saneamento de JSON e desaninhamento (*unflatten*) automático de chaves com notação de ponto (ex.: \`"etp.objeto": "..."\`).
  - Textos com \`**negrito**\` são renderizados em negrito seletivo (<w:b/>) sem contaminação do parágrafo.
  - Quebras \`\\n\` são convertidas em parágrafos reais <w:p>.
  - **Motor Híbrido de Lista Multinível Nativa (v0.7.0):**
    - Fora de tabelas (\`<w:body>\`): gera lista multinível nativa em \`word/numbering.xml\` (9 níveis) com \`<w:numPr>\` e \`<w:startOverride>\` sincronizado com o capítulo pai, limpando o prefixo numérico literal do \`<w:t>\`.
    - Dentro de tabelas (\`<w:tc>\`): mantém o marcador literal separado por \`<w:r><w:tab/></w:r>\` com *Hanging Indent* (\`<w:ind w:left w:hanging>\` + \`<w:tabs>\`).
  - **Pipeline Híbrido de Exportação DOCX para PDF (v0.9.5 / v1.0.0):**
    - Suporta \`outputFormat: "docx" | "pdf" | "both"\`.
    - Seleção automática em 2 níveis: **Word COM (primário)** (MS Word COM via PowerShell no Windows/WSL Interop com 100% de fidelidade visual) com fallback transparente para **Pure-JS (fallback)** (standalone determinístico via pdf-lib + xmldom + JSZip sem dependências de SO).
    - Quando \`outputFormat: "pdf"\`, a auto-inspeção analisa diretamente o arquivo \`.pdf\` gerado.
  - **Auto-Inspeção Integrada:** Grava automaticamente \`state/inspecao_<stem>.json\` e o mapa estrutural puro \`state/mapa_estrutural_<stem>.md\` na pasta \`state/\` do caso (\`includeRadar: false\` internamente — zero ruído Z1..Z14 e zero \`radar_hotspots_<stem>.md\` silencioso em PDF), dispensando rodar \`inspect_doc\` novamente.
  - **Higiene OpenXML Opcional (\`metadata_hygiene\`, \`ADR-E16\`):** Perfis \`clean\`/\`institutional\` (renovação \`w:rsidRoot\`, limpeza \`w:rsid*\`/\`custom.xml\`, \`TotalTime\` explícito ou derivado exclusivamente de \`state/\` — incluindo \`state/context.json\` — e \`output/\` com clamp \`[1, 480]\`, zero fallback na raiz, e \`comments_policy: "keep" | "anonymize" | "strip"\` fail-fast em conflito; \`"Revisor"\`/\`"RV"\` em \`clean\`). Omitido preserva legado.
  - Retorna envelope \`SUMMARY\` (\`delivery_mode: "SUMMARY"\`, \`read_file_required: false\`, \`< 1 KB\`) contendo \`status\`, \`outputPath\`, \`pdf_path\` (se gerado), \`docx_size_bytes\`/\`pdf_size_bytes\` (somente quando o arquivo existir em disco), \`inspection_path\`, \`structural_map_path\`, \`metadata_hygiene_profile\`/\`metadata_hygiene_total_time_minutes\` (quando ativo) e \`next_step_hint\`.

### Passo de Transição: Leitura Integral para Auditoria Externa
- Graças à auto-inspeção integrada do \`fill_docx_template\`, o espelho estrutural \`state/mapa_estrutural_<stem>.md\` já é gerado automaticamente em \`state/\`.
- O auditor externo pode ler o arquivo \`state/mapa_estrutural_<stem>.md\` integralmente em **1 único turno** com as coordenadas técnicas \`[P...]\` e \`[T...R...C...]\` prontas para transcrição probatória, dispensando rodar \`inspect_doc\` novamente.

### Passo 5: Parecer Executivo de Auditoria ou Inteligência Competitiva (generate_audit_docx)
- **Chamada JSON (legado):** \`generate_audit_docx({ auditJsonPath: "cases/<nome_caso>/state/relatorio_auditoria.json", outputPath: "cases/<nome_caso>/output/Relatorio_Auditoria_ETP.docx", outputFormat: "docx" | "pdf" | "both" })\`
- **Chamada Markdown direta (v2.0.10):** \`generate_audit_docx({ markdownPath: "cases/<nome_caso>/state/parecer.md", documentType: "AUDIT_REPORT" | "COMPETITIVE_INTEL", perspective: "ATAQUE" | "DEFESA", processoId: "001/2026", title: "...", outputPath: "cases/<nome_caso>/output/Parecer.docx", outputFormat: "docx" | "pdf" | "both" })\`
- **Exclusividade mútua (Lei 3):** informe exatamente UM entre \`auditJsonPath\` e \`markdownPath\` (falha rápida se ambos ou nenhum).
- **Características:**
  - Modo JSON legado mantém layout editorial vertical A4 corrido (ZERO tabelas <w:tbl>, 100% largura útil) e Exact Copy-Paste Error.
  - Modo Markdown direto renderiza capa dedicada por \`documentType\`, cabeçalho/rodapé com paginação (\`PAGE\`/\`NUMPAGES\`), títulos \`#..####\`, listas aninhadas, citações literais em destaque, badges (\`BLOQUEANTE\`, \`ALERTA\`, \`RECOMENDAÇÃO\`, \`CONFORME\`) e tabelas Markdown reais (\`<w:tbl>\`), nascendo sem \`<dc:title>\` nem \`<dc:subject>\`.
  - Suporte a conversão direta para PDF via \`outputFormat: "docx" | "pdf" | "both"\`, retornando \`pdf_path\` em envelope \`SUMMARY\` (\`read_file_required: false\`, \`< 1024 B\`).

### Passo 6: Nota Técnica Comparativa Padronizada (generate_technical_note_docx)
- **Chamada Direta:** \`generate_technical_note_docx({ noteJsonPath: "cases/<nome_caso>/state/nota_tecnica.json", outputPath: "cases/<nome_caso>/output/Nota_Tecnica_Evolucao.docx", outputFormat: "docx" | "pdf" | "both" })\`
- **Chamada Comparativa:** \`generate_technical_note_docx({ oldPath: "cases/<nome_caso>/inputs/minuta_v1.docx", newPath: "cases/<nome_caso>/inputs/minuta_v2.docx", outputPath: "cases/<nome_caso>/output/Nota_Tecnica_Evolucao.docx", outputFormat: "both" })\`
- **Características:**
  - Layout editorial vertical A4 corrido (ZERO tabelas <w:tbl>, 100% largura útil).
  - Cards visuais com bordas laterais coloridas (verde para inclusão, vermelho para supressão, azul para alteração).
  - Diff granular em nível de token com destaque inline ({++inclusão++}, {--supressão--}).
  - Quadro de evolução com justificativas técnicas e jurídicas individualizadas por cláusula alterada.
  - Delta do Radar das 14 Zonas de Impugnação (sinalização de vulnerabilidades saneadas vs. introduzidas).
  - Suporte a conversão direta para PDF via \`outputFormat: "docx" | "pdf" | "both"\`, retornando \`pdf_path\` em envelope \`SUMMARY\` (\`read_file_required: false\`, \`< 1 KB\`).

### Passo 7: Insumos de Referência Externa (fetch_pncp)
- **Chamada:** \`fetch_pncp({ caseDir: "cases/<nome_caso>", pncpIdOrUrl: "00394460000141-1-000015/2026", shortname?: "orgao_referencia" })\`
- **Características:**
  - Download binário determinístico e isolado em \`cases/<nome_caso>/inputs/pncp_<shortname>/\` (zero mistura com documentos do caso).
  - Suporte nativo a resolução de links de redirect do Google Grounding (\`vertexaisearch.cloud.google.com/grounding-api-redirect/...\`).
  - Descompactação automática in-place de pacotes compactados (.zip, .tar, .tar.gz) via libmagic com defesa Anti-Zip Slip e descarte de lixo de sistema.
  - Catalogação estrutural leve em memória e geração exclusiva de \`state/indice_pncp_<shortname>.md\` e \`state/pncp_<shortname>_meta.json\` (sem poluição de auditoria em \`state/\`).
  - Retorno bimodal conciso (Lei 2: \`INLINE <= 8192 B\` com \`inline_markdown\` integral ou \`POINTER <= 2048 B\`, margem \`<= 1800 B\`, com \`read_file_required: true\`).

### Passo 8: Busca Textual de Oportunidades & Benchmarking (search_pncp)
- **Chamada:** \`search_pncp({ caseDir: "cases/<nome_caso>", query: "fábrica de software | sustentação de sistemas", status: "todas", uf: "DF", limit: 10 })\`
- **Características:**
  - Consulta multi-query paralela no endpoint oficial /api/search/ do PNCP.
  - Desduplicação por CNPJ/ANO/SEQUENCIAL e acumulação de buscas no caso.
  - Geração de painel executivo \`state/pncp_search_results.md\` com Objeto Completo e \`state/pncp_search_results.json\`.
  - Retorno bimodal (\`INLINE <= 8192 B\` ou \`POINTER <= 2048 B\`, margem \`<= 1800 B\`) com top candidatos, \`artifact_path\` e \`next_step_hint\`.

### Passo 9: Pesquisa Multi-Query de Precedentes e Equivalência Normativa (search_juris)
- **Chamada:** \`search_juris({ caseDir: "cases/<nome_caso>", query: "orçamento sigiloso | padronização", courts: ["TCU", "STJ", "STF", "TST", "AGU", "TCE-CE", "TCDF"], stance: "NEUTRAL", regime: "AUTO", triage_mode: "triaged", limit: 10, force_live?: false })\`
- **Características:**
  - Busca multi-query paralela em cortes de controle externo, tribunais superiores e órgãos consultivos federais (TCU, STJ, STF, TST, AGU, TCE-PA, TCM-PA, TCE-CE, TCDF, TCE-SP, TCE-MG, TCE-PR), com acumulação/desduplicação concorrente (mutex em memória + lockfile externo em \`%TEMP%/docgov_locks/\` + escrita segura) em \`state/juris_search_results.json\` e \`.md\`, \`total_hits\` (rodada) + \`total_accumulated\` + \`queries_history\`.
  - Triagem nativa em até 6 blocos (\`tst_triage\`, \`agu_triage\`, \`tcu_triage\`, \`stf_triage\`, \`stj_triage\`, \`tc_triage\`), roteamento distrital cumulativo no \`TCDF\` (\`uf: "DF"\` com \`sphere: "STATE" | "MUNICIPAL" | "ALL"\` nos Tribunais de Contas Estaduais, Distrital e Municipais) e \`STJ\` permanente em SQLite WAL/FTS5 com bootstrap automático P1, \`stj_corpus_status\` (\`COMPLETE | BACKFILLING | UNINITIALIZED\`), \`live_degraded\`, CLI \`--sync-stj\` e background sync MCP.
  - Defaults neutros (\`stance: "NEUTRAL"\`, \`regime: "AUTO"\`) com rebalanceamento \`0..100\` (\`lexical 0..65\`, \`quorum 0..20\`, \`recency 0..15\`) e \`Statutory Bridge\` condicional em consultas livres; ciclo global Live-First -> grava Cache TTL 24h (\`DOCGOV_JURIS_CACHE_DIR\`, \`juris_ttl_cache.ts\`) -> \`CACHE_TTL_FALLBACK\` (em falha live/\`5xx\`) -> \`LIVE_FAILED\`, sem catálogos estáticos congelados e sem \`autoTriggerKeywords\`.
  - Retorno bimodal MCP/CLI (\`INLINE <= 8192 B\` ou \`POINTER <= 2048 B\`, margem \`<= 1800 B\`) com top precedentes da rodada atual, \`artifact_path\` e \`next_step_hint\`.

### Passo 10: Trava Anti-Alucinação e Fatiamento Anatômico (fetch_juris)
- **Chamada:** \`fetch_juris({ caseDir: "cases/<nome_caso>", acordaoIdOrUrl: "Acórdão 1234/2024-TCU-Plenário", stance: "NEUTRAL", topicFilter: "lote único", colegiado?: "1ª Turma", date_hint?: "2024", force_live?: false })\`
- **Características:**
  - Trava anti-alucinação estrita: valida existência real do julgado no tribunal ou mock server e barra precedentes fabricados com \`[ANTI_HALLUCINATION_BLOCK]\`; no \`STJ\`, aceita Modo Sniper (\`colegiado\` + \`date_hint\`) e preserva o erro tipado \`[STJ_CORPUS_INCOMPLETE]\` quando o corpus local for parcial; no \`TCDF\`, suporta extração opcional de PDF no \`e-TCDF\` (budget \`9s\`), declarando \`source: "LIVE"\` (com \`cache_hit: true\` quando servido do cache TTL 24h sob indisponibilidade live).
  - Fatiamento anatômico em 6 Macro-Partes / 10 Sub-Camadas em ordem sequencial estrita (\`1 -> 2 -> 3 -> 4 -> 5 -> 6\`), corte em fronteira limpa (\`truncateCleanBoundary\`) e links diretos ao inteiro teor.
  - Geração exclusiva em \`state/\`: \`state/dossie_juris_<shortname>.md\` e \`state/juris_<shortname>/inteiro_teor_anatomico.md\` (sem tocar em \`inputs/\`).
  - Retorno bimodal MCP/CLI (Lei 2: \`INLINE <= 8192 B\` com \`write-behind\` ou \`POINTER <= 2048 B\`, margem \`<= 1800 B\`, com \`await\` síncrono inclusive no inteiro teor).

### Passo 11: Auditoria de Execução Contratual, Reajuste, Aditivos, Cesta de Preços e PAS (docgov_audit_contract_execution)
- **Chamada:** \`docgov_audit_contract_execution({ workspace_dir: "cases/<nome_caso>/state", contract_json_path: "cases/<nome_caso>/state/contrato.json", compilation_mode?: "NONE", output_format?: "both" })\`
- **Nota:** \`workspace_dir\` é o **diretório de laudos direto** (não acrescenta \`/state\` automaticamente). Nos 6 compiladores (Passos 11–16), quando \`workspace_dir\` termina em \`state\` (ex.: \`cases/<slug>/state\`), os \`laudo_*.{json,md}\` ficam em \`state/\` e as peças compiladas \`.docx\`/\`.pdf\` são auto-roteadas para o irmão \`../output/\` sob \`ENG-10\` (criado sob demanda); fora de \`state/\`, tudo grava no mesmo diretório. Todos os 7 tools de auditoria usam \`snake_case\` estrito (CLI: \`--workspace-dir\` / \`-w\`).
- **Características:**
  - Auditoria determinística de aditivos (limites 25%/50%), reajustamento/repactuação, matcher tripartite NF x Medição x Contrato, Cesta de Preços e PAS Federativo (Dosimetria LINDB Art. 22 / Lei 14.133 / Lei 13.303 / RILC).

### Passo 12: Governança de Ata de Registro de Preços — ARP (docgov_govern_arp)
- **Chamada:** \`docgov_govern_arp({ workspace_dir: "cases/<nome_caso>/state", arp_json_path: "cases/<nome_caso>/state/arp.json", compilation_mode?: "NONE", output_format?: "both" })\`
- **Características:**
  - Ledger imutável de saldo por item e caronas (teto 50% por órgão não participante e dobro global 2x), prazo de vigência e matriz de compatibilidade técnica/econômica.

### Passo 13: Julgamento de Propostas, Inexequibilidade, Conluio e Recursos (docgov_evaluate_bidding_proposals)
- **Chamada:** \`docgov_evaluate_bidding_proposals({ workspace_dir: "cases/<nome_caso>/state", bidding_json_path: "cases/<nome_caso>/state/licitacao.json", evaluation_stance?: "DEFENSE", compilation_mode?: "PROPOSAL_JUDGMENT_OPINION", output_format?: "both" })\`
- **Características:**
  - Inexequibilidade de engenharia (< 75% e garantia adicional 75%..85%), detecção de Jogo de Planilha, auditoria forense anti-conluio em lote e fase recursal (Art. 165/168).

### Passo 14: Auditoria de Contratação Direta — Dispensa e Inexigibilidade (docgov_audit_direct_contracting)
- **Chamada:** \`docgov_audit_direct_contracting({ workspace_dir: "cases/<nome_caso>/state", direct_json_path: "cases/<nome_caso>/state/contratacao_direta.json", compilation_mode?: "DIRECT_CONTRACTING_OPINION", output_format?: "both" })\`
- **Características:**
  - Verificação determinística de enquadramento, fracionamento de despesa por PDM/CNAE, singularidade/notória especialização (Art. 74 III) e justificativa de preço.

### Passo 15: Auditoria de Planilhas e Execução em Regime DEMO (docgov_audit_demo_regime)
- **Chamada:** \`docgov_audit_demo_regime({ workspace_dir: "cases/<nome_caso>/state", demo_json_path: "cases/<nome_caso>/state/demo_input.json", output_format?: "both" })\`
- **Características:**
  - Auditoria aritmética em centavos inteiros dos Módulos 1 a 6 (Anexo VII-D da IN SEGES 05/2017), Súmula 448 TST, Gross-Up, Lucro Real EFD (Acórdão TCU 1.214/2013), Simples Nacional Anexo IV (Art. 17 XII LC 123/2006), Anexo VI-B (m²), Decreto Federal nº 12.174/2024, expurgo de APT na 1ª prorrogação (Acórdão TCU 1.586/2018), Conta Vinculada (Anexo XII) vs. Fato Gerador e Repactuação Art. 135, compilando \`laudo_pericial_planilha_demo.docx/.pdf\` com envelope bimodal (\`INLINE <= 8192 B\` / \`POINTER <= 2048 B\`, margem \`<= 1800 B\`).

### Passo 16: Auditoria de Obras e Serviços de Engenharia (docgov_audit_engineering_works)
- **Chamada:** \`docgov_audit_engineering_works({ workspace_dir: "cases/<nome_caso>/state", engineering_json_path: "cases/<nome_caso>/state/engineering_input.json", output_format?: "both" })\`
- **Características:**
  - Auditoria determinística de BDI por quartis e fórmula algébrica (Acórdão TCU nº 2.622/2013), BDI Diferenciado (Súmula TCU nº 253), vedação de IRPJ/CSLL (Súmula TCU nº 254), bloqueio de bis in idem de Administração Local/Canteiro/Mobilização e medição proporcional, Curva ABC contra medianas SINAPI/SICRO (Decreto nº 7.983/2013), simetria tributária CPRB (Lei nº 14.973/2024), front-loading no cronograma, Matriz de Riscos em Contratação Integrada/Semi-Integrada e inexequibilidade 75%/85% + Jogo de Planilha, compilando \`laudo_pericial_obras_engenharia.docx/.pdf\` com envelope bimodal (\`INLINE <= 8192 B\` / \`POINTER <= 2048 B\`, margem \`<= 1800 B\`).

### Passo 17: Auditoria de Ciclo de Vida Contratual — ACT (docgov_audit_contract_lifecycle)
- **Chamada:** \`docgov_audit_contract_lifecycle({ workspace_dir: "cases/<nome_caso>/state", lifecycle_json_path: "cases/<nome_caso>/state/act_01.json", module: "act_issuance" })\`
- **Características:**
  - Fundação permanente (\`src/contract_lifecycle/\`) para substância determinística de ACT (regras 3.1–3.7: teto executado global e multi-item, vigência/cronologia, CNPJ Módulo 11, Matriz × Filial sem bloqueio com aviso TCU, consórcio \`share_bps\`/\`member_cap_*\`, lastro OS/medições/NFs, \`execution_status\` e modo declarativo com \`manual_check_items\`). Zero compilação \`.docx\` hardcoded (compilar em lote via \`fill_docx_template\` no domínio \`docs\`).
`.trim();
