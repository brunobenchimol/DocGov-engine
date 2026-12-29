// Gate Runner Determinístico de Release (release:verify / --fast / --verbose / spinner TTY)
import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { tmpdir } from "os";
import { extname, join, resolve } from "path";
import { auditWorkspace } from "./check_lines.ts";
import { createCliSpinner, hasVerboseFlag, resolveBunBin, resolveGitBin, tailLines, writeFailLog } from "./cli_ux.ts";
import { collectRepoProbe, INSTRUCTIONS_MAX_BYTES, probeLocalBinary } from "./repo_probe.ts";
import { parseDomainFlag, resolveDomainTestPaths, type DomainSlug } from "./domain_manifest.ts";
import {
  MCP_ALL_TOOLS_LIST_MAX_CHARS,
  MCP_DOMAIN_TOOLS_LIST_MAX_CHARS,
} from "../src/config/mcp_limits.ts";
import {
  AUDIT_TOOL_DEFINITIONS,
  getMcpToolsDefinition,
  JURIS_TOOL_DEFINITIONS,
  PNCP_TOOL_DEFINITIONS,
} from "../src/mcp/tools_definition.ts";
import { DOCS_TOOL_DEFINITIONS } from "../src/mcp/tools_definition_docs.ts";

export interface VerifyOptions {
  rootDir: string;
  fast: boolean;
  verbose: boolean;
  strictGit: boolean;
  toolsOnly: boolean;
  breakdown: boolean;
  domains?: DomainSlug[] | null;
}
export interface PathLeakHit { file: string; line: number; label: string; snippet: string; }
export interface GateOutcome { gate: string; ok: boolean; metric: string; detail?: string; logPath?: string; }
export interface DomainToolsBudget {
  slug: "docs" | "market" | "juris" | "audit";
  count: number;
  chars: number;
  limit: number;
}
export interface ToolsListBudgetReport {
  ok: boolean;
  allCount: number;
  allChars: number;
  allLimit: number;
  docsCount: number;
  docsChars: number;
  docsLimit: number;
  domains: Record<"docs" | "market" | "juris" | "audit", DomainToolsBudget>;
  metric: string;
  violations: string[];
}
export interface ReturnTicketContext {
  head: string; branch: string; gitClean: boolean; gitDirtyCount: number;
  pkgVersion: string; metaVersion: string; agentsLines: number; agentsBytes: number;
  instructionsBytes: number; mcpToolsCount: number; toolsListChars: number;
  docsToolsCount?: number; docsToolsListChars?: number; toolsListSummary?: string;
  checkLinesMetric: string; testsMetric: string; smokeMetric: string; pathLeakMetric: string;
}

