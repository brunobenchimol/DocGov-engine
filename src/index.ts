// ============================================================================
// docgov-engine — Facade Principal & Entrypoint
// ============================================================================

// 1. Constantes e Limites de Governança
export * from "./constants/index.ts";
export * from "./config/mcp_limits.ts";

// 2. Tipos e Modelos Estruturais
export * from "./types/index.ts";

// 3. Contratos e Padrão Exact Copy-Paste Error
export * from "./shared/errors/index.ts";

// 4. Utilitários (XML/DOM, JSON Resiliente, Nomenclatura Semântica e PDF Nativo/Exportador)
export * from "./utils/xml.ts";
export * from "./utils/json.ts";
export * from "./utils/naming.ts";
export * from "./utils/pdf.ts";
export * from "./utils/pdf_exporter.ts";
export * from "./utils/paths.ts";
export * from "./utils/text.ts";
export * from "./utils/archives.ts";
export { isPdfBuffer } from "./utils/pdf.ts";
export { isZipBuffer } from "./utils/archives.ts";
export * from "./utils/fs_safe_io.ts";
export * from "./utils/mcp_hybrid_output.ts";

// 5. Motor Central (Cartografia Sem IA, Manifesto, Registro Global e Auto-Atualizador)
export * from "./core/cartography.ts";
export * from "./core/manifest.ts";
export * from "./core/registry.ts";
export * from "./core/updater.ts";
export * from "./core/budget_auditor.ts";
export * from "./core/structural_diff.ts";

// 6. Ferramentas do Pipeline (Bootstrap, Inspect, Build, Fill, Audit, Technical Note, PNCP, Juris)
export * from "./tools/inspect.ts";
export * from "./tools/bootstrap.ts";
export * from "./tools/build_template.ts";
export * from "./tools/fill_template.ts";
export * from "./tools/audit.ts";
export * from "./tools/technical_note.ts";
export * from "./tools/pncp.ts";
export * from "./tools/juris/index.ts";

// 7. Fiscalização Contratual, Aditivos e Governança de ARP (Gen5)
export * from "./contracts/types.ts";
export * from "./contracts/addendum_auditor.ts";
export * from "./contracts/tripartite_matcher.ts";
export * from "./contracts/readjustment_auditor.ts";
export * from "./contracts/audit_contract_execution.ts";
export * from "./arp/types.ts";
export type { FederativeSphere, LegalRegime } from "./contracts/types.ts";
export * from "./arp/ledger_engine.ts";
export * from "./arp/compatibility_matrix.ts";
export * from "./arp/arp_compiler.ts";
export * from "./arp/govern_arp.ts";
export * from "./bidding/index.ts";
export * from "./direct_contracting/index.ts";
export * from "./demo_costs/index.ts";
export * from "./engineering/index.ts";
export * from "./mcp/tool_dispatchers.ts";
export * from "./cli/contracts_cli.ts";

// 8. Servidor MCP e Especificação Técnica (--dump-spec / --dump-spec-dir)
export * from "./mcp/spec.ts";
export * from "./mcp/spec_exporter.ts";
export * from "./mcp/server.ts";

// 9. Modo CLI
export * from "./cli/index.ts";

// ============================================================================
// Entrada Principal (Execução Direta via CLI ou MCP stdio)
// ============================================================================

import { cleanupOldBinaryBackup } from "./core/updater.ts";
import { runCli } from "./cli/index.ts";
import { runMcpServer } from "./mcp/server.ts";
import { flushPendingWrites } from "./utils/fs_safe_io.ts";

if (import.meta.main) {
  cleanupOldBinaryBackup();
  const args = process.argv.slice(2);

  // Se tiver flag explícita de CLI, roda CLI.
  // Caso contrário (sem args ou com --mcp), sobe como MCP server imediatamente.
  if (
    args.includes("--dump-spec") ||
    args.includes("--dump-spec-dir") ||
    args.some((arg) => arg.startsWith("--dump-spec-dir=")) ||
    args.includes("--internal-bg-copy") ||
    args.includes("--bootstrap-case") ||
    args.includes("--inspect") ||
    args.includes("--file") ||
    args.includes("--build-template") ||
    args.includes("--inject") ||
    args.includes("--template") ||
    args.includes("--generate-audit-docx") ||
    args.includes("--generate-audit") ||
    args.includes("--diff-report") ||
    args.includes("--generate-technical-note") ||
    args.includes("--fetch-pncp") ||
    args.includes("--search-pncp") ||
    args.includes("--search-juris") ||
    args.includes("--fetch-juris") ||
    args.includes("--sync-stj") ||
    args.includes("audit-contract") ||
    args.includes("--audit-contract") ||
    args.includes("govern-arp") ||
    args.includes("--govern-arp") ||
    args.includes("evaluate-proposals") ||
    args.includes("--evaluate-proposals") ||
    args.includes("--bidding-json") ||
    args.includes("--proposal-json") ||
    args.includes("audit-direct-contracting") ||
    args.includes("--audit-direct-contracting") ||
    args.includes("--direct-json") ||
    args.includes("--direct-contracting-json") ||
    args.includes("audit-demo-regime") ||
    args.includes("--audit-demo-regime") ||
    args.includes("--demo-json") ||
    args.includes("audit-engineering-works") ||
    args.includes("--audit-engineering-works") ||
    args.includes("--engineering-json") ||
    args.includes("--check-update") ||
    args.includes("--update") ||
    args.includes("-u") ||
    args.includes("--force-update") ||
    args.includes("--help") ||
    args.includes("-h") ||
    args.includes("--version") ||
    args.includes("-v")
  ) {
    void runCli(args).finally(() => flushPendingWrites());
  } else {
    runMcpServer();
  }
}
