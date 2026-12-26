// ============================================================================
// Isolamento de Domínios MCP (--domain), Lazy import() & stj_bg_sync Condicional
// Validação real via JSON-RPC stdio (initialize + tools/list) nos 5 modos.
// ============================================================================

import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { VERSION } from "../../src/constants/index.ts";
import {
  MCP_ALL_TOOLS_LIST_MAX_CHARS,
  MCP_DOMAIN_TOOLS_LIST_MAX_CHARS,
} from "../../src/config/mcp_limits.ts";
import {
  CANONICAL_MCP_DOMAINS,
  isJurisBgSyncRequired,
  parseMcpDomainSelection,
  resolveServerInfoName,
} from "../../src/mcp/domain_router.ts";

const ROOT_DIR = resolve(import.meta.dir, "..", "..");
const BIN_SCRIPT = resolve(ROOT_DIR, "src", "bin.ts");

async function queryMcpMode(
  cliArgs: string[],
  extraEnv?: Record<string, string>
): Promise<{
  serverName: string;
  serverVersion: string;
  tools: Array<{ name: string; inputSchema?: any }>;
  toolsListChars: number;
}> {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["run", BIN_SCRIPT, ...cliArgs],
    cwd: ROOT_DIR,
    stderr: "pipe",
    env: {
      ...process.env,
      ...extraEnv,
    } as Record<string, string>,
  });
  const client = new Client({ name: "docgov-domain-test", version: "1.0.0" });
  try {
    await client.connect(transport);
    const info = client.getServerVersion();
    const { tools } = await client.listTools();
    return {
      serverName: info?.name ?? "",
      serverVersion: info?.version ?? "",
      tools: tools as any[],
      toolsListChars: JSON.stringify(tools).length,
    };
  } finally {
    await client.close().catch(() => {});
  }
}

