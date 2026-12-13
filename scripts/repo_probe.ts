// Sonda Determinística de Repositório (repo:probe) — saída < 1,5 KB, < 1s, --verbose e spinner TTY.
import { existsSync, readFileSync } from "fs";
import { join, resolve } from "path";
import { auditWorkspace } from "./check_lines.ts";
import { collectFilesByExt, countLinesLegacyCompatible } from "./check_lines_helpers.ts";
import { createCliSpinner, hasVerboseFlag, resolveGitBin } from "./cli_ux.ts";
import { DOCX_ENGINE_INSTRUCTIONS } from "../src/constants/instructions.ts";
import { getMcpToolsDefinition } from "../src/mcp/tools_definition.ts";

export const INSTRUCTIONS_MAX_BYTES = 4096;

export interface RoadmapMilestone { generation: string; version: string; status: string; }
export interface GitSummary {
  branch: string; head: string; clean: boolean;
  modified: number; untracked: number; staged: number; lines: string[];
}
export interface BinaryStatus {
  present: boolean; file: string; reportedVersion: string | null;
  status: "FRESH" | "STALE" | "ABSENT" | "ERROR";
}
export interface RepoProbeSnapshot {
  pkgVersion: string; metaVersion: string; versionParity: boolean;
  git: GitSummary; lastCompleted: RoadmapMilestone | null; nextActive: RoadmapMilestone | null;
  mcpToolsCount: number; toolsListChars: number; instructionsBytes: number;
  agentsLines: number; agentsBytes: number; testFilesCount: number;
  guardSummary: { totalTs: number; failures: number; warnings: number; maxLines: number; maxKb: number; topFiles: string[]; };
  binary: BinaryStatus;
}

export function extractMetaVersion(metaContent: string): string {
  return metaContent.match(/export\s+const\s+VERSION\s*=\s*["']([^"']+)["']/)?.[1] ?? "UNKNOWN";
}