export function evaluateToolsListBudget(params?: {
  allTools?: readonly unknown[];
  domainTools?: Partial<Record<"docs" | "market" | "juris" | "audit", readonly unknown[]>>;
  allLimit?: number;
  domainLimits?: Partial<Record<"docs" | "market" | "juris" | "audit", number>>;
}): ToolsListBudgetReport {
  const allTools = params?.allTools ?? getMcpToolsDefinition();
  const docsTools = params?.domainTools?.docs ?? DOCS_TOOL_DEFINITIONS;
  const marketTools = params?.domainTools?.market ?? PNCP_TOOL_DEFINITIONS;
  const jurisTools = params?.domainTools?.juris ?? JURIS_TOOL_DEFINITIONS;
  const auditTools = params?.domainTools?.audit ?? AUDIT_TOOL_DEFINITIONS;
  const allLimit = params?.allLimit ?? MCP_ALL_TOOLS_LIST_MAX_CHARS;
  const limits = {
    docs: params?.domainLimits?.docs ?? MCP_DOMAIN_TOOLS_LIST_MAX_CHARS.docs,
    market: params?.domainLimits?.market ?? MCP_DOMAIN_TOOLS_LIST_MAX_CHARS.market,
    juris: params?.domainLimits?.juris ?? MCP_DOMAIN_TOOLS_LIST_MAX_CHARS.juris,
    audit: params?.domainLimits?.audit ?? MCP_DOMAIN_TOOLS_LIST_MAX_CHARS.audit,
  };
  const makeEntry = (
    slug: "docs" | "market" | "juris" | "audit",
    list: readonly unknown[],
    limit: number
  ): DomainToolsBudget => ({
    slug,
    count: list.length,
    chars: JSON.stringify(list).length,
    limit,
  });
  const domains = {
    docs: makeEntry("docs", docsTools, limits.docs),
    market: makeEntry("market", marketTools, limits.market),
    juris: makeEntry("juris", jurisTools, limits.juris),
    audit: makeEntry("audit", auditTools, limits.audit),
  };
  const allChars = JSON.stringify(allTools).length;
  const violations: string[] = [];
  if (allChars > allLimit) violations.push(`all=${allChars} > ${allLimit} (ADR-E02)`);
  for (const key of ["docs", "market", "juris", "audit"] as const) {
    const d = domains[key];
    if (d.chars > d.limit) violations.push(`${d.slug}=${d.chars} > ${d.limit} (ADR-E02)`);
  }
  const metric =
    `all=${allChars} [${allTools.length} tools]` +
    ` | docs=${domains.docs.chars} [${domains.docs.count} tools]` +
    ` | market=${domains.market.chars} [${domains.market.count}]` +
    ` | juris=${domains.juris.chars} [${domains.juris.count}]` +
    ` | audit=${domains.audit.chars} [${domains.audit.count}]`;
  return {
    ok: violations.length === 0,
    allCount: allTools.length,
    allChars,
    allLimit,
    docsCount: domains.docs.count,
    docsChars: domains.docs.chars,
    docsLimit: domains.docs.limit,
    domains,
    metric,
    violations,
  };
}

const IGNORED_PREFIXES = ["bin/", "node_modules/", ".git/"];
const BINARY_EXTS = new Set([".exe", ".bin", ".pdf", ".docx", ".xlsx", ".zip", ".png", ".jpg", ".jpeg", ".gif", ".wasm"]);

// Tokens construídos de forma neutra para evitar falso positivo no próprio scanner.
const PATH_LEAK_RULES: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: "win_users_bs", regex: new RegExp("[A-Za-z]:\\\\" + "Users\\\\", "i") },
  { label: "win_users_fs", regex: new RegExp("[A-Za-z]:/" + "Users/", "i") },
  { label: "linux_home", regex: new RegExp("/ho" + "me/[a-zA-Z0-9._-]+/") },
  { label: "wsl_users", regex: new RegExp("/mn" + "t/[a-z]/Us" + "ers/", "i") },
  { label: "cloud_drive", regex: new RegExp("Meu" + " Drive", "i") },
];

export function parseVerifyArgs(argv: string[], defaultRoot: string): VerifyOptions {
  let rootDir = defaultRoot;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--root" && i + 1 < argv.length) rootDir = resolve(argv[++i]!);
    else if (a.startsWith("--root=")) rootDir = resolve(a.slice("--root=".length));
  }
  return {
    rootDir,
    fast: argv.includes("--fast"),
    verbose: hasVerboseFlag(argv),
    strictGit: argv.includes("--strict-git"),
    toolsOnly: argv.includes("--tools-only"),
    breakdown: argv.includes("--breakdown"),
    domains: parseDomainFlag(argv),
  };
}

