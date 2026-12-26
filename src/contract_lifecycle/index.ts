// ============================================================================
// Fundação Permanente — docgov_audit_contract_lifecycle (src/contract_lifecycle/)
// v2.0.4: módulo act_issuance (extensível em v2.1.0 para closure_trd / mutability_readjustment)
// ============================================================================

import { safeReadJsonFile } from "../utils/json.ts";
import { evaluateActIssuance } from "./act_issuance/index.ts";
import { createContractLifecycleContractError } from "./errors.ts";
import { assertContractLifecycleStrictSchema } from "./input_guard.ts";
import { persistAndBuildLifecycleEnvelope } from "./report_renderer.ts";
import type { ContractLifecycleRunOptions, ContractLifecycleSyntheticResult } from "./types.ts";

export {
  CONTRACT_LIFECYCLE_MODULES,
  type ContractLifecycleDecision,
  type ContractLifecycleModule,
  type ContractLifecycleRuleCheck,
  type ContractLifecycleRunOptions,
  type ContractLifecycleSyntheticResult,
  type ExecutionStatus,
  type ManualCheckItem,
} from "./types.ts";
export {
  ACT_ISSUANCE_TAGS,
  evaluateActIssuance,
  type ActIssuanceEvaluation,
  type ActIssuanceInput,
} from "./act_issuance/index.ts";
export {
  LIFECYCLE_ROOT_ALLOWED_KEYS,
  assertContractLifecycleStrictSchema,
  detectContractLifecycleUnknownKeys,
  resolveLifecycleModule,
} from "./input_guard.ts";
export {
  EXACT_COPY_PASTE_ACT_ISSUANCE_SNIPPET,
  createContractLifecycleContractError,
} from "./errors.ts";

export function serializeContractLifecycleSyntheticResult(
  synthetic: ContractLifecycleSyntheticResult,
): string {
  return JSON.stringify(synthetic);
}

export async function auditContractLifecycle(
  inputOrPath: string | Record<string, unknown>,
  options: ContractLifecycleRunOptions = {},
) {
  let raw: unknown;
  let sourceFilePath = options.sourceFilePath;

  if (typeof inputOrPath === "string") {
    if (!inputOrPath.trim()) {
      throw createContractLifecycleContractError("Caminho 'lifecycle_json_path' vazio.");
    }
    sourceFilePath = inputOrPath;
    raw = safeReadJsonFile<unknown>(inputOrPath);
  } else {
    raw = inputOrPath;
  }

  const validated = assertContractLifecycleStrictSchema(raw, options.moduleOverride);
  // Extensível em v2.1.0: switch (validated.module) -> closure_trd | mutability_readjustment
  const evaluation = evaluateActIssuance(validated);
  return persistAndBuildLifecycleEnvelope(evaluation, { ...options, sourceFilePath });
}
