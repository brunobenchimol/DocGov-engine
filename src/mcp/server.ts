// ============================================================================
// Servidor MCP JSON-RPC 2.0 sobre stdio (Isolado por --domain + Lazy import())
// ZERO imports estáticos de módulos de domínio ou stj_bg_sync.ts.
// ============================================================================

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  ListPromptsRequestSchema,
  GetPromptRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import {
  VERSION,
  DOCX_ENGINE_INSTRUCTIONS,
  DOCX_WORKFLOW_GUIDE_TEXT,
} from "../constants/index.ts";
import { flushPendingWrites } from "../utils/fs_safe_io.ts";
import {
  CANONICAL_MCP_DOMAINS,
  isJurisBgSyncRequired,
  normalizeMcpDomains,
  resolveServerInfoName,
  type McpDomainSlug,
} from "./domain_router.ts";
import {
  dispatchDomainToolCall,
  loadDomainToolDefinitions,
} from "./domain_loaders.ts";
import { getMcpPromptsDefinition } from "./tools_definition.ts";

export {
  getMcpPromptsDefinition,
  getMcpToolsDefinition,
} from "./tools_definition.ts";

export interface RunMcpServerOptions {
  domains?: readonly McpDomainSlug[];
}

let shutdownHooksRegistered = false;
let activeSessionTeardown: ((exitAfterFlush: boolean) => void) | null = null;

function registerGracefulShutdownHooks(): void {
  if (shutdownHooksRegistered) return;
  shutdownHooksRegistered = true;

  const invoke = (exitAfterFlush: boolean) => {
    if (activeSessionTeardown) {
      activeSessionTeardown(exitAfterFlush);
      return;
    }
    const p = flushPendingWrites();
    if (exitAfterFlush) void p.finally(() => process.exit(0));
  };

  process.stdin.once("end", () => invoke(false));
  process.stdin.once("close", () => invoke(false));
  process.once("SIGTERM", () => invoke(true));
  process.once("SIGINT", () => invoke(true));
}

export async function runMcpServer(options: RunMcpServerOptions = {}) {
  const activeDomains = options.domains
    ? normalizeMcpDomains(options.domains)
    : [...CANONICAL_MCP_DOMAINS];
  const serverName = resolveServerInfoName(activeDomains);

  const server = new Server(
    { name: serverName, version: VERSION },
    {
      capabilities: {
        tools: {},
        prompts: {},
      },
      instructions: DOCX_ENGINE_INSTRUCTIONS,
    }
  );

  server.setRequestHandler(ListPromptsRequestSchema, async () => {
    return {
      prompts: getMcpPromptsDefinition(),
    };
  });

  server.setRequestHandler(GetPromptRequestSchema, async (request) => {
    const promptName = request.params.name;
    if (promptName === "docx_workflow_guide") {
      return {
        description: "Guia Canônico do Ciclo de Vida docgov-engine",
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: DOCX_WORKFLOW_GUIDE_TEXT,
            },
          },
        ],
      };
    }
    throw new Error(`Prompt desconhecido: ${promptName}`);
  });

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    return {
      tools: await loadDomainToolDefinitions(activeDomains),
    };
  });

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    return await handleCallToolRequest(request as any, activeDomains);
  });

  // Ativa background sync STJ (SQLite/CKAN) exclusivamente em `juris` ou `all`.
  let teardownSession: (exitAfterFlush: boolean) => void = (exitAfterFlush) => {
    const p = flushPendingWrites();
    if (exitAfterFlush) void p.finally(() => process.exit(0));
  };
  if (isJurisBgSyncRequired(activeDomains)) {
    const { attachMcpBgSyncLifecycle } = await import("./stj_bg_sync.ts");
    teardownSession = attachMcpBgSyncLifecycle(server);
  }
  activeSessionTeardown = teardownSession;

  registerGracefulShutdownHooks();

  const transport = new StdioServerTransport();
  const prevOnClose = transport.onclose;
  transport.onclose = () => {
    teardownSession(false);
    if (prevOnClose) prevOnClose();
  };
  await server.connect(transport);
}

export async function handleCallToolRequest(
  request: {
    params: { name: string; arguments?: Record<string, any> };
  },
  activeDomains: readonly McpDomainSlug[] = CANONICAL_MCP_DOMAINS
) {
  const toolName = request.params.name;

  try {
    const response = await dispatchDomainToolCall(
      toolName,
      request.params.arguments || {},
      activeDomains
    );
    if (response) {
      return response;
    }
  } catch (err: any) {
    return {
      isError: true,
      content: [
        {
          type: "text",
          text: `Falha ao executar ${toolName}: ${err.message}`,
        },
      ],
    };
  }

  throw new Error(`Ferramenta desconhecida: ${toolName}`);
}

export async function handleCallTool(
  toolName: string,
  toolArgs: Record<string, any> = {},
  activeDomains: readonly McpDomainSlug[] = CANONICAL_MCP_DOMAINS
) {
  return handleCallToolRequest(
    { params: { name: toolName, arguments: toolArgs } },
    activeDomains
  );
}
