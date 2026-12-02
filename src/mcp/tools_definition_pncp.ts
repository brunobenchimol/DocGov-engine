// ============================================================================
// Definições MCP — Domínio PNCP (fetch_pncp, search_pncp)
// ============================================================================

export const PNCP_TOOL_DEFINITIONS = [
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
];
