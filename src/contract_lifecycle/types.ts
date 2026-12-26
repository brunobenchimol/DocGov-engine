// ============================================================================
// Contratos Raiz — Fundação Ciclo de Vida Contratual (docgov_audit_contract_lifecycle)
// Módulo inicial v2.0.4: act_issuance (extensível em v2.1.0 para closure_trd / mutability_readjustment)
// ============================================================================

export const CONTRACT_LIFECYCLE_MODULES = ["act_issuance"] as const;

export type ContractLifecycleModule = (typeof CONTRACT_LIFECYCLE_MODULES)[number];

export type ContractLifecycleDecision =
  | "APPROVED"
  | "APPROVED_WITH_WARNINGS"
  | "REJECTED";

export type ExecutionStatus = "PARTIAL_IN_PROGRESS" | "CONCLUDED";

export interface ManualCheckItem {
  code: string;
  item: string;
  basis: string;
}

export interface ContractLifecycleRuleCheck {
  rule_id: string;
  passed: boolean;
  severity: "OK" | "WARNING" | "BLOCKING";
  detail: string;
}

export interface ContractLifecycleRunOptions {
  workspaceDir?: string;
  moduleOverride?: string;
  deferMarkdownWrite?: boolean;
  sourceFilePath?: string;
}

export interface ContractLifecycleSyntheticResult {
  status: "success";
  engine_version: string;
  delivery_mode: "INLINE" | "POINTER";
  read_file_required: boolean;
  module: ContractLifecycleModule;
  decision: ContractLifecycleDecision;
  execution_status: ExecutionStatus;
  declarative_mode: boolean;
  blocking_tags: string[];
  warning_tags: string[];
  manual_check_items: ManualCheckItem[];
  artifact_path: string;
  artifact_size_kb: number;
  artifact_lines: number;
  json_artifact_path: string;
  next_step_hint: string;
  inline_markdown?: string;
  summary_metrics?: {
    act_id?: string;
    contract_number: string;
    reference_date: string;
    contractor_cnpj: string;
    beneficiary_cnpj: string;
    same_root8_branch_notice: boolean;
    items_checked: number;
    evidence_count: number;
    checks_passed: number;
    checks_total: number;
  };
}
