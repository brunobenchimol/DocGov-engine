// ============================================================================
// Definições MCP — Domínio JURIS (search_juris, fetch_juris)
// ============================================================================

const CLIENT_JURISDICTION_PROPERTIES = {
  client_sphere: {
    type: "string",
    enum: ["FEDERAL", "ESTADUAL", "DISTRITAL", "MUNICIPAL", "NAO_INFORMADA"],
    description: "Esfera do cliente p/ AGU.",
  },
  client_regime: {
    type: "string",
    enum: ["DIREITO_PUBLICO", "ESTATAL_13303", "NAO_INFORMADO"],
    description: "Regime do cliente p/ AGU.",
  },
};

export const JURIS_TOOL_DEFINITIONS = [
  {
    name: "search_juris",
    description:
      "Busca multi-query (TCU, STJ, STF, TST, AGU, TCE/TCDF/TCM) com cache TTL 24h Live-First, Statutory Bridge, eficácia relacional AGU e triagem nativa (TST/AGU/TCU/STF/STJ/TCEs/TCDF). Retorno <=8KB/<=1KB.\n" +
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
          description: "UF opcional ('PA','CE','DF','SP','MG','PR') ou estadual/distrital/municipal.",
        },
        sphere: {
          type: "string",
          enum: ["STATE", "MUNICIPAL", "ALL"],
          description: "Esfera estadual/distrital/municipal (padrão: 'STATE').",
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
          description: "Triagem TST/AGU/TCU/STF/STJ/TCEs/TCDF.",
        },
        ...CLIENT_JURISDICTION_PROPERTIES,
      },
    },
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  },
  {
    name: "fetch_juris",
    description:
      "Trava anti-alucinação e fatiador 6 Macro-Partes (1->6) com cache TTL 24h, eficácia AGU e dossiê em state/. Retorno <=8KB/<=1KB.\n" +
      "- Quando usar: Autenticar e fatiar julgado antes de citá-lo.\n" +
      "- Próximo Passo: Leia o dossiê em state/.",
    inputSchema: {
      type: "object",
      required: ["acordaoIdOrUrl"],
      properties: {
        acordaoIdOrUrl: {
          type: "string",
          description: "ID oficial ('Acórdão 1234/2024-TCU-Plenário', 'STJ-123', 'SUMULA-TCU-289') ou URL.",
        },
        court: {
          type: "string",
          description: "Tribunal alvo (ex.: 'STF','STJ','TCU').",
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
        colegiado: {
          type: "string",
          description: "Colegiado alvo (Sniper).",
        },
        date_hint: {
          type: "string",
          description: "Data/ano alvo (YYYY ou YYYY-MM-DD).",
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
];
