// ============================================================================
// docgov-engine — Entrypoint Dedicado CLI & MCP (Zero export * estáticos)
// Carregamento sob demanda via await import() conforme --domain=<slug|csv>.
// ============================================================================

import {
  parseMcpDomainSelection,
  stripDomainFlags,
} from "./mcp/domain_router.ts";
import { flushPendingWrites } from "./utils/fs_safe_io.ts";

const CLI_FLAGS = new Set([
  "--dump-spec",
  "--dump-spec-dir",
  "--internal-bg-copy",
  "--bootstrap-case",
  "--inspect",
  "--file",
  "--build-template",
  "--inject",
  "--template",
  "--generate-audit-docx",
  "--generate-audit",
  "--diff-report",
  "--generate-technical-note",
  "--fetch-pncp",
  "--search-pncp",
  "--search-juris",
  "--fetch-juris",
  "--sync-stj",
  "audit-contract",
  "--audit-contract",
  "govern-arp",
  "--govern-arp",
  "evaluate-proposals",
  "--evaluate-proposals",
  "--bidding-json",
  "--proposal-json",
  "audit-direct-contracting",
  "--audit-direct-contracting",
  "--direct-json",
  "--direct-contracting-json",
  "audit-demo-regime",
  "--audit-demo-regime",
  "--demo-json",
  "audit-engineering-works",
  "--audit-engineering-works",
  "--engineering-json",
  "audit-contract-lifecycle",
  "--audit-contract-lifecycle",
  "--lifecycle-json",
  "--check-update",
  "--update",
  "-u",
  "--force-update",
  "--help",
  "-h",
  "--version",
  "-v",
]);

function hasExplicitCliFlag(args: readonly string[]): boolean {
  return args.some(
    (arg) => CLI_FLAGS.has(arg) || arg.startsWith("--dump-spec-dir=")
  );
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);

  // Fail-fast imediato na entrada para --domain inválido, vazio, 'core' ou 'all' misturado em CSV.
  let selection;
  try {
    selection = parseMcpDomainSelection(args);
  } catch (err: any) {
    console.error(`Erro: ${err?.message || String(err)}`);
    process.exit(1);
  }

  const { cleanupOldBinaryBackup } = await import("./core/updater.ts");
  cleanupOldBinaryBackup();

  if (hasExplicitCliFlag(args)) {
    const { runCli } = await import("./cli/index.ts");
    await runCli(stripDomainFlags(args)).finally(() => flushPendingWrites());
    return;
  }

  const { runMcpServer } = await import("./mcp/server.ts");
  await runMcpServer({ domains: selection.domains });
}

if (import.meta.main) {
  await main();
}
