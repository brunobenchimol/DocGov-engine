import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import {
  collectRepoProbe,
  extractMetaVersion,
  formatProbeReport,
  parseRoadmapMilestones,
  summarizeGitStatus,
  type RepoProbeSnapshot,
} from "../../scripts/repo_probe.ts";

describe("scripts/repo_probe.ts", () => {
  test("extractMetaVersion extrai VERSION corretamente", () => {
    expect(extractMetaVersion('export const VERSION = "1.7.13";\n')).toBe("1.7.13");
    expect(extractMetaVersion("export const OTHER = 1;")).toBe("UNKNOWN");
  });

  test("parseRoadmapMilestones extrai ultimo concluido e proximo ativo", () => {
    const md = [
      "| Geração | Versão | Foco | Status |",
      "| :--- | :--- | :--- | :--- |",
      "| **Geração 7.12** | `v1.7.12` | Fix | `[CONCLUÍDO]` |",
      "| **Geração 7.13** | `v1.7.13` | Guard (`<= 500L \\| <= 43 KB`) | `[CONCLUÍDO]` |",
      "| **Geração 7.14** | `v1.7.14` | Trilha B | `[PLANEJADO]` |",
      "| **Geração 7.15** | `v1.7.15` | Onda 4 | `[PLANEJADO]` |",
    ].join("\n");

    const parsed = parseRoadmapMilestones(md);
    expect(parsed.lastCompleted).toEqual({
      generation: "Geração 7.13",
      version: "v1.7.13",
      status: "CONCLUÍDO",
    });
    expect(parsed.nextActive).toEqual({
      generation: "Geração 7.14",
      version: "v1.7.14",
      status: "PLANEJADO",
    });
  });

  test("parseRoadmapMilestones prioriza EM ANDAMENTO sobre PLANEJADO", () => {
    const md = [
      "| **Geração 7.13** | `v1.7.13` | Higiene | `[CONCLUÍDO]` |",
      "| **Geração 7.14** | `v1.7.14` | Onda 3 | `[EM ANDAMENTO]` |",
      "| **Geração 7.15** | `v1.7.15` | Onda 4 | `[PLANEJADO]` |",
    ].join("\n");

    const parsed = parseRoadmapMilestones(md);
    expect(parsed.nextActive?.version).toBe("v1.7.14");
    expect(parsed.nextActive?.status).toBe("EM ANDAMENTO");
  });

  test("summarizeGitStatus contabiliza staged, modified e untracked", () => {
    const clean = summarizeGitStatus("", "main", "abc1234");
    expect(clean.clean).toBe(true);
    expect(clean.lines).toEqual([]);

    const dirty = summarizeGitStatus(" M package.json\nA  scripts/a.ts\n?? tmp.txt\n", "main", "abc1234");
    expect(dirty.clean).toBe(false);
    expect(dirty.modified).toBe(1);
    expect(dirty.staged).toBe(1);
    expect(dirty.untracked).toBe(1);
  });

  test("formatProbeReport respeita teto < 1.5 KB no modo padrao e expande no --verbose", () => {
    const snapshot: RepoProbeSnapshot = {
      pkgVersion: "1.7.13",
      metaVersion: "1.7.13",
      versionParity: true,
      git: { branch: "main", head: "37e861b", clean: true, modified: 0, untracked: 0, staged: 0, lines: [] },
      lastCompleted: { generation: "Geração 7.13", version: "v1.7.13", status: "CONCLUÍDO" },
      nextActive: { generation: "Geração 7.14", version: "v1.7.14", status: "PLANEJADO" },
      mcpToolsCount: 16,
      toolsListChars: 24457,
      instructionsBytes: 3800,
      agentsLines: 44,
      agentsBytes: 4200,
      testFilesCount: 70,
      guardSummary: {
        totalTs: 290,
        failures: 0,
        warnings: 0,
        maxLines: 495,
        maxKb: 39.5,
        topFiles: ["src/a.ts (495L | 39.50 KB)"],
      },
      binary: { present: false, file: "bin/docgov-engine", reportedVersion: null, status: "ABSENT" },
    };

    const compact = formatProbeReport(snapshot, false);
    expect(Buffer.byteLength(compact, "utf-8")).toBeLessThan(1536);
    expect(compact).toContain("[PASS] version (OK (1.7.13))");
    expect(compact).not.toContain("--- VERBOSE DETAILS ---");

    const verbose = formatProbeReport(snapshot, true);
    expect(verbose).toContain("--- VERBOSE DETAILS ---");
    expect(verbose).toContain("top .ts by size:");
  });

  test("collectRepoProbe opera isoladamente sobre diretorio sintetico", () => {
    const tmp = mkdtempSync(join(tmpdir(), "docgov-probe-test-"));
    try {
      mkdirSync(join(tmp, "src", "constants"), { recursive: true });
      mkdirSync(join(tmp, "test"), { recursive: true });
      writeFileSync(join(tmp, "package.json"), JSON.stringify({ version: "1.7.13" }), "utf-8");
      writeFileSync(join(tmp, "src", "constants", "meta.ts"), 'export const VERSION = "1.7.13";\n', "utf-8");
      writeFileSync(join(tmp, "AGENTS.md"), "# Estatuto\nLinha 2\n", "utf-8");
      writeFileSync(
        join(tmp, "ROADMAP.md"),
        "| **Geração 7.13** | `v1.7.13` | Base | `[CONCLUÍDO]` |\n| **Geração 7.14** | `v1.7.14` | Prox | `[PLANEJADO]` |\n",
        "utf-8"
      );
      writeFileSync(join(tmp, "test", "sample.test.ts"), "export {};\n", "utf-8");

      const snap = collectRepoProbe(tmp);
      expect(snap.versionParity).toBe(true);
      expect(snap.testFilesCount).toBe(1);
      expect(snap.guardSummary.failures).toBe(0);
      expect(snap.lastCompleted?.version).toBe("v1.7.13");
      expect(snap.nextActive?.version).toBe("v1.7.14");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
