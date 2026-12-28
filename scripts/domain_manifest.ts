// ============================================================================
// Manifesto Canônico de Domínios (SSOT) — docgov-engine v2.0.0 (Onda A1)
// Mapeia src/, test/, tests_live/ e smokes nos 5 buckets: docs, market, juris, audit, core.
// ============================================================================

import { existsSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { collectFilesByExt } from "./check_lines_helpers.ts";

export type DomainSlug = "docs" | "market" | "juris" | "audit" | "core";

export type DomainSmokeKind =
  | "fixture"
  | "pncp-help"
  | "juris-probe-help"
  | "audit-cli"
  | "core-cli";

export interface DomainEntry {
  slug: DomainSlug;
  /** Prefixos POSIX em src/ (arquivos exatos ou diretórios terminados em '/'). */
  srcPaths: readonly string[];
  /** Diretórios em test/ pertencentes ao domínio. */
  testPaths: readonly string[];
  /** Suítes live em tests_live/ associadas ao domínio. */
  liveSuites: readonly string[];
  /** Tipos de smoke executados por scripts/run_domain_smoke.ts. */
  smokeKinds: readonly DomainSmokeKind[];
}

export interface CrossDomainEdgeAllowance {
  from: string;
  to: string;
  reason: string;
}

export const ALL_DOMAINS: readonly DomainSlug[] = [
  "docs",
  "market",
  "juris",
  "audit",
  "core",
];

export const FULL_RUN_TRIGGER_PATHS: readonly string[] = [
  "src/index.ts",
  "src/bin.ts",
  "src/cli/index.ts",
  "src/cli/help.ts",
  "src/cli/connectors_cli.ts",
  "src/cli/docs_cli_flags.ts",
  "src/config/",
  "src/constants/",
  "src/shared/",
  "src/types/",
  "src/core/updater.ts",
  "src/core/updater_crypto_and_env.ts",
  "src/mcp/server.ts",
  "src/mcp/domain_router.ts",
  "src/mcp/domain_loaders.ts",
  "src/mcp/spec.ts",
  "src/mcp/spec_exporter.ts",
  "src/mcp/tool_dispatchers.ts",
  "src/mcp/tools_definition.ts",
  "src/mcp/spec/header.ts",
  "src/utils/",
  "test/core/",
  "test/helpers/",
  "scripts/",
  "package.json",
  "bun.lock",
  "tsconfig.json",
  "bunfig.toml",
  ".github/workflows/",
];

export const ALLOWED_CROSS_DOMAIN_RUNTIME_EDGES: readonly CrossDomainEdgeAllowance[] = [];

export const DOMAIN_MANIFEST: Record<DomainSlug, DomainEntry> = {
  docs: {
    slug: "docs",
    srcPaths: [
      "src/tools/inspect.ts",
      "src/tools/bootstrap.ts",
      "src/tools/build_template.ts",
      "src/tools/fill_template.ts",
      "src/tools/audit.ts",
      "src/tools/technical_note.ts",
      "src/tools/inspect/",
      "src/tools/bootstrap/",
      "src/tools/openxml/",
      "src/tools/audit/",
      "src/core/budget_auditor.ts",
      "src/core/budget_pdf_scanner.ts",
      "src/core/cartography.ts",
      "src/core/cartography_heading_filters.ts",
      "src/core/cartography_headings.ts",
      "src/core/cartography_hotspots_budget.ts",
      "src/core/cartography_markdown.ts",
      "src/core/cartography_rules.ts",
      "src/core/manifest.ts",
      "src/core/ocr.ts",
      "src/core/registry.ts",
      "src/core/structural_diff.ts",
      "src/core/structure_fingerprint.ts",
      "src/core/token_lcs_diff.ts",
      "src/parsers/",
      "src/mcp/spec/docx.ts",
      "src/mcp/tools_definition_docs.ts",
    ],
    testPaths: ["test/docs"],
    liveSuites: [],
    smokeKinds: ["fixture"],
  },
  market: {
    slug: "market",
    srcPaths: [
      "src/tools/pncp.ts",
      "src/tools/pncp/",
      "src/mcp/tools_definition_pncp.ts",
      "src/mcp/spec/pncp.ts",
    ],
    testPaths: ["test/market"],
    liveSuites: ["tests_live/pncp_api.live.ts"],
    smokeKinds: ["pncp-help"],
  },
  juris: {
    slug: "juris",
    srcPaths: [
      "src/tools/juris/",
      "src/mcp/tools_definition_juris.ts",
      "src/mcp/stj_bg_sync.ts",
      "src/mcp/spec/juris.ts",
    ],
    testPaths: ["test/juris"],
    liveSuites: ["tests_live/juris_api.live.ts"],
    smokeKinds: ["juris-probe-help"],
  },
  audit: {
    slug: "audit",
    srcPaths: [
      "src/arp/",
      "src/bidding/",
      "src/contract_lifecycle/",
      "src/contracts/",
      "src/demo_costs/",
      "src/direct_contracting/",
      "src/engineering/",
      "src/cli/contracts_cli.ts",
      "src/utils/forensics/",
      "src/mcp/spec/audit_gen5.ts",
      "src/mcp/spec/audit_gen6.ts",
      "src/mcp/spec/audit_lifecycle.ts",
      "src/mcp/tools_definition_audit.ts",
    ],
    testPaths: ["test/audit"],
    liveSuites: [],
    smokeKinds: ["audit-cli"],
  },
  core: {
    slug: "core",
    srcPaths: [
      "src/index.ts",
      "src/bin.ts",
      "src/cli/index.ts",
      "src/cli/help.ts",
      "src/cli/connectors_cli.ts",
      "src/cli/docs_cli_flags.ts",
      "src/config/",
      "src/constants/",
      "src/shared/",
      "src/types/",
      "src/core/updater.ts",
      "src/core/updater_crypto_and_env.ts",
      "src/mcp/server.ts",
      "src/mcp/domain_router.ts",
      "src/mcp/domain_loaders.ts",
      "src/mcp/spec.ts",
      "src/mcp/spec_exporter.ts",
      "src/mcp/tool_dispatchers.ts",
      "src/mcp/tools_definition.ts",
      "src/mcp/spec/header.ts",
      "src/utils/",
    ],
    testPaths: ["test/core"],
    liveSuites: ["tests_live/github_updater.live.ts"],
    smokeKinds: ["core-cli"],
  },
};

export function isDomainSlug(value: string): value is DomainSlug {
  return (ALL_DOMAINS as readonly string[]).includes(value);
}

/**
 * Faz o parse de `--domain=docs,audit` ou `--domain juris`.
 * Retorna `null` quando a flag não está presente (execução integral).
 */
export function parseDomainFlag(argv: readonly string[]): DomainSlug[] | null {
  let raw: string | null = null;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--domain" && i + 1 < argv.length) {
      raw = argv[++i]!;
    } else if (arg.startsWith("--domain=")) {
      raw = arg.slice("--domain=".length);
    }
  }
  if (raw === null) return null;

  const trimmed = raw.trim().toLowerCase();
  if (!trimmed || trimmed === "all") return [...ALL_DOMAINS];

  const slugs: DomainSlug[] = [];
  for (const part of trimmed.split(",")) {
    const s = part.trim();
    if (!s) continue;
    if (!isDomainSlug(s)) {
      throw new Error(
        `Domínio inválido em --domain: "${s}". Valores aceitos: ${ALL_DOMAINS.join(", ")} (ou "all").`
      );
    }
    if (!slugs.includes(s)) slugs.push(s);
  }
  if (slugs.length === 0) {
    throw new Error(
      `Flag --domain vazia. Valores aceitos: ${ALL_DOMAINS.join(", ")} (ou "all").`
    );
  }
  return slugs;
}

