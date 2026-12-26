// ============================================================================
// Definição MCP Pura (Zero Runtime Imports) — Tool #17 Ciclo de Vida Contratual
// Variante compacta travada (ADR-E02): 838 B -> audit = 12.673 | all = 24.612 chars
// ============================================================================

export const CONTRACT_LIFECYCLE_TOOL_DEFINITION = {
  name: "docgov_audit_contract_lifecycle",
  description:
    "Audita ciclo de vida contratual (módulo act_issuance): teto executado, vigência, CNPJ (DV/raiz), consórcio, lastro e modo declarativo.\n" +
    "- Quando usar: Validar substância de ACT antes de preencher template DOCX.\n" +
    "- Próximo Passo: Use inline_markdown ou read_file; <=8KB/<=1800B.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      lifecycle_json_path: {
        type: "string",
        description: "Caminho do JSON do ciclo de vida.",
      },
      workspace_dir: {
        type: "string",
        description: "Diretório de saída direto (não acrescenta /state).",
      },
      module: {
        type: "string",
        enum: ["act_issuance"],
        description: "Módulo de auditoria (extensível).",
      },
    },
    required: ["lifecycle_json_path", "workspace_dir"],
  },
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
  },
};
