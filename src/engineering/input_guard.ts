// ============================================================================
// Guard Recursivo de Schema Estrito (unknown_keys): Obras & Engenharia (v2.0.2)
// Zero alias silencioso (Lei 3): rejeita chaves desconhecidas e aliases PT-BR/flat.
// ============================================================================

import { createEngineeringWorksContractError } from "../shared/errors/audit.ts";

export const ENGINEERING_ROOT_ALLOWED_KEYS = [
  "workspace_dir",
  "case_id",
  "contract_regime",
  "work_typology",
  "execution_regime",
  "estimated_budget_cents",
  "estimated_budget_value",
  "offered_proposal_cents",
  "offered_proposal_value",
  "additional_guarantee_offered",
  "summary_disqualification_attempted",
  "prior_diligence_opportunity_granted",
  "diligence_viability_proven",
  "has_unit_price_overpricing",
  "bdi_evaluation",
  "tax_desoneracao_cprb",
  "curva_abc_items",
  "unit_price_items",
  "schedule_and_risk",
  "output_format",
] as const;

const BDI_ALLOWED_KEYS = new Set([
  "central_admin_bps",
  "central_admin_pct",
  "insurance_and_guarantee_bps",
  "insurance_and_guarantee_pct",
  "risk_bps",
  "risk_pct",
  "financial_expenses_bps",
  "financial_expenses_pct",
  "profit_bps",
  "profit_pct",
  "pis_bps",
  "pis_pct",
  "cofins_bps",
  "cofins_pct",
  "iss_bps",
  "iss_pct",
  "cprb_bps",
  "cprb_pct",
  "irpj_bps",
  "irpj_pct",
  "csll_bps",
  "csll_pct",
  "declared_bdi_bps",
  "declared_bdi_pct",
  "justification_above_q3_proven",
  "includes_admin_local_in_bdi",
  "includes_canteiro_or_mobilizacao_in_bdi",
  "admin_local_in_bdi_bps",
  "includes_irpj_or_csll",
  "has_relevant_equipment_supply",
  "relevant_equipment_share_bps",
  "relevant_equipment_share_pct",
  "differentiated_equipment_bdi_bps",
  "differentiated_equipment_bdi_pct",
  "differentiated_bdi_justification_proven",
  "admin_local_proportional_to_physical_progress",
  "physical_progress_bps",
  "physical_progress_pct",
  "admin_local_measured_bps",
  "admin_local_measured_pct",
]);

const TAX_DESONERACAO_ALLOWED_KEYS = new Set([
  "reference_year",
  "sinapi_sicro_table_regime",
  "bdi_includes_cprb",
  "applied_cprb_bps",
  "applied_cprb_pct",
  "payroll_inss_bps",
  "payroll_inss_pct",
]);

const CURVA_ABC_ITEM_ALLOWED_KEYS = new Set([
  "item_id",
  "description",
  "reference_source",
  "quantity",
  "sinapi_sicro_median_unit_cents",
  "offered_unit_cents",
  "specificity_justification_approved",
]);

const UNIT_PRICE_ITEM_ALLOWED_KEYS = new Set([
  "item_id",
  "description",
  "estimated_unit_price",
  "offered_unit_price",
  "quantity",
]);

const SCHEDULE_AND_RISK_ALLOWED_KEYS = new Set([
  "front_loading_detected",
  "schedule_stages",
  "has_risk_allocation_matrix",
  "has_anteprojeto_or_basic_design",
  "attempts_design_error_addendum_without_legal_exception",
]);

const SCHEDULE_STAGE_ALLOWED_KEYS = new Set([
  "stage_number",
  "description",
  "reference_physical_cumulative_bps",
  "reference_physical_cumulative_pct",
  "financial_disbursement_cumulative_bps",
  "financial_disbursement_cumulative_pct",
]);

const ENGINEERING_ROOT_SET = new Set<string>(ENGINEERING_ROOT_ALLOWED_KEYS);

function collectUnknownKeys(
  obj: unknown,
  allowed: Set<string>,
  prefix: string,
  out: string[]
): void {
  if (!obj || typeof obj !== "object" || Array.isArray(obj)) return;
  for (const key of Object.keys(obj as Record<string, unknown>)) {
    if (!allowed.has(key)) {
      out.push(prefix ? `${prefix}.${key}` : key);
    }
  }
}

export function detectEngineeringWorksUnknownKeys(raw: unknown): string[] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
  const rec = raw as Record<string, unknown>;
  const unknown: string[] = [];

  collectUnknownKeys(rec, ENGINEERING_ROOT_SET, "", unknown);
  collectUnknownKeys(rec.bdi_evaluation, BDI_ALLOWED_KEYS, "bdi_evaluation", unknown);
  collectUnknownKeys(rec.tax_desoneracao_cprb, TAX_DESONERACAO_ALLOWED_KEYS, "tax_desoneracao_cprb", unknown);

  if (Array.isArray(rec.curva_abc_items)) {
    for (let i = 0; i < rec.curva_abc_items.length; i++) {
      collectUnknownKeys(
        rec.curva_abc_items[i],
        CURVA_ABC_ITEM_ALLOWED_KEYS,
        `curva_abc_items[${i}]`,
        unknown
      );
    }
  }

  if (Array.isArray(rec.unit_price_items)) {
    for (let i = 0; i < rec.unit_price_items.length; i++) {
      collectUnknownKeys(
        rec.unit_price_items[i],
        UNIT_PRICE_ITEM_ALLOWED_KEYS,
        `unit_price_items[${i}]`,
        unknown
      );
    }
  }

  collectUnknownKeys(rec.schedule_and_risk, SCHEDULE_AND_RISK_ALLOWED_KEYS, "schedule_and_risk", unknown);
  const sched = rec.schedule_and_risk as Record<string, unknown> | undefined;
  if (sched && typeof sched === "object" && !Array.isArray(sched) && Array.isArray(sched.schedule_stages)) {
    for (let i = 0; i < sched.schedule_stages.length; i++) {
      collectUnknownKeys(
        sched.schedule_stages[i],
        SCHEDULE_STAGE_ALLOWED_KEYS,
        `schedule_and_risk.schedule_stages[${i}]`,
        unknown
      );
    }
  }

  return unknown;
}

export function assertEngineeringWorksStrictSchema(raw: unknown): void {
  const unknown = detectEngineeringWorksUnknownKeys(raw);
  if (unknown.length > 0) {
    throw createEngineeringWorksContractError(
      `Chave(s) inválida(s) ou alias removido(s) em unknown_keys: [${unknown.join(", ")}]. Zero alias silencioso (Lei 3). Utilize exclusivamente as chaves canônicas documentadas em specs/audit_gen6.md.`
    );
  }
}
