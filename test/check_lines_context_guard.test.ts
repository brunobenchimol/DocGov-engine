import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  countLinesLegacyCompatible,
  estimateTokens,
  evaluateFileMetrics,
  LEGACY_CONTEXT_ALLOWLIST,
  MAX_BYTES,
  MAX_EST_TOKENS,
  MAX_LINES,
  normalizePosixRelPath,
} from "../scripts/check_lines_helpers.ts";
import { auditWorkspace } from "../scripts/check_lines.ts";

const REPO_ROOT = resolve(import.meta.dir, "..");
const CHECK_LINES_SCRIPT = join(REPO_ROOT, "scripts", "check_lines.ts");

function withTempWorkspace(fn: (root: string) => void): void {
  const dir = mkdtempSync(join(tmpdir(), "docgov-ctx-guard-"));
  try {
    fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function writeFixture(root: string, relPosix: string, content: string): string {
  const full = join(root, ...relPosix.split("/"));
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content, "utf-8");
  return full;
}

function runCheckLinesCli(args: string[]): {
  exitCode: number;
  stdout: string;
  stderr: string;
} {
  const proc = Bun.spawnSync(["bun", "run", CHECK_LINES_SCRIPT, ...args], {
    cwd: REPO_ROOT,
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    exitCode: proc.exitCode,
    stdout: new TextDecoder().decode(proc.stdout),
    stderr: new TextDecoder().decode(proc.stderr),
  };
}

describe("Guard Triplo de Contexto (scripts/check_lines.ts)", () => {
  test("1. Fórmula calibrada est_tokens = Math.ceil(bytes / 3.0) e contagem de linhas legada", () => {
    expect(MAX_LINES).toBe(500);
    expect(MAX_BYTES).toBe(44_032);
    expect(MAX_EST_TOKENS).toBe(14_700);
    expect(LEGACY_CONTEXT_ALLOWLIST.size).toBe(0);

    expect(estimateTokens(0)).toBe(0);
    expect(estimateTokens(1)).toBe(1);
    expect(estimateTokens(3)).toBe(1);
    expect(estimateTokens(4)).toBe(2);
    expect(estimateTokens(44_032)).toBe(14_678);
    expect(estimateTokens(44_033)).toBe(14_678);
    expect(estimateTokens(44_100)).toBe(14_700);
    expect(estimateTokens(44_101)).toBe(14_701);

    // 499 e 500 linhas sem adicionar linha fantasma
    const lines499 = Array.from({ length: 499 }, (_, i) => `const l${i} = ${i};`).join("\n");
    expect(countLinesLegacyCompatible(lines499)).toBe(499);
    const lines500 = Array.from({ length: 500 }, (_, i) => `const l${i} = ${i};`).join("\n");
    expect(countLinesLegacyCompatible(lines500)).toBe(500);
  });

  test("2. Limiares calibrados: PASS <= 44.032 B, FAIL por bytes (44.033–44.100 B) e FAIL por bytes+tokens (> 44.100 B)", () => {
    withTempWorkspace((root) => {
      const okFile = writeFixture(root, "src/ok_boundary.ts", "a".repeat(44_032));
      const bytesOnlyFailFile = writeFixture(
        root,
        "src/fail_bytes_only.ts",
        "b".repeat(44_033)
      );
      const bytesAndTokensFailFile = writeFixture(
        root,
        "src/fail_bytes_and_tokens.ts",
        "c".repeat(44_101)
      );

      const rOk = evaluateFileMetrics(root, okFile, "ts");
      expect(rOk.status).toBe("PASS");
      expect(rOk.bytes).toBe(44_032);
      expect(rOk.est_tokens).toBe(14_678);
      expect(rOk.reasons).toEqual([]);

      const rBytes = evaluateFileMetrics(root, bytesOnlyFailFile, "ts");
      expect(rBytes.status).toBe("FAIL");
      expect(rBytes.bytes).toBe(44_033);
      expect(rBytes.est_tokens).toBe(14_678);
      expect(rBytes.reasons).toEqual(["bytes=44033>44032"]);

      const rBoth = evaluateFileMetrics(root, bytesAndTokensFailFile, "ts");
      expect(rBoth.status).toBe("FAIL");
      expect(rBoth.bytes).toBe(44_101);
      expect(rBoth.est_tokens).toBe(14_701);
      expect(rBoth.reasons).toEqual([
        "bytes=44101>44032",
        "est_tokens=14701>14700",
      ]);
    });
  });

  test("3. Arquivo > 500L resulta em FAIL bloqueante (mesmo com allowlist explícita)", () => {
    withTempWorkspace((root) => {
      const lines501 = Array.from({ length: 501 }, () => "// x").join("\n");
      const regular = writeFixture(root, "src/too_many_lines.ts", lines501);
      const customAllow = new Set(["src/too_many_lines.ts"]);

      const rReg = evaluateFileMetrics(root, regular, "ts");
      expect(rReg.status).toBe("FAIL");
      expect(rReg.lines).toBe(501);
      expect(rReg.reasons).toContain("lines=501>500");

      const rAllow = evaluateFileMetrics(root, regular, "ts", customAllow);
      expect(rAllow.status).toBe("FAIL");
      expect(rAllow.lines).toBe(501);
      expect(rAllow.reasons).toContain("lines=501>500");
    });
  });

  test("4. Allowlist de código zerada: qualquer .ts > 43 KB falha com exit 1 (sem WARN legado)", () => {
    withTempWorkspace((root) => {
      const specPath = writeFixture(root, "src/mcp/spec.ts", "x".repeat(50_000));
      const constPath = writeFixture(root, "src/constants/index.ts", "y".repeat(45_000));
      writeFixture(root, "src/clean.ts", "export const ok = 1;\n");

      const specPosix = normalizePosixRelPath(root, specPath);
      const constPosix = normalizePosixRelPath(root, constPath);
      expect(LEGACY_CONTEXT_ALLOWLIST.has(specPosix)).toBe(false);
      expect(LEGACY_CONTEXT_ALLOWLIST.has(constPosix)).toBe(false);

      expect(evaluateFileMetrics(root, specPath, "ts").status).toBe("FAIL");
      expect(evaluateFileMetrics(root, constPath, "ts").status).toBe("FAIL");

      const cli = runCheckLinesCli(["--root", root]);
      expect(cli.exitCode).toBe(1);
      expect(cli.stdout + cli.stderr).toContain("VIOLAÇÃO DA LEI 9");
      expect(cli.stdout + cli.stderr).not.toContain("WARN (LEGACY_ALLOWLIST)");
    });
  });

  test("5. CLI --report imprime tabela Pareto ordenada por kb decrescente, trata .md como INFO (DOC_MD) e retorna exit 1 em FAIL", () => {
    withTempWorkspace((root) => {
      writeFixture(root, "CHANGELOG.md", "# Log\n" + "m".repeat(55_000));
      writeFixture(root, "docs/guide.md", "# Guide\n" + "g".repeat(12_000));
      writeFixture(root, "src/medium.ts", "s".repeat(25_000));
      writeFixture(root, "src/small.ts", "export const x = 1;\n");

      const okReport = runCheckLinesCli(["--report", "--root", root]);
      expect(okReport.exitCode).toBe(0);
      expect(okReport.stdout).toContain("| file | lines | kb | est_tokens | status |");
      expect(okReport.stdout).toContain("| CHANGELOG.md |");
      expect(okReport.stdout).toContain("INFO (DOC_MD)");
      expect(okReport.stdout).toContain("| src/medium.ts |");
      expect(okReport.stdout).toContain("FAIL=0 | WARN=0");

      const idxChangelog = okReport.stdout.indexOf("| CHANGELOG.md |");
      const idxMedium = okReport.stdout.indexOf("| src/medium.ts |");
      const idxGuide = okReport.stdout.indexOf("| docs/guide.md |");
      const idxSmall = okReport.stdout.indexOf("| src/small.ts |");
      expect(idxChangelog).toBeGreaterThan(-1);
      expect(idxMedium).toBeGreaterThan(idxChangelog);
      expect(idxGuide).toBeGreaterThan(idxMedium);
      expect(idxSmall).toBeGreaterThan(idxGuide);

      // Adiciona um .ts novo excedendo 43 KB -> --report deve retornar exit 1
      writeFixture(root, "src/new_dense.ts", "d".repeat(44_033));
      const failReport = runCheckLinesCli(["--report", "--root", root]);
      expect(failReport.exitCode).toBe(1);
      expect(failReport.stdout).toContain("| src/new_dense.ts |");
      expect(failReport.stdout).toContain("| FAIL |");

      const audit = auditWorkspace({
        rootDir: root,
        targetArg: "all",
        report: true,
        includeAll: false,
      });
      expect(audit.failures.map((f) => f.file)).toEqual(["src/new_dense.ts"]);
      expect(audit.warnings).toEqual([]);
    });
  });
});
