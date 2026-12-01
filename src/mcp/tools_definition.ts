// ============================================================================
// Definições de Ferramentas e Prompts MCP (docgov-engine v1.7.5)
// ============================================================================

import { DEMO_REGIME_TOOL_DEFINITION } from "../demo_costs/audit_runner.ts";
import { ENGINEERING_WORKS_TOOL_DEFINITION } from "../engineering/engineering_works_auditor.ts";

const CLIENT_JURISDICTION_PROPERTIES = {
  client_sphere: {
    type: "string",
    enum: ["FEDERAL", "ESTADUAL", "DISTRITAL", "MUNICIPAL", "NAO_INFORMADA"],
    description: "Esfera do ente cliente p/ eficácia AGU (padrão: NAO_INFORMADA).",
  },
  client_regime: {
    type: "string",
    enum: ["DIREITO_PUBLICO", "ESTATAL_13303", "NAO_INFORMADO"],
    description: "Regime jurídico do cliente p/ AGU (padrão: NAO_INFORMADO).",
  },
};

export function getMcpPromptsDefinition() {
  return [
    {
      name: "docx_workflow_guide",
      description:
        "Guia canônico e manual de arquitetura do docgov-engine: ordem do pipeline (1..5), sintaxe de tags, estrutura do slots_manifest.json e boas práticas de injeção.",
      arguments: [],
    },
  ];
}

