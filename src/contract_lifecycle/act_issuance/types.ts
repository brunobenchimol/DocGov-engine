// ============================================================================
// Tipos Específicos do Módulo act_issuance (Assert 38 — v2.0.4)
// ============================================================================

import type {
  ContractLifecycleDecision,
  ContractLifecycleRuleCheck,
  ExecutionStatus,
  ManualCheckItem,
} from "../types.ts";

export interface ActAdditive {
  additive_id: string;
  signed_date?: string;
  new_end_date?: string;
  delta_value_cents?: number;
  delta_quantity?: number;
}

export interface ActConsortiumMember {
  cnpj: string;
  share_bps?: number;
  member_cap_value_cents?: number;
  member_cap_quantity?: number;
  scope_description?: string;
}

export interface ActConsortium {
  is_consortium: boolean;
  declared_members?: ActConsortiumMember[];
}

export interface ActDeclaredSuccession {
  declared: boolean;
  predecessor_cnpj?: string;
  successor_cnpj?: string;
  instrument_ref?: string;
}

export interface ActContractData {
  contract_number: string;
  contract_regime?: "LEI_14133" | "LEI_13303";
  contractor_cnpj: string;
  contractor_legal_name?: string;
  start_date: string;
  end_date: string;
  contracted_value_cents?: number;
  contracted_quantity?: number;
  unit_label?: string;
  additives?: ActAdditive[];
  consortium?: ActConsortium;
  declared_succession?: ActDeclaredSuccession;
}

export interface ActItemData {
  item_code: string;
  description?: string;
  unit_label?: string;
  contracted_quantity?: number;
  contracted_value_cents?: number;
  attested_quantity?: number;
  attested_value_cents?: number;
  previously_attested_quantity?: number;
  previously_attested_value_cents?: number;
  evidenced_quantity?: number;
  evidenced_value_cents?: number;
}

export type ActEvidenceDocType = "OS" | "MEDICAO" | "NF" | "TRD" | "OUTRO";

export interface ActEvidenceItem {
  doc_type: ActEvidenceDocType;
  doc_id: string;
  issue_date?: string;
  value_cents?: number;
  quantity?: number;
}

export interface ActRequestData {
  act_id?: string;
  beneficiary_cnpj: string;
  beneficiary_legal_name?: string;
  attested_start_date: string;
  attested_end_date: string;
  attested_value_cents?: number;
  attested_quantity?: number;
  cumulative_previously_attested_cents?: number;
  cumulative_previously_attested_quantity?: number;
  declared_execution_status?: ExecutionStatus;
  declared_execution_text?: string;
  items?: ActItemData[];
  evidence_items?: ActEvidenceItem[];
}

export interface ActIssuanceInput {
  module: "act_issuance";
  case_id?: string;
  reference_date?: string;
  contract: ActContractData;
  act_request: ActRequestData;
}

export interface ActItemAuditOutcome {
  item_code: string;
  description?: string;
  unit_label?: string;
  contracted_value_cents?: number;
  cumulative_attested_value_cents?: number;
  remaining_value_cents?: number;
  evidenced_value_cents?: number;
  contracted_quantity?: number;
  cumulative_attested_quantity?: number;
  remaining_quantity?: number;
  evidenced_quantity?: number;
  balance_exceeded: boolean;
  evidence_shortfall: boolean;
}

export interface ActIssuanceEvaluation {
  module: "act_issuance";
  decision: ContractLifecycleDecision;
  execution_status: ExecutionStatus;
  declarative_mode: boolean;
  same_root8_branch_notice: boolean;
  reference_date: string;
  contract_number: string;
  act_id?: string;
  contractor_cnpj_normalized: string;
  contractor_cnpj_formatted: string;
  beneficiary_cnpj_normalized: string;
  beneficiary_cnpj_formatted: string;
  effective_end_date: string;
  effective_contracted_value_cents?: number;
  effective_contracted_quantity?: number;
  cumulative_attested_value_cents?: number;
  cumulative_attested_quantity?: number;
  evidenced_total_value_cents?: number;
  evidenced_total_quantity?: number;
  blocking_tags: string[];
  warning_tags: string[];
  manual_check_items: ManualCheckItem[];
  checks: ContractLifecycleRuleCheck[];
  item_outcomes: ActItemAuditOutcome[];
}
