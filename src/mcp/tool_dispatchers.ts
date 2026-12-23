// ============================================================================
// Dispatchers Modulares de Ferramentas MCP (Gen5.5 e Jurisprudência)
// docgov-engine v1.5.5 — src/mcp/tool_dispatchers.ts
// ============================================================================

import {
  searchJuris,
  fetchJuris,
  buildSearchJurisHybridEnvelope,
  buildFetchJurisHybridEnvelope,
} from "../tools/juris/index.ts";
import {
  auditContractExecution,
  serializeSyntheticAuditResult,
} from "../contracts/audit_contract_execution.ts";
import { governArpExecution, serializeArpSyntheticResult } from "../arp/govern_arp.ts";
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
import { resolveWorkspacePath } from "../utils/paths.ts";
import { serializeCompactSyntheticResult } from "../utils/json.ts";

const AUDIT_FORBIDDEN_LEGACY_KEYS = [
  "contractJsonPath", "arpJsonPath", "biddingJsonPath", "directJsonPath",
  "demoJsonPath", "engineeringJsonPath", "proposalJsonPath",
  "directContractingJsonPath", "inputPath", "contractPath", "arpPath",
  "input", "input_json_path", "caseDir", "outputDir", "case_dir", "output_dir",
  "workspaceDir", "auditType", "audit_type", "type", "compilationMode",
  "mode", "outputFormat", "format", "evaluationStance",
] as const;

function assertOnlyAllowedAuditArgs(
  toolName: string,
  args: Record<string, any>,
  allowedKeys: readonly string[]
): void {
  const allowed = new Set(allowedKeys);
  const unknown = Object.keys(args).filter((k) => !allowed.has(k));
  if (unknown.length > 0) {
    throw new Error(
      `Parâmetro(s) inválido(s) ou removido(s) em ${toolName} (unknown_keys: [${unknown.join(", ")}]). Zero alias silencioso (Lei 3). Use estritamente: ${allowedKeys.join(", ")}.`
    );
  }
}

function assertNoForbiddenLegacyAuditArgs(
  toolName: string,
  args: Record<string, any>,
  canonicalHint: string
): void {
  const forbidden = new Set<string>(AUDIT_FORBIDDEN_LEGACY_KEYS);
  const rejected = Object.keys(args).filter((k) => forbidden.has(k));
  if (rejected.length > 0) {
    throw new Error(
      `Parâmetro(s) legado(s) ou removido(s) em ${toolName} (unknown_keys: [${rejected.join(", ")}]). Zero alias silencioso (Lei 3). ${canonicalHint}`
    );
  }
}