export function formatToolsListBreakdown(
  filterDomains?: readonly DomainSlug[] | null
): string {
  const domainLists: ReadonlyArray<{
    slug: "docs" | "market" | "juris" | "audit";
    tools: readonly unknown[];
    limit: number;
  }> = [
    { slug: "docs", tools: DOCS_TOOL_DEFINITIONS, limit: MCP_DOMAIN_TOOLS_LIST_MAX_CHARS.docs },
    { slug: "market", tools: PNCP_TOOL_DEFINITIONS, limit: MCP_DOMAIN_TOOLS_LIST_MAX_CHARS.market },
    { slug: "juris", tools: JURIS_TOOL_DEFINITIONS, limit: MCP_DOMAIN_TOOLS_LIST_MAX_CHARS.juris },
    { slug: "audit", tools: AUDIT_TOOL_DEFINITIONS, limit: MCP_DOMAIN_TOOLS_LIST_MAX_CHARS.audit },
  ];
  const active =
    filterDomains && filterDomains.length > 0
      ? domainLists.filter((d) => filterDomains.includes(d.slug))
      : domainLists;
  const lines: string[] = [];
  for (const d of active) {
    const total = JSON.stringify(d.tools).length;
    const pct = ((total / d.limit) * 100).toFixed(1);
    lines.push(`[${d.slug}] ${total}/${d.limit} chars (${pct}%) — ${d.tools.length} tool(s)`);
    const rows = d.tools
      .map((t) => ({
        name: String((t as { name?: string }).name ?? "?"),
        chars: JSON.stringify(t).length,
      }))
      .sort((a, b) => b.chars - a.chars);
    for (const r of rows) {
      const share = ((r.chars / d.limit) * 100).toFixed(1);
      lines.push(`  - ${r.name}: ${r.chars} chars (${share}% do teto ${d.slug})`);
    }
  }
  return lines.join("\n");
}

function isIgnoredPath(relPath: string): boolean {
  const norm = relPath.replace(/\\/g, "/");
  return IGNORED_PREFIXES.some((p) => norm.startsWith(p)) || BINARY_EXTS.has(extname(norm).toLowerCase());
}

export function scanTextForPathLeaks(file: string, content: string): PathLeakHit[] {
  if (isIgnoredPath(file)) return [];
  const hits: PathLeakHit[] = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    for (const rule of PATH_LEAK_RULES) {
      if (rule.regex.test(lines[i]!)) {
        hits.push({ file, line: i + 1, label: rule.label, snippet: lines[i]!.trim().slice(0, 100) });
      }
    }
  }
  return hits;
}

export function scanAddedDiffForPathLeaks(diffText: string): PathLeakHit[] {
  const hits: PathLeakHit[] = [];
  let currentFile = "";
  let lineNo = 0;
  for (const raw of diffText.split(/\r?\n/)) {
    if (raw.startsWith("+++ b/")) { currentFile = raw.slice(6).trim(); continue; }
    const hunk = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) { lineNo = Number(hunk[1]) - 1; continue; }
    if (!currentFile || isIgnoredPath(currentFile)) continue;
    if (raw.startsWith("+") && !raw.startsWith("+++")) {
      lineNo++;
      const added = raw.slice(1);
      for (const rule of PATH_LEAK_RULES) {
        if (rule.regex.test(added)) {
          hits.push({ file: currentFile, line: lineNo, label: rule.label, snippet: added.trim().slice(0, 100) });
        }
      }
    } else if (!raw.startsWith("-")) lineNo++;
  }
  return hits;
}

function scanWorkspacePathLeaks(rootDir: string): PathLeakHit[] {
  const git = resolveGitBin();
  const diffProc = Bun.spawnSync([git, "diff", "HEAD", "-U0"], { cwd: rootDir, stdout: "pipe", stderr: "pipe" });
  const hits = scanAddedDiffForPathLeaks(diffProc.exitCode === 0 ? new TextDecoder().decode(diffProc.stdout) : "");
  const untProc = Bun.spawnSync([git, "ls-files", "--others", "--exclude-standard"], { cwd: rootDir, stdout: "pipe", stderr: "pipe" });
  const untracked = untProc.exitCode === 0
    ? new TextDecoder().decode(untProc.stdout).split(/\r?\n/).map((s) => s.trim()).filter(Boolean)
    : [];
  for (const rel of untracked) {
    if (isIgnoredPath(rel)) continue;
    const abs = join(rootDir, rel);
    if (!existsSync(abs) || statSync(abs).size > 2 * 1024 * 1024) continue;
    hits.push(...scanTextForPathLeaks(rel, readFileSync(abs, "utf-8")));
  }
  return hits;
}

