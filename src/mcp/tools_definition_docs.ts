// ============================================================================
// Definições MCP Puras — Domínio DOCS (6 tools, zero imports de runtime)
// ============================================================================

export const DOCS_TOOL_DEFINITIONS = [
  {
    name: "bootstrap_case",
    description:
      "Inicializa caso (inputs/, state/, templates/, output/, assets/), descompacta pacotes, auto-batiza media_* ou aplica fileRenameMap, inspeciona documentos e gera indice_mestre_caso.md.\n" +
      "- Quando usar: 1º passo obrigatório (restrito a cases/<slug>/).\n" +
      "- Próximo Passo: Leia indice_mestre_caso.md ou chame inspect_doc / build_docx_template.",
    inputSchema: {
      type: "object",
      required: ["caseDir"],
      properties: {
        caseDir: {
          type: "string",
          description: "Diretório raiz do caso.",
        },
        uploadsDir: {
          type: "string",
          description: "Pasta opcional de uploads.",
        },
        fileRenameMap: {
          type: "object",
          description: "Mapa opcional de renomeação de arquivos.",
          additionalProperties: { type: "string" },
        },
        includeRadar: {
          type: "boolean",
          description: "Emite Radar Z1..Z14 (padrão: true).",
        },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: "inspect_doc",
    description:
      "Engenharia reversa de .docx/.pdf/.xlsx/.csv/.md/.txt: toc_map, orçamento, structure_fingerprint, cache (created_at/Auto-Offset), mapa_estrutural_*.md, dossie_hotspots_*.md (Z1..Z14) e toc_summary.\n" +
      "- Quando usar: Inspecionar documento ou diff.\n" +
      "- Próximo Passo: Em EXACT/MODIFIED, chame build_docx_template; em NEW/PDF, leia o mapa/dossiê.",
    inputSchema: {
      type: "object",
      required: ["filePath"],
      properties: {
        filePath: { type: "string", description: "Caminho do arquivo alvo." },
        docxPath: { type: "string", description: "Alias: filePath" },
        outputPath: { type: "string", description: "Caminho de saída do JSON." },
        compact: { type: "boolean", description: "Omite parágrafos/células vazias." },
        compareWithPath: { type: "string", description: "Documento base para Diff." },
        includeRadar: { type: "boolean", description: "Emite Radar Z1..Z14 (padrão: true)." },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: "build_docx_template",
    description:
      "Parametriza .docx em template {{...}} via slots_manifest.json (auto-reparo, Heading Guard, Exact Copy-Paste Error / Zero Silent No-Op, saveToRegistry).\n" +
      "- Quando usar: Após inspect_doc e slots_manifest.json (cases/<slug>/).\n" +
      "- Próximo Passo: Preencha estado_caso.json e chame fill_docx_template.",
    inputSchema: {
      type: "object",
      required: ["sourcePath", "manifestPath", "outputPath"],
      properties: {
        sourcePath: { type: "string", description: "Caminho do .docx bruto." },
        manifestPath: {
          type: "string",
          description:
            "JSON de slots (coord: 'T0.R1.C1'/'P2' ou arrays canônicos).",
        },
        outputPath: { type: "string", description: "Caminho do template .docx." },
        saveToRegistry: { type: "boolean", description: "Salva no cache global." },
        templateId: { type: "string", description: "ID opcional no registro." },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: "fill_docx_template",
    description:
      "Injeta estado_caso.json (auto-reparo, unflatten) em .docx: FOR/IF, <w:tbl>, listas (word/numbering.xml), highlight, comments.xml e DOCX/PDF.\n" +
      "- Quando usar: Após build_docx_template (cases/<slug>/).\n" +
      "- Próximo Passo: Gera minuta final e state/mapa_estrutural_<stem>.md.",
    inputSchema: {
      type: "object",
      required: ["templatePath", "statePath", "outputPath"],
      properties: {
        templatePath: { type: "string", description: "Caminho do template .docx." },
        statePath: { type: "string", description: "Caminho do JSON de estado." },
        outputPath: { type: "string", description: "Caminho da minuta final." },
        autoInspect: { type: "boolean", description: "Gera mapa_estrutural s/ radar (padrão: true)." },
        outputFormat: { type: "string", enum: ["docx", "pdf", "both"], description: "Formato (padrão: docx)." },
        highlightPlaceholders: { type: "boolean", description: "Destaca [A DEFINIR] (padrão: true)." },
        comments: {
          type: "array",
          description: "Comentários Word (mesclados após _comments).",
          items: {
            type: "object",
            required: ["anchor_text", "text"],
            properties: {
              slot_key: { type: "string", description: "Slot p/ delimitar busca." },
              anchor_text: { type: "string", description: "Texto âncora no documento." },
              author: { type: "string", description: "Autor do comentário." },
              initials: { type: "string", description: "Iniciais do autor." },
              text: { type: "string", description: "Texto do comentário." },
            },
          },
        },
        metadata_hygiene: {
          type: "object",
          additionalProperties: false,
          description: "Higiene OpenXML opcional.",
          properties: {
            profile: { type: "string", enum: ["clean", "institutional"] },
            creator: { type: "string" },
            company: { type: "string" },
            total_time_minutes: { type: "integer", minimum: 0 },
            comments_policy: { type: "string", enum: ["keep", "anonymize", "strip"] },
          },
        },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: "generate_audit_docx",
    description:
      "Compila Relatório de Auditoria, Matriz de Riscos, Checklist ou Impugnação em DOCX/PDF A4 vertical (Exact Copy-Paste Error).\n" +
      "- Quando usar: Após relatorio_auditoria.json ou peca_impugnacao.json (cases/<slug>/).\n" +
      "- Próximo Passo: Gera parecer/peça em outputPath.",
    inputSchema: {
      type: "object",
      required: ["auditJsonPath", "outputPath"],
      properties: {
        auditJsonPath: { type: "string", description: "Caminho do JSON de auditoria/peça." },
        outputPath: { type: "string", description: "Caminho de saída do arquivo." },
        outputFormat: { type: "string", enum: ["docx", "pdf", "both"], description: "Formato: docx, pdf ou both." },
        metadata_hygiene: {
          type: "object",
          additionalProperties: false,
          description: "Higiene OpenXML opcional.",
          properties: {
            profile: { type: "string", enum: ["clean", "institutional"] },
            creator: { type: "string" },
            company: { type: "string" },
            total_time_minutes: { type: "integer", minimum: 0 },
          },
        },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  {
    name: "generate_technical_note_docx",
    description:
      "Compila Nota Técnica ('Antes vs. Depois') ou Contrarrazões em DOCX/PDF A4 com diff granular via noteJsonPath ou oldPath/newPath.\n" +
      "- Quando usar: Justificar revisões de TR/ETP/Edital (cases/<slug>/).\n" +
      "- Próximo Passo: Gera Nota Técnica em outputPath.",
    inputSchema: {
      type: "object",
      required: ["outputPath"],
      properties: {
        outputPath: { type: "string", description: "Caminho de saída da nota." },
        noteJsonPath: { type: "string", description: "Caminho do JSON da nota." },
        oldPath: { type: "string", description: "Documento base para diff." },
        newPath: { type: "string", description: "Documento revisado para diff." },
        outputFormat: { type: "string", enum: ["docx", "pdf", "both"], description: "Formato: docx, pdf ou both." },
        metadata_hygiene: {
          type: "object",
          additionalProperties: false,
          description: "Higiene OpenXML opcional.",
          properties: {
            profile: { type: "string", enum: ["clean", "institutional"] },
            creator: { type: "string" },
            company: { type: "string" },
            total_time_minutes: { type: "integer", minimum: 0 },
          },
        },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
];
