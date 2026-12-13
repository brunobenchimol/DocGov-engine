// Bumper Determinístico de Versão SemVer (release:bump <X.Y.Z> [--dry-run] [--with-spec] [--subtitle "..."] [--verbose])
import { existsSync, readFileSync, writeFileSync } from "fs";
import { join, resolve } from "path";
import { createCliSpinner, hasVerboseFlag, resolveBunBin, tailLines, writeFailLog } from "./cli_ux.ts";

export const SEMVER_STRICT_RE = /^\d+\.\d+\.\d+$/;

export interface BumpOptions {
  version: string;
  dryRun: boolean;
  withSpec: boolean;
  verbose: boolean;
  rootDir: string;
  date: string;
  subtitle?: string;
}

export interface FilePatchResult {
  file: string;
  changed: boolean;
  changes: number;
  hunks: string[];
  nextContent: string;
}

export function isValidSemver(v: string): boolean {
  return SEMVER_STRICT_RE.test(v);
}

export function parseBumpArgs(argv: string[], defaultRoot: string): { ok: true; opts: BumpOptions } | { ok: false; error: string } {
  let rootDir = defaultRoot;
  let date = new Date().toISOString().slice(0, 10);
  let subtitle: string | undefined;
  const positionals: string[] = [];

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--root" && i + 1 < argv.length) rootDir = resolve(argv[++i]!);
    else if (a.startsWith("--root=")) rootDir = resolve(a.slice("--root=".length));
    else if (a === "--date" && i + 1 < argv.length) date = argv[++i]!;
    else if (a.startsWith("--date=")) date = a.slice("--date=".length);
    else if ((a === "--subtitle" || a === "--title") && i + 1 < argv.length) subtitle = argv[++i]!.trim();
    else if (a.startsWith("--subtitle=")) subtitle = a.slice("--subtitle=".length).trim();
    else if (a.startsWith("--title=")) subtitle = a.slice("--title=".length).trim();
    else if (!a.startsWith("-")) positionals.push(a);
  }

  const version = positionals[0] ?? "";
  if (!isValidSemver(version)) {
    return {
      ok: false,
      error: `[FAIL] release:bump (SemVer inválido: "${version || "(vazio)"}")\nUso exato: bun run release:bump <X.Y.Z> [--dry-run] [--with-spec] [--subtitle "..."] [--verbose]`,
    };
  }
  return {
    ok: true,
    opts: {
      version,
      dryRun: argv.includes("--dry-run"),
      withSpec: argv.includes("--with-spec"),
      verbose: hasVerboseFlag(argv),
      rootDir,
      date,
      ...(subtitle ? { subtitle } : {}),
    },
  };
}

export function detectPredominantEol(content: string): "\r\n" | "\n" {
  const crlfCount = (content.match(/\r\n/g) ?? []).length;
  const lfCount = (content.replace(/\r\n/g, "").match(/\n/g) ?? []).length;
  return crlfCount > lfCount ? "\r\n" : "\n";
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function computeLineHunks(prev: string, next: string): string[] {
  const a = prev.split(/\r?\n/);
  const b = next.split(/\r?\n/);
  const hunks: string[] = [];
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i++) {
    if (a[i] !== b[i]) {
      if (a[i] !== undefined) hunks.push(`- L${i + 1}: ${a[i]}`);
      if (b[i] !== undefined) hunks.push(`+ L${i + 1}: ${b[i]}`);
      if (hunks.length >= 24) break;
    }
  }
  return hunks;
}

function makePatch(file: string, prev: string, next: string, changes: number): FilePatchResult {
  const changed = prev !== next;
  return { file, changed, changes: changed ? Math.max(changes, 1) : 0, hunks: changed ? computeLineHunks(prev, next) : [], nextContent: next };
}

export function patchPackageJson(prev: string, newVer: string): FilePatchResult {
  let count = 0;
  const next = prev.replace(/("version"\s*:\s*")\d+\.\d+\.\d+(")/, (_, p1, p2) => {
    count++;
    return `${p1}${newVer}${p2}`;
  });
  return makePatch("package.json", prev, next, count);
}

