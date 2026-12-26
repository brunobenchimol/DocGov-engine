// ============================================================================
// Handlers CLI: Fiscalização Contratual e Governança de ARP (Gen5.5)
// docgov-engine v1.5.5 — src/cli/contracts_cli.ts
// Comandos: audit-contract (--audit-contract) e govern-arp (--govern-arp)
// ============================================================================

import { resolveWorkspacePath } from "../utils/paths.ts";
import {
  auditContractExecution,
  serializeSyntheticAuditResult,
} from "../contracts/audit_contract_execution.ts";
import {
  governArpExecution,
  serializeArpSyntheticResult,
} from "../arp/govern_arp.ts";
import {
  evaluateBiddingProposals,
  serializeBiddingSyntheticResult,
} from "../bidding/index.ts";
import {
  auditDirectContracting,
  serializeDirectContractingSyntheticResult,
} from "../direct_contracting/index.ts";
import {
  auditDemoRegime,
  serializeDemoRegimeSyntheticResult,
} from "../demo_costs/index.ts";
import {
  auditEngineeringWorks,
  serializeEngineeringWorksSyntheticResult,
} from "../engineering/index.ts";
import {
  auditContractLifecycle,
  serializeContractLifecycleSyntheticResult,
} from "../contract_lifecycle/index.ts";
import type { ArpCompilationMode } from "../arp/types.ts";
import type { ContractCompilationMode } from "../contracts/types.ts";

function extractArg(args: string[], flags: string[]): string | undefined {
  for (const flag of flags) {
    const idx = args.indexOf(flag);
    if (idx !== -1 && args[idx + 1] && !args[idx + 1].startsWith("--")) {
      return args[idx + 1];
    }
  }
  return undefined;
}

function rejectLegacyAuditCliFlags(args: string[], commandName: string, extraForbidden: string[] = []): void {
  const forbidden = new Set([
    "--case-dir",
    "-c",
    "--output-dir",
    "--output",
    "-o",
    "--workspace",
    ...extraForbidden,
  ]);
  const found = args.filter((a) => forbidden.has(a) || Array.from(forbidden).some((f) => f.startsWith("--") && a.startsWith(`${f}=`)));
  if (found.length > 0) {
    const extraHint =
      extraForbidden.length > 0
        ? commandName === "audit-contract-lifecycle"
          ? " Esta ferramenta atua apenas na substância determinística (sem compilação DOCX/PDF)."
          : " O parâmetro morto --audit-type/--type foi removido."
        : "";
    console.error(
      `Erro: Flag(s) legada(s)/removida(s) em ${commandName}: [${found.join(", ")}]. Zero alias silencioso (Lei 3): use exclusivamente --workspace-dir (-w) como diretório de saída direto.${extraHint}`
    );
    process.exit(1);
  }
}

