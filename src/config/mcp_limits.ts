// ============================================================================
// Configuração Centralizada de Limites MCP Bimodais (Lei 2 Bimodal — v1.7.5)
// ============================================================================

export const DEFAULT_MCP_INLINE_MAX_BYTES = 8192;
export const DEFAULT_MCP_POINTER_MAX_BYTES = 2048;
export const DEFAULT_MCP_POINTER_SAFE_MARGIN_BYTES = 1800;
export const DEFAULT_MCP_SUMMARY_MAX_BYTES = 1024;
export const DEFAULT_MCP_SUMMARY_SAFE_MARGIN_BYTES = 960;

/**
 * Tetos ADR-E02 para o tamanho serializado de `tools/list` (`JSON.stringify(tools).length`).
 * Os tetos por domínio controlam o crescimento isolado; `MCP_ALL_TOOLS_LIST_MAX_CHARS`
 * mantém o agregado `--domain=all` abaixo do gatilho `Lazy` do host.
 */
export const MCP_DOMAIN_TOOLS_LIST_MAX_CHARS = {
  docs: 8_000,
  market: 4_000,
  juris: 4_500,
  audit: 16_500,
} as const;

export const MCP_ALL_TOOLS_LIST_MAX_CHARS = 30_000;

export const MCP_INLINE_HINT =
  "INLINE_INTEGRAL: usar inline_markdown; nao chamar read_file.";
export const MCP_POINTER_HINT =
  "LER_DISCO: chamar read_file em artifact_path.";

function parsePositiveIntEnv(
  rawValue: string | undefined,
  fallback: number
): number {
  if (!rawValue) return fallback;
  const parsed = Number(rawValue.trim());
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.floor(parsed);
}

/**
 * Lê dinamicamente o teto INLINE (bytes UTF-8 sobre o payload JSON final serializado).
 */
export function getMcpInlineMaxBytes(): number {
  return parsePositiveIntEnv(
    process.env.MCP_INLINE_MAX_BYTES,
    DEFAULT_MCP_INLINE_MAX_BYTES
  );
}

/**
 * Lê dinamicamente o sub-teto POINTER (bytes UTF-8 do envelope compacto).
 */
export function getMcpPointerMaxBytes(): number {
  return parsePositiveIntEnv(
    process.env.MCP_POINTER_MAX_BYTES,
    DEFAULT_MCP_POINTER_MAX_BYTES
  );
}

/**
 * Teto canônico SUMMARY (< 1024 B UTF-8) dos compiladores binários (Lei 2).
 */
export function getMcpSummaryMaxBytes(): number {
  return DEFAULT_MCP_SUMMARY_MAX_BYTES;
}
