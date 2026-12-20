// ============================================================================
// Definições MCP Puras — Domínio AUDIT (6 tools Gen5/Gen6, zero runtime imports)
// ============================================================================

import { ENGINEERING_WORKS_TOOL_DEFINITION } from "../engineering/tool_definition.ts";

export const DEMO_REGIME_TOOL_DEFINITION = {
  name: "docgov_audit_demo_regime",
  description:
    "Auditoria em centavos de planilhas DEMO (Módulos 1–6 IN 05/2017, CCT, RAT×FAP, APT, Gross-Up, EFD), m², Dec. 12.174/2024 e execução.\n" +
    "- Quando usar: Auditar planilhas de mão de obra exclusiva e sua execução.\n" +
    "- Próximo Passo: Use inline_markdown ou read_file; <=8KB/<=880B.",
  inputSchema: {
    type: "object",
    properties: {
      demoJsonPath: {
        type: "string",
        description: "Caminho do JSON DEMO.",
      },
      inputPath: {
        type: "string",
        description: "Alias ou JSON inline.",
      },
      workspaceDir: {
        type: "string",
        description: "Diretório de saída.",
      },
      workspace_dir: {
        type: "string",
        description: "Alias para workspaceDir.",
      },
      case_id: {
        type: "string",
        description: "ID do caso ou processo.",
      },
      contract_regime: {
        type: "string",
        enum: ["LEI_14133", "LEI_13303"],
        description: "Regime jurídico contratual.",
      },
      service_category: {
        type: "string",
        enum: ["LIMPEZA", "VIGILANCIA", "APOIO_ADMINISTRATIVO", "OUTROS_DEMO"],
        description: "Categoria do serviço DEMO.",
      },
      tax_regime: {
        type: "string",
        enum: ["LUCRO_REAL", "LUCRO_PRESUMIDO", "SIMPLES_NACIONAL"],
        description: "Regime tributário da licitante.",
      },
      simples_anexo_iv_compliant: {
        type: "boolean",
        description: "Simples Anexo IV c/ CPP 20%.",
      },
      module1_remuneration: {
        type: "object",
        description: "Módulo 1 (salário, CCT, LTCAT).",
      },
      module2_charges_benefits: {
        type: "object",
        description: "Módulo 2 (2.1, RAT×FAP, VT/VA).",
      },
      module3_termination: {
        type: "object",
        description: "Módulo 3 (API, FGTS, APT 1º ano).",
      },
      module4_replacement: {
        type: "object",
        description: "Módulo 4 (reposição de ausentes).",
      },
      module5_inputs: {
        type: "object",
        description: "Módulo 5 (uniformes, EPI, insumo).",
      },
      module6_indirect_profit_taxes: {
        type: "object",
        description: "Módulo 6 (indiretos, lucro, tributos).",
      },
      productivity_m2: {
        type: "object",
        description: "Produtividade m² (Anexo VI-B).",
      },
      decree_12174_compliance: {
        type: "object",
        description: "Conformidade Dec. 12.174/2024.",
      },
      execution_governance: {
        type: "object",
        description: "Execução (APT, Conta Vinc., Repact.).",
      },
      outputFormat: {
        type: "string",
        enum: ["docx", "pdf", "both"],
        description: "Formato do laudo (padrão: both).",
      },
    },
  },
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
  },
};

export const AUDIT_GEN5_TOOL_DEFINITIONS = [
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
];

export const AUDIT_GEN6_CORE_TOOL_DEFINITIONS = [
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
        bidding_json_path: { type: "string", description: "= proposalJsonPath" },
        input_json_path: { type: "string", description: "= proposalJsonPath" },
        biddingJsonPath: { type: "string", description: "= proposalJsonPath" },
        outputDir: { type: "string", description: "Diretório de saída." },
        output_dir: { type: "string", description: "= outputDir" },
        caseDir: { type: "string", description: "Diretório raiz do caso." },
        case_dir: { type: "string", description: "Alias: caseDir" },
        evaluationStance: {
          type: "string",
          enum: ["DEFENSE", "ATTACK"],
          description: "Postura (DEFENSE ou ATTACK).",
        },
        evaluation_stance: { type: "string", enum: ["DEFENSE", "ATTACK"], description: "= evaluationStance" },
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
        compilation_mode: { type: "string", description: "= compilationMode" },
        outputFormat: { type: "string", enum: ["docx", "pdf", "both"], description: "Formato (docx, pdf ou both)." },
        output_format: { type: "string", enum: ["docx", "pdf", "both"], description: "= outputFormat" },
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
        direct_json_path: { type: "string", description: "= directContractingJsonPath" },
        input_json_path: { type: "string", description: "= directContractingJsonPath" },
        directJsonPath: { type: "string", description: "= directContractingJsonPath" },
        outputDir: { type: "string", description: "Diretório de saída." },
        output_dir: { type: "string", description: "= outputDir" },
        caseDir: { type: "string", description: "Diretório raiz do caso." },
        case_dir: { type: "string", description: "Alias: caseDir" },
        compilationMode: {
          type: "string",
          enum: ["DIRECT_CONTRACTING_OPINION", "NONE"],
          description: "Modo documental OpenXML/PDF.",
        },
        compilation_mode: { type: "string", description: "= compilationMode" },
        outputFormat: { type: "string", enum: ["docx", "pdf", "both"], description: "Formato (docx, pdf ou both)." },
        output_format: { type: "string", enum: ["docx", "pdf", "both"], description: "= outputFormat" },
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
];

export const AUDIT_TOOL_DEFINITIONS = [
  ...AUDIT_GEN5_TOOL_DEFINITIONS,
  ...AUDIT_GEN6_CORE_TOOL_DEFINITIONS,
  DEMO_REGIME_TOOL_DEFINITION,
  ENGINEERING_WORKS_TOOL_DEFINITION,
];