export async function handleContractsCli(args: string[]): Promise<boolean> {
  const isAuditContract =
    args.includes("audit-contract") ||
    args.includes("--audit-contract");

  const isGovernArp =
    args.includes("govern-arp") ||
    args.includes("--govern-arp");

  const isEvaluateProposals =
    args.includes("evaluate-proposals") ||
    args.includes("--evaluate-proposals") ||
    args.includes("--bidding-json") ||
    args.includes("--proposal-json");

  const isAuditDirect =
    args.includes("audit-direct-contracting") ||
    args.includes("--audit-direct-contracting") ||
    args.includes("--direct-json") ||
    args.includes("--direct-contracting-json");

  const isAuditDemo =
    args.includes("audit-demo-regime") ||
    args.includes("--audit-demo-regime") ||
    args.includes("--demo-json");

  const isAuditEngineering =
    args.includes("audit-engineering-works") ||
    args.includes("--audit-engineering-works") ||
    args.includes("--engineering-json");

  const isAuditLifecycle =
    args.includes("audit-contract-lifecycle") ||
    args.includes("--audit-contract-lifecycle") ||
    args.includes("--lifecycle-json");

  if (
    !isAuditContract &&
    !isGovernArp &&
    !isEvaluateProposals &&
    !isAuditDirect &&
    !isAuditDemo &&
    !isAuditEngineering &&
    !isAuditLifecycle
  ) {
    return false;
  }

  // 1. Comando: audit-contract
  if (isAuditContract) {
    let inputPath = extractArg(args, [
      "--input",
      "--contract",
      "--contract-json",
      "-i",
    ]);

    // Suporte a 1º argumento posicional se for .json
    if (!inputPath) {
      const cmdIdx = args.findIndex((a) => a === "audit-contract" || a === "--audit-contract");
      if (cmdIdx !== -1 && args[cmdIdx + 1] && !args[cmdIdx + 1].startsWith("--")) {
        inputPath = args[cmdIdx + 1];
      }
    }

    if (!inputPath) {
      console.error("Erro: Informe o arquivo de dados contratuais usando --contract-json <arquivo.json> ou --input <arquivo.json>.");
      process.exit(1);
    }

    rejectLegacyAuditCliFlags(args, "audit-contract", ["--type", "--audit-type"]);
    const workspaceDir = extractArg(args, ["--workspace-dir", "-w"]);
    const compilationMode = extractArg(args, ["--mode", "--compilation-mode"]) as ContractCompilationMode;
    const outputFormat = extractArg(args, ["--format", "--output-format"]) as "docx" | "pdf" | "both" | undefined;

    try {
      const { synthetic } = await auditContractExecution(inputPath, {
        workspaceDir,
        compilationMode,
        outputFormat,
        deferMarkdownWrite: true,
      });
      console.log(serializeSyntheticAuditResult(synthetic));
      return true;
    } catch (err: any) {
      console.error(`Erro ao executar auditoria contratual: ${err.message}`);
      process.exit(1);
    }
  }

  // 2. Comando: govern-arp
  if (isGovernArp) {
    let inputPath = extractArg(args, [
      "--input",
      "--arp",
      "--arp-json",
      "-i",
    ]);

    // Suporte a 1º argumento posicional se for .json
    if (!inputPath) {
      const cmdIdx = args.findIndex((a) => a === "govern-arp" || a === "--govern-arp");
      if (cmdIdx !== -1 && args[cmdIdx + 1] && !args[cmdIdx + 1].startsWith("--")) {
        inputPath = args[cmdIdx + 1];
      }
    }

    if (!inputPath) {
      console.error("Erro: Informe o arquivo de governança da ARP usando --arp-json <arquivo.json> ou --input <arquivo.json>.");
      process.exit(1);
    }

    rejectLegacyAuditCliFlags(args, "govern-arp");
    const workspaceDir = extractArg(args, ["--workspace-dir", "-w"]);
    const compilationMode = extractArg(args, ["--mode", "--compilation-mode"]) as ArpCompilationMode;
    const outputFormat = extractArg(args, ["--format", "--output-format"]) as any;

    try {
      const { synthetic } = await governArpExecution(inputPath, {
        workspaceDir,
        compilationMode,
        outputFormat,
        deferMarkdownWrite: true,
      });
      console.log(serializeArpSyntheticResult(synthetic));
      return true;
    } catch (err: any) {
      console.error(`Erro ao executar governança de ARP: ${err.message}`);
      process.exit(1);
    }
  }

  // 3. Comando Gen6: evaluate-proposals
  if (isEvaluateProposals) {
    let inputPath = extractArg(args, [
      "--input",
      "--bidding-json",
      "--proposal-json",
      "-i",
    ]);
    if (!inputPath) {
      const cmdIdx = args.findIndex(
        (a) => a === "evaluate-proposals" || a === "--evaluate-proposals"
      );
      if (cmdIdx !== -1 && args[cmdIdx + 1] && !args[cmdIdx + 1].startsWith("--")) {
        inputPath = args[cmdIdx + 1];
      }
    }
    if (!inputPath) {
      console.error(
        "Erro: Informe o JSON da proposta usando --bidding-json <arquivo.json> ou --input <arquivo.json>."
      );
      process.exit(1);
    }
    rejectLegacyAuditCliFlags(args, "evaluate-proposals");
    const workspaceDir = extractArg(args, ["--workspace-dir", "-w"]);
    const evaluationStance = extractArg(args, ["--stance", "--evaluation-stance"]) as any;
    const compilationMode = extractArg(args, ["--mode", "--compilation-mode"]);
    const outputFormat = extractArg(args, ["--format", "--output-format"]) as any;

    try {
      const { synthetic } = await evaluateBiddingProposals(inputPath, {
        workspaceDir,
        evaluationStance,
        compilationMode,
        outputFormat,
        deferMarkdownWrite: true,
      });
      console.log(serializeBiddingSyntheticResult(synthetic));
      return true;
    } catch (err: any) {
      console.error(`Erro ao avaliar proposta TIC/ACT: ${err.message}`);
      process.exit(1);
    }
  }

  // 4. Comando Gen6: audit-direct-contracting
  if (isAuditDirect) {
    let inputPath = extractArg(args, [
      "--input",
      "--direct-json",
      "--direct-contracting-json",
      "-i",
    ]);
    if (!inputPath) {
      const cmdIdx = args.findIndex(
        (a) => a === "audit-direct-contracting" || a === "--audit-direct-contracting"
      );
      if (cmdIdx !== -1 && args[cmdIdx + 1] && !args[cmdIdx + 1].startsWith("--")) {
        inputPath = args[cmdIdx + 1];
      }
    }
    if (!inputPath) {
      console.error(
        "Erro: Informe o JSON da contratação direta usando --direct-json <arquivo.json> ou --input <arquivo.json>."
      );
      process.exit(1);
    }
    rejectLegacyAuditCliFlags(args, "audit-direct-contracting");
    const workspaceDir = extractArg(args, ["--workspace-dir", "-w"]);
    const compilationMode = extractArg(args, ["--mode", "--compilation-mode"]);
    const outputFormat = extractArg(args, ["--format", "--output-format"]) as any;

    try {
      const { synthetic } = await auditDirectContracting(inputPath, {
        workspaceDir,
        compilationMode,
        outputFormat,
        deferMarkdownWrite: true,
      });
      console.log(serializeDirectContractingSyntheticResult(synthetic));
      return true;
    } catch (err: any) {
      console.error(`Erro ao auditar contratação direta: ${err.message}`);
      process.exit(1);
    }
  }

  // 5. Comando Gen6.5: audit-demo-regime
  if (isAuditDemo) {
    let inputArg = extractArg(args, [
      "--input",
      "--demo-json",
      "--input-json",
      "-i",
    ]);
    if (!inputArg) {
      const cmdIdx = args.findIndex(
        (a) => a === "audit-demo-regime" || a === "--audit-demo-regime"
      );
      if (cmdIdx !== -1 && args[cmdIdx + 1] && !args[cmdIdx + 1].startsWith("--")) {
        inputArg = args[cmdIdx + 1];
      }
    }
    if (!inputArg) {
      console.error(
        "Erro: Informe o caminho ou JSON DEMO usando --input <path_or_json>."
      );
      process.exit(1);
    }
    rejectLegacyAuditCliFlags(args, "audit-demo-regime");
    const workspaceDir = extractArg(args, ["--workspace-dir", "-w"]);
    const outputFormat = extractArg(args, ["--format", "--output-format"]) as any;

    try {
      const { synthetic } = await auditDemoRegime(inputArg, {
        workspaceDir,
        outputFormat,
        deferMarkdownWrite: true,
      });
      console.log(serializeDemoRegimeSyntheticResult(synthetic));
      return true;
    } catch (err: any) {
      console.error(`Erro ao auditar regime DEMO: ${err.message}`);
      process.exit(1);
    }
  }

  // 6. Comando Gen6.5 Eixo 2: audit-engineering-works
  if (isAuditEngineering) {
    let inputArg = extractArg(args, [
      "--input",
      "--engineering-json",
      "--input-json",
      "-i",
    ]);
    if (!inputArg) {
      const cmdIdx = args.findIndex(
        (a) =>
          a === "audit-engineering-works" ||
          a === "--audit-engineering-works"
      );
      if (
        cmdIdx !== -1 &&
        args[cmdIdx + 1] &&
        !args[cmdIdx + 1].startsWith("--")
      ) {
        inputArg = args[cmdIdx + 1];
      }
    }
    if (!inputArg) {
      console.error(
        "Erro: Informe o caminho ou JSON de Obras usando --input <path_or_json>."
      );
      process.exit(1);
    }
    rejectLegacyAuditCliFlags(args, "audit-engineering-works");
    const workspaceDir = extractArg(args, ["--workspace-dir", "-w"]);
    const outputFormat = extractArg(args, [
      "--format",
      "--output-format",
    ]) as any;

    try {
      const { synthetic } = await auditEngineeringWorks(inputArg, {
        workspaceDir,
        outputFormat,
        deferMarkdownWrite: true,
      });
      console.log(serializeEngineeringWorksSyntheticResult(synthetic));
      return true;
    } catch (err: any) {
      console.error(`Erro ao auditar Obras e Engenharia: ${err.message}`);
      process.exit(1);
    }
  }

  // 7. Ciclo de Vida Contratual (Fundação #17 — act_issuance; zero compilação DOCX)
  if (isAuditLifecycle) {
    let inputArg = extractArg(args, [
      "--input",
      "--lifecycle-json",
      "-i",
    ]);
    if (!inputArg) {
      const cmdIdx = args.findIndex(
        (a) =>
          a === "audit-contract-lifecycle" ||
          a === "--audit-contract-lifecycle",
      );
      if (
        cmdIdx !== -1 &&
        args[cmdIdx + 1] &&
        !args[cmdIdx + 1].startsWith("--")
      ) {
        inputArg = args[cmdIdx + 1];
      }
    }
    if (!inputArg) {
      console.error(
        "Erro: Informe o caminho do JSON usando --input <lifecycle.json> (ou --lifecycle-json).",
      );
      process.exit(1);
    }
    rejectLegacyAuditCliFlags(args, "audit-contract-lifecycle", [
      "--format",
      "--output-format",
      "--compilation-mode",
      "--mode",
    ]);
    const workspaceDir = extractArg(args, ["--workspace-dir", "-w"]);
    if (!workspaceDir) {
      console.error(
        "Erro: Informe o diretório de saída direto usando --workspace-dir <dir> (-w).",
      );
      process.exit(1);
    }
    const moduleOverride = extractArg(args, ["--module"]);

    try {
      const { synthetic } = await auditContractLifecycle(inputArg, {
        workspaceDir,
        moduleOverride,
        deferMarkdownWrite: true,
      });
      console.log(serializeContractLifecycleSyntheticResult(synthetic));
      return true;
    } catch (err: any) {
      console.error(`Erro ao auditar Ciclo de Vida Contratual: ${err.message}`);
      process.exit(1);
    }
  }

  return false;
}
