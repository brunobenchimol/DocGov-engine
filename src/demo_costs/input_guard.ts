// ============================================================================
// Guard Recursivo de Schema Estrito (unknown_keys): Regime DEMO (v2.0.2)
// Zero alias silencioso (Lei 3): falha rápido em qualquer chave desconhecida.
// ============================================================================

export const DEMO_ROOT_ALLOWED_KEYS = [
  "workspace_dir",
  "case_id",
  "contract_regime",
  "service_category",
  "tax_regime",
  "simples_anexo_iv_compliant",
  "module1_remuneration",
  "module2_charges_benefits",
  "module3_termination",
  "module4_replacement",
  "module5_inputs",
  "module6_indirect_profit_taxes",
  "productivity_m2",
  "decree_12174_compliance",
  "execution_governance",
  "output_format",
] as const;

const DEMO_MODULE1_ALLOWED_KEYS = new Set([
  "base_salary_cents",
  "cct_floor_cents",
  "insalubrity_degree",
  "is_high_traffic_public_restroom",
  "has_technical_ltcat_report",
  "danger_pay_30pct",
  "night_shift_additional_cents",
]);

const DEMO_MODULE2_ALLOWED_KEYS = new Set([
  "sub21_13th_vacation_bps",
  "sub22_inss_sistema_s_fgts_base_bps",
  "rat_pct",
  "fap_factor",
  "declared_rat_x_fap_bps",
  "vt_daily_tariff_cents",
  "working_days",
  "vt_employer_net_cents",
  "va_monthly_cents",
  "cct_min_va_cents",
]);

const DEMO_MODULE3_ALLOWED_KEYS = new Set([
  "api_bps",
  "fgts_penalty_bps",
  "apt_first_year_bps",
  "sub22_incidence_on_m3_bps",
]);

const DEMO_MODULE4_ALLOWED_KEYS = new Set([
  "sub41_ausentes_bps",
  "sub22_incidence_on_m4_bps",
  "declared_module4_cents",
]);

const DEMO_MODULE5_ALLOWED_KEYS = new Set([
  "uniforms_epi_materials_depreciation_cents",
  "is_manifestly_inconsistent_or_missing",
]);

const DEMO_MODULE6_ALLOWED_KEYS = new Set([
  "indirect_costs_bps",
  "profit_bps",
  "pis_declared_bps",
  "cofins_declared_bps",
  "iss_declared_bps",
  "efd_effective_pis_bps",
  "efd_effective_cofins_bps",
  "declared_gross_up_total_cents",
]);

const DEMO_PRODUCTIVITY_M2_ALLOWED_KEYS = new Set([
  "area_type",
  "proposed_m2_per_worker",
  "has_technical_justification",
]);

const DEMO_DECREE_12174_ALLOWED_KEYS = new Set([
  "weekly_hours_reduced_44_to_40",
  "nominal_salary_reduced",
  "has_domestic_violence_victim_quota_and_protective_clauses",
]);

const DEMO_EXECUTION_GOV_ALLOWED_KEYS = new Set([
  "is_first_renewal_or_after_12m",
  "renewal_apt_bps",
  "mitigation_mechanism",
  "linked_account_retained_bps",
  "fato_gerador_unproven_events_paid_cents",
  "repactuation",
]);

const DEMO_REPACTUATION_ALLOWED_KEYS = new Set([
  "months_since_last_cct_date_base",
  "module5_readjusted_by_cct_salary_index",
  "indirect_or_profit_rate_increased",
]);

const DEMO_ROOT_SET = new Set<string>(DEMO_ROOT_ALLOWED_KEYS);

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

export function detectDemoRegimeUnknownKeys(raw: unknown): string[] {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return [];
  const rec = raw as Record<string, unknown>;
  const unknown: string[] = [];

  collectUnknownKeys(rec, DEMO_ROOT_SET, "", unknown);
  collectUnknownKeys(rec.module1_remuneration, DEMO_MODULE1_ALLOWED_KEYS, "module1_remuneration", unknown);
  collectUnknownKeys(rec.module2_charges_benefits, DEMO_MODULE2_ALLOWED_KEYS, "module2_charges_benefits", unknown);
  collectUnknownKeys(rec.module3_termination, DEMO_MODULE3_ALLOWED_KEYS, "module3_termination", unknown);
  collectUnknownKeys(rec.module4_replacement, DEMO_MODULE4_ALLOWED_KEYS, "module4_replacement", unknown);
  collectUnknownKeys(rec.module5_inputs, DEMO_MODULE5_ALLOWED_KEYS, "module5_inputs", unknown);
  collectUnknownKeys(rec.module6_indirect_profit_taxes, DEMO_MODULE6_ALLOWED_KEYS, "module6_indirect_profit_taxes", unknown);
  collectUnknownKeys(rec.productivity_m2, DEMO_PRODUCTIVITY_M2_ALLOWED_KEYS, "productivity_m2", unknown);
  collectUnknownKeys(rec.decree_12174_compliance, DEMO_DECREE_12174_ALLOWED_KEYS, "decree_12174_compliance", unknown);
  collectUnknownKeys(rec.execution_governance, DEMO_EXECUTION_GOV_ALLOWED_KEYS, "execution_governance", unknown);

  const execGov = rec.execution_governance as Record<string, unknown> | undefined;
  if (execGov && typeof execGov === "object" && !Array.isArray(execGov)) {
    collectUnknownKeys(execGov.repactuation, DEMO_REPACTUATION_ALLOWED_KEYS, "execution_governance.repactuation", unknown);
  }

  return unknown;
}

export function assertDemoRegimeStrictSchema(raw: unknown): void {
  const unknown = detectDemoRegimeUnknownKeys(raw);
  if (unknown.length > 0) {
    throw new Error(
      `Contrato inválido em docgov_audit_demo_regime — unknown_keys: [${unknown.join(", ")}]. Zero alias silencioso (Lei 3). Utilize exclusivamente as chaves canônicas documentadas em specs/audit_gen6.md (ex.: 'execution_governance.repactuation.module5_readjusted_by_cct_salary_index').`
    );
  }
}
