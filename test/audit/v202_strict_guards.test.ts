import { describe, expect, test, afterAll } from "bun:test";
import { join } from "node:path";
import {
  auditDemoRegime,
  auditEngineeringWorks,
  handleCallTool,
} from "../../src/index.ts";
import { createSuiteTempDir } from "../helpers/fixtures.ts";

describe("v2.0.2 — Guards recursivos unknown_keys (#15 DEMO e #16 Obras) + allowlist dispatcher", () => {
  const { tempDir, cleanup } = createSuiteTempDir("v202_strict_guards");
  afterAll(() => cleanup());

  test("1. #15 DEMO rejeita fail-fast a grafia antiga module5_reajusted_by_cct_salary_index", async () => {
    const ws = join(tempDir, "demo_typo");
    await expect(
      auditDemoRegime({
        workspace_dir: ws,
        case_id: "DEMO-TYPO-01",
        service_category: "LIMPEZA",
        tax_regime: "LUCRO_REAL",
        module1_remuneration: { base_salary_cents: 160000, cct_floor_cents: 155000 },
        module2_charges_benefits: {
          sub21_13th_vacation_bps: 2043,
          sub22_inss_sistema_s_fgts_base_bps: 3380,
          rat_pct: 2,
          fap_factor: 1.0,
          declared_rat_x_fap_bps: 200,
          vt_daily_tariff_cents: 900,
          working_days: 22,
          vt_employer_net_cents: 10200,
          va_monthly_cents: 60000,
          cct_min_va_cents: 55000,
        },
        module3_termination: { api_bps: 42, fgts_penalty_bps: 400, apt_first_year_bps: 194, sub22_incidence_on_m3_bps: 84 },
        module4_replacement: { sub41_ausentes_bps: 450, sub22_incidence_on_m4_bps: 161, declared_module4_cents: 13686 },
        module5_inputs: { uniforms_epi_materials_depreciation_cents: 12000 },
        module6_indirect_profit_taxes: {
          indirect_costs_bps: 500,
          profit_bps: 600,
          pis_declared_bps: 90,
          cofins_declared_bps: 420,
          iss_declared_bps: 500,
          declared_gross_up_total_cents: 592220,
        },
        execution_governance: {
          mitigation_mechanism: "CONTA_VINCULADA",
          repactuation: {
            months_since_last_cct_date_base: 12,
            module5_reajusted_by_cct_salary_index: true,
          } as any,
        },
      })
    ).rejects.toThrow("execution_governance.repactuation.module5_reajusted_by_cct_salary_index");
  });

  test("2. #16 Obras rejeita aliases PT-BR/flat e subchaves desconhecidas em schedule_stages[]", async () => {
    const ws = join(tempDir, "obras_strict");
    await expect(
      auditEngineeringWorks({
        workspace_dir: ws,
        case_id: "OBRAS-ALIAS-01",
        work_typology: "CONSTRUCAO_EDIFICIOS",
        declared_bdi_pct: 22.12,
        cronograma_fisico_financeiro: { stages: [] },
      } as any)
    ).rejects.toThrow("unknown_keys: [declared_bdi_pct, cronograma_fisico_financeiro]");

    await expect(
      auditEngineeringWorks({
        workspace_dir: ws,
        case_id: "OBRAS-STAGE-UNKNOWN",
        work_typology: "CONSTRUCAO_EDIFICIOS",
        bdi_evaluation: { declared_bdi_pct: 22.12 },
        schedule_and_risk: {
          schedule_stages: [{ stage_number: 1, bogus_stage_field: 123 } as any],
        },
      })
    ).rejects.toThrow("schedule_and_risk.schedule_stages[0].bogus_stage_field");
  });

  test("3. Dispatcher MCP (#13-#16) aplica allowlist estrita rejeitando chave raiz desconhecida", async () => {
    for (const toolName of [
      "docgov_evaluate_bidding_proposals",
      "docgov_audit_direct_contracting",
      "docgov_audit_demo_regime",
      "docgov_audit_engineering_works",
    ]) {
      const res: any = await handleCallTool(toolName, { chave_fantasma_xyz: true });
      expect(res.isError).toBe(true);
      expect(res.content[0].text).toContain("unknown_keys: [chave_fantasma_xyz]");
    }
  });
});
