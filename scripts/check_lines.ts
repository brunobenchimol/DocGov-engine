// ============================================================================
// Guard Duplo de Contexto (Lei 9 do Estatuto de Governança)
// docgov-engine — scripts/check_lines.ts
// Valida: linhas <= 500L | tamanho <= 43 KB (44.032 B); est_tokens é telemetria (--report).
// Suporta --report (tabela Pareto .ts + .md) e --root <dir> para testes.
// ============================================================================

import { join, relative, resolve } from "path";
import {
  collectFilesByExt,
  evaluateFileMetrics,
  formatParetoTable,
  LEGACY_CONTEXT_ALLOWLIST,
  MAX_BYTES,
  MAX_LINES,
  type FileGuardResult,
} from "./check_lines_helpers.ts";
import {
  parseDomainFlag,
  resolveDomainFiles,
  type DomainSlug,
} from "./domain_manifest.ts";
import { hasVerboseFlag } from "./cli_ux.ts";

export interface CliOptions {
  rootDir: string;
  targetArg: string;
  report: boolean;
  includeAll: boolean;
  verbose?: boolean;
  domains?: DomainSlug[] | null;
}

export function buildTargetDirsMap(rootDir: string): Record<string, string[]> {
  return {
    juris: [join(rootDir, "src", "tools", "juris")],
    core: [join(rootDir, "src", "core")],
    utils: [join(rootDir, "src", "utils")],
    pdf: [join(rootDir, "src", "utils", "pdf")],
    forensics: [join(rootDir, "src", "utils", "forensics")],
    contracts: [join(rootDir, "src", "contracts")],
    arp: [join(rootDir, "src", "arp")],
    bidding: [join(rootDir, "src", "bidding")],
    direct_contracting: [join(rootDir, "src", "direct_contracting")],
    demo_costs: [join(rootDir, "src", "demo_costs")],
    engineering: [join(rootDir, "src", "engineering")],
    cli: [join(rootDir, "src", "cli")],
    mcp: [join(rootDir, "src", "mcp")],
    parsers: [join(rootDir, "src", "parsers")],
    constants: [join(rootDir, "src", "constants")],
    types: [join(rootDir, "src", "types")],
    inspect: [join(rootDir, "src", "tools", "inspect")],
    openxml: [join(rootDir, "src", "tools", "openxml")],
    pncp: [join(rootDir, "src", "tools", "pncp")],
    audit: [join(rootDir, "src", "tools", "audit")],
    bootstrap: [join(rootDir, "src", "tools", "bootstrap")],
    test: [join(rootDir, "test")],
    tests_live: [join(rootDir, "tests_live")],
    scripts: [join(rootDir, "scripts")],
    all: [
      join(rootDir, "src"),
      join(rootDir, "test"),
      join(rootDir, "tests_live"),
      join(rootDir, "scripts"),
    ],
  };
}

export function parseCliArgs(argv: string[], defaultRootDir: string): CliOptions {
  let rootDir = defaultRootDir;
  let targetArg = "all";
  let report = false;
  let includeAll = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === "--report") {
      report = true;
    } else if (arg === "--all") {
      includeAll = true;
    } else if (arg === "--root" && i + 1 < argv.length) {
      rootDir = resolve(argv[++i]!);
    } else if (arg.startsWith("--root=")) {
      rootDir = resolve(arg.slice("--root=".length));
    } else if (arg === "--domain" && i + 1 < argv.length) {
      i++;
    } else if (arg.startsWith("--domain=")) {
      // processado via parseDomainFlag
    } else if (!arg.startsWith("-")) {
      targetArg = arg.toLowerCase();
    }
  }

  const domains = parseDomainFlag(argv);
  const verbose = hasVerboseFlag(argv);
  return { rootDir, targetArg, report, includeAll, verbose, domains };
}

