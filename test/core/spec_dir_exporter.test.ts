import { describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  buildModularSpecFiles,
  CANONICAL_SPEC_MODULE_FILES,
  exportEngineSpecDir,
  generateEngineSpecMarkdown,
  getMcpToolsDefinition,
  SPEC_DIR_ENTRY_FILE,
  SPEC_DIR_SUBFOLDER,
  VERSION,
} from "../../src/index.ts";
import {
  MCP_ALL_TOOLS_LIST_MAX_CHARS,
  MCP_DOMAIN_TOOLS_LIST_MAX_CHARS,
} from "../../src/config/mcp_limits.ts";

const REPO_ROOT = resolve(import.meta.dir, "..", "..");
const ENTRY_SCRIPT = resolve(REPO_ROOT, "src/bin.ts");
const MAX_MODULAR_BYTES = 38 * 1024; // 38.912 B

function extractHeadingLevels(markdown: string): number[] {
  const levels: number[] = [];
  for (const line of markdown.split("\n")) {
    const match = /^(#{1,6})\s+\S/.exec(line);
    if (match) {
      levels.push(match[1].length);
    }
  }
  return levels;
}

describe("Exportação Modular da Especificação (--dump-spec-dir)", () => {
  it("1. deve gerar exatamente os 9 arquivos determinísticos (incl. manifest.json) respeitando tetos rígidos, sem BOM/CRLF e com limpeza de obsoletos", () => {
    const tempDir = mkdtempSync(join(tmpdir(), "docgov spec dir "));
    try {
      const specsDir = join(tempDir, SPEC_DIR_SUBFOLDER);
      // Pre-popula um arquivo obsoleto em specs/ para validar limpeza automática
      exportEngineSpecDir(tempDir);
      const stalePath = join(specsDir, "obsolete_module.md");
      writeFileSync(stalePath, "# Obsoleto\n", "utf8");
      expect(existsSync(stalePath)).toBe(true);

      const result = exportEngineSpecDir(tempDir);
      expect(result.engineVersion).toBe(VERSION);
      expect(result.filesCount).toBe(9);
      expect(result.removedObsoleteFiles).toEqual(["specs/obsolete_module.md"]);
      expect(existsSync(stalePath)).toBe(false);

      const diskSpecs = readdirSync(specsDir).sort();
      expect(diskSpecs).toEqual(Array.from(CANONICAL_SPEC_MODULE_FILES).sort());

      const skillPath = join(tempDir, SPEC_DIR_ENTRY_FILE);
      expect(existsSync(skillPath)).toBe(true);

      for (const metric of result.files) {
        const raw = readFileSync(metric.absolutePath);
        const content = raw.toString("utf8");
        const bytes = raw.byteLength;
        const lines = content.split("\n").length;

        expect(content.startsWith("\uFEFF")).toBe(false);
        expect(content.includes("\r")).toBe(false);
        expect(content.endsWith("\n")).toBe(true);
        if (metric.relativePath === "manifest.json") {
          expect(content).toContain(`"engine_version": "${VERSION}"`);
        } else {
          expect(content).toContain(`v${VERSION}`);
        }

        expect(bytes).toBeLessThanOrEqual(MAX_MODULAR_BYTES);
        if (metric.relativePath === SPEC_DIR_ENTRY_FILE) {
          expect(lines).toBeLessThanOrEqual(350);
        } else {
          expect(lines).toBeLessThanOrEqual(400);
        }
      }
    } finally {
      rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it("2. deve manter zero perda de cobertura das 17 tools, zero ponteiro órfão e hierarquia limpa de headings", () => {
    const tools = getMcpToolsDefinition();
    expect(tools.length).toBe(17);
    expect(JSON.stringify(tools).length).toBeLessThanOrEqual(MCP_ALL_TOOLS_LIST_MAX_CHARS);

    const modularFiles = buildModularSpecFiles();
    expect(Object.keys(modularFiles).sort()).toEqual([
      "manifest.json",
      "skill_spec.md",
      "specs/audit_gen5.md",
      "specs/audit_gen6.md",
      "specs/audit_lifecycle.md",
      "specs/core_protocol.md",
      "specs/docx.md",
      "specs/juris.md",
      "specs/pncp.md",
    ]);

    const manifest = JSON.parse(modularFiles["manifest.json"]);
    expect(manifest.schema_version).toBe(2);
    expect(manifest.engine_version).toBe(VERSION);
    expect(manifest.default_server_name).toBe("docgov_engine_all");
    expect(manifest.domain_order).toEqual(["docs", "market", "juris", "audit"]);
    expect(manifest.total_tools).toBe(17);
    expect(manifest.total_tools_list_chars).toBe(JSON.stringify(tools).length);
    expect(manifest.domains.docs.tools_count).toBe(6);
    expect(manifest.domains.market.tools_count).toBe(2);
    expect(manifest.domains.juris.tools_count).toBe(2);
    expect(manifest.domains.audit.tools_count).toBe(7);
    for (const [slug, cap] of Object.entries(MCP_DOMAIN_TOOLS_LIST_MAX_CHARS)) {
      expect(manifest.domains[slug].tools_list_chars).toBeLessThanOrEqual(cap);
    }
    expect(manifest.total_tools_list_chars).toBeLessThanOrEqual(MCP_ALL_TOOLS_LIST_MAX_CHARS);
    expect(manifest.domains.docs.stj_bg_sync).toBe(false);
    expect(manifest.domains.market.stj_bg_sync).toBe(false);
    expect(manifest.domains.juris.stj_bg_sync).toBe(true);
    expect(manifest.domains.audit.stj_bg_sync).toBe(false);

    const skillContent = modularFiles["skill_spec.md"];
    expect(skillContent).toContain("REGRA DE RESOLUÇÃO DE CAMINHOS");
    expect(skillContent).toContain("[specs/core_protocol.md](specs/core_protocol.md)");

    const referencedTargets = new Set<string>();
    const linkMatches = skillContent.matchAll(/\[(specs\/[a-z0-9_]+\.md)\]\(\1\)/g);
    for (const m of linkMatches) {
      referencedTargets.add(m[1]);
    }
    for (const canonicalFile of CANONICAL_SPEC_MODULE_FILES) {
      expect(referencedTargets.has(`specs/${canonicalFile}`)).toBe(true);
    }
    for (const ref of referencedTargets) {
      expect(modularFiles[ref]).toBeDefined();
    }

    const combinedModulesText = Array.from(CANONICAL_SPEC_MODULE_FILES)
      .filter((f) => f !== "core_protocol.md")
      .map((f) => modularFiles[`specs/${f}`])
      .join("\n");

    for (const tool of tools) {
      expect(skillContent).toContain(`\`${tool.name}\``);
      expect(combinedModulesText).toMatch(new RegExp(`^### 2\\.\\d+\\. ${tool.name}\\b`, "m"));
    }

    const coreContent = modularFiles["specs/core_protocol.md"];
    expect(coreContent).toContain("[← Voltar ao Índice Canônico](../skill_spec.md)");
    expect(coreContent).not.toContain("(core_protocol.md)");
    expect(coreContent).not.toMatch(/^## 2\./m);
    expect(extractHeadingLevels(coreContent).slice(0, 2)).toEqual([1, 2]);

    expect(coreContent).toContain("24.972");
    expect(coreContent).toContain("unpdf@^3.1.0");
    expect(coreContent).toContain("P1");
    expect(coreContent).toContain("P2");
    expect(coreContent).toContain("P3");
    expect(coreContent).toContain("colSpan >= 3");
    expect(coreContent).toContain("ADR-E01");

    for (const modName of ["docx.md", "pncp.md", "juris.md", "audit_gen5.md", "audit_gen6.md", "audit_lifecycle.md"]) {
      const modContent = modularFiles[`specs/${modName}`];
      expect(modContent).toContain("[← Voltar ao Índice Canônico](../skill_spec.md)");
      expect(modContent).toContain("[Protocolo Transversal](core_protocol.md)");
      const levels = extractHeadingLevels(modContent);
      expect(levels[0]).toBe(1);
      expect(levels[1]).toBe(2);
      expect(levels[2]).toBe(3);
    }

    const forbiddenLegacyTokens = [
      "Itens 5..33",
      "autoTriggerKeywords",
      "agu_catalog",
      "tce_mg_catalog",
      "tce_pr_catalog",
      "Sub-Assert 29.",
      "unpdf@2.1",
      "POINTER <= 1024",
      "< 900 bytes",
      "Tier 1",
      "Tier 2",
      "Tier 3",
      "BigInt",
    ];
    for (const [relPath, content] of Object.entries(modularFiles)) {
      if (!relPath.endsWith(".md")) continue;
      for (const token of forbiddenLegacyTokens) {
        expect(content, `${relPath} não deve conter "${token}"`).not.toContain(token);
      }
    }
  });

  it(
    "3. deve suportar CLI simétrica (--dump-spec-dir <dir> e =<dir>) com espaços, idempotência e fail-fast negativo",
    () => {
      const tempDirA = mkdtempSync(join(tmpdir(), "docgov spec cli a "));
      const tempDirB = mkdtempSync(join(tmpdir(), "docgov spec cli b "));
      const legacySpecPath = join(tempDirA, "legacy_spec.md");
      try {
        const resSpace = spawnSync(
          process.execPath,
          [ENTRY_SCRIPT, "--dump-spec-dir", tempDirA],
          { cwd: REPO_ROOT, encoding: "utf8" },
        );
        expect(resSpace.status).toBe(0);

        const resEq = spawnSync(
          process.execPath,
          [ENTRY_SCRIPT, `--dump-spec-dir=${tempDirB}`],
          { cwd: REPO_ROOT, encoding: "utf8" },
        );
        expect(resEq.status).toBe(0);

        for (const rel of [
          "manifest.json",
          "skill_spec.md",
          ...Array.from(CANONICAL_SPEC_MODULE_FILES).map((f) => `specs/${f}`),
        ]) {
          const contentA = readFileSync(join(tempDirA, rel), "utf8");
          const contentB = readFileSync(join(tempDirB, rel), "utf8");
          expect(contentA).toBe(contentB);
        }

        // Paridade preservada do --dump-spec legado
        const resLegacy = spawnSync(
          process.execPath,
          [ENTRY_SCRIPT, "--dump-spec", legacySpecPath],
          { cwd: REPO_ROOT, encoding: "utf8" },
        );
        expect(resLegacy.status).toBe(0);
        expect(readFileSync(legacySpecPath, "utf8").trimEnd()).toBe(
          generateEngineSpecMarkdown().replace(/\r\n/g, "\n").trimEnd(),
        );

        // Casos negativos devem falhar com exitCode === 1
        const invalidInvocations = [
          ["--dump-spec-dir"],
          ["--dump-spec-dir="],
          ["--dump-spec-dir", ""],
          ["--dump-spec-dir", "--help"],
          ["--dump-spec-dir", "-x"],
        ];
        for (const cliArgs of invalidInvocations) {
          const failRes = spawnSync(process.execPath, [ENTRY_SCRIPT, ...cliArgs], {
            cwd: REPO_ROOT,
            encoding: "utf8",
          });
          expect(failRes.status).toBe(1);
        }
      } finally {
        rmSync(tempDirA, { recursive: true, force: true });
        rmSync(tempDirB, { recursive: true, force: true });
      }
    },
    20_000,
  );
});
