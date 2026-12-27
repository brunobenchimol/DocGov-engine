import {
  EXACT_COPY_PASTE_SLOTS_MANIFEST_SNIPPET,
  EXACT_COPY_PASTE_CANONICAL_SLOTS_MANIFEST_SNIPPET,
  EXACT_COPY_PASTE_AUDIT_REPORT_SNIPPET,
  EXACT_COPY_PASTE_RISK_MATRIX_SNIPPET,
  EXACT_COPY_PASTE_COMPLIANCE_CHECKLIST_SNIPPET,
  EXACT_COPY_PASTE_TECHNICAL_NOTE_SNIPPET,
} from "../../shared/errors/index.ts";

export function buildSpecDocxToolsSection(): string {
  return `### 2.1. bootstrap_case
Inicializa a governança de pastas do caso (\`inputs/\`, \`state/\`, \`templates/\`, \`output/\`, \`assets/\`), descompacta e ingere automaticamente arquivos compactados (\`.zip\`, \`.tar\`, \`.tar.gz\`, \`.tgz\`) presentes em \`uploadsDir\`, na raiz do caso ou em \`inputs/\` (com classificação \`libmagic msooxml\`, defesa Anti-Zip Slip e achatamento de pastas), preserva nomes legíveis, move e deduplica automaticamente documentos soltos na raiz para \`inputs/\` (preservando \`context.json\`), infere extensões por magic bytes (\`PK\\x03\\x04\` para .docx e \`%PDF\` para .pdf), aceita \`fileRenameMap\` opcional, realiza auto-batismo de uploads anônimos (\`media_*\` -> \`<TIPO>_<ORGAO>_<hash4>.<ext>\`), detecta páginas escaneadas e híbridas (\`scanned_pages_detected\`, \`hybrid_scan_pages\` via \`unpdf@^3.1.0\` \`inspectPages\`), materializa imagens visuais elegíveis em \`assets/<stem>/pag_XXX_img_YY.png\`, extrai metadados forenses tri-formato PDF/DOCX/XLSX (\`forensic_meta\`, incluindo \`pades_signatures\`, \`rsid_root\` e \`rsid_sample\`) e consolida o inventário cruzado em \`state/indice_mestre_caso.md\` (com detecção de conluio \`[BID_RIGGING_SHARED_AUTHOR_METADATA_ALERT]\`, \`[PRICE_QUOTATION_SHARED_METADATA_SIMULATION_BLOCK]\` e \`[FORENSIC_DOCX_RSID_CLONE_COLLUSION_BLOCK]\`), além de gravar \`state/estrutura_<stem>.json\`, \`state/mapa_estrutural_<stem>.md\` (espelho estrutural puro, sem Bloco 1.3), \`state/dossie_hotspots_<stem>.md\` (Radar Z1..Z14 para DOCX/PDF/XLSX/CSV; omitido se \`includeRadar: false\`) e \`state/auditoria_orcamentaria_<stem>.json\`. Retorna envelope JSON bimodal (\`INLINE <= 8192 B\` com \`inline_markdown\` integral ou \`POINTER <= 2048 B\`, margem segura \`<= 1800 B\`, com \`read_file_required: true\`; cortes legados \`920/990/1015 B\` aposentados em \`v2.0.2\`) contendo \`master_index_path\`, \`indice_mestre_size_bytes\`, \`matrix_offload_size_bytes\` (quando houver offload), \`structural_map_path\` nos itens inspecionados, \`artifact_path\`, \`size_bytes\` exatos em \`inputs/*\` e \`state/*\`, \`background_copy.status\` (\`"idle" | "started" | "completed" | "partial_error"\`), \`unpacked_archives_count\` e \`extracted_files_count\`. Aceita \`includeRadar?: boolean\` (\`--no-radar\`) omitindo \`dossie_hotspots_\`, §2 e \`matriz_zonas_caso.md\`.

### 2.2. inspect_doc
Engenharia reversa estrutural completa de documentos individuais Word (\`.docx\`), PDF (\`.pdf\`), planilhas (\`.xlsx\`, \`.csv\`) e textos/markdown (\`.md\`, \`.txt\`) recebendo como parâmetro principal \`filePath\` (com suporte ao alias \`docxPath\`), \`outputPath\` (opcional, caminho de saída do JSON), \`compact\` (opcional), \`compareWithPath\` (opcional, diff documental) e \`includeRadar\` (opcional, padrão \`true\`; CLI \`--no-radar\`; quando \`false\`, omite apenas \`dossie_hotspots_<stem>.md\` preservando \`impugnation_zones\` no JSON para \`--diff\`), com guardrail fail-fast amigável que rejeita pacotes compactados (\`.zip\`, \`.tar\`, etc.) orientando o uso de \`bootstrap_case\`. Isolamento \`ENG-10\` (\`v2.0.5\`): fora de \`cases/<slug>/\` (incluindo \`templates/\`, \`fixtures/\`, \`work/\` e \`tests/\` avulsos) e sem \`outputPath\` em \`cases/<slug>/\`, todos os artefatos são redirecionados para \`%TEMP%/docgov_ephemeral_inspect/\`. Scanner pós-compilação (\`scanPostCompileIntegrityAlerts\`) inclui \`TABLE_COLUMN_COUNT_MISMATCH\` (\`CRITICAL\` para achatamento \`rowLogical > baselineLogical\`, ex.: \`6 -> 11/26\`; \`HIGH\` para truncamento \`rowLogical < baselineLogical && rowPhysical > 1\`; imune a \`w:gridSpan\`, \`w:vMerge\`, \`w:gridBefore\`/\`w:gridAfter\`, divisórias 1-célula e linhas puras de comando \`{{FOR}}/{{END-FOR}}/{{IF}}/{{END-IF}}\`). Em PDFs, executa agrupamento por eixo Y com separação de colunas por \` | \`, classificação em 5 classes via \`inspectPages\` (\`BORN_DIGITAL\`, \`FULL_PAGE_SCAN\`, \`HYBRID_HEADER_SCAN_TRAP\`, \`EMBEDDED_VISUAL_ASSET\`, \`OCR_LAYER_EMBEDDED\`), materialização multimodal filtrada em \`assets/<stem>/pag_XXX_img_YY.png\` (ou \`%TEMP%/docgov_ephemeral_inspect/assets/<stem>/\` fora de caso) com âncoras \`[PAG_XXX | ASSET_IMG_YY | tipo=... | coverage=NN% | WxHpx | path="..."]\`, perícia criptográfica \`PKCS#7/CMS/PAdES\` e \`/ByteRange\` (\`pades_signatures\`, \`[FORENSIC_UNTRUSTED_OR_SELF_SIGNED_CERT_BLOCK]\`, \`[FORENSIC_PDF_INCREMENTAL_TAMPERING_AFTER_SIGNATURE_BLOCK]\`) e metadados forenses PDF/DOCX/XLSX (\`forensic_meta\`, \`rsid_root\`/\`rsid_sample\` em \`.docx\`, \`docProps\` em \`.xlsx\` e rastros \`Canva/iLovePDF/Sejda\` -> \`[PDF_EDITOR_MANIPULATION_TRACE]\`). Constrói no topo do JSON o índice estrutural rápido (\`toc_map\`), a Cartografia Estrutural em 3 camadas (\`outline_headings\`, \`page_signals\` e \`impugnation_zones\` Z1..Z14), calcula \`structure_fingerprint\`, realiza busca 1-para-N no cache global (\`core/registry/templates/\`) e devolve no MCP/CLI envelope bimodal (\`INLINE <= 8192 B\` com \`inline_markdown\` e *write-behind* em \`enqueueWrite\`, ou \`POINTER <= 2048 B\`, margem segura \`<= 1800 B\`, com \`await\` síncrono inclusive em \`dossie_hotspots\`) com \`toc_summary\`, \`assets_extracted_count\`, \`hybrid_scan_pages_count\`, \`artifact_path\`, \`structural_map_path\`, \`dossie_hotspots_path\`, \`budget_audit\` e \`diff_summary\`.

### 2.3. build_docx_template
Transforma documento Word (.docx) bruto em template parametrizado com tags \`{{...}}\` preservando 100% da formatação OpenXML (<w:pPr>, <w:rPr>, estilos, cabeçalhos e tabelas).
- **Resiliência de Diretórios e Zero ENOENT (v0.7.3):** Garante a criação recursiva automática de qualquer pasta pai de \`outputPath\` antes da gravação do arquivo.
- **Sanitização de Tags JS e Validação Léxica Precoce (v0.7.2):** Converte automaticamente notação de ponto numérico (ex.: \`itens.0.qtd\` -> \`itens[0].qtd\`). Valida a sintaxe léxica das tags antes de gravar o template: identificadores com hífen (kebab-case, ex.: \`{{meu-slot}}\`) ou iniciando por dígito (\`{{1_item}}\`) são barrados com Exact Copy-Paste Error sugerindo a forma canônica snake_case.
- **Validação Fail-Fast e Exact Copy-Paste Error (v0.6.2):** Proíbe chaves inventadas (ex.: \`loop_var\`, \`items_expr\`, \`cell_slots\`, \`row_index\` em \`loop_table_rows\`) e rejeita manifestos com 0 regras ou que resultem em 0 slots aplicados.
- **Contrato Canônico de \`slots_manifest.json\`:**
\`\`\`json
${EXACT_COPY_PASTE_SLOTS_MANIFEST_SNIPPET}
\`\`\`
- **Formato Canônico Detalhado com Arrays na Raiz:**
\`\`\`json
${EXACT_COPY_PASTE_CANONICAL_SLOTS_MANIFEST_SNIPPET}
\`\`\`

### 2.4. fill_docx_template
Injeta os dados de \`estado_caso.json\` no template .docx gerado.
- Desaninhamento (*unflatten*) automático e expansão de arrays indexados (ex.: \`"etp.necessidade"\`, \`"itens.0.qtd"\` ou \`"itens[0].qtd"\`).
- Auto-sanitização prévia de templates legados contendo tags com pontos numéricos antes da compilação pelo \`docx-templates\`.
- Negrito seletivo: strings com \`**texto**\` são convertidas em runs <w:b/> sem contaminação de estilo.
- Destaque visual e placeholders (\`CT_RPr\` estrito): \`==texto==\` / \`==[cor]texto==\` (16 cores oficiais do Word, fallback \`yellow\`) e placeholders \`[A DEFINIR...]\` / \`[INSERIR...]\` (\`highlightPlaceholders: true\` por padrão, removendo backticks externos) recebem \`<w:highlight w:val="..."/>\`.
- Comentários nativos (\`word/comments.xml\`): aceita \`comments\` na tool e/ou \`_comments\` no \`estado_caso.json\`, ancorando por \`slot_key\` e \`anchor_text\` (com \`maxId + 1\` sobre doadores e reporte *fail-safe* de \`comments_unmatched\`).
- Quebras de linha: \`\\n\` em variáveis geram múltiplos parágrafos <w:p> preservando estilos de corpo.
- **Motor Híbrido de Lista Multinível Nativa (v0.7.0) & Parent Section Prefix Resolver (v1.3.9):**
  - Reancora automaticamente itens multinível pelo prefixo da seção ativa (\`4.4.1.\`, \`5.1.1.\`, \`6.1.\`) e previne colisão com subseções irmãs (convertendo para Bullet '• ').
  - Cláusulas multi-decimais utilizam injeção literal determinística com \`<w:tab/>\`, Hanging Indent (\`<w:ind w:left w:hanging>\`) e \`<w:spacing w:after="120"/>\` sem nós \`<w:numPr>\` órfãos, eliminando resets indesejados para 1.1/1.1.1 do Word.
  - Listas decimais simples de 1 nível fora de tabelas continuam utilizando \`word/numbering.xml\` com sequenciamento estrito.
- **Pipeline Híbrido de Exportação DOCX para PDF (v0.9.5 / v1.0.0):** Suporta \`outputFormat: "docx" | "pdf" | "both"\` com conversão de alta fidelidade visual (Word COM primário / Pure-JS fallback).
- **Auto-Inspeção Integrada:** Salva automaticamente \`state/inspecao_<stem>.json\` e o mapa estrutural puro \`state/mapa_estrutural_<stem>.md\` na pasta \`state/\` do caso (auto-inspecionando o PDF gerado caso \`outputFormat: "pdf"\`, sempre com \`includeRadar: false\` — zero ruído Z1..Z14 e zero \`dossie_hotspots_<stem>.md\` silencioso), dispensando rodar \`inspect_doc\` novamente.
- **Higienizador / Anonimizador OpenXML Opcional (\`metadata_hygiene\`, \`ADR-E16\`):** Quando omitido, preserva 100% do comportamento legado. Quando informado (\`profile: "clean" | "institutional"\`, \`creator?\`, \`company?\`, \`total_time_minutes?\` em \`[0, 525_600]\`, \`comments_policy?: "keep" | "anonymize" | "strip"\`), remove \`docProps/custom.xml\`, limpa \`Application\`/\`Template\`/\`Manager\` (sem falsificar MS Word), renova \`w:rsidRoot\` HEX8 único, remove \`w:rsid*\` residuais, deriva \`TotalTime\` apenas de \`state/\`, \`output/\` e \`context.json\` (clamp \`[1, 480]\`, fallback \`1\`), e trata comentários de forma determinística (\`strip\` falha rápido com \`comments\` explícito não-vazio ou expurga 100% do doador + suprime \`_comments\`; \`anonymize\` remove \`word/people.xml\` e grava \`"Revisor"\`/\`"RV"\` em \`clean\`). Em CLI: \`--hygiene-profile\`, \`--hygiene-creator\`, \`--hygiene-company\`, \`--hygiene-total-time\`, \`--hygiene-comments\`.
- **Retorno \`SUMMARY\` MCP (< 1024 B, \`read_file_required: false\`):** Devolve \`status\`, \`engine_version\`, \`outputPath\`, \`pdf_path\` (se gerado), \`inspection_path\`, \`structural_map_path\`, \`metadata_hygiene_profile\`/\`metadata_hygiene_total_time_minutes\` (somente quando ativo) e \`next_step_hint\` que orienta o acionamento direto do auditor externo sobre o mapa estrutural gerado.

### 2.5. generate_audit_docx
Compila o parecer executivo de auditoria de controle externo em layout vertical A4 (ZERO tabelas <w:tbl>, 100% largura útil), com sanitização de crases e enums, fichas verticais e transcrições integrais em blocos de citação recuados.
- **Validação Fail-Fast e Exact Copy-Paste Error (v0.6.2):** Campos obrigatórios \`processo_id\` e \`resumo_executivo\` devem ser strings não-vazias; \`apontamentos\` deve ser array.
- **Exportação para PDF (v0.9.5 / v1.0.0):** Suporta \`outputFormat: "docx" | "pdf" | "both"\` com conversão via Pipeline Híbrido.
- **Higiene OpenXML Opcional (\`ADR-E16\`):** Suporta \`metadata_hygiene\` (\`profile\`, \`creator?\`, \`company?\`, \`total_time_minutes?\` — rejeita \`comments_policy\` via \`unknown_keys\`) e flags CLI \`--hygiene-*\`.
- **Retorno \`SUMMARY\` MCP (< 1024 B, \`read_file_required: false\`):** Devolve JSON sintético com \`status\`, \`engine_version\`, \`outputPath\`, \`pdf_path\` (se gerado), \`metadata_hygiene_profile\`/\`metadata_hygiene_total_time_minutes\` (se ativo), \`message\` e \`next_step_hint\`.
- **Contrato Canônico de \`relatorio_auditoria.json\`:**
\`\`\`json
${EXACT_COPY_PASTE_AUDIT_REPORT_SNIPPET}
\`\`\`

### 2.6. generate_technical_note_docx
Gera Nota Técnica Comparativa de Evolução Documental ('Antes vs. Depois', Marco 6) em formato Word (.docx) e PDF em layout editorial vertical A4 (ZERO tabelas <w:tbl>, 100% largura útil), com destaque visual colorido por cards com bordas laterais (verde para inclusão, vermelho para supressão, azul para alteração), diff inline em nível de token e fundamentação técnica/jurídica individualizada por cláusula.
- **Modos Híbridos:** Suporta modo direto via \`noteJsonPath\` ou modo comparativo automático derivado a partir de \`oldPath\` e \`newPath\` (com enriquecimento opcional via \`noteJsonPath\`).
- **Validação Fail-Fast e Exact Copy-Paste Error:** Validação estrita de contrato impedindo geração com campos obrigatórios ausentes.
- **Exportação para PDF:** Suporta \`outputFormat: "docx" | "pdf" | "both"\` via Pipeline Híbrido (Word COM primário / Pure-JS fallback).
- **Higiene OpenXML Opcional (\`ADR-E16\`):** Suporta \`metadata_hygiene\` (\`profile\`, \`creator?\`, \`company?\`, \`total_time_minutes?\` — rejeita \`comments_policy\` via \`unknown_keys\`) e flags CLI \`--hygiene-*\`.
- **Retorno \`SUMMARY\` MCP (< 1024 B, \`read_file_required: false\`):** Devolve \`status\`, \`engine_version\`, \`document_type: "TECHNICAL_NOTE"\`, \`outputPath\`, \`pdf_path\` (se gerado), \`total_changes\`, \`metadata_hygiene_profile\`/\`metadata_hygiene_total_time_minutes\` (se ativo), \`message\` e \`next_step_hint\`.
- **Contrato Canônico de \`nota_tecnica.json\`:**
\`\`\`json
${EXACT_COPY_PASTE_TECHNICAL_NOTE_SNIPPET}
\`\`\`
`;
}
