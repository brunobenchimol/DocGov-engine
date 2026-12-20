import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { collectFilesByExt } from "../../scripts/check_lines_helpers.ts";
import {
  ALL_DOMAINS,
  ALLOWED_CROSS_DOMAIN_RUNTIME_EDGES,
  DOMAIN_MANIFEST,
  classifySrcFile,
  parseDomainFlag,
} from "../../scripts/domain_manifest.ts";
import { detectDomainsFromChangedFiles } from "../../scripts/ci_detect_domains.ts";

const ROOT_DIR = resolve(import.meta.dir, "..", "..");

function extractRelativeImports(content: string): string[] {
  const specs: string[] = [];
  const re = /(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["'](\.\.?\/[^"']+)["']/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) {
    specs.push(m[1]!);
  }
  const dynRe = /import\(\s*["'](\.\.?\/[^"']+)["']\s*\)/g;
  while ((m = dynRe.exec(content)) !== null) {
    specs.push(m[1]!);
  }
  return specs;
}

describe("Fronteiras de Domínio & DAG de src/types/ (Onda A1)", () => {
  test("1. Todos os arquivos .ts em src/ estão classificados no DOMAIN_MANIFEST", () => {
    const srcFiles = collectFilesByExt(join(ROOT_DIR, "src"), ".ts", true);
    const unclassified: string[] = [];
    for (const abs of srcFiles) {
      const rel = abs.slice(ROOT_DIR.length + 1).replace(/\\/g, "/");
      if (!classifySrcFile(rel)) unclassified.push(rel);
    }
    expect(unclassified).toEqual([]);
  });

  test("2. Todas as 5 subpastas de test/ respeitam o manifesto (zero .test.ts órfão)", () => {
    const allTestFiles = collectFilesByExt(join(ROOT_DIR, "test"), ".ts", true).filter((f) =>
      f.endsWith(".test.ts")
    );
    const allowedPrefixes = ALL_DOMAINS.flatMap((d) => DOMAIN_MANIFEST[d].testPaths);
    const orphans: string[] = [];
    for (const abs of allTestFiles) {
      const rel = abs.slice(ROOT_DIR.length + 1).replace(/\\/g, "/");
      if (!allowedPrefixes.some((p) => rel.startsWith(`${p}/`))) orphans.push(rel);
    }
    expect(orphans).toEqual([]);
    expect(allTestFiles.length).toBeGreaterThanOrEqual(108);
  });

  test("3. src/types/ forma um DAG estrito (zero ciclos de importação)", () => {
    const typesDir = join(ROOT_DIR, "src", "types");
    const files = collectFilesByExt(typesDir, ".ts", true);
    const graph = new Map<string, string[]>();

    for (const abs of files) {
      const rel = abs.slice(ROOT_DIR.length + 1).replace(/\\/g, "/");
      const content = readFileSync(abs, "utf-8");
      const deps: string[] = [];
      for (const spec of extractRelativeImports(content)) {
        const targetAbs = resolve(dirname(abs), spec);
        const targetRel = targetAbs.slice(ROOT_DIR.length + 1).replace(/\\/g, "/");
        if (targetRel.startsWith("src/types/") && existsSync(targetAbs)) {
          deps.push(targetRel);
        }
      }
      graph.set(rel, deps);
    }

    const visiting = new Set<string>();
    const visited = new Set<string>();
    const cycles: string[] = [];

    function dfs(node: string, stack: string[]) {
      if (visiting.has(node)) {
        cycles.push([...stack.slice(stack.indexOf(node)), node].join(" -> "));
        return;
      }
      if (visited.has(node)) return;
      visiting.add(node);
      for (const dep of graph.get(node) ?? []) {
        dfs(dep, [...stack, node]);
      }
      visiting.delete(node);
      visited.add(node);
    }

    for (const node of graph.keys()) dfs(node, []);
    expect(cycles).toEqual([]);
  });

  test("4. Zero imports cruzados proibidos entre docs, market, juris e audit", () => {
    const srcFiles = collectFilesByExt(join(ROOT_DIR, "src"), ".ts", true);
    const allowedSet = new Set(
      ALLOWED_CROSS_DOMAIN_RUNTIME_EDGES.map((e) => `${e.from} -> ${e.to}`)
    );
    const violations: string[] = [];

    for (const abs of srcFiles) {
      const rel = abs.slice(ROOT_DIR.length + 1).replace(/\\/g, "/");
      const fromDomain = classifySrcFile(rel);
      if (!fromDomain || fromDomain === "core") continue;

      const content = readFileSync(abs, "utf-8");
      for (const spec of extractRelativeImports(content)) {
        const targetAbs = resolve(dirname(abs), spec);
        if (!existsSync(targetAbs)) continue;
        const targetRel = targetAbs.slice(ROOT_DIR.length + 1).replace(/\\/g, "/");
        const toDomain = classifySrcFile(targetRel);
        if (!toDomain || toDomain === "core" || toDomain === fromDomain) continue;

        const edge = `${rel} -> ${targetRel}`;
        if (!allowedSet.has(edge)) {
          violations.push(`[${fromDomain} -> ${toDomain}] ${edge}`);
        }
      }
    }

    expect(violations).toEqual([]);
  });

  test("5. parseDomainFlag e detectDomainsFromChangedFiles respeitam filtro e run_full", () => {
    expect(parseDomainFlag([])).toBeNull();
    expect(parseDomainFlag(["--domain=juris"])).toEqual(["juris"]);
    expect(parseDomainFlag(["--domain", "docs,audit"])).toEqual(["docs", "audit"]);
    expect(parseDomainFlag(["--domain=all"])).toEqual([...ALL_DOMAINS]);
    expect(() => parseDomainFlag(["--domain=invalido"])).toThrow();

    expect(detectDomainsFromChangedFiles(["src/tools/juris/fetch_juris.ts"])).toEqual({
      runFull: false,
      domains: ["juris"],
      reason: "Domínios isolados alterados: juris",
    });
    expect(detectDomainsFromChangedFiles(["src/tools/pncp/search_contracts.ts", "test/docs/inspect.test.ts"]).domains).toEqual([
      "docs",
      "market",
    ]);
    expect(detectDomainsFromChangedFiles(["scripts/check_lines.ts"]).runFull).toBe(true);
    expect(detectDomainsFromChangedFiles([".github/workflows/ci.yml"]).runFull).toBe(true);
    expect(detectDomainsFromChangedFiles(["src/shared/errors/juris.ts"]).runFull).toBe(true);
  });

  test("6. Entrypoint e camada MCP lazy têm zero imports estáticos de módulos de domínio", () => {
    const guardedFiles = [
      "src/bin.ts",
      "src/mcp/server.ts",
      "src/mcp/domain_router.ts",
      "src/mcp/domain_loaders.ts",
    ];
    const forbiddenSegments = [
      "tools/juris",
      "tools/pncp",
      "tools/inspect",
      "tools/bootstrap",
      "tools/build_template",
      "tools/fill_template",
      "tools/audit",
      "tools/technical_note",
      "contracts/",
      "arp/",
      "bidding/",
      "direct_contracting/",
      "demo_costs/",
      "engineering/",
      "stj_bg_sync",
      "tool_dispatchers",
    ];
    const staticRe = /(?:^|\n)\s*(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?["'](\.\.?\/[^"']+)["']/g;
    const violations: string[] = [];

    for (const rel of guardedFiles) {
      const abs = join(ROOT_DIR, rel);
      expect(existsSync(abs)).toBe(true);
      const content = readFileSync(abs, "utf-8");
      let m: RegExpExecArray | null;
      staticRe.lastIndex = 0;
      while ((m = staticRe.exec(content)) !== null) {
        const spec = m[1]!;
        const targetRel = resolve(dirname(abs), spec).slice(ROOT_DIR.length + 1).replace(/\\/g, "/");
        if (forbiddenSegments.some((seg) => targetRel.includes(seg))) {
          violations.push(`${rel} -> ${targetRel} (static import proibido)`);
        }
      }
      if (rel !== "src/mcp/domain_loaders.ts") {
        // Apenas domain_loaders.ts e o hook condicional stj_bg_sync em server.ts usam lazy import de domínio
        const dynRe = /import\(\s*["'](\.\.?\/[^"']+)["']\s*\)/g;
        while ((m = dynRe.exec(content)) !== null) {
          const spec = m[1]!;
          const targetRel = resolve(dirname(abs), spec).slice(ROOT_DIR.length + 1).replace(/\\/g, "/");
          if (rel === "src/mcp/server.ts" && targetRel.endsWith("src/mcp/stj_bg_sync.ts")) continue;
          if (forbiddenSegments.some((seg) => targetRel.includes(seg))) {
            violations.push(`${rel} -> ${targetRel} (dynamic import fora de domain_loaders.ts)`);
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
