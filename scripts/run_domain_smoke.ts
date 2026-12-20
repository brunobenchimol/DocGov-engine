// ============================================================================
// Runner Seletivo de Smoke por Domínio (smoke:domain:<slug>) — Onda A1
// Hermético por padrão (zero rede externa obrigatória em PRs/local).
// ============================================================================

import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  ALL_DOMAINS,
  DOMAIN_MANIFEST,
  parseDomainFlag,
  type DomainSlug,
} from "./domain_manifest.ts";
import { resolveBunBin } from "./cli_ux.ts";
import { VERSION } from "../src/constants/meta.ts";
import { createSampleRawDocx } from "../test/helpers/fixtures.ts";

interface SmokeCheckResult {
  domain: DomainSlug;
  check: string;
  ok: boolean;
  detail?: string;
}

function runSubprocess(cmd: string[], cwd: string): { exitCode: number; out: string } {
  const proc = Bun.spawnSync(cmd, { cwd, stdout: "pipe", stderr: "pipe" });
  const stdout = new TextDecoder().decode(proc.stdout);
  const stderr = new TextDecoder().decode(proc.stderr);
  return { exitCode: proc.exitCode, out: `${stdout}\n${stderr}`.trim() };
}

async function runDocsSmoke(rootDir: string): Promise<SmokeCheckResult> {
  const tmp = mkdtempSync(join(tmpdir(), "docgov_smoke_docs_"));
  try {
    const docxPath = join(tmp, "sample.docx");
    const outJson = join(tmp, "inspect.json");
    await createSampleRawDocx(docxPath);
    const bun = resolveBunBin();
    const res = runSubprocess(
      [bun, "run", "src/bin.ts", "--inspect", docxPath, "--out", outJson, "--compact"],
      rootDir
    );
    const ok =
      res.exitCode === 0 &&
      (existsSync(outJson) ||
        (res.out.includes('"status":"success"') && res.out.includes('"delivery_mode":"INLINE"')));
    return { domain: "docs", check: "inspect-docx-fixture", ok, detail: ok ? undefined : res.out.slice(-400) };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function runCliFlagSmoke(
  rootDir: string,
  domain: DomainSlug,
  check: string,
  args: string[],
  mustContain: string
): SmokeCheckResult {
  const bun = resolveBunBin();
  const res = runSubprocess([bun, "run", ...args], rootDir);
  const ok = res.exitCode === 0 && res.out.includes(mustContain);
  return { domain, check, ok, detail: ok ? undefined : res.out.slice(-400) };
}

async function executeDomainSmokes(
  rootDir: string,
  domains: readonly DomainSlug[]
): Promise<SmokeCheckResult[]> {
  const results: SmokeCheckResult[] = [];
  for (const domain of domains) {
    for (const kind of DOMAIN_MANIFEST[domain].smokeKinds) {
      if (kind === "fixture") {
        results.push(await runDocsSmoke(rootDir));
      } else if (kind === "pncp-help") {
        results.push(
          runCliFlagSmoke(rootDir, domain, "pncp-cli-help", ["src/bin.ts", "--help"], "--fetch-pncp")
        );
      } else if (kind === "juris-probe-help") {
        results.push(
          runCliFlagSmoke(rootDir, domain, "juris-cli-help", ["src/bin.ts", "--help"], "--search-juris")
        );
      } else if (kind === "audit-cli") {
        results.push(
          runCliFlagSmoke(rootDir, domain, "audit-cli-help", ["src/bin.ts", "--help"], "--generate-audit-docx")
        );
      } else if (kind === "core-cli") {
        results.push(
          runCliFlagSmoke(rootDir, domain, "core-version", ["src/bin.ts", "--version"], `v${VERSION}`)
        );
      }
    }
  }
  return results;
}

async function main(): Promise<void> {
  const rootDir = resolve(import.meta.dir, "..");
  const domains = parseDomainFlag(process.argv.slice(2)) ?? [...ALL_DOMAINS];
  const results = await executeDomainSmokes(rootDir, domains);
  let pass = 0;
  let fail = 0;
  for (const r of results) {
    if (r.ok) {
      pass++;
      console.log(`[PASS] smoke:${r.domain}:${r.check}`);
    } else {
      fail++;
      console.error(`[FAIL] smoke:${r.domain}:${r.check}`);
      if (r.detail) console.error(r.detail);
    }
  }
  console.log(`Resumo: PASS=${pass} | FAIL=${fail} | FALSE_POSITIVE=0 | NEEDS_URL_REFRESH=0`);
  process.exit(fail === 0 ? 0 : 1);
}

if (import.meta.main) {
  await main();
}