export async function dispatchModularTool(
  toolName: string,
  args: Record<string, any> = {}
): Promise<{ content: Array<{ type: "text"; text: string }> } | null> {
  // 1. Ferramenta Gen5 / Gen5.5: Fiscalização Contratual, Aditivos, PAS e Cesta
  if (toolName === "docgov_audit_contract_execution" || toolName === "audit_contract_execution") {
    assertOnlyAllowedAuditArgs(toolName, args, [
      "contract_json_path",
      "workspace_dir",
      "compilation_mode",
      "output_format",
    ]);
    const inputTarget = args.contract_json_path || args;
    const { synthetic } = await auditContractExecution(inputTarget, {
      workspaceDir: args.workspace_dir,
      compilationMode: args.compilation_mode,
      outputFormat: args.output_format,
      deferMarkdownWrite: true,
    });
    return {
      content: [
        {
          type: "text",
          text: serializeSyntheticAuditResult(synthetic),
        },
      ],
    };
  }

  // 2. Ferramenta Gen5: Governança Determinística de ARP e Caronas
  if (toolName === "docgov_govern_arp" || toolName === "govern_arp") {
    assertOnlyAllowedAuditArgs(toolName, args, [
      "arp_json_path",
      "workspace_dir",
      "compilation_mode",
      "output_format",
    ]);
    const inputTarget = args.arp_json_path || args;
    const { synthetic } = await governArpExecution(inputTarget, {
      workspaceDir: args.workspace_dir,
      compilationMode: args.compilation_mode,
      outputFormat: args.output_format,
      deferMarkdownWrite: true,
    });
    return {
      content: [
        {
          type: "text",
          text: serializeArpSyntheticResult(synthetic),
        },
      ],
    };
  }

  // 3. Ferramenta Jurisprudência: Pesquisa Multicortes (Marco 7)
  if (toolName === "search_juris") {
    if (!args.query) {
      throw new Error("Parâmetro obrigatório 'query' não fornecido para search_juris.");
    }
    const res = await searchJuris({
      query: args.query,
      caseDir: args.caseDir,
      courts: args.courts,
      uf: args.uf,
      sphere: args.sphere,
      stance: args.stance,
      regime: args.regime,
      colegiado: args.colegiado,
      limit: args.limit,
      force_live: args.force_live === true,
      triage_mode: args.triage_mode,
      client_sphere: args.client_sphere,
      client_regime: args.client_regime,
    });
    const envelope = await buildSearchJurisHybridEnvelope({
      fileResult: res.fileResult,
      mdPath: res.mdPath,
      mdContent: res.mdContent,
      baseDir: process.cwd(),
      currentHits: res.currentHits,
    });
    return {
      content: [
        {
          type: "text",
          text: envelope.json,
        },
      ],
    };
  }

  // 4. Ferramenta Jurisprudência: Captura Integral e Fatiamento Anatômico (Marco 7)
  if (toolName === "fetch_juris") {
    if (!args.acordaoIdOrUrl) {
      throw new Error("Parâmetro obrigatório 'acordaoIdOrUrl' não fornecido para fetch_juris.");
    }
    const res = await fetchJuris({
      acordaoIdOrUrl: args.acordaoIdOrUrl,
      ...(args.court ? { court: args.court } : {}),
      caseDir: args.caseDir,
      shortname: args.shortname,
      topicFilter: args.topicFilter,
      stance: args.stance,
      ...(args.colegiado ? { colegiado: args.colegiado } : {}),
      ...(args.date_hint ? { date_hint: args.date_hint } : {}),
      force_live: args.force_live === true,
      deferMarkdownWrite: true,
      client_sphere: args.client_sphere,
      client_regime: args.client_regime,
    });
    const envelope = await buildFetchJurisHybridEnvelope({
      result: res,
      deferWrite: true,
    });
    return {
      content: [
        {
          type: "text",
          text: envelope.json,
        },
      ],
    };
  }

  // 5. Ferramenta Gen6: Seleção do Fornecedor 360º TIC & ACT Forense
  if (
    toolName === "docgov_evaluate_bidding_proposals" ||
    toolName === "evaluate_bidding_proposals"
  ) {
    assertNoForbiddenLegacyAuditArgs(
      toolName,
      args,
      "Use estritamente: bidding_json_path, workspace_dir, evaluation_stance, compilation_mode, output_format (ou campos snake_case de RawBiddingProposalInput)."
    );
    const inputTarget = args.bidding_json_path || args;
    const { synthetic } = await evaluateBiddingProposals(inputTarget, {
      workspaceDir: args.workspace_dir,
      evaluationStance: args.evaluation_stance,
      compilationMode: args.compilation_mode,
      outputFormat: args.output_format,
      deferMarkdownWrite: true,
    });
    return {
      content: [
        {
          type: "text",
          text: serializeBiddingSyntheticResult(synthetic),
        },
      ],
    };
  }

  // 6. Ferramenta Gen6: Contratação Direta & Oportunidade Estatal
  if (
    toolName === "docgov_audit_direct_contracting" ||
    toolName === "audit_direct_contracting"
  ) {
    assertNoForbiddenLegacyAuditArgs(
      toolName,
      args,
      "Use estritamente: direct_json_path, workspace_dir, compilation_mode, output_format (ou campos snake_case de RawDirectContractingInput)."
    );
    const inputTarget = args.direct_json_path || args;
    const { synthetic } = await auditDirectContracting(inputTarget, {
      workspaceDir: args.workspace_dir,
      compilationMode: args.compilation_mode,
      outputFormat: args.output_format,
      deferMarkdownWrite: true,
    });
    return {
      content: [
        {
          type: "text",
          text: serializeDirectContractingSyntheticResult(synthetic),
        },
      ],
    };
  }

  // 7. Ferramenta Gen6.5: Auditoria de Regime DEMO (Módulos 1..6 & Execução)
  if (
    toolName === "docgov_audit_demo_regime" ||
    toolName === "audit_demo_regime"
  ) {
    assertNoForbiddenLegacyAuditArgs(
      toolName,
      args,
      "Use estritamente: demo_json_path, workspace_dir, output_format (ou campos snake_case do DemoRegimeAuditInput)."
    );
    const inputTarget = args.demo_json_path || args;
    const { synthetic } = await auditDemoRegime(inputTarget, {
      workspaceDir: args.workspace_dir,
      outputFormat: args.output_format,
      deferMarkdownWrite: true,
    });
    return {
      content: [
        {
          type: "text",
          text: serializeDemoRegimeSyntheticResult(synthetic),
        },
      ],
    };
  }

  // 8. Ferramenta Gen6.5 Eixo 2: Auditoria de Obras e Serviços de Engenharia
  if (
    toolName === "docgov_audit_engineering_works" ||
    toolName === "audit_engineering_works"
  ) {
    assertNoForbiddenLegacyAuditArgs(
      toolName,
      args,
      "Use estritamente: engineering_json_path, workspace_dir, output_format (ou campos snake_case de EngineeringWorksAuditInput)."
    );
    const inputTarget = args.engineering_json_path || args;
    const { synthetic } = await auditEngineeringWorks(inputTarget, {
      workspaceDir: args.workspace_dir,
      outputFormat: args.output_format,
      deferMarkdownWrite: true,
    });
    return {
      content: [
        {
          type: "text",
          text: serializeEngineeringWorksSyntheticResult(synthetic),
        },
      ],
    };
  }

  return null;
}
