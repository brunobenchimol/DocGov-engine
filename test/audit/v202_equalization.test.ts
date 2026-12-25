import { describe, expect, test, afterAll } from "bun:test";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  auditContractExecution,
  governArpExecution,
  evaluateBiddingProposals,
  auditDemoRegime,
} from "../../src/index.ts";
import { createSuiteTempDir } from "../helpers/fixtures.ts";

describe("v2.0.2 — Equalização status/decision, warning_tags, bug #13 e fim de phantom paths", () => {
  const { tempDir, cleanup } = createSuiteTempDir("v202_equalization");
  afterAll(() => cleanup());

  test("1. #11 Contracts segrega alertas não-bloqueantes em warning_tags com APPROVED_WITH_WARNINGS", async () => {
    const ws = join(tempDir, "contracts_warn");
    const { report, synthetic } = await auditContractExecution(
      {
        contract_id: "CT-WARN-001",
        legal_regime: "LEI_14133",
        object_type: "SERVICE",
        initial_value: 100000,
        price_basket: [
          { item_id: "ITEM-01", quotes: [100, 105, 500], selected_method: "MEAN" },
        ],
      },
      { workspaceDir: ws, compilationMode: "NONE" }
    );

    expect(report.status).toBe("success");
    expect(report.decision).toBe("APPROVED_WITH_WARNINGS");
    expect(report.blocking_tags).toEqual([]);
    expect(report.warning_tags).toContain("[PRICE_BASKET_HIGH_DISPERSION_USE_MEDIAN]");
    expect(synthetic.status).toBe("success");
    expect(synthetic.decision).toBe("APPROVED_WITH_WARNINGS");
    expect(synthetic.warning_tags).toContain("[PRICE_BASKET_HIGH_DISPERSION_USE_MEDIAN]");
  });

  test("2. #12 ARP em output_format='pdf' omite docx_path fantasma e não deixa .__tmp_*.docx", async () => {
    const ws = join(tempDir, "arp_pdf_only");
    const { dossier, synthetic } = await governArpExecution(
      {
        arp_number: "ARP-PDF-01",
        manager_sphere: "FEDERAL",
        manager_regime: "LEI_14133",
        adherent_sphere: "FEDERAL",
        adherent_regime: "LEI_14133",
        items: [{ item_id: "IT-1", registered_qty: 100, requested_adhesion_qty: 10 }],
      },
      {
        workspaceDir: ws,
        compilationMode: "ARP_ADHESION_GRANT_NOTE",
        outputFormat: "pdf",
      }
    );

    expect(dossier.status).toBe("success");
    expect(dossier.decision).toBe("APPROVED");
    expect(dossier.compilation.docx_path).toBeUndefined();
    expect(synthetic.compiled_document_path).toBeUndefined();
    expect(dossier.compilation.pdf_path).toBeDefined();
    expect(existsSync(dossier.compilation.pdf_path!)).toBe(true);
    const leftovers = readdirSync(ws).filter((f) => f.includes(".__tmp_"));
    expect(leftovers).toEqual([]);
  }, 15000);

  test("3. #13 Bidding corrige gap [ICT_PROPOSAL_BELOW_PROFILE_FLOOR_INEXEQUIBLE] evitando APPROVED falso", async () => {
    const ws = join(tempDir, "bidding_floor_gap");
    const { dossier } = await evaluateBiddingProposals(
      {
        process_id: "PROC-FLOOR-01",
        below_profile_floor: true,
        sumula_262_diligence_opened: true,
        ict_execution_model: {
          metric_type: "UST",
          has_complexity_weighted_activity_catalog: true,
        },
        proposal_exequibility: {
          diligence_viability_proven: false,
        },
      },
      { workspaceDir: ws, compilationMode: "NONE" }
    );

    expect(dossier.status).toBe("success");
    expect(dossier.blocking_tags).toContain("[ICT_PROPOSAL_BELOW_PROFILE_FLOOR_INEXEQUIBLE]");
    expect(dossier.decision).toBe("REJECTED");
  });

  test("4. #15 DEMO em output_format='docx' omite pdf_path fantasma no disco e no envelope", async () => {
    const ws = join(tempDir, "demo_docx_only");
    const { output, synthetic } = await auditDemoRegime(
      {
        workspace_dir: ws,
        case_id: "PROC-DEMO-DOCX-ONLY",
        service_category: "LIMPEZA",
        tax_regime: "LUCRO_REAL",
        output_format: "docx",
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
        module3_termination: {
          api_bps: 42,
          fgts_penalty_bps: 400,
          apt_first_year_bps: 194,
          sub22_incidence_on_m3_bps: 84,
        },
        module4_replacement: {
          sub41_ausentes_bps: 450,
          sub22_incidence_on_m4_bps: 161,
          declared_module4_cents: 13686,
        },
        module5_inputs: { uniforms_epi_materials_depreciation_cents: 12000 },
        module6_indirect_profit_taxes: {
          indirect_costs_bps: 500,
          profit_bps: 600,
          pis_declared_bps: 90,
          cofins_declared_bps: 420,
          iss_declared_bps: 500,
          efd_effective_pis_bps: 90,
          efd_effective_cofins_bps: 420,
          declared_gross_up_total_cents: 592220,
        },
      },
      { outputFormat: "docx" }
    );

    expect(output.status).toBe("success");
    expect(output.artifacts.docx_path).toBeDefined();
    expect(output.artifacts.pdf_path).toBeUndefined();
    expect(synthetic.pdf_path).toBeUndefined();
  }, 15000);
});