export function getMcpToolsDefinition() {
  return [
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
        },
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    {
      name: "inspect_doc",
      description:
        "Engenharia reversa de .docx/.pdf/.xlsx/.csv/.md/.txt: toc_map, Z1..Z14, orçamento, structure_fingerprint, cache (created_at/Auto-Offset), visao_auditoria_*.md, dossie_hotspots_*.md e toc_summary.\n" +
        "- Quando usar: Inspecionar documento ou diff.\n" +
        "- Próximo Passo: Em EXACT/MODIFIED, chame build_docx_template; em NEW/PDF, leia o dossiê/visão.",
      inputSchema: {
        type: "object",
        required: ["filePath"],
        properties: {
          filePath: { type: "string", description: "Caminho do arquivo alvo." },
          docxPath: { type: "string", description: "Alias para filePath." },
          outputPath: { type: "string", description: "Caminho de saída do JSON." },
          compact: { type: "boolean", description: "Omite parágrafos/células vazias." },
          compareWithPath: { type: "string", description: "Documento base para Diff." },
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
        "- Próximo Passo: Gera minuta final e state/visao_auditoria_<stem>.md.",
      inputSchema: {
        type: "object",
        required: ["templatePath", "statePath", "outputPath"],
        properties: {
          templatePath: { type: "string", description: "Caminho do template .docx." },
          statePath: { type: "string", description: "Caminho do JSON de estado." },
          outputPath: { type: "string", description: "Caminho da minuta final." },
          autoInspect: { type: "boolean", description: "Gera visao_auditoria (padrão: true)." },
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
        },
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    {
      name: "fetch_pncp",
      description:
        "Baixa metadados e anexos de contratação no PNCP para inputs/pncp_<shortname>/ com descompactação e catalogação (IN 65/2021).\n" +
        "- Quando usar: Com identificador/URL PNCP (cases/<slug>/).\n" +
        "- Próximo Passo: Leia state/indice_pncp_<shortname>.md.",
      inputSchema: {
        type: "object",
        required: ["caseDir", "pncpIdOrUrl"],
        properties: {
          caseDir: { type: "string", description: "Diretório raiz do caso." },
          pncpIdOrUrl: { type: "string", description: "ID oficial ou URL PNCP." },
          shortname: { type: "string", description: "Apelido curto opcional." },
        },
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    {
      name: "search_pncp",
      description:
        "Busca textual multi-query ('|') no PNCP para editais de referência (IN 65/2021), acumulando resultados (fora de cases/, usa %TEMP%).\n" +
        "- Quando usar: Descobrir contratações similares.\n" +
        "- Próximo Passo: Leia state/pncp_search_results.md e chame fetch_pncp.",
      inputSchema: {
        type: "object",
        required: ["caseDir", "query"],
        properties: {
          caseDir: { type: "string", description: "Diretório raiz do caso." },
          query: { type: "string", description: "Termos de busca (aceita '|')." },
          status: { type: "string", enum: ["todas", "recebendo_proposta", "encerradas"], description: "Filtro de situação." },
          uf: { type: "string", description: "Filtro de UF." },
          modalidade: { type: "string", description: "Filtro de modalidade." },
          limit: { type: "number", description: "Máximo de resultados." },
        },
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    {
      name: "search_juris",
      description:
        "Busca multi-query (TCU, STJ, STF, TST, AGU, TCE/TCDF/TCM) com cache TTL 24h Live-First, Statutory Bridge, eficácia relacional AGU e triagem nativa (TST/AGU/TCU). Retorno <=8KB/<=1KB.\n" +
        "- Quando usar: Pesquisa jurídica neutra ou tática.\n" +
        "- Próximo Passo: Leia state/juris_search_results.md e chame fetch_juris.",
      inputSchema: {
        type: "object",
        required: ["query"],
        properties: {
          query: {
            type: "string",
            description: "Termos ou queries paralelas separadas por '|'.",
          },
          caseDir: {
            type: "string",
            description: "Diretório do caso (fora de cases/, usa %TEMP%).",
          },
          courts: {
            type: "array",
            items: { type: "string" },
            description:
              "Cortes opcionais (ex.: ['TCU', 'STJ', 'STF', 'TST', 'AGU', 'TCE-SP']). Padrão: TCU, STJ, STF.",
          },
          uf: {
            type: "string",
            description: "UF opcional (ex.: 'PA', 'CE', 'DF', 'SP', 'MG', 'PR') ou código subnacional.",
          },
          sphere: {
            type: "string",
            enum: ["STATE", "MUNICIPAL", "ALL"],
            description: "Esfera subnacional quando UF tem TCE+TCM (padrão: 'STATE').",
          },
          stance: {
            type: "string",
            enum: ["NEUTRAL", "DEFENSE", "ATTACK", "BOTH"],
            description: "Postura da pesquisa (padrão: 'NEUTRAL').",
          },
          regime: {
            type: "string",
            enum: ["AUTO", "13303", "14133", "BOTH"],
            description: "Regime jurídico / Statutory Bridge (padrão: 'AUTO').",
          },
          colegiado: {
            type: "string",
            description: "Filtro opcional de colegiado (ex.: 'Plenário', '1ª Câmara').",
          },
          limit: {
            type: "number",
            description: "Máximo de precedentes no ranking (padrão: 10).",
          },
          force_live: {
            type: "boolean",
            description: "Ignora circuit breaker e cache TTL 24h (janela 9s).",
          },
          triage_mode: {
            type: "string",
            enum: ["triaged", "raw", "compare"],
            description: "Modo de triagem nativa TST/AGU/TCU ('triaged'|'raw'|'compare').",
          },
          ...CLIENT_JURISDICTION_PROPERTIES,
        },
      },
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
    },
    {
      name: "fetch_juris",
      description:
        "Trava anti-alucinação e fatiador anatômico 6 Macro-Partes (1->6), autenticando na fonte (cache TTL 24h) com eficácia relacional AGU e gravando dossiê/inteiro teor. Retorno <=8KB/<=1KB.\n" +
        "- Quando usar: Autenticar e fatiar julgado antes de citá-lo.\n" +
        "- Próximo Passo: Leia o dossiê fatiado em state/.",
      inputSchema: {
        type: "object",
        required: ["acordaoIdOrUrl"],
        properties: {
          acordaoIdOrUrl: {
            type: "string",
            description: "ID oficial (ex.: 'Acórdão 1234/2024-TCU-Plenário', 'SUMULA-TCU-289', 'ON-AGU-050-2014') ou URL.",
          },
          caseDir: {
            type: "string",
            description: "Diretório do caso (fora de cases/, usa %TEMP%).",
          },
          shortname: {
            type: "string",
            description: "Apelido curto p/ dossiê e subpasta state/juris_<shortname>/.",
          },
          topicFilter: {
            type: "string",
            description: "Termos de tópico para filtragem cirúrgica do Dossiê.",
          },
          stance: {
            type: "string",
            enum: ["NEUTRAL", "DEFENSE", "ATTACK", "BOTH"],
            description: "Postura opcional para enquadramento (padrão: 'NEUTRAL').",
          },
          force_live: {
            type: "boolean",
            description: "Ignora fallback TTL 24h e consulta ao vivo (janela 9s).",
          },
          ...CLIENT_JURISDICTION_PROPERTIES,
        },
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    {
      name: "docgov_audit_contract_execution",
      description:
        "Auditoria contratual: aditivos (25%/50%), batimento quadripartite (ARP), reajustes (12m), PAS (LINDB Art. 22, glosa ANS), IN 65/2021 e álea.\n" +
        "- Quando usar: Fiscalizar aditivos, sobrepreço, reajustes, PAS ou reequilíbrio.\n" +
        "- Próximo Passo: Use inline_markdown ou read_file; <=8KB/<=880B.",
      inputSchema: {
        type: "object",
        properties: {
          contractJsonPath: {
            type: "string",
            description: "Caminho do JSON contratual/PAS.",
          },
          caseDir: {
            type: "string",
            description: "Diretório raiz do caso.",
          },
          outputDir: {
            type: "string",
            description: "Diretório de saída.",
          },
          auditType: {
            type: "string",
            enum: ["FULL", "ADDENDUM_LIMITS", "TRIPARTITE_MATCH", "READJUSTMENT", "PAS_SANCTIONS", "PRICE_BASKET"],
            description: "Foco da auditoria (padrão: FULL).",
          },
          compilationMode: {
            type: "string",
            enum: ["NONE", "PAS_NOTIFICATION", "SANCTION_DOSIMETRY_OPINION", "DOSIMETRY_OPINION", "BOTH"],
            description: "Modo documental OpenXML/PDF (padrão: NONE).",
          },
          outputFormat: {
            type: "string",
            enum: ["docx", "pdf", "both"],
            description: "Formato de saída (padrão: both).",
          },
        },
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    {
      name: "docgov_govern_arp",
      description:
        "Governança de ARP e adesões (caronas): livro-razão 50%/200%, compatibilidade federativa/TIC, vigência (12+12m) e notas DOCX/PDF.\n" +
        "- Quando usar: Instruir ou auditar adesões a ARP (Gerenciador/Carona).\n" +
        "- Próximo Passo: Use inline_markdown ou read_file em artifact_path; <=8KB/<=880B.",
      inputSchema: {
        type: "object",
        properties: {
          arpJsonPath: {
            type: "string",
            description: "Caminho do JSON da ARP/adesão.",
          },
          caseDir: {
            type: "string",
            description: "Diretório raiz do caso.",
          },
          outputDir: {
            type: "string",
            description: "Diretório de saída.",
          },
          compilationMode: {
            type: "string",
            enum: ["ARP_ADHESION_GRANT_NOTE", "ARP_ADVANTAGE_STUDY", "NONE"],
            description: "Modo documental OpenXML/PDF.",
          },
          outputFormat: {
            type: "string",
            enum: ["docx", "pdf", "both"],
            description: "Formato de saída (padrão: both).",
          },
        },
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    {
      name: "docgov_evaluate_bidding_proposals",
      description:
        "Julga propostas TIC (UST/HST/PF/SQUAD), inexequibilidade 75%/85%, ACT (Súm. 263), ILG/ILC/ISG, conluio, perícia 7 vetores e recursos.\n" +
        "- Quando usar: Julgar propostas, ACT e recursos TIC sem DEMO.\n" +
        "- Próximo Passo: Use inline_markdown ou read_file em artifact_path; <=8KB/<=880B.",
      inputSchema: {
        type: "object",
        properties: {
          proposalJsonPath: { type: "string", description: "Caminho do JSON da proposta." },
          bidding_json_path: { type: "string", description: "Alias para proposalJsonPath." },
          input_json_path: { type: "string", description: "Alias para proposalJsonPath." },
          biddingJsonPath: { type: "string", description: "Alias para proposalJsonPath." },
          outputDir: { type: "string", description: "Diretório de saída." },
          output_dir: { type: "string", description: "Alias para outputDir." },
          caseDir: { type: "string", description: "Diretório raiz do caso." },
          case_dir: { type: "string", description: "Alias para caseDir." },
          evaluationStance: {
            type: "string",
            enum: ["DEFENSE", "ATTACK"],
            description: "Postura (DEFENSE ou ATTACK).",
          },
          evaluation_stance: { type: "string", enum: ["DEFENSE", "ATTACK"], description: "Alias para evaluationStance." },
          compilationMode: {
            type: "string",
            enum: [
              "PROPOSAL_JUDGMENT_OPINION",
              "ACT_DILIGENCE_LETTER",
              "JUDGMENT_OPINION",
              "ACT_DILIGENCE_REPORT",
              "BOTH",
              "APPEAL_REASONS",
              "APPEAL_COUNTER_REASONS",
              "PREGOEIRO_DECISION",
              "APPEALS_BUNDLE",
              "ALL",
              "NONE",
            ],
            description: "Modo documental OpenXML/PDF.",
          },
          compilation_mode: { type: "string", description: "Alias para compilationMode." },
          outputFormat: { type: "string", enum: ["docx", "pdf", "both"], description: "Formato (docx, pdf ou both)." },
          output_format: { type: "string", enum: ["docx", "pdf", "both"], description: "Alias para outputFormat." },
        },
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    {
      name: "docgov_audit_direct_contracting",
      description:
        "Audita Contratação Direta: Inexigibilidade (Súm. 255, 3 NFs), Dispensa (anti-fracionamento UG/CATMAT) e Oportunidade Estatal (Art. 28 §3º II).\n" +
        "- Quando usar: Auditar processos de inexigibilidade, dispensa ou estatal.\n" +
        "- Próximo Passo: Use inline_markdown ou read_file em artifact_path; <=8KB/<=880B.",
      inputSchema: {
        type: "object",
        properties: {
          directContractingJsonPath: { type: "string", description: "Caminho do JSON da dispensa/inex." },
          direct_json_path: { type: "string", description: "Alias para directContractingJsonPath." },
          input_json_path: { type: "string", description: "Alias para directContractingJsonPath." },
          directJsonPath: { type: "string", description: "Alias para directContractingJsonPath." },
          outputDir: { type: "string", description: "Diretório de saída." },
          output_dir: { type: "string", description: "Alias para outputDir." },
          caseDir: { type: "string", description: "Diretório raiz do caso." },
          case_dir: { type: "string", description: "Alias para caseDir." },
          compilationMode: {
            type: "string",
            enum: ["DIRECT_CONTRACTING_OPINION", "NONE"],
            description: "Modo documental OpenXML/PDF.",
          },
          compilation_mode: { type: "string", description: "Alias para compilationMode." },
          outputFormat: { type: "string", enum: ["docx", "pdf", "both"], description: "Formato (docx, pdf ou both)." },
          output_format: { type: "string", enum: ["docx", "pdf", "both"], description: "Alias para outputFormat." },
        },
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    DEMO_REGIME_TOOL_DEFINITION,
    ENGINEERING_WORKS_TOOL_DEFINITION,
  ];
}
