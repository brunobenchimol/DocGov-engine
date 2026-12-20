// ============================================================================
// Agregador Síncrono Leve de Definições e Prompts MCP (16 Tools)
// Consome apenas módulos puros de definição por domínio (zero runtime imports).
// ============================================================================

import { DOCS_TOOL_DEFINITIONS } from "./tools_definition_docs.ts";
import { PNCP_TOOL_DEFINITIONS } from "./tools_definition_pncp.ts";
import { JURIS_TOOL_DEFINITIONS } from "./tools_definition_juris.ts";
import { AUDIT_TOOL_DEFINITIONS } from "./tools_definition_audit.ts";

export {
  DOCS_TOOL_DEFINITIONS,
  PNCP_TOOL_DEFINITIONS,
  JURIS_TOOL_DEFINITIONS,
  AUDIT_TOOL_DEFINITIONS,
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
    ...DOCS_TOOL_DEFINITIONS,
    ...PNCP_TOOL_DEFINITIONS,
    ...JURIS_TOOL_DEFINITIONS,
    ...AUDIT_TOOL_DEFINITIONS,
  ];
}
