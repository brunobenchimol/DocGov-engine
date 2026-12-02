// ============================================================================
// Helpers Puros do Guard Triplo de Contexto (Lei 9 do Estatuto de Governança)
// docgov-engine — scripts/check_lines_helpers.ts
// Avalia linhas (<= 500L), tamanho (<= 40 KB) e tokens estimados (<= 11.500).
// ============================================================================

import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { join, relative } from "path";

export const MAX_LINES = 500;
export const MAX_BYTES = 40 * 1024; // 40.960 B (40 KB)
export const MAX_EST_TOKENS = 11_500;
export const PARETO_MIN_LINES = 400;

/**
 * Allowlist nominal, curta e auditável para arquivos .ts legados anteriores à v1.7.9
 * que excedem 40 KB ou 11.500 tokens estimados (fatiamento previsto na v1.7.10).
 * O teto de linhas (<= 500L) permanece inviolável mesmo para arquivos listados aqui.
 */
export const LEGACY_CONTEXT_ALLOWLIST: ReadonlySet<string> = new Set([
  "src/mcp/spec.ts",
  "src/constants/index.ts",
]);

export type FileKind = "ts" | "md";
export type GuardStatus =
  | "PASS"
  | "WARN (LEGACY_ALLOWLIST)"
  | "FAIL"
  | "INFO (DOC_MD)";

export interface FileGuardResult {
  file: string;
  kind: FileKind;
  lines: number;
  bytes: number;
  kb: number;
  est_tokens: number;
  status: GuardStatus;
  reasons: string[];
}

export function normalizePosixRelPath(rootDir: string, absPath: string): string {
  return relative(rootDir, absPath).replace(/\\/g, "/");
}

export function estimateTokens(bytes: number): number {
  return Math.ceil(bytes / 3.5);
}

export function countLinesLegacyCompatible(content: string): number {
  return content.split("\n").length;
}

export function collectFilesByExt(
  dir: string,
  ext: ".ts" | ".md",
  recursive: boolean
): string[] {
  if (!existsSync(dir)) return [];
  const files: string[] = [];
  for (const item of readdirSync(dir)) {
    if (item === "node_modules" || item === ".git") continue;
    const full = join(dir, item);
    const s = statSync(full);
    if (s.isDirectory()) {
      if (recursive) {
        files.push(...collectFilesByExt(full, ext, true));
      }
    } else if (item.endsWith(ext)) {
      files.push(full);
    }
  }
  return files;
}

export function evaluateFileMetrics(
  rootDir: string,
  absPath: string,
  kind: FileKind,
  allowlist: ReadonlySet<string> = LEGACY_CONTEXT_ALLOWLIST
): FileGuardResult {
  const rel = normalizePosixRelPath(rootDir, absPath);
  const buf = readFileSync(absPath);
  const bytes = buf.length;
  const content = buf.toString("utf-8");
  const lines = countLinesLegacyCompatible(content);
  const kb = Number((bytes / 1024).toFixed(2));
  const est_tokens = estimateTokens(bytes);

  if (kind === "md") {
    return {
      file: rel,
      kind,
      lines,
      bytes,
      kb,
      est_tokens,
      status: "INFO (DOC_MD)",
      reasons: [],
    };
  }

  const exceedsLines = lines > MAX_LINES;
  const exceedsBytes = bytes > MAX_BYTES;
  const exceedsTokens = est_tokens > MAX_EST_TOKENS;

  const reasons: string[] = [];
  if (exceedsLines) reasons.push(`lines=${lines}>${MAX_LINES}`);
  if (exceedsBytes) reasons.push(`bytes=${bytes}>${MAX_BYTES}`);
  if (exceedsTokens) reasons.push(`est_tokens=${est_tokens}>${MAX_EST_TOKENS}`);

  let status: GuardStatus = "PASS";
  if (exceedsLines) {
    status = "FAIL";
  } else if (exceedsBytes || exceedsTokens) {
    status = allowlist.has(rel) ? "WARN (LEGACY_ALLOWLIST)" : "FAIL";
  }

  return { file: rel, kind, lines, bytes, kb, est_tokens, status, reasons };
}

export function selectParetoEntries(
  results: FileGuardResult[],
  includeAll = false
): FileGuardResult[] {
  const sorted = [...results].sort(
    (a, b) => b.bytes - a.bytes || a.file.localeCompare(b.file)
  );
  if (includeAll || sorted.length <= 30) {
    return sorted;
  }
  return sorted.filter(
    (r) =>
      r.status === "FAIL" ||
      r.status === "WARN (LEGACY_ALLOWLIST)" ||
      r.lines > PARETO_MIN_LINES ||
      r.bytes > MAX_BYTES ||
      r.est_tokens > MAX_EST_TOKENS
  );
}

export function formatParetoTable(
  results: FileGuardResult[],
  includeAll = false
): string {
  const rows = selectParetoEntries(results, includeAll);
  const header = [
    "| file | lines | kb | est_tokens | status |",
    "| :--- | ---: | ---: | ---: | :--- |",
  ];
  const body = rows.map(
    (r) =>
      `| ${r.file} | ${r.lines} | ${r.kb.toFixed(2)} | ${r.est_tokens} | ${r.status} |`
  );
  return [...header, ...body].join("\n");
}
