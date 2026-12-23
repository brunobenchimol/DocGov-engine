// ============================================================================
// Roteador Puro de Domínios MCP (--domain=all|docs|market|juris|audit)
// Zero imports estáticos de módulos de domínio ou I/O de runtime.
// ============================================================================

export type McpDomainSlug = "docs" | "market" | "juris" | "audit";

export const CANONICAL_MCP_DOMAINS: readonly McpDomainSlug[] = [
  "docs",
  "market",
  "juris",
  "audit",
];

export const MCP_SERVER_NAME_PREFIX = "docgov_engine";
export const DEFAULT_MCP_SERVER_NAME = "docgov_engine_all";

export interface McpDomainSelection {
  domains: McpDomainSlug[];
  isAll: boolean;
  serverName: string;
}

function isMcpDomainSlug(value: string): value is McpDomainSlug {
  return (CANONICAL_MCP_DOMAINS as readonly string[]).includes(value);
}

function formatInvalidDomainError(detail: string): Error {
  return new Error(
    `${detail} Valores aceitos para --domain: all, ${CANONICAL_MCP_DOMAINS.join(", ")} (CSV permitido, sem misturar 'all').`
  );
}

/**
 * Ordena e deduplica domínios segundo CANONICAL_MCP_DOMAINS.
 */
export function normalizeMcpDomains(
  domains: readonly McpDomainSlug[]
): McpDomainSlug[] {
  const active = new Set(domains);
  return CANONICAL_MCP_DOMAINS.filter((d) => active.has(d));
}

/**
 * Resolve o serverInfo.name determinístico:
 * - all (4 domínios) -> "docgov_engine_all"
 * - único           -> "docgov_engine_<slug>"
 * - CSV múltiplo    -> "docgov_engine_<s1>_<s2>" (ordem canônica)
 */
export function resolveServerInfoName(
  domains: readonly McpDomainSlug[]
): string {
  const ordered = normalizeMcpDomains(domains);
  if (ordered.length === CANONICAL_MCP_DOMAINS.length) {
    return DEFAULT_MCP_SERVER_NAME;
  }
  return `${MCP_SERVER_NAME_PREFIX}_${ordered.join("_")}`;
}

/**
 * Ativa attachMcpBgSyncLifecycle (STJ SQLite/CKAN) exclusivamente quando
 * o domínio `juris` (ou `all`) estiver ativo.
 */
export function isJurisBgSyncRequired(
  domains: readonly McpDomainSlug[]
): boolean {
  return domains.includes("juris");
}

/**
 * Faz o parse estrito da flag `--domain` (aceita `--domain=<v>` ou `--domain <v>`).
 * - Ausente ou `--domain=all` -> todos os 4 domínios, `serverName = "docgov_engine_all"`.
 * - Rejeita `core`, slugs inválidos, valor vazio, `--domain` sem valor e `all` misturado em CSV.
 */
export function parseMcpDomainSelection(
  argv: readonly string[]
): McpDomainSelection {
  let seen = false;
  let raw: string | null = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--domain") {
      seen = true;
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        throw formatInvalidDomainError("Flag --domain exige um valor.");
      }
      raw = next;
      i++;
    } else if (arg.startsWith("--domain=")) {
      seen = true;
      raw = arg.slice("--domain=".length);
    }
  }

  if (!seen || raw === null) {
    return {
      domains: [...CANONICAL_MCP_DOMAINS],
      isAll: true,
      serverName: DEFAULT_MCP_SERVER_NAME,
    };
  }

  const trimmed = raw.trim().toLowerCase();
  if (!trimmed) {
    throw formatInvalidDomainError("Flag --domain vazia.");
  }

  if (trimmed === "all") {
    return {
      domains: [...CANONICAL_MCP_DOMAINS],
      isAll: true,
      serverName: DEFAULT_MCP_SERVER_NAME,
    };
  }

  const parts = trimmed.split(",");
  const parsed: McpDomainSlug[] = [];
  for (const part of parts) {
    const slug = part.trim();
    if (!slug) {
      throw formatInvalidDomainError("Item vazio encontrado em --domain CSV.");
    }
    if (slug === "all") {
      throw formatInvalidDomainError(
        "Não é permitido misturar 'all' com outros domínios em --domain CSV."
      );
    }
    if (!isMcpDomainSlug(slug)) {
      throw formatInvalidDomainError(`Domínio inválido em --domain: "${slug}".`);
    }
    if (!parsed.includes(slug)) {
      parsed.push(slug);
    }
  }

  if (parsed.length === 0) {
    throw formatInvalidDomainError("Flag --domain sem domínios válidos.");
  }

  const ordered = normalizeMcpDomains(parsed);
  return {
    domains: ordered,
    isAll: ordered.length === CANONICAL_MCP_DOMAINS.length,
    serverName: resolveServerInfoName(ordered),
  };
}

/**
 * Remove flags `--domain` e `--domain=<v>` antes de repassar args à CLI legada.
 */
export function stripDomainFlags(argv: readonly string[]): string[] {
  const result: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--domain") {
      if (i + 1 < argv.length && !argv[i + 1]!.startsWith("--")) {
        i++;
      }
      continue;
    }
    if (arg.startsWith("--domain=")) {
      continue;
    }
    result.push(arg);
  }
  return result;
}