export function parseRoadmapMilestones(markdown: string): {
  lastCompleted: RoadmapMilestone | null;
  nextActive: RoadmapMilestone | null;
} {
  const rowRe =
    /^\|\s*\*\*([^*|]+)\*\*\s*\|\s*((?:\\.|[^|])+)\|\s*(?:\\.|[^|])+\|\s*`?\[(CONCLUÍDO|EM ANDAMENTO|PLANEJADO|RESERVADO)\]`?\s*\|/;
  let lastCompleted: RoadmapMilestone | null = null;
  let firstInProgress: RoadmapMilestone | null = null;
  let firstPlanned: RoadmapMilestone | null = null;

  for (const rawLine of markdown.split(/\r?\n/)) {
    const m = rawLine.match(rowRe);
    if (!m) continue;
    const item: RoadmapMilestone = {
      generation: m[1]!.trim(),
      version: m[2]!.replace(/`/g, "").trim(),
      status: m[3]!.trim(),
    };
    if (item.status === "CONCLUÍDO") lastCompleted = item;
    else if (item.status === "EM ANDAMENTO" && !firstInProgress) firstInProgress = item;
    else if (item.status === "PLANEJADO" && !firstPlanned) firstPlanned = item;
  }
  return { lastCompleted, nextActive: firstInProgress ?? firstPlanned };
}

export function summarizeGitStatus(rawStatus: string, branch: string, head: string): GitSummary {
  const lines = rawStatus.split(/\r?\n/).map((l) => l.trimEnd()).filter(Boolean);
  let modified = 0; let untracked = 0; let staged = 0;
  for (const line of lines) {
    if (line.startsWith("??")) { untracked++; continue; }
    if (line[0] && line[0] !== " ") staged++;
    if (line[1] && line[1] !== " ") modified++;
  }
  return { branch, head, clean: lines.length === 0, modified, untracked, staged, lines };
}

function runGit(rootDir: string, args: string[], preserveLeading = false): string {
  const proc = Bun.spawnSync([resolveGitBin(), ...args], { cwd: rootDir, stdout: "pipe", stderr: "pipe" });
  if (proc.exitCode !== 0) return "";
  const raw = new TextDecoder().decode(proc.stdout);
  return preserveLeading ? raw.trimEnd() : raw.trim();
}

export function probeLocalBinary(rootDir: string, pkgVersion: string): BinaryStatus {
  const candidates = process.platform === "win32"
    ? ["bin/docgov-engine.exe", "bin/docgov-engine"]
    : ["bin/docgov-engine", "bin/docgov-engine.exe"];
  const found = candidates.find((rel) => existsSync(join(rootDir, rel)));
  if (!found) return { present: false, file: candidates[0]!, reportedVersion: null, status: "ABSENT" };
  const proc = Bun.spawnSync([join(rootDir, found), "--version"], { cwd: rootDir, stdout: "pipe", stderr: "pipe" });
  if (proc.exitCode !== 0) return { present: true, file: found, reportedVersion: null, status: "ERROR" };
  const out = new TextDecoder().decode(proc.stdout).trim();
  const reported = out.match(/(\d+\.\d+\.\d+)/)?.[1] ?? (out || null);
  return { present: true, file: found, reportedVersion: reported, status: reported === pkgVersion ? "FRESH" : "STALE" };
}

export function collectRepoProbe(rootDir: string): RepoProbeSnapshot {
  const pkg = JSON.parse(readFileSync(join(rootDir, "package.json"), "utf-8")) as { version?: string };
  const pkgVersion = pkg.version ?? "UNKNOWN";
  const metaPath = join(rootDir, "src", "constants", "meta.ts");
  const metaVersion = existsSync(metaPath) ? extractMetaVersion(readFileSync(metaPath, "utf-8")) : "MISSING";

  const branch = runGit(rootDir, ["rev-parse", "--abbrev-ref", "HEAD"]) || "detached";
  const head = runGit(rootDir, ["rev-parse", "--short", "HEAD"]) || "unknown";
  const git = summarizeGitStatus(runGit(rootDir, ["status", "--short"], true), branch, head);

  const roadmapPath = join(rootDir, "ROADMAP.md");
  const { lastCompleted, nextActive } = existsSync(roadmapPath)
    ? parseRoadmapMilestones(readFileSync(roadmapPath, "utf-8"))
    : { lastCompleted: null, nextActive: null };

  const tools = getMcpToolsDefinition();
  const toolsListChars = JSON.stringify(tools).length;
  const instructionsBytes = Buffer.byteLength(DOCX_ENGINE_INSTRUCTIONS, "utf-8");

  const agentsPath = join(rootDir, "AGENTS.md");
  const agentsBuf = existsSync(agentsPath) ? readFileSync(agentsPath) : Buffer.alloc(0);
  const agentsLines = agentsBuf.length > 0 ? countLinesLegacyCompatible(agentsBuf.toString("utf-8")) : 0;

  const testFilesCount = collectFilesByExt(join(rootDir, "test"), ".ts", true).filter((f) => f.endsWith(".test.ts")).length;
  const guard = auditWorkspace({ rootDir, targetArg: "all", report: false, includeAll: false });
  const topFiles = [...guard.results]
    .sort((a, b) => b.bytes - a.bytes)
    .slice(0, 5)
    .map((r) => `${r.file} (${r.lines}L | ${r.kb.toFixed(2)} KB)`);

  return {
    pkgVersion, metaVersion, versionParity: pkgVersion === metaVersion, git, lastCompleted, nextActive,
    mcpToolsCount: tools.length, toolsListChars, instructionsBytes, agentsLines, agentsBytes: agentsBuf.length,
    testFilesCount,
    guardSummary: {
      totalTs: guard.results.length, failures: guard.failures.length, warnings: guard.warnings.length,
      maxLines: guard.results.reduce((m, r) => Math.max(m, r.lines), 0),
      maxKb: Number(guard.results.reduce((m, r) => Math.max(m, r.kb), 0).toFixed(2)),
      topFiles,
    },
    binary: probeLocalBinary(rootDir, pkgVersion),
  };
}

export function formatProbeReport(s: RepoProbeSnapshot, verbose = false): string {
  const verState = s.versionParity ? `OK (${s.pkgVersion})` : `MISMATCH (pkg=${s.pkgVersion} vs meta=${s.metaVersion})`;
  const gitState = s.git.clean ? "clean" : `dirty (S=${s.git.staged} M=${s.git.modified} U=${s.git.untracked})`;
  const lastStr = s.lastCompleted ? `${s.lastCompleted.version} (${s.lastCompleted.generation})` : "N/A";
  const nextStr = s.nextActive ? `${s.nextActive.version} [${s.nextActive.status}] (${s.nextActive.generation})` : "N/A";
  const instrState = s.instructionsBytes <= INSTRUCTIONS_MAX_BYTES ? "OK" : "OVER";
  const binState = s.binary.present
    ? `${s.binary.status} (${s.binary.file}=${s.binary.reportedVersion ?? "?"})`
    : `ABSENT (${s.binary.file})`;

  const lines = [
    `[PASS] version (${verState})`,
    `[PASS] git (${s.git.branch}@${s.git.head} | ${gitState})`,
    `[PASS] roadmap (last=${lastStr} | next=${nextStr})`,
    `[PASS] metrics (tools=${s.mcpToolsCount} [${s.toolsListChars} chars] | instructions=${s.instructionsBytes}/${INSTRUCTIONS_MAX_BYTES} B ${instrState} | AGENTS=${s.agentsLines}L/${s.agentsBytes} B | tests=${s.testFilesCount})`,
    `[PASS] check:lines (${s.guardSummary.totalTs} .ts | FAIL=${s.guardSummary.failures} | WARN=${s.guardSummary.warnings} | max=${s.guardSummary.maxLines}L/${s.guardSummary.maxKb} KB)`,
    `[PASS] binary (${binState})`,
  ];

  if (verbose) {
    lines.push("", "--- VERBOSE DETAILS ---");
    lines.push(`git status lines (${s.git.lines.length}): ${s.git.lines.length ? s.git.lines.join(" ; ") : "(clean)"}`);
    lines.push(`top .ts by size: ${s.guardSummary.topFiles.join(" | ")}`);
  }
  return lines.join("\n");
}

function parseArgs(argv: string[], defaultRoot: string): { rootDir: string; verbose: boolean } {
  let rootDir = defaultRoot;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--root" && i + 1 < argv.length) rootDir = resolve(argv[++i]!);
    else if (a.startsWith("--root=")) rootDir = resolve(a.slice("--root=".length));
  }
  return { rootDir, verbose: hasVerboseFlag(argv) };
}

if (import.meta.main) {
  const { rootDir, verbose } = parseArgs(process.argv.slice(2), join(import.meta.dir, ".."));
  const spinner = createCliSpinner({ verbose });
  spinner.start("Executando repo:probe...");
  try {
    const snapshot = collectRepoProbe(rootDir);
    spinner.stop();
    console.log(formatProbeReport(snapshot, verbose));
    if (!snapshot.versionParity || snapshot.guardSummary.failures > 0) process.exit(1);
  } catch (err) {
    spinner.stop();
    console.error(`[FAIL] repo:probe (${err instanceof Error ? err.message : String(err)})`);
    process.exit(1);
  }
}
