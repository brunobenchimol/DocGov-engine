// ============================================================================
// Detector de Domínios Alterados para GitHub Actions PR Path-Filter (Onda A1)
// Zero actions de terceiros: usa git diff + DOMAIN_MANIFEST (SSOT).
// ============================================================================

import { appendFileSync } from "node:fs";
import {
  ALL_DOMAINS,
  FULL_RUN_TRIGGER_PATHS,
  classifyRepoPath,
  type DomainSlug,
} from "./domain_manifest.ts";
import { resolveGitBin } from "./cli_ux.ts";

export interface CiDomainSelection {
  runFull: boolean;
  domains: DomainSlug[];
  reason: string;
}

export function detectDomainsFromChangedFiles(
  changedFiles: readonly string[]
): CiDomainSelection {
  if (changedFiles.length === 0) {
    return {
      runFull: true,
      domains: [...ALL_DOMAINS],
      reason: "Nenhum arquivo alterado detectado; executando bateria integral por segurança.",
    };
  }

  const touched = new Set<DomainSlug>();
  for (const raw of changedFiles) {
    const rel = raw.replace(/\\/g, "/").trim();
    if (!rel) continue;

    // Documentação pura não exige filtro restritivo, mas não aciona runFull por si só
    if (rel.endsWith(".md") && !rel.startsWith("docs/especificacao_motor.md")) {
      continue;
    }

    if (
      FULL_RUN_TRIGGER_PATHS.some((p) =>
        p.endsWith("/") ? rel.startsWith(p) : rel === p
      )
    ) {
      return {
        runFull: true,
        domains: [...ALL_DOMAINS],
        reason: `Arquivo compartilhado/infra alterado: ${rel}`,
      };
    }

    const domain = classifyRepoPath(rel);
    if (!domain || domain === "core") {
      return {
        runFull: true,
        domains: [...ALL_DOMAINS],
        reason: `Arquivo core ou não classificado alterado: ${rel}`,
      };
    }
    touched.add(domain);
  }

  if (touched.size === 0) {
    return {
      runFull: true,
      domains: [...ALL_DOMAINS],
      reason: "Apenas metadados/docs alterados; executando validação integral segura.",
    };
  }

  const ordered = ALL_DOMAINS.filter((d) => touched.has(d));
  return {
    runFull: false,
    domains: ordered,
    reason: `Domínios isolados alterados: ${ordered.join(", ")}`,
  };
}

function getChangedFilesFromGit(baseRef: string): string[] {
  const git = resolveGitBin();
  const res = Bun.spawnSync([git, "diff", "--name-only", `${baseRef}...HEAD`], {
    stdout: "pipe",
    stderr: "pipe",
  });
  if (res.exitCode !== 0) {
    const stderr = new TextDecoder().decode(res.stderr).trim();
    console.warn(`[ci_detect_domains] Falha em git diff ${baseRef}...HEAD: ${stderr}`);
    return [];
  }
  return new TextDecoder()
    .decode(res.stdout)
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function main(): void {
  const args = process.argv.slice(2);
  let baseRef = process.env.GITHUB_BASE_REF ? `origin/${process.env.GITHUB_BASE_REF}` : "origin/main";
  let forceFull = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === "--full") forceFull = true;
    else if (a === "--base" && i + 1 < args.length) baseRef = args[++i]!;
    else if (a.startsWith("--base=")) baseRef = a.slice("--base=".length);
  }

  const selection: CiDomainSelection = forceFull
    ? { runFull: true, domains: [...ALL_DOMAINS], reason: "Execução integral forçada (--full / push main)." }
    : detectDomainsFromChangedFiles(getChangedFilesFromGit(baseRef));

  const csv = selection.domains.join(",");
  const jsonArray = JSON.stringify(selection.domains);
  console.log(`run_full=${selection.runFull}`);
  console.log(`domains_csv=${csv}`);
  console.log(`domains_json=${jsonArray}`);
  console.log(`reason=${selection.reason}`);

  const ghOutput = process.env.GITHUB_OUTPUT;
  if (ghOutput) {
    appendFileSync(
      ghOutput,
      `run_full=${selection.runFull}\ndomains_csv=${csv}\ndomains_json=${jsonArray}\n`
    );
  }
}

if (import.meta.main) {
  main();
}