export function auditWorkspace(
  options: CliOptions,
  allowlist: ReadonlySet<string> = LEGACY_CONTEXT_ALLOWLIST
): {
  auditDirs: string[];
  results: FileGuardResult[];
  failures: FileGuardResult[];
  warnings: FileGuardResult[];
} {
  const dirsMap = buildTargetDirsMap(options.rootDir);
  const useDomains = Boolean(options.domains && options.domains.length > 0);
  const auditDirs = useDomains
    ? options.domains!.map((d) => `domain:${d}`)
    : dirsMap[options.targetArg] || dirsMap.all!;

  const tsFiles: string[] = useDomains
    ? resolveDomainFiles(options.rootDir, options.domains!)
    : auditDirs.flatMap((dir) => collectFilesByExt(dir, ".ts", true));

  const results: FileGuardResult[] = tsFiles.map((file) =>
    evaluateFileMetrics(options.rootDir, file, "ts", allowlist)
  );

  if (options.report && !useDomains && options.targetArg === "all") {
    const mdFiles = [
      ...collectFilesByExt(options.rootDir, ".md", false),
      ...collectFilesByExt(join(options.rootDir, "docs"), ".md", true),
    ];
    for (const mdFile of mdFiles) {
      results.push(evaluateFileMetrics(options.rootDir, mdFile, "md", allowlist));
    }
  }

  const failures = results.filter((r) => r.status === "FAIL");
  const warnings = results.filter((r) => r.status === "WARN (LEGACY_ALLOWLIST)");

  return { auditDirs, results, failures, warnings };
}

function main(): void {
  const defaultRoot = join(import.meta.dir, "..");
  const opts = parseCliArgs(process.argv.slice(2), defaultRoot);
  const { auditDirs, results, failures, warnings } = auditWorkspace(opts);

  if (opts.report) {
    console.log(
      `Raio-X Pareto & Guard Duplo de Contexto (<= ${MAX_LINES}L | <= ${(MAX_BYTES / 1024).toFixed(0)} KB)\n`
    );
    console.log(formatParetoTable(results, opts.includeAll));
    console.log(
      `\nResumo: ${results.length} arquivos escaneados | FAIL=${failures.length} | WARN=${warnings.length}`
    );
    if (failures.length > 0) {
      for (const f of failures) {
        console.error(`❌ FAIL: ${f.file} (${f.reasons.join(", ")})`);
      }
      process.exit(1);
    }
    return;
  }

  const isVerbose = Boolean(opts.verbose);
  if (isVerbose || failures.length > 0 || warnings.length > 0) {
    console.log(
      `Guard Duplo de Contexto — Lei 9 (<= ${MAX_LINES}L | <= ${(MAX_BYTES / 1024).toFixed(0)} KB)\n` +
        `Diretórios auditados: ${auditDirs.map((d) => (d.startsWith("domain:") ? d : relative(opts.rootDir, d))).join(", ")}\n`
    );

    for (const r of results) {
      if (r.status === "FAIL") {
        console.error(
          `❌ VIOLAÇÃO DA LEI 9: ${r.file} (${r.lines}L | ${r.kb.toFixed(2)} KB | ${r.est_tokens} tok) [${r.reasons.join(", ")}]`
        );
      } else if (r.status === "WARN (LEGACY_ALLOWLIST)") {
        console.warn(
          `  ⚠️  ${r.file.padEnd(50)} : ${r.lines}L | ${r.kb.toFixed(2)} KB | ${r.est_tokens} tok [WARN (LEGACY_ALLOWLIST)]`
        );
      } else if (isVerbose) {
        console.log(
          `  ✅ ${r.file.padEnd(50)} : ${r.lines}L | ${r.kb.toFixed(2)} KB | ${r.est_tokens} tok`
        );
      }
    }
  }

  if (failures.length > 0) {
    console.error(
      `\n❌ Falha no Guard Duplo da Lei 9 (${failures.length} violação(ões)).`
    );
    process.exit(1);
  }

  console.log(
    `[PASS] check:lines (${results.length} .ts | FAIL=0 | WARN=${warnings.length} | <= ${MAX_LINES}L / ${(MAX_BYTES / 1024).toFixed(0)} KB)`
  );
}

if (import.meta.main) {
  main();
}