describe("Isolamento MCP por Domínio (--domain & Lazy import())", () => {
  test("1. parseMcpDomainSelection e resolveServerInfoName respeitam ordem canônica e fail-fast", () => {
    expect(parseMcpDomainSelection([])).toEqual({
      domains: [...CANONICAL_MCP_DOMAINS],
      isAll: true,
      serverName: "docgov_engine_all",
    });
    expect(parseMcpDomainSelection(["--mcp", "--domain=all"])).toEqual({
      domains: [...CANONICAL_MCP_DOMAINS],
      isAll: true,
      serverName: "docgov_engine_all",
    });
    expect(parseMcpDomainSelection(["--mcp", "--domain=docs"])).toEqual({
      domains: ["docs"],
      isAll: false,
      serverName: "docgov_engine_docs",
    });
    expect(parseMcpDomainSelection(["--mcp", "--domain", "audit,docs,docs"])).toEqual({
      domains: ["docs", "audit"],
      isAll: false,
      serverName: "docgov_engine_docs_audit",
    });
    expect(resolveServerInfoName(["juris", "market"])).toBe("docgov_engine_market_juris");

    expect(isJurisBgSyncRequired(["docs"])).toBe(false);
    expect(isJurisBgSyncRequired(["market"])).toBe(false);
    expect(isJurisBgSyncRequired(["audit"])).toBe(false);
    expect(isJurisBgSyncRequired(["juris"])).toBe(true);
    expect(isJurisBgSyncRequired(["docs", "juris"])).toBe(true);

    const invalidCases = [
      ["--domain"],
      ["--domain="],
      ["--domain", "--mcp"],
      ["--domain=,,"],
      ["--domain=core"],
      ["--domain=invalido"],
      ["--domain=all,docs"],
      ["--domain=docs,"],
    ];
    for (const args of invalidCases) {
      expect(() => parseMcpDomainSelection(args)).toThrow();
    }
  });

  test("2. src/bin.ts rejeita --domain inválido com exitCode === 1", () => {
    const invalidInvocations = [
      ["--mcp", "--domain=invalido"],
      ["--mcp", "--domain=core"],
      ["--mcp", "--domain=all,docs"],
      ["--mcp", "--domain="],
      ["--mcp", "--domain"],
    ];
    for (const cliArgs of invalidInvocations) {
      const res = spawnSync(process.execPath, ["run", BIN_SCRIPT, ...cliArgs], {
        cwd: ROOT_DIR,
        encoding: "utf8",
      });
      expect(res.status).toBe(1);
    }
  }, 20_000);

  test("3. JSON-RPC initialize + tools/list nos 5 modos (default, docs, market, juris, audit)", async () => {
    const expected: Array<{
      label: string;
      args: string[];
      serverName: string;
      tools: string[];
    }> = [
      {
        label: "all",
        args: [],
        serverName: "docgov_engine_all",
        tools: [
          "bootstrap_case",
          "inspect_doc",
          "build_docx_template",
          "fill_docx_template",
          "generate_audit_docx",
          "generate_technical_note_docx",
          "fetch_pncp",
          "search_pncp",
          "search_juris",
          "fetch_juris",
          "docgov_audit_contract_execution",
          "docgov_govern_arp",
          "docgov_evaluate_bidding_proposals",
          "docgov_audit_direct_contracting",
          "docgov_audit_demo_regime",
          "docgov_audit_engineering_works",
          "docgov_audit_contract_lifecycle",
        ],
      },
      {
        label: "docs",
        args: ["--mcp", "--domain=docs"],
        serverName: "docgov_engine_docs",
        tools: [
          "bootstrap_case",
          "inspect_doc",
          "build_docx_template",
          "fill_docx_template",
          "generate_audit_docx",
          "generate_technical_note_docx",
        ],
      },
      {
        label: "market",
        args: ["--mcp", "--domain=market"],
        serverName: "docgov_engine_market",
        tools: ["fetch_pncp", "search_pncp"],
      },
      {
        label: "juris",
        args: ["--mcp", "--domain=juris"],
        serverName: "docgov_engine_juris",
        tools: ["search_juris", "fetch_juris"],
      },
      {
        label: "audit",
        args: ["--mcp", "--domain=audit"],
        serverName: "docgov_engine_audit",
        tools: [
          "docgov_audit_contract_execution",
          "docgov_govern_arp",
          "docgov_evaluate_bidding_proposals",
          "docgov_audit_direct_contracting",
          "docgov_audit_demo_regime",
          "docgov_audit_engineering_works",
          "docgov_audit_contract_lifecycle",
        ],
      },
    ];

    for (const mode of expected) {
      const sentinelDir = mkdtempSync(join(tmpdir(), `docgov_stj_sentinel_${mode.label}_`));
      const sentinelDb = join(sentinelDir, "stj_sentinel.sqlite");
      try {
        const res = await queryMcpMode(mode.args, {
          DOCGOV_STJ_BG_SYNC: "1",
          DOCGOV_STJ_DB_PATH: sentinelDb,
        });
        expect(res.serverName).toBe(mode.serverName);
        expect(res.serverVersion).toBe(VERSION);
        expect(res.tools.map((t) => t.name)).toEqual(mode.tools);
        expect(res.tools.map((t) => t.name)).not.toContain("inspect_docx");
        expect(res.toolsListChars).toBeGreaterThan(0);
        if (mode.label === "all") {
          expect(res.toolsListChars).toBeLessThanOrEqual(MCP_ALL_TOOLS_LIST_MAX_CHARS);
        } else {
          const cap = MCP_DOMAIN_TOOLS_LIST_MAX_CHARS[mode.label as keyof typeof MCP_DOMAIN_TOOLS_LIST_MAX_CHARS];
          expect(res.toolsListChars).toBeLessThanOrEqual(cap);
        }

        if (mode.label === "audit") {
          const forbiddenAuditKeys = [
            "contractJsonPath",
            "arpJsonPath",
            "proposalJsonPath",
            "biddingJsonPath",
            "directContractingJsonPath",
            "directJsonPath",
            "demoJsonPath",
            "engineeringJsonPath",
            "workspaceDir",
            "evaluationStance",
            "auditType",
            "audit_type",
            "inputPath",
            "input_json_path",
            "outputDir",
            "caseDir",
            "output_dir",
            "case_dir",
            "compilationMode",
            "outputFormat",
          ];
          for (const tool of res.tools) {
            const propKeys = Object.keys(tool.inputSchema?.properties || {});
            for (const key of forbiddenAuditKeys) {
              expect(propKeys).not.toContain(key);
            }
            expect(propKeys).toContain("workspace_dir");
          }
        }

        if (mode.label !== "juris" && mode.label !== "all") {
          expect(existsSync(sentinelDb)).toBe(false);
        }
      } finally {
        rmSync(sentinelDir, { recursive: true, force: true });
      }
    }
  }, 40_000);

  test("4. CSV multi-domínio (--domain=audit,docs) ordena canonicamente serverInfo.name e tools", async () => {
    const res = await queryMcpMode(["--mcp", "--domain=audit,docs"]);
    expect(res.serverName).toBe("docgov_engine_docs_audit");
    expect(res.tools).toHaveLength(13);
    expect(res.tools[0]?.name).toBe("bootstrap_case");
    expect(res.tools[6]?.name).toBe("docgov_audit_contract_execution");
  }, 20_000);
});