export function formatGateOutcome(o: GateOutcome): string {
  if (o.ok) return `[PASS] ${o.gate} (${o.metric})`;
  const parts = [`[FAIL] ${o.gate} (${o.metric})`];
  if (o.detail) parts.push(tailLines(o.detail, 40));
  if (o.logPath) parts.push(`Log completo: ${o.logPath}`);
  return parts.join("\n");
}

export function formatReturnTicketMarkdown(c: ReturnTicketContext): string {
  const gitStr = c.gitClean ? "clean" : `dirty (${c.gitDirtyCount})`;
  const toolsMetric =
    c.toolsListSummary ??
    (c.docsToolsCount !== undefined && c.docsToolsListChars !== undefined
      ? `all=${c.toolsListChars} [${c.mcpToolsCount} tools] | docs=${c.docsToolsListChars} [${c.docsToolsCount} tools]`
      : `all=${c.toolsListChars} [${c.mcpToolsCount} tools]`);
  return [
    "",
    `## Bilhete de Retorno — Certificação (\`v${c.pkgVersion}\`)`,
    `- **Commit HEAD:** \`${c.head}\` (\`${c.branch}\`) | **Árvore Git:** \`${gitStr}\``,
    `- **Versões:** \`package.json=${c.pkgVersion}\` === \`src/constants/meta.ts=${c.metaVersion}\``,
    `- **Contexto:** \`AGENTS.md\`=${c.agentsLines}L/${c.agentsBytes} B | \`DOCX_ENGINE_INSTRUCTIONS\`=${c.instructionsBytes}/${INSTRUCTIONS_MAX_BYTES} B | \`tools/list\`: \`${toolsMetric}\``,
    `- **Gates:** \`check:lines\` (${c.checkLinesMetric}) | \`test\` (${c.testsMetric}) | \`smoke:real\` (${c.smokeMetric}) | \`path-leak\` (${c.pathLeakMetric})`,
  ].join("\n");
}

