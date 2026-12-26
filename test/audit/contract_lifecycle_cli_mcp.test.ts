import { afterEach, describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { handleCallTool } from "../../src/mcp/server.ts";
import { EXACT_COPY_PASTE_ACT_ISSUANCE_SNIPPET } from "../../src/contract_lifecycle/errors.ts";
import { CONTRACT_LIFECYCLE_TOOL_DEFINITION } from "../../src/contract_lifecycle/tool_definition.ts";
import { AUDIT_TOOL_DEFINITIONS } from "../../src/mcp/tools_definition_audit.ts";
import { getMcpToolsDefinition } from "../../src/mcp/tools_definition.ts";

const REPO_ROOT = resolve(import.meta.dir, "..", "..");
const ENTRY_SCRIPT = resolve(REPO_ROOT, "src/bin.ts");

describe("Tool #17 docgov_audit_contract_lifecycle — MCP & CLI", () => {
  const tempDirs: string[] = [];

  function makeCaseState(): string {
    const root = mkdtempSync(join(tmpdir(), "docgov_lc_cli_"));
    tempDirs.push(root);
    const state = join(root, "cases", "caso_lc", "state");
    mkdirSync(state, { recursive: true });
    return state;
  }

  afterEach(() => {
    for (const d of tempDirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  it("trava tamanho exato da variante compacta (838 B), audit=12.673 e all=24.612 chars", () => {
    expect(JSON.stringify(CONTRACT_LIFECYCLE_TOOL_DEFINITION).length).toBe(838);
    expect(JSON.stringify(AUDIT_TOOL_DEFINITIONS).length).toBe(12_673);
    expect(JSON.stringify(getMcpToolsDefinition()).length).toBe(24_612);
    expect(getMcpToolsDefinition().map((t) => t.name)).not.toContain("audit_contract_lifecycle");
  });

  it("MCP executa docgov_audit_contract_lifecycle, rejeita alias sem prefixo, unknown_keys e module ausente/divergente", async () => {
    const state = makeCaseState();
    const inputPath = join(state, "act_01.json");
    writeFileSync(inputPath, EXACT_COPY_PASTE_ACT_ISSUANCE_SNIPPET, "utf8");

    const okRes = await handleCallTool("docgov_audit_contract_lifecycle", {
      lifecycle_json_path: inputPath,
      workspace_dir: state,
      module: "act_issuance",
    });
    const parsed = JSON.parse(okRes.content[0].text);
    expect(parsed.status).toBe("success");
    expect(parsed.module).toBe("act_issuance");
    expect(parsed.decision).toBe("APPROVED_WITH_WARNINGS");
    expect(parsed.declarative_mode).toBe(true);
    expect(existsSync(join(state, "contract_lifecycle_act_01.json"))).toBe(true);

    // Zero alias sem prefixo
    await expect(
      handleCallTool("audit_contract_lifecycle", {
        lifecycle_json_path: inputPath,
        workspace_dir: state,
      }),
    ).rejects.toThrow();

    // unknown_keys no argumento MCP (handleCallTool retorna isError: true)
    const unknownRes = await handleCallTool("docgov_audit_contract_lifecycle", {
      lifecycle_json_path: inputPath,
      workspace_dir: state,
      output_format: "docx",
    });
    expect(unknownRes.isError).toBe(true);
    expect(unknownRes.content[0].text).toContain("unknown_keys");

    // module ausente em ambos (arg MCP e JSON)
    const noModPath = join(state, "act_nomod.json");
    const noMod = JSON.parse(EXACT_COPY_PASTE_ACT_ISSUANCE_SNIPPET);
    delete noMod.module;
    writeFileSync(noModPath, JSON.stringify(noMod), "utf8");
    const noModRes = await handleCallTool("docgov_audit_contract_lifecycle", {
      lifecycle_json_path: noModPath,
      workspace_dir: state,
    });
    expect(noModRes.isError).toBe(true);
    expect(noModRes.content[0].text).toContain("obrigatório");
  });

  it("CLI audit-contract-lifecycle roda com --workspace-dir e rejeita --format / --case-dir", () => {
    const state = makeCaseState();
    const inputPath = join(state, "act_cli.json");
    const payload = JSON.parse(EXACT_COPY_PASTE_ACT_ISSUANCE_SNIPPET);
    payload.act_request.act_id = "act_cli";
    writeFileSync(inputPath, JSON.stringify(payload), "utf8");

    const ok = spawnSync(
      process.execPath,
      [ENTRY_SCRIPT, "audit-contract-lifecycle", "--input", inputPath, "--workspace-dir", state],
      { cwd: REPO_ROOT, encoding: "utf8" },
    );
    expect(ok.status).toBe(0);
    const out = JSON.parse(ok.stdout.trim());
    expect(out.status).toBe("success");
    expect(out.module).toBe("act_issuance");
    expect(out.decision).toBe("APPROVED_WITH_WARNINGS");

    for (const badFlags of [["--format", "docx"], ["--case-dir", state]]) {
      const fail = spawnSync(
        process.execPath,
        [ENTRY_SCRIPT, "audit-contract-lifecycle", "--input", inputPath, "--workspace-dir", state, ...badFlags],
        { cwd: REPO_ROOT, encoding: "utf8" },
      );
      expect(fail.status).toBe(1);
    }
  }, 20_000);
});
