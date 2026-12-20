import { describe, expect, test } from "bun:test";
import { existsSync, unlinkSync } from "fs";
import { tailLines, writeFailLog } from "../../scripts/cli_ux.ts";
import {
  formatGateOutcome,
  formatReturnTicketMarkdown,
  parseVerifyArgs,
  scanAddedDiffForPathLeaks,
  scanTextForPathLeaks,
} from "../../scripts/release_verify.ts";

describe("scripts/release_verify.ts", () => {
  test("parseVerifyArgs interpreta --fast, --verbose, --strict-git e --root", () => {
    const opts = parseVerifyArgs(["--fast", "-v", "--strict-git", "--root=/tmp/demo"], "/repo");
    expect(opts.fast).toBe(true);
    expect(opts.verbose).toBe(true);
    expect(opts.strictGit).toBe(true);
    expect(opts.rootDir.replace(/\\/g, "/")).toContain("/tmp/demo");

    const def = parseVerifyArgs([], "/repo");
    expect(def.fast).toBe(false);
    expect(def.verbose).toBe(false);
    expect(def.strictGit).toBe(false);
  });

  test("scanTextForPathLeaks detecta vazamentos locais e ignora bin/ e caminhos neutros", () => {
    const winLeak = "const p = 'C:" + "\\Users\\" + "dev\\doc.pdf';";
    const linuxLeak = "const h = '/ho" + "me/dev/work';";
    const wslLeak = "const w = '/mn" + "t/c/Us" + "ers/dev/repo';";
    const driveLeak = "const d = 'Meu" + " Drive/folder';";

    expect(scanTextForPathLeaks("scripts/a.ts", winLeak).length).toBeGreaterThan(0);
    expect(scanTextForPathLeaks("scripts/a.ts", linuxLeak).length).toBeGreaterThan(0);
    expect(scanTextForPathLeaks("scripts/a.ts", wslLeak).length).toBeGreaterThan(0);
    expect(scanTextForPathLeaks("scripts/a.ts", driveLeak).length).toBeGreaterThan(0);

    expect(scanTextForPathLeaks("scripts/a.ts", "const ok = '/tmp/docgov_case';")).toEqual([]);
    expect(scanTextForPathLeaks("bin/docgov-engine", winLeak)).toEqual([]);
    expect(scanTextForPathLeaks("node_modules/pkg/index.js", linuxLeak)).toEqual([]);
  });

  test("scanAddedDiffForPathLeaks varre apenas linhas adicionadas (+) ignorando removidas (-)", () => {
    const removedLeak = "-const oldPath = '/ho" + "me/alice/file';";
    const addedClean = "+const newPath = './relative/file';";
    const addedLeak = "+const bad = 'Meu" + " Drive/secret';";

    const diff = [
      "diff --git a/scripts/demo.ts b/scripts/demo.ts",
      "+++ b/scripts/demo.ts",
      "@@ -10,2 +10,2 @@",
      removedLeak,
      addedClean,
      addedLeak,
    ].join("\n");

    const hits = scanAddedDiffForPathLeaks(diff);
    expect(hits.length).toBe(1);
    expect(hits[0]!.file).toBe("scripts/demo.ts");
    expect(hits[0]!.label).toBe("cloud_drive");
    expect(hits[0]!.line).toBe(11);
  });

  test("Silent-on-PASS e Bilhete de Retorno permanecem compactos (<= 2 KB)", () => {
    const gates = [
      formatGateOutcome({ gate: "check:lines", ok: true, metric: "292 .ts | FAIL=0 | WARN=0" }),
      formatGateOutcome({ gate: "version+instructions", ok: true, metric: "v1.7.13 | instructions=3316/4096 B" }),
      formatGateOutcome({ gate: "tests", ok: true, metric: "950 pass, 0 fail, 0 skip | 87 files" }),
      formatGateOutcome({ gate: "path-leak", ok: true, metric: "0 leaks" }),
      formatGateOutcome({ gate: "bin-freshness", ok: true, metric: "FRESH (bin/docgov-engine=1.7.13)" }),
      formatGateOutcome({ gate: "smoke:real", ok: true, metric: "12/12 PASS" }),
      formatGateOutcome({ gate: "hygiene", ok: true, metric: "tmp_residuals=0 | git=clean" }),
    ].join("\n");

    const ticket = formatReturnTicketMarkdown({
      head: "3f2efa7",
      branch: "main",
      gitClean: true,
      gitDirtyCount: 0,
      pkgVersion: "1.7.13",
      metaVersion: "1.7.13",
      agentsLines: 48,
      agentsBytes: 4900,
      instructionsBytes: 3316,
      mcpToolsCount: 16,
      toolsListChars: 24457,
      checkLinesMetric: "292 .ts | FAIL=0 | WARN=0",
      testsMetric: "950 pass, 0 fail, 0 skip | 87 files",
      smokeMetric: "12/12 PASS",
      pathLeakMetric: "0 leaks",
    });

    const fullOutput = gates + "\n" + ticket;
    expect(Buffer.byteLength(fullOutput, "utf-8")).toBeLessThanOrEqual(2048);
    expect(ticket).toContain("## Bilhete de Retorno");
    expect(ticket).toContain("12/12 PASS");
  });

  test("Verbose-on-FAIL trunca saida longa as ultimas 40 linhas e gera log temporario", () => {
    const longOutput = Array.from({ length: 65 }, (_, i) => `linha-${i + 1}`).join("\n");
    const logPath = writeFailLog("unit_demo", longOutput);
    try {
      expect(existsSync(logPath)).toBe(true);
      const rendered = formatGateOutcome({
        gate: "tests",
        ok: false,
        metric: "1 fail",
        detail: longOutput,
        logPath,
      });
      expect(rendered).toContain("[FAIL] tests (1 fail)");
      expect(rendered).toContain("+25 linhas omitidas");
      expect(rendered).toContain("linha-65");
      expect(rendered).not.toContain("linha-1\n");
      expect(rendered).toContain(`Log completo: ${logPath}`);
      expect(tailLines("a\nb\nc", 40)).toBe("a\nb\nc");
    } finally {
      if (existsSync(logPath)) unlinkSync(logPath);
    }
  });
});
