import { describe, expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import {
  detectPredominantEol,
  executeReleaseBump,
  isValidSemver,
  parseBumpArgs,
  patchChangelog,
  patchDocVersionRefs,
  planReleaseBump,
} from "../../scripts/release_bump.ts";

function createSyntheticRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), "docgov-bump-test-"));
  mkdirSync(join(dir, "src", "constants"), { recursive: true });
  mkdirSync(join(dir, "docs"), { recursive: true });

  writeFileSync(join(dir, "package.json"), '{\n  "name": "docgov-engine",\n  "version": "1.7.13"\n}\n', "utf-8");
  writeFileSync(join(dir, "src", "constants", "meta.ts"), 'export const VERSION = "1.7.13";\n', "utf-8");
  writeFileSync(
    join(dir, "README.md"),
    [
      "# docgov-engine — Motor Standalone (v1.7.13)",
      "## 2. Destaques — Versão Atual `v1.7.13`",
      "- Histórico mantido (`v1.7.13`): nota anterior intacta.",
      '1. **Rastreabilidade (`v1.7.13`):** `"engine_version": "1.7.13"` na raiz.',
    ].join("\n") + "\n",
    "utf-8"
  );
  writeFileSync(
    join(dir, "docs", "ARCHITECTURE_AND_MODULES.md"),
    "# Arquitetura e Índice de Módulos — docgov-engine (v1.7.13)\nCorpo preservado.\n",
    "utf-8"
  );
  writeFileSync(
    join(dir, "ROADMAP.md"),
    [
      "# ROADMAP OFICIAL — docgov-engine (v1.1.x+)",
      "| **Geração 7.13** | `v1.7.13` | Base | `[CONCLUÍDO]` |",
      "| **Geração 7.14** | `v1.7.14` | Trilha B | `[PLANEJADO]` |",
      "| **Geração 7.15** | `v1.7.15` | Onda 4 | `[PLANEJADO]` |",
    ].join("\n") + "\n",
    "utf-8"
  );
  writeFileSync(
    join(dir, "CHANGELOG.md"),
    [
      "# Changelog",
      "",
      "---",
      "",
      "## [1.7.13] - 2026-12-07 — Base",
      "",
      "### Fixed",
      "- Item anterior.",
    ].join("\n") + "\n",
    "utf-8"
  );
  return dir;
}