async function runCapturedCmd(cmd: string[], cwd: string, verbose: boolean): Promise<{ exitCode: number; output: string }> {
  const proc = Bun.spawn(cmd, { cwd, stdout: "pipe", stderr: "pipe", env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" } });
  const chunks: string[] = [];
  const pump = async (stream: ReadableStream<Uint8Array> | null, target: NodeJS.WriteStream) => {
    if (!stream) return;
    const reader = stream.getReader();
    const dec = new TextDecoder();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const text = dec.decode(value, { stream: true });
      chunks.push(text);
      if (verbose) target.write(text);
    }
  };
  await Promise.all([pump(proc.stdout, process.stdout), pump(proc.stderr, process.stderr)]);
  return { exitCode: await proc.exited, output: chunks.join("") };
}

function summarizeTestOutput(out: string): string {
  const pass = out.match(/(\d+)\s+pass/)?.[1] ?? "?";
  const fail = out.match(/(\d+)\s+fail/)?.[1] ?? "0";
  const skip = out.match(/(\d+)\s+skip/)?.[1] ?? "0";
  const files = out.match(/across\s+(\d+)\s+files?/)?.[1] ?? "?";
  return `${pass} pass, ${fail} fail, ${skip} skip | ${files} files`;
}

function summarizeSmokeOutput(out: string): { ok: boolean; metric: string } {
  const m = out.match(/Resumo:\s*PASS=(\d+)\s*\|\s*FAIL=(\d+)\s*\|\s*FALSE_POSITIVE=(\d+)\s*\|\s*NEEDS_URL_REFRESH=(\d+)/);
  if (!m) return { ok: false, metric: "resumo ausente" };
  const [pass, fail, fp, refresh] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
  return { ok: fail === 0 && fp === 0 && refresh === 0 && pass > 0, metric: `${pass}/${pass + fail + fp + refresh} PASS` };
}

function countTmpResiduals(): number {
  try {
    return readdirSync(tmpdir()).filter((f) => f.startsWith("docgov_verify_fail_") || f.startsWith("docgov_smoke")).length;
  } catch { return 0; }
}

async function runVerify(opts: VerifyOptions): Promise<number> {
  if (opts.toolsOnly) {
    const toolsBudget = evaluateToolsListBudget();
    const out = formatGateOutcome({
      gate: "tools:list",
      ok: toolsBudget.ok,
      metric: toolsBudget.metric,
      detail: toolsBudget.ok ? undefined : toolsBudget.violations.join("; "),
    });
    (toolsBudget.ok ? console.log : console.error)(out);
    if (opts.breakdown) {
      console.log(formatToolsListBreakdown(opts.domains ?? null));
    }
    return toolsBudget.ok ? 0 : 1;
  }

  const spinner = createCliSpinner({ verbose: opts.verbose });
  const totalSteps = opts.fast ? 5 : 8;
  const emit = (o: GateOutcome): boolean => {
    spinner.stop();
    (o.ok ? console.log : console.error)(formatGateOutcome(o));
    return o.ok;
  };

  const isDomainFiltered = Boolean(opts.domains && opts.domains.length > 0);
  const domainLabel = isDomainFiltered ? opts.domains!.join(",") : "all";
  spinner.start(`[1/${totalSteps}] check:lines (${domainLabel})`);
  const guard = auditWorkspace({
    rootDir: opts.rootDir,
    targetArg: "all",
    report: false,
    includeAll: false,
    domains: opts.domains ?? null,
  });
  const checkMetric = `${guard.results.length} .ts | FAIL=${guard.failures.length} | WARN=${guard.warnings.length}`;
  if (!emit({
    gate: "check:lines", ok: guard.failures.length === 0, metric: checkMetric,
    detail: guard.failures.map((f) => `${f.file} (${f.reasons.join(", ")})`).join("\n"),
    logPath: guard.failures.length ? writeFailLog("check_lines", JSON.stringify(guard.failures, null, 2)) : undefined,
  })) return 1;

  spinner.start(`[2/${totalSteps}] version+instructions`);
  const probe = collectRepoProbe(opts.rootDir);
  const verInstrOk = probe.versionParity && probe.instructionsBytes <= INSTRUCTIONS_MAX_BYTES;
  if (!emit({
    gate: "version+instructions", ok: verInstrOk,
    metric: `v${probe.pkgVersion} | instructions=${probe.instructionsBytes}/${INSTRUCTIONS_MAX_BYTES} B`,
    detail: verInstrOk ? undefined : `pkg=${probe.pkgVersion}, meta=${probe.metaVersion}, instructions=${probe.instructionsBytes} B`,
  })) return 1;

  spinner.start(`[3/${totalSteps}] tools:list (ADR-E02)`);
  const toolsBudget = evaluateToolsListBudget();
  if (!emit({
    gate: "tools:list", ok: toolsBudget.ok,
    metric: toolsBudget.metric,
    detail: toolsBudget.ok ? undefined : toolsBudget.violations.join("; "),
  })) return 1;

  const testTargets = isDomainFiltered ? resolveDomainTestPaths(opts.domains!) : [];
  spinner.start(`[4/${totalSteps}] bun run test${isDomainFiltered ? ` (${domainLabel})` : ""}`);
  const testRun = await runCapturedCmd([resolveBunBin(), "run", "scripts/run_tests.ts", ...testTargets, "--timeout", "15000", ...(opts.verbose ? ["--verbose"] : [])], opts.rootDir, opts.verbose);
  const testsMetric = summarizeTestOutput(testRun.output);
  if (!emit({
    gate: "tests", ok: testRun.exitCode === 0, metric: testsMetric,
    detail: testRun.exitCode === 0 ? undefined : testRun.output,
    logPath: testRun.exitCode === 0 ? undefined : writeFailLog("tests", testRun.output),
  })) return 1;

  spinner.start(`[5/${totalSteps}] path-leak`);
  const leaks = scanWorkspacePathLeaks(opts.rootDir);
  const leakMetric = `${leaks.length} leaks`;
  const leakDetail = leaks.map((h) => `${h.file}:${h.line} [${h.label}] ${h.snippet}`).join("\n");
  if (!emit({
    gate: "path-leak", ok: leaks.length === 0, metric: leakMetric,
    detail: leaks.length ? leakDetail : undefined,
    logPath: leaks.length ? writeFailLog("path_leak", leakDetail) : undefined,
  })) return 1;

  if (opts.fast) return 0;

  spinner.start(`[6/${totalSteps}] bin-freshness`);
  const bin = probeLocalBinary(opts.rootDir, probe.pkgVersion);
  const binOk = bin.status === "FRESH" || bin.status === "ABSENT";
  const buildHint = process.platform === "win32" ? "bun run build:windows" : "bun run build:linux";
  if (!emit({
    gate: "bin-freshness", ok: binOk,
    metric: bin.present ? `${bin.status} (${bin.file}=${bin.reportedVersion ?? "?"})` : `ABSENT (${bin.file})`,
    detail: binOk ? undefined : `Binário ${bin.file} defasado (${bin.reportedVersion} != ${probe.pkgVersion}). Execute: ${buildHint}`,
  })) return 1;

  spinner.start(`[7/${totalSteps}] ${isDomainFiltered ? `smoke:domain (${domainLabel})` : "smoke:real"}`);
  const smokeCmd = isDomainFiltered
    ? [resolveBunBin(), "run", "scripts/run_domain_smoke.ts", `--domain=${domainLabel}`]
    : [resolveBunBin(), "run", "scripts/run_real_smoke.ts"];
  const smokeRun = await runCapturedCmd(smokeCmd, opts.rootDir, opts.verbose);
  const smoke = summarizeSmokeOutput(smokeRun.output);
  const smokeOk = smokeRun.exitCode === 0 && smoke.ok;
  if (!emit({
    gate: isDomainFiltered ? `smoke:domain:${domainLabel}` : "smoke:real", ok: smokeOk, metric: smoke.metric,
    detail: smokeOk ? undefined : smokeRun.output,
    logPath: smokeOk ? undefined : writeFailLog("smoke_real", smokeRun.output),
  })) return 1;

  spinner.start(`[8/${totalSteps}] hygiene`);
  const tmpCount = countTmpResiduals();
  const hygieneOk = !opts.strictGit || probe.git.clean;
  if (!emit({
    gate: "hygiene", ok: hygieneOk,
    metric: `tmp_residuals=${tmpCount} | git=${probe.git.clean ? "clean" : `dirty(${probe.git.lines.length})`}`,
    detail: hygieneOk ? undefined : probe.git.lines.join("\n"),
  })) return 1;

  console.log(formatReturnTicketMarkdown({
    head: probe.git.head, branch: probe.git.branch, gitClean: probe.git.clean, gitDirtyCount: probe.git.lines.length,
    pkgVersion: probe.pkgVersion, metaVersion: probe.metaVersion, agentsLines: probe.agentsLines, agentsBytes: probe.agentsBytes,
    instructionsBytes: probe.instructionsBytes, mcpToolsCount: toolsBudget.allCount, toolsListChars: toolsBudget.allChars,
    docsToolsCount: toolsBudget.docsCount, docsToolsListChars: toolsBudget.docsChars, toolsListSummary: toolsBudget.metric,
    checkLinesMetric: checkMetric, testsMetric, smokeMetric: smoke.metric, pathLeakMetric: leakMetric,
  }));
  return 0;
}

if (import.meta.main) {
  process.exit(await runVerify(parseVerifyArgs(process.argv.slice(2), join(import.meta.dir, ".."))));
}
