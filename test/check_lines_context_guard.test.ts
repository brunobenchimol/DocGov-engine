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
  test("1. Fórmula exata est_tokens = Math.ceil(bytes / 3.5) e contagem de linhas legada", () => {
    expect(MAX_LINES).toBe(500);
    expect(MAX_BYTES).toBe(40_960);
    expect(MAX_EST_TOKENS).toBe(11_500);

    expect(estimateTokens(0)).toBe(0);
    expect(estimateTokens(1)).toBe(1);
    expect(estimateTokens(7)).toBe(2);
    expect(estimateTokens(40_250)).toBe(11_500);
    expect(estimateTokens(40_251)).toBe(11_501);
    expect(estimateTokens(40_960)).toBe(11_703);
    expect(estimateTokens(40_961)).toBe(11_704);

    // 499 linhas sem adicionar linha fantasma
    const lines499 = Array.from({ length: 499 }, (_, i) => `const l${i} = ${i};`).join("\n");
    expect(countLinesLegacyCompatible(lines499)).toBe(499);
    const lines500 = Array.from({ length: 500 }, (_, i) => `const l${i} = ${i};`).join("\n");
    expect(countLinesLegacyCompatible(lines500)).toBe(500);
  });

  test("2. Limiar efetivo de tokens: PASS <= 40.250 B, FAIL só por tokens (40.251–40.960 B) e FAIL por bytes+tokens (> 40.960 B)", () => {
    withTempWorkspace((root) => {
      const okFile = writeFixture(root, "src/ok_boundary.ts", "a".repeat(40_250));
      const tokenOnlyFailFile = writeFixture(
        root,
        "src/fail_tokens_only.ts",
        "b".repeat(40_251)
      );
      const bytesAndTokensFailFile = writeFixture(
        root,
        "src/fail_bytes_and_tokens.ts",
        "c".repeat(40_961)
      );

      const rOk = evaluateFileMetrics(root, okFile, "ts");
      expect(rOk.status).toBe("PASS");
      expect(rOk.bytes).toBe(40_250);
      expect(rOk.est_tokens).toBe(11_500);
      expect(rOk.reasons).toEqual([]);

      const rTok = evaluateFileMetrics(root, tokenOnlyFailFile, "ts");
      expect(rTok.status).toBe("FAIL");
      expect(rTok.bytes).toBe(40_251);
      expect(rTok.est_tokens).toBe(11_501);
      expect(rTok.reasons).toEqual(["est_tokens=11501>11500"]);

      const rBoth = evaluateFileMetrics(root, bytesAndTokensFailFile, "ts");
      expect(rBoth.status).toBe("FAIL");
      expect(rBoth.bytes).toBe(40_961);
      expect(rBoth.est_tokens).toBe(11_704);
      expect(rBoth.reasons).toEqual([
        "bytes=40961>40960",
        "est_tokens=11704>11500",
      ]);
    });
  });

  test("3. Arquivo > 500L resulta em FAIL bloqueante (mesmo listado na allowlist)", () => {
    withTempWorkspace((root) => {
      const lines501 = Array.from({ length: 501 }, () => "// x").join("\n");
      const regular = writeFixture(root, "src/too_many_lines.ts", lines501);
      const allowlisted = writeFixture(root, "src/mcp/spec.ts", lines501);

      const rReg = evaluateFileMetrics(root, regular, "ts");
      expect(rReg.status).toBe("FAIL");
      expect(rReg.lines).toBe(501);
      expect(rReg.reasons).toContain("lines=501>500");

      const rAllow = evaluateFileMetrics(root, allowlisted, "ts");
      expect(rAllow.status).toBe("FAIL");
      expect(rAllow.lines).toBe(501);
      expect(rAllow.reasons).toContain("lines=501>500");
    });
  });

  test("4. Arquivo na allowlist com > 40 KB e <= 500L resulta em WARN (LEGACY_ALLOWLIST) e exit 0", () => {
    withTempWorkspace((root) => {
      const specPath = writeFixture(root, "src/mcp/spec.ts", "x".repeat(50_000));
      writeFixture(root, "src/clean.ts", "export const ok = 1;\n");

      const posix = normalizePosixRelPath(root, specPath);
      expect(posix).toBe("src/mcp/spec.ts");
      expect(LEGACY_CONTEXT_ALLOWLIST.has(posix)).toBe(true);

      const res = evaluateFileMetrics(root, specPath, "ts");
      expect(res.status).toBe("WARN (LEGACY_ALLOWLIST)");

      const cli = runCheckLinesCli(["--root", root]);
      expect(cli.exitCode).toBe(0);
      expect(cli.stdout + cli.stderr).toContain("WARN (LEGACY_ALLOWLIST)");
    });
  });

  test("5. CLI --report imprime tabela Pareto ordenada por kb decrescente, trata .md como INFO (DOC_MD) e retorna exit 1 em FAIL", () => {
    withTempWorkspace((root) => {
      writeFixture(root, "CHANGELOG.md", "# Log\n" + "m".repeat(55_000));
      writeFixture(root, "docs/guide.md", "# Guide\n" + "g".repeat(12_000));
      writeFixture(root, "src/mcp/spec.ts", "s".repeat(45_000));
      writeFixture(root, "src/small.ts", "export const x = 1;\n");

      const okReport = runCheckLinesCli(["--report", "--root", root]);
      expect(okReport.exitCode).toBe(0);
      expect(okReport.stdout).toContain("| file | lines | kb | est_tokens | status |");
      expect(okReport.stdout).toContain("| CHANGELOG.md |");
      expect(okReport.stdout).toContain("INFO (DOC_MD)");
      expect(okReport.stdout).toContain("| src/mcp/spec.ts |");
      expect(okReport.stdout).toContain("WARN (LEGACY_ALLOWLIST)");

      const idxChangelog = okReport.stdout.indexOf("| CHANGELOG.md |");
      const idxSpec = okReport.stdout.indexOf("| src/mcp/spec.ts |");
      const idxGuide = okReport.stdout.indexOf("| docs/guide.md |");
      const idxSmall = okReport.stdout.indexOf("| src/small.ts |");
      expect(idxChangelog).toBeGreaterThan(-1);
      expect(idxSpec).toBeGreaterThan(idxChangelog);
      expect(idxGuide).toBeGreaterThan(idxSpec);
      expect(idxSmall).toBeGreaterThan(idxGuide);

      // Adiciona um .ts novo fora da allowlist excedendo tokens -> --report deve retornar exit 1
      writeFixture(root, "src/new_dense.ts", "d".repeat(40_500));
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
    });
  });
});
