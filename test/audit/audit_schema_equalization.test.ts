import { describe, expect, it, afterAll } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handleCallTool } from "../../src/mcp/server.ts";
import {
  detectArpGovernanceUnknownKeys,
  detectContractExecutionUnknownKeys,
} from "../../src/contracts/gen5_contract_errors.ts";
import {
  detectBiddingUnknownKeys,
  detectDirectContractingUnknownKeys,
} from "../../src/utils/forensics/gen6_contract_guard.ts";

const tempRoot = mkdtempSync(join(tmpdir(), "docgov_test_eq_"));

afterAll(() => {
  rmSync(tempRoot, { recursive: true, force: true });
});

describe("Sub-Onda C1-A — Full Equalization Gen5/Gen6, Zero Aliases & --workspace-dir", () => {
  it("1. MCP rejeita explicitamente chaves camelCase/legadas e auditType/audit_type nas 6 tools de auditoria", async () => {
    const cases: Array<{ tool: string; badArgs: Record<string, any>; expectedKey: string }> = [
      { tool: "docgov_audit_contract_execution", badArgs: { contractJsonPath: "x.json" }, expectedKey: "contractJsonPath" },
      { tool: "docgov_audit_contract_execution", badArgs: { caseDir: tempRoot }, expectedKey: "caseDir" },
      { tool: "docgov_audit_contract_execution", badArgs: { outputDir: tempRoot }, expectedKey: "outputDir" },
      { tool: "docgov_audit_contract_execution", badArgs: { auditType: "FULL" }, expectedKey: "auditType" },
      { tool: "docgov_audit_contract_execution", badArgs: { audit_type: "FULL" }, expectedKey: "audit_type" },
      { tool: "docgov_audit_contract_execution", badArgs: { compilationMode: "NONE" }, expectedKey: "compilationMode" },
      { tool: "docgov_audit_contract_execution", badArgs: { outputFormat: "docx" }, expectedKey: "outputFormat" },
      { tool: "docgov_govern_arp", badArgs: { arpJsonPath: "x.json" }, expectedKey: "arpJsonPath" },
      { tool: "docgov_govern_arp", badArgs: { caseDir: tempRoot }, expectedKey: "caseDir" },
      { tool: "docgov_govern_arp", badArgs: { outputDir: tempRoot }, expectedKey: "outputDir" },
      { tool: "docgov_govern_arp", badArgs: { compilationMode: "NONE" }, expectedKey: "compilationMode" },
      { tool: "docgov_govern_arp", badArgs: { outputFormat: "docx" }, expectedKey: "outputFormat" },
      { tool: "docgov_evaluate_bidding_proposals", badArgs: { case_dir: tempRoot }, expectedKey: "case_dir" },
      { tool: "docgov_evaluate_bidding_proposals", badArgs: { output_dir: tempRoot }, expectedKey: "output_dir" },
      { tool: "docgov_evaluate_bidding_proposals", badArgs: { biddingJsonPath: "x.json" }, expectedKey: "biddingJsonPath" },
      { tool: "docgov_audit_direct_contracting", badArgs: { case_dir: tempRoot }, expectedKey: "case_dir" },
      { tool: "docgov_audit_direct_contracting", badArgs: { output_dir: tempRoot }, expectedKey: "output_dir" },
      { tool: "docgov_audit_direct_contracting", badArgs: { directJsonPath: "x.json" }, expectedKey: "directJsonPath" },
      { tool: "docgov_audit_demo_regime", badArgs: { output_dir: tempRoot }, expectedKey: "output_dir" },
      { tool: "docgov_audit_demo_regime", badArgs: { demoJsonPath: "x.json" }, expectedKey: "demoJsonPath" },
      { tool: "docgov_audit_engineering_works", badArgs: { output_dir: tempRoot }, expectedKey: "output_dir" },
      { tool: "docgov_audit_engineering_works", badArgs: { workspaceDir: tempRoot }, expectedKey: "workspaceDir" },
    ];

    for (const c of cases) {
      const res: any = await handleCallTool(c.tool, c.badArgs);
      expect(res.isError).toBe(true);
      const text = String(res.content?.[0]?.text || "");
      expect(text).toContain("unknown_keys");
      expect(text).toContain(c.expectedKey);
    }
  });

  it("2. Detectores JSON unknown_keys reportam chaves legadas removidas em Gen5 e Gen6", () => {
    const ctUnknown = detectContractExecutionUnknownKeys({
      contract_id: "CT-1",
      caseDir: "cases/a",
      outputDir: "cases/a/state",
      auditType: "FULL",
      compilationMode: "NONE",
      outputFormat: "docx",
      mode: "NONE",
      format: "docx",
      type: "FULL",
    });
    expect(ctUnknown).toEqual(
      expect.arrayContaining([
        "caseDir",
        "outputDir",
        "auditType",
        "compilationMode",
        "outputFormat",
        "mode",
        "format",
        "type",
      ])
    );

    const arpUnknown = detectArpGovernanceUnknownKeys({
      arp_number: "ARP-1",
      caseDir: "cases/a",
      outputDir: "cases/a/state",
      compilationMode: "NONE",
      outputFormat: "docx",
    });
    expect(arpUnknown).toEqual(
      expect.arrayContaining(["caseDir", "outputDir", "compilationMode", "outputFormat"])
    );

    expect(detectBiddingUnknownKeys({ process_id: "P-1", case_dir: "a", output_dir: "b" })).toEqual(
      expect.arrayContaining(["case_dir", "output_dir"])
    );
    expect(
      detectDirectContractingUnknownKeys({ process_id: "D-1", case_dir: "a", output_dir: "b" })
    ).toEqual(expect.arrayContaining(["case_dir", "output_dir"]));
  });

  it("3. Semântica direta de workspace_dir (não acrescenta /state automaticamente)", async () => {
    const directDir = join(tempRoot, "diretorio_direto_custom");
    mkdirSync(directDir, { recursive: true });
    const contractPath = join(tempRoot, "ct_direct.json");
    writeFileSync(
      contractPath,
      JSON.stringify({ contract_id: "CT-DIR-01", legal_regime: "LEI_14133", initial_value: 100000 }),
      "utf-8"
    );

    const res: any = await handleCallTool("docgov_audit_contract_execution", {
      contract_json_path: contractPath,
      workspace_dir: directDir,
    });
    expect(res.isError).toBeFalsy();
    expect(existsSync(join(directDir, "relatorio_fiscalizacao_contratual.json"))).toBe(true);
    expect(existsSync(join(directDir, "state"))).toBe(false);
  });

  it("4. CLI rejeita flags legadas (--case-dir, -c, --output-dir, -o, --workspace, --audit-type) nos 6 comandos", () => {
    const dummyJson = join(tempRoot, "dummy.json");
    writeFileSync(dummyJson, "{}", "utf-8");

    const cliChecks: Array<{ cmd: string; flag: string }> = [
      { cmd: "audit-contract", flag: "--case-dir" },
      { cmd: "audit-contract", flag: "--output-dir" },
      { cmd: "audit-contract", flag: "--audit-type" },
      { cmd: "audit-contract", flag: "--type" },
      { cmd: "govern-arp", flag: "-c" },
      { cmd: "govern-arp", flag: "-o" },
      { cmd: "evaluate-proposals", flag: "--output-dir" },
      { cmd: "audit-direct-contracting", flag: "--case-dir" },
      { cmd: "audit-demo-regime", flag: "--workspace" },
      { cmd: "audit-demo-regime", flag: "--output-dir" },
      { cmd: "audit-engineering-works", flag: "--workspace" },
      { cmd: "audit-engineering-works", flag: "--case-dir" },
    ];

    for (const check of cliChecks) {
      const proc = Bun.spawnSync([
        process.execPath,
        "run",
        "src/bin.ts",
        check.cmd,
        "--input",
        dummyJson,
        check.flag,
        tempRoot,
      ]);
      expect(proc.exitCode).toBe(1);
      expect(proc.stderr.toString("utf-8")).toContain(check.flag);
    }
  }, 30000);
});