export function patchMetaTs(prev: string, newVer: string): FilePatchResult {
  let count = 0;
  const next = prev.replace(/(export\s+const\s+VERSION\s*=\s*["'])\d+\.\d+\.\d+(["'])/, (_, p1, p2) => {
    count++;
    return `${p1}${newVer}${p2}`;
  });
  return makePatch("src/constants/meta.ts", prev, next, count);
}

export function patchDocVersionRefs(
  file: string,
  prev: string,
  oldVer: string,
  newVer: string,
  subtitle?: string
): FilePatchResult {
  if (oldVer === newVer) return makePatch(file, prev, prev, 0);
  const oldEsc = escapeRe(oldVer);
  const cleanSubtitle = subtitle?.trim();
  const atualRe = new RegExp(
    `(Versão Atual\\s+\`v)${oldEsc}(\`)(?:\\s+\\((?:[^()\\n]|\\([^()\\n]*\\))*\\))?`,
    "g"
  );
  let count = 0;
  const lines = prev.split(/\r?\n/).map((line) => {
    let out = line;
    if (/^#\s+/.test(out)) {
      const r = out.replace(new RegExp(`\\(v${oldEsc}\\)`, "g"), `(v${newVer})`);
      if (r !== out) { count++; out = r; }
    }
    const rAtual = out.replace(
      atualRe,
      cleanSubtitle ? `$1${newVer}$2 (${cleanSubtitle})` : `$1${newVer}$2`
    );
    if (rAtual !== out) { count++; out = rAtual; }
    const rEng = out.replace(new RegExp(`("engine_version"\\s*:\\s*")${oldEsc}(")`, "g"), `$1${newVer}$2`);
    if (rEng !== out) {
      count++;
      out = rEng.replace(new RegExp(`\\(\`v${oldEsc}\`\\)`, "g"), `(\`v${newVer}\`)`);
    }
    return out;
  });
  const eol = detectPredominantEol(prev);
  return makePatch(file, prev, lines.join(eol), count);
}

export function patchRoadmap(prev: string, oldVer: string, newVer: string): FilePatchResult {
  let count = 0;
  const oldEsc = escapeRe(oldVer);
  const newEsc = escapeRe(newVer);
  const lines = prev.split(/\r?\n/).map((line) => {
    let out = line;
    if (/^#\s+/.test(out)) {
      const r = out.replace(new RegExp(`\\(v${oldEsc}\\)`, "g"), `(v${newVer})`);
      if (r !== out) { count++; out = r; }
    }
    if (new RegExp(`\\|\\s*\`v${newEsc}\``).test(out) && out.includes("[PLANEJADO]")) {
      out = out.replace("[PLANEJADO]", "[EM ANDAMENTO]");
      count++;
    }
    return out;
  });
  const eol = detectPredominantEol(prev);
  return makePatch("ROADMAP.md", prev, lines.join(eol), count);
}

export function patchChangelog(prev: string, newVer: string, date: string, subtitle?: string): FilePatchResult {
  if (new RegExp(`^## \\[${escapeRe(newVer)}\\]`, "m").test(prev)) {
    return makePatch("CHANGELOG.md", prev, prev, 0);
  }
  const eol = detectPredominantEol(prev);
  const title = subtitle?.trim() || "<TÍTULO>";
  const block = [
    `## [${newVer}] - ${date} — ${title}`,
    "",
    "### Added",
    "-",
    "",
    "### Changed",
    "-",
    "",
    "### Fixed",
    "-",
    "",
    "",
  ].join(eol);

  const firstHeadingIdx = prev.search(/^## \[/m);
  const next = firstHeadingIdx >= 0
    ? prev.slice(0, firstHeadingIdx) + block + prev.slice(firstHeadingIdx)
    : prev.trimEnd() + eol + eol + block;
  return makePatch("CHANGELOG.md", prev, next, 1);
}

export function planReleaseBump(opts: BumpOptions): { oldVersion: string; patches: FilePatchResult[] } {
  const pkgPath = join(opts.rootDir, "package.json");
  const pkgRaw = readFileSync(pkgPath, "utf-8");
  const oldVersion = (JSON.parse(pkgRaw) as { version?: string }).version ?? "0.0.0";
  const patches: FilePatchResult[] = [patchPackageJson(pkgRaw, opts.version)];

  const addIfExists = (rel: string, fn: (raw: string) => FilePatchResult) => {
    const abs = join(opts.rootDir, rel);
    if (existsSync(abs)) patches.push(fn(readFileSync(abs, "utf-8")));
  };

  addIfExists("src/constants/meta.ts", (raw) => patchMetaTs(raw, opts.version));
  addIfExists("README.md", (raw) => patchDocVersionRefs("README.md", raw, oldVersion, opts.version, opts.subtitle));
  addIfExists("docs/ARCHITECTURE_AND_MODULES.md", (raw) =>
    patchDocVersionRefs("docs/ARCHITECTURE_AND_MODULES.md", raw, oldVersion, opts.version, opts.subtitle)
  );
  addIfExists("ROADMAP.md", (raw) => patchRoadmap(raw, oldVersion, opts.version));
  addIfExists("CHANGELOG.md", (raw) => patchChangelog(raw, opts.version, opts.date, opts.subtitle));

  return { oldVersion, patches };
}

export function executeReleaseBump(opts: BumpOptions): { oldVersion: string; patches: FilePatchResult[]; specExitCode: number } {
  const spinner = createCliSpinner({ verbose: opts.verbose });
  spinner.start(`Preparando bump -> v${opts.version}${opts.dryRun ? " (dry-run)" : ""}...`);
  const { oldVersion, patches } = planReleaseBump(opts);

  if (!opts.dryRun) {
    for (const p of patches) {
      if (p.changed) writeFileSync(join(opts.rootDir, p.file), p.nextContent, "utf-8");
    }
  }
  spinner.stop();

  const tag = opts.dryRun ? "DRY-RUN" : "PASS";
  console.log(`[${tag}] release:bump (${oldVersion} -> ${opts.version} | ${patches.filter((p) => p.changed).length}/${patches.length} arquivos alterados)`);
  for (const p of patches) {
    const status = p.changed ? `${p.changes} alteração(ões)` : "sem alterações (idempotente)";
    console.log(`[${tag}] ${p.file} (${status})`);
    if (opts.verbose && p.hunks.length > 0) {
      for (const h of p.hunks) console.log(`  ${h}`);
    }
  }

  let specExitCode = 0;
  if (opts.withSpec && !opts.dryRun) {
    spinner.start("Executando bun run dump:spec...");
    const proc = Bun.spawnSync([resolveBunBin(), "run", "dump:spec"], { cwd: opts.rootDir, stdout: "pipe", stderr: "pipe" });
    spinner.stop();
    specExitCode = proc.exitCode;
    const out = new TextDecoder().decode(proc.stdout) + new TextDecoder().decode(proc.stderr);
    if (specExitCode === 0) {
      console.log("[PASS] dump:spec (docs/especificacao_motor.md sincronizado)");
      if (opts.verbose && out.trim()) console.log(out.trim());
    } else {
      const logPath = writeFailLog("dump_spec", out);
      console.error(`[FAIL] dump:spec (exit=${specExitCode})\n${tailLines(out, 40)}\nLog completo: ${logPath}`);
    }
  }
  return { oldVersion, patches, specExitCode };
}

if (import.meta.main) {
  const parsed = parseBumpArgs(process.argv.slice(2), join(import.meta.dir, ".."));
  if (!parsed.ok) {
    console.error(parsed.error);
    process.exit(1);
  }
  const res = executeReleaseBump(parsed.opts);
  process.exit(res.specExitCode === 0 ? 0 : 1);
}
