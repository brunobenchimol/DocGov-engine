// Utilitários compartilhados de UX CLI & Portabilidade (LLM-Friendly + TTY) — scripts/cli_ux.ts
import { writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

export interface CliSpinner {
  start(label: string): void;
  update(label: string): void;
  stop(): void;
}

export function hasVerboseFlag(argv: string[]): boolean {
  return argv.includes("--verbose") || argv.includes("-v");
}

export function isInteractiveTty(): boolean {
  return Boolean(process.stderr.isTTY) && !process.env.CI;
}

export function resolveBunBin(): string {
  return process.execPath || Bun.which("bun") || "bun";
}

export function resolveGitBin(): string {
  return Bun.which("git") || "git";
}

export function tailLines(text: string, maxLines = 40): string {
  const lines = text.replace(/\r\n/g, "\n").trimEnd().split("\n");
  if (lines.length <= maxLines) return lines.join("\n");
  return `... (+${lines.length - maxLines} linhas omitidas; veja o log completo)\n` + lines.slice(-maxLines).join("\n");
}

export function writeFailLog(gateName: string, content: string): string {
  const safeGate = gateName.replace(/[^a-zA-Z0-9_-]/g, "_");
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const logPath = join(tmpdir(), `docgov_verify_fail_${safeGate}_${stamp}.log`);
  writeFileSync(logPath, content, "utf-8");
  return logPath;
}

export function createCliSpinner(options?: { enabled?: boolean; verbose?: boolean }): CliSpinner {
  const verbose = Boolean(options?.verbose);
  const enabled = options?.enabled ?? isInteractiveTty();

  if (verbose) {
    return {
      start: (label) => { process.stderr.write(`==> ${label}\n`); },
      update: (label) => { process.stderr.write(`==> ${label}\n`); },
      stop: () => {},
    };
  }
  if (!enabled) return { start() {}, update() {}, stop() {} };

  let timer: ReturnType<typeof setInterval> | null = null;
  let frameIdx = 0;
  let currentLabel = "";
  let startedAt = 0;
  const render = () => {
    const frame = SPINNER_FRAMES[frameIdx++ % SPINNER_FRAMES.length]!;
    const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1);
    process.stderr.write(`\r\x1b[2K${frame} ${currentLabel} (${elapsed}s)`);
  };

  return {
    start(label) {
      currentLabel = label;
      startedAt = Date.now();
      frameIdx = 0;
      render();
      if (timer) clearInterval(timer);
      timer = setInterval(render, 120);
      (timer as { unref?: () => void }).unref?.();
    },
    update(label) {
      currentLabel = label;
      render();
    },
    stop() {
      if (timer) { clearInterval(timer); timer = null; }
      process.stderr.write("\r\x1b[2K");
    },
  };
}