describe("scripts/release_bump.ts", () => {
  test("rejeita SemVer invalido e aceita formato estrito X.Y.Z", () => {
    expect(isValidSemver("1.7.14")).toBe(true);
    expect(isValidSemver("v1.7.14")).toBe(false);
    expect(isValidSemver("1.7")).toBe(false);
    expect(isValidSemver("1.7.14-beta.1")).toBe(false);
    expect(isValidSemver("")).toBe(false);

    const bad = parseBumpArgs(["v1.7.14"], "/repo");
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error).toContain("SemVer inválido");

    const ok = parseBumpArgs(["1.7.14", "--dry-run", "--verbose", "--date=2026-12-13"], "/repo");
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.opts.version).toBe("1.7.14");
      expect(ok.opts.dryRun).toBe(true);
      expect(ok.opts.verbose).toBe(true);
      expect(ok.opts.date).toBe("2026-12-13");
    }
  });

  test("--dry-run gera plano de mudancas sem modificar nenhum arquivo em disco", () => {
    const dir = createSyntheticRepo();
    try {
      const beforePkg = readFileSync(join(dir, "package.json"), "utf-8");
      const beforeChangelog = readFileSync(join(dir, "CHANGELOG.md"), "utf-8");

      const res = executeReleaseBump({
        version: "1.7.14",
        dryRun: true,
        withSpec: false,
        verbose: false,
        rootDir: dir,
        date: "2026-12-13",
      });

      expect(res.patches.filter((p) => p.changed).length).toBe(6);
      expect(readFileSync(join(dir, "package.json"), "utf-8")).toBe(beforePkg);
      expect(readFileSync(join(dir, "CHANGELOG.md"), "utf-8")).toBe(beforeChangelog);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("execucao normal atualiza todos os alvos e preserva texto semantico historico", () => {
    const dir = createSyntheticRepo();
    try {
      executeReleaseBump({
        version: "1.7.14",
        dryRun: false,
        withSpec: false,
        verbose: true,
        rootDir: dir,
        date: "2026-12-13",
      });

      expect(readFileSync(join(dir, "package.json"), "utf-8")).toContain('"version": "1.7.14"');
      expect(readFileSync(join(dir, "src", "constants", "meta.ts"), "utf-8")).toContain('VERSION = "1.7.14"');

      const readme = readFileSync(join(dir, "README.md"), "utf-8");
      expect(readme).toContain("# docgov-engine — Motor Standalone (v1.7.14)");
      expect(readme).toContain("Versão Atual `v1.7.14`");
      expect(readme).toContain('"engine_version": "1.7.14"');
      expect(readme).toContain("- Histórico mantido (`v1.7.13`): nota anterior intacta.");

      const arch = readFileSync(join(dir, "docs", "ARCHITECTURE_AND_MODULES.md"), "utf-8");
      expect(arch).toContain("(v1.7.14)");
      expect(arch).toContain("Corpo preservado.");

      const roadmap = readFileSync(join(dir, "ROADMAP.md"), "utf-8");
      expect(roadmap).toContain("| **Geração 7.14** | `v1.7.14` | Trilha B | `[EM ANDAMENTO]` |");
      expect(roadmap).toContain("| **Geração 7.15** | `v1.7.15` | Onda 4 | `[PLANEJADO]` |");

      const changelog = readFileSync(join(dir, "CHANGELOG.md"), "utf-8");
      expect(changelog).toContain("## [1.7.14] - 2026-12-13 — <TÍTULO>");
      expect(changelog).toContain("### Added");
      expect(changelog.indexOf("## [1.7.14]")).toBeLessThan(changelog.indexOf("## [1.7.13]"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("idempotencia: executar duas vezes nao duplica secao no CHANGELOG.md nem re-altera arquivos", () => {
    const dir = createSyntheticRepo();
    try {
      const opts = { version: "1.7.14", dryRun: false, withSpec: false, verbose: false, rootDir: dir, date: "2026-12-13" };
      executeReleaseBump(opts);
      const afterFirst = readFileSync(join(dir, "CHANGELOG.md"), "utf-8");

      const second = planReleaseBump(opts);
      expect(second.patches.every((p) => !p.changed)).toBe(true);

      executeReleaseBump(opts);
      const afterSecond = readFileSync(join(dir, "CHANGELOG.md"), "utf-8");
      expect(afterSecond).toBe(afterFirst);
      expect(afterSecond.match(/## \[1\.7\.14\]/g)?.length).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("atualiza ou remove subtitulo defasado em Versao Atual no README.md via --subtitle/--title sem afetar historico", () => {
    const dir = createSyntheticRepo();
    try {
      writeFileSync(
        join(dir, "README.md"),
        [
          "# docgov-engine — Motor Standalone (v1.7.13)",
          "## 2. Destaques da Série `v1.7.x` — Versão Atual `v1.7.13` (Onda Anterior: Teste (Sub))",
          "- **Onda Anterior (`v1.7.13`):** histórico preservado integralmente.",
        ].join("\n") + "\n",
        "utf-8"
      );

      const parsed = parseBumpArgs(["1.7.14", "--subtitle=Onda Nova: STF/STJ"], dir);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        expect(parsed.opts.subtitle).toBe("Onda Nova: STF/STJ");
        executeReleaseBump(parsed.opts);
      }

      const readmeWithSub = readFileSync(join(dir, "README.md"), "utf-8");
      expect(readmeWithSub).toContain(
        "## 2. Destaques da Série `v1.7.x` — Versão Atual `v1.7.14` (Onda Nova: STF/STJ)"
      );
      expect(readmeWithSub).not.toContain("(Onda Anterior: Teste (Sub))");
      expect(readmeWithSub).toContain("- **Onda Anterior (`v1.7.13`):** histórico preservado integralmente.");
      expect(readFileSync(join(dir, "CHANGELOG.md"), "utf-8")).toContain(" — Onda Nova: STF/STJ");

      const withoutSub = patchDocVersionRefs("README.md", readmeWithSub, "1.7.14", "1.7.15");
      expect(withoutSub.nextContent).toContain("## 2. Destaques da Série `v1.7.x` — Versão Atual `v1.7.15`\n");
      expect(withoutSub.nextContent).not.toContain("(Onda Nova: STF/STJ)");

      const parsedTitle = parseBumpArgs(["1.7.15", "--title", "Onda Cinco"], dir);
      expect(parsedTitle.ok).toBe(true);
      if (parsedTitle.ok) expect(parsedTitle.opts.subtitle).toBe("Onda Cinco");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("preserva EOL predominante (CRLF vs LF) em CHANGELOG.md e README.md sem ruido de diff", () => {
    const crlfChangelog = ["# Changelog", "", "---", "", "## [1.7.13] - 2026-12-07 — Base", "", "- Item."].join("\r\n") + "\r\n";
    expect(detectPredominantEol(crlfChangelog)).toBe("\r\n");
    const patchedCrlf = patchChangelog(crlfChangelog, "1.7.14", "2026-12-13");
    expect(patchedCrlf.changed).toBe(true);
    expect(patchedCrlf.nextContent).toContain("## [1.7.14] - 2026-12-13 — <TÍTULO>\r\n\r\n### Added\r\n");
    expect(patchedCrlf.nextContent.replace(/\r\n/g, "")).not.toContain("\n");

    const mixedMostlyLf = [
      "# Changelog\r\n",
      "",
      "---",
      "",
      "## [1.7.13] - 2026-12-07 — Base",
      "",
      "### Fixed",
      "- Item 1.",
      "- Item 2.",
      "- Item 3.",
    ].join("\n") + "\n";
    expect(detectPredominantEol(mixedMostlyLf)).toBe("\n");
    const patchedLf = patchChangelog(mixedMostlyLf, "1.7.14", "2026-12-13");
    expect(patchedLf.nextContent).toContain("## [1.7.14] - 2026-12-13 — <TÍTULO>\n\n### Added\n");
    expect((patchedLf.nextContent.match(/\r\n/g) ?? []).length).toBe(1);

    const dir = createSyntheticRepo();
    try {
      writeFileSync(join(dir, "CHANGELOG.md"), crlfChangelog, "utf-8");
      executeReleaseBump({
        version: "1.7.14",
        dryRun: false,
        withSpec: false,
        verbose: false,
        rootDir: dir,
        date: "2026-12-13",
      });
      const diskChangelog = readFileSync(join(dir, "CHANGELOG.md"), "utf-8");
      expect(diskChangelog.replace(/\r\n/g, "")).not.toContain("\n");
      expect(diskChangelog).toContain("## [1.7.14] - 2026-12-13 — <TÍTULO>\r\n");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