function matchesPrefix(relPosix: string, entry: string): boolean {
  return entry.endsWith("/") ? relPosix.startsWith(entry) : relPosix === entry;
}

export function classifyRepoPath(relPath: string): DomainSlug | null {
  const norm = relPath.replace(/\\/g, "/").replace(/^\.\//, "");
  for (const slug of ALL_DOMAINS) {
    const entry = DOMAIN_MANIFEST[slug];
    if (entry.srcPaths.some((p) => matchesPrefix(norm, p))) return slug;
    if (entry.testPaths.some((p) => norm === p || norm.startsWith(`${p}/`))) {
      return slug;
    }
    if (entry.liveSuites.some((p) => norm === p)) return slug;
  }
  if (norm.startsWith("scripts/")) return "core";
  return null;
}

export function classifySrcFile(relPath: string): DomainSlug | null {
  const norm = relPath.replace(/\\/g, "/").replace(/^\.\//, "");
  for (const slug of ALL_DOMAINS) {
    if (DOMAIN_MANIFEST[slug].srcPaths.some((p) => matchesPrefix(norm, p))) {
      return slug;
    }
  }
  return null;
}

export function resolveDomainTestPaths(domains: readonly DomainSlug[]): string[] {
  const paths: string[] = [];
  for (const d of domains) {
    for (const p of DOMAIN_MANIFEST[d].testPaths) {
      if (!paths.includes(p)) paths.push(p);
    }
  }
  return paths;
}

export function resolveDomainFiles(
  rootDir: string,
  domains: readonly DomainSlug[]
): string[] {
  const seen = new Set<string>();
  const collected: string[] = [];

  const addFile = (abs: string) => {
    const key = relative(rootDir, abs).replace(/\\/g, "/");
    if (!seen.has(key)) {
      seen.add(key);
      collected.push(abs);
    }
  };

  for (const d of domains) {
    const entry = DOMAIN_MANIFEST[d];
    for (const p of [...entry.srcPaths, ...entry.testPaths, ...entry.liveSuites]) {
      const abs = join(rootDir, p);
      if (!existsSync(abs)) continue;
      if (statSync(abs).isDirectory()) {
        for (const f of collectFilesByExt(abs, ".ts", true)) addFile(f);
      } else if (abs.endsWith(".ts")) {
        addFile(abs);
      }
    }
    if (d === "core") {
      for (const f of collectFilesByExt(join(rootDir, "scripts"), ".ts", true)) {
        addFile(f);
      }
    }
  }

  return collected.sort((a, b) => a.localeCompare(b));
}
