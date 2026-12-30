import { describe, expect, it, afterAll } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { isSameDocGovCaseSlug } from "../../src/utils/paths.ts";
import { resolveAuditCompiledOutputDir } from "../../src/utils/ephemeral_scope.ts";
import { auditContractExecution } from "../../src/contracts/audit_contract_execution.ts";
import { governArpExecution } from "../../src/arp/govern_arp.ts";
import { evaluateBiddingProposals } from "../../src/bidding/evaluate_bidding_proposals.ts";
import { auditDirectContracting } from "../../src/direct_contracting/audit_direct_contracting.ts";
import { auditDemoRegime } from "../../src/demo_costs/audit_runner.ts";
import { auditEngineeringWorks } from "../../src/engineering/engineering_works_auditor.ts";
import type { DemoRegimeAuditInput } from "../../src/demo_costs/types.ts";
import type { EngineeringWorksAuditInput } from "../../src/engineering/types.ts";

const roots: string[] = [];
function makeRoot(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  roots.push(dir);
  return dir;
}

afterAll(() => {
  for (const r of roots) {
    try {
      rmSync(r, { recursive: true, force: true });
    } catch {
      // ignore cleanup failures
    }
  }
});

function listFiles(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir) : [];
}

function buildDemoInput(workspaceDir: string): DemoRegimeAuditInput {
  return {
    workspace_dir: workspaceDir,
    case_id: "PROC-ROUTE-DEMO",
    contract_regime: "LEI_14133",
    service_category: "LIMPEZA",
    tax_regime: "LUCRO_REAL",
    module1_remuneration: {
      base_salary_cents: 160000,
      cct_floor_cents: 155000,
      insalubrity_degree: "MAX_40",
      is_high_traffic_public_restroom: true,
      has_technical_ltcat_report: true,
      danger_pay_30pct: false,
      night_shift_additional_cents: 0,
    },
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
    module5_inputs: {
      uniforms_epi_materials_depreciation_cents: 12000,
      is_manifestly_inconsistent_or_missing: false,
    },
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
  };
}

function buildEngInput(workspaceDir: string): EngineeringWorksAuditInput {
  return {
    workspace_dir: workspaceDir,
    case_id: "PROC-ROUTE-OBRAS",
    contract_regime: "LEI_14133",
    work_typology: "CONSTRUCAO_EDIFICIOS",
    execution_regime: "EMPREITADA_PRECO_UNITARIO",
    estimated_budget_cents: 1000000000,
    offered_proposal_cents: 900000000,
    bdi_evaluation: {
      central_admin_bps: 400,
      insurance_and_guarantee_bps: 80,
      risk_bps: 100,
      financial_expenses_bps: 100,
      profit_bps: 600,
      pis_bps: 65,
      cofins_bps: 300,
      iss_bps: 200,
      cprb_bps: 270,
      irpj_bps: 0,
      csll_bps: 0,
      declared_bdi_bps: 2359,
      includes_admin_local_in_bdi: false,
      includes_canteiro_or_mobilizacao_in_bdi: false,
      includes_irpj_or_csll: false,
    },
  };
}

describe("P0-3 — Auto-roteamento determinístico state/ -> ../output/ nos 6 compiladores", () => {
  it("normaliza barras finais, caixa e aplica Path Jail ENG-10 (cases/state e symlink escape)", () => {
    const root = makeRoot("docgov-route-unit-");
    const caseA = join(root, "cases", "caso_a");
    const caseB = join(root, "cases", "caso_b");
    const stateA = join(caseA, "state");
    const outA = join(caseA, "output");
    const outB = join(caseB, "output");
    mkdirSync(stateA, { recursive: true });
    mkdirSync(outB, { recursive: true });

    expect(resolveAuditCompiledOutputDir(stateA)).toBe(resolve(outA));
    expect(resolveAuditCompiledOutputDir(`${stateA}/`)).toBe(resolve(outA));
    expect(resolveAuditCompiledOutputDir(join(caseA, "STATE"))).toBe(resolve(outA));
    expect(isSameDocGovCaseSlug(caseA, outA)).toBe(true);

    // Fora de state/ preserva exatamente o mesmo diretório
    const standalone = join(root, "standalone_out");
    expect(resolveAuditCompiledOutputDir(standalone)).toBe(resolve(standalone));

    // Caso degenerado cases/state não pode escapar para cases/output
    const degenerateState = join(root, "cases", "state");
    expect(isSameDocGovCaseSlug(join(root, "cases"), join(root, "cases", "output"))).toBe(false);
    expect(resolveAuditCompiledOutputDir(degenerateState)).toBe(resolve(degenerateState));

    // Raiz do sistema não roteia /state -> /output
    expect(resolveAuditCompiledOutputDir(resolve("/", "state"))).toBe(resolve("/", "state"));

    // Escape por symlink cases/caso_a/output -> cases/caso_b/output é bloqueado pelo ENG-10
    let symlinkCreated = false;
    try {
      symlinkSync(outB, outA, "dir");
      symlinkCreated = true;
    } catch {
      symlinkCreated = false;
    }
    if (symlinkCreated) {
      expect(isSameDocGovCaseSlug(caseA, outA)).toBe(false);
      expect(resolveAuditCompiledOutputDir(stateA)).toBe(resolve(stateA));
    }

    // Escape por symlink para fora de cases/ também é bloqueado
    const caseC = join(root, "cases", "caso_c");
    const stateC = join(caseC, "state");
    const outC = join(caseC, "output");
    const external = join(root, "outside_dir");
    mkdirSync(stateC, { recursive: true });
    mkdirSync(external, { recursive: true });
    try {
      symlinkSync(external, outC, "dir");
      expect(isSameDocGovCaseSlug(caseC, outC)).toBe(false);
      expect(resolveAuditCompiledOutputDir(stateC)).toBe(resolve(stateC));
    } catch {
      // ignora em SO sem permissão de symlink
    }
  });

  it("não cria ../output/ quando compilationMode=NONE e preserva fallback standalone fora de state/", async () => {
    const root = makeRoot("docgov-route-none-");
    const caseDir = join(root, "cases", "caso_none");
    const stateDir = join(caseDir, "state");
    const outputDir = join(caseDir, "output");
    mkdirSync(stateDir, { recursive: true });

    await auditContractExecution(
      {
        contract_id: "CT-NONE-01",
        legal_regime: "LEI_14133",
        object_type: "SERVICE",
        initial_value: 100000,
      },
      { workspaceDir: `${stateDir}/`, compilationMode: "NONE" }
    );
    expect(existsSync(join(stateDir, "laudo_execucao_contratual.json"))).toBe(true);
    expect(existsSync(outputDir)).toBe(false);

    const flatDir = join(root, "flat_standalone");
    const { report } = await auditContractExecution(
      {
        contract_id: "CT-FLAT-01",
        legal_regime: "LEI_14133",
        object_type: "SERVICE",
        initial_value: 100000,
        pas_sanction: {
          opened_formal_pas: false,
          defense_deadline_business_days: 5,
          penalty_type: "MULTA",
          proposed_fine_pct: 10,
        },
      },
      { workspaceDir: flatDir, compilationMode: "PAS_NOTIFICATION", outputFormat: "docx" }
    );
    const docxPath = report.compiled_artifacts?.pas_notification_docx_path!;
    expect(existsSync(join(flatDir, "laudo_execucao_contratual.json"))).toBe(true);
    expect(docxPath).toBe(join(flatDir, basename(docxPath)));
    expect(existsSync(docxPath)).toBe(true);
  }, 30000);

  it("roteia Gen5 (contract, arp, bidding) de cases/<slug>/state para ../output/ sem caminhos fantasmas", async () => {
    const root = makeRoot("docgov-route-gen5-");

    // 1. docgov_audit_contract_execution
    const c1 = join(root, "cases", "c1_contract");
    const s1 = join(c1, "state");
    const o1 = join(c1, "output");
    const r1 = await auditContractExecution(
      {
        contract_id: "CT-R1",
        legal_regime: "LEI_14133",
        object_type: "SERVICE",
        initial_value: 500000,
        pas_sanction: {
          opened_formal_pas: false,
          defense_deadline_business_days: 5,
          penalty_type: "MULTA",
          proposed_fine_pct: 20,
        },
      },
      { workspaceDir: `${s1}/`, compilationMode: "PAS_NOTIFICATION", outputFormat: "both" }
    );
    const j1 = JSON.parse(readFileSync(join(s1, "laudo_execucao_contratual.json"), "utf-8"));
    expect(j1.compiled_artifacts.pas_notification_docx_path).toStartWith(resolve(o1));
    expect(j1.compiled_artifacts.pas_notification_pdf_path).toStartWith(resolve(o1));
    expect(existsSync(r1.report.compiled_artifacts!.pas_notification_docx_path!)).toBe(true);
    expect(existsSync(r1.report.compiled_artifacts!.pas_notification_pdf_path!)).toBe(true);
    expect(listFiles(s1).some((f) => /\.(docx|pdf)$/i.test(f))).toBe(false);

    // 2. docgov_govern_arp (também valida correção da ordem de gravação do JSON em disco)
    const c2 = join(root, "cases", "c2_arp");
    const s2 = join(c2, "state");
    const o2 = join(c2, "output");
    const r2 = await governArpExecution(
      {
        arp_number: "ARP-R2",
        manager_sphere: "FEDERAL",
        manager_regime: "LEI_14133",
        adherent_sphere: "FEDERAL",
        adherent_regime: "LEI_14133",
        items: [{ item_id: "IT-1", registered_qty: 100, requested_adhesion_qty: 20, previous_carona_adhesions: 10 }],
      },
      { workspaceDir: `${s2}/`, compilationMode: "ARP_ADHESION_GRANT_NOTE", outputFormat: "both" }
    );
    const j2 = JSON.parse(readFileSync(join(s2, "laudo_governanca_arp.json"), "utf-8"));
    expect(j2.compilation.docx_path).toStartWith(resolve(o2));
    expect(j2.compilation.pdf_path).toStartWith(resolve(o2));
    expect(r2.synthetic.compiled_document_path).toContain("output");
    expect(r2.synthetic.compiled_pdf_path).toContain("output");
    expect(existsSync(j2.compilation.docx_path)).toBe(true);
    expect(existsSync(j2.compilation.pdf_path)).toBe(true);
    expect(listFiles(s2).some((f) => /\.(docx|pdf)$/i.test(f))).toBe(false);

    // 3. docgov_evaluate_bidding_proposals
    const c3 = join(root, "cases", "c3_bidding");
    const s3 = join(c3, "state");
    const o3 = join(c3, "output");
    await evaluateBiddingProposals(
      {
        process_id: "PROC-R3",
        bidder_name: "ORGAO_A_TESTE",
        estimated_total_value: 500000,
        ict_execution_model: { metric_type: "UST", is_demo_regime: false },
      },
      { workspaceDir: `${s3}/`, compilationMode: "PROPOSAL_JUDGMENT_OPINION", outputFormat: "both" }
    );
    const j3 = JSON.parse(readFileSync(join(s3, "laudo_julgamento_tic.json"), "utf-8"));
    expect(j3.compiled_artifacts.judgment_opinion_docx_path).toStartWith(resolve(o3));
    expect(j3.compiled_artifacts.judgment_opinion_pdf_path).toStartWith(resolve(o3));
    expect(existsSync(j3.compiled_artifacts.judgment_opinion_docx_path)).toBe(true);
    expect(existsSync(j3.compiled_artifacts.judgment_opinion_pdf_path)).toBe(true);
    expect(listFiles(s3).some((f) => /\.(docx|pdf)$/i.test(f))).toBe(false);
  }, 30000);

  it("roteia Gen6 (direct, demo, engineering) de cases/<slug>/state para ../output/ sem caminhos fantasmas", async () => {
    const root = makeRoot("docgov-route-gen6-");

    // 4. docgov_audit_direct_contracting
    const c4 = join(root, "cases", "c4_direct");
    const s4 = join(c4, "state");
    const o4 = join(c4, "output");
    await auditDirectContracting(
      {
        process_id: "PROC-R4",
        modality: "INEXIGIBILITY",
        exclusivity_certificate_valid: true,
        price_proof_invoices_count: 3,
      },
      { workspaceDir: `${s4}/`, compilationMode: "DIRECT_CONTRACTING_OPINION", outputFormat: "both" }
    );
    const j4 = JSON.parse(readFileSync(join(s4, "laudo_contratacao_direta.json"), "utf-8"));
    expect(j4.compiled_artifacts.opinion_docx_path).toStartWith(resolve(o4));
    expect(j4.compiled_artifacts.opinion_pdf_path).toStartWith(resolve(o4));
    expect(existsSync(j4.compiled_artifacts.opinion_docx_path)).toBe(true);
    expect(existsSync(j4.compiled_artifacts.opinion_pdf_path)).toBe(true);
    expect(listFiles(s4).some((f) => /\.(docx|pdf)$/i.test(f))).toBe(false);

    // 5. docgov_audit_demo_regime
    const c5 = join(root, "cases", "c5_demo");
    const s5 = join(c5, "state");
    const o5 = join(c5, "output");
    await auditDemoRegime(buildDemoInput(`${s5}/`));
    const j5 = JSON.parse(readFileSync(join(s5, "laudo_demo.json"), "utf-8"));
    expect(j5.artifacts.json_path).toStartWith(resolve(s5));
    expect(j5.artifacts.md_path).toStartWith(resolve(s5));
    expect(j5.artifacts.docx_path).toStartWith(resolve(o5));
    expect(j5.artifacts.pdf_path).toStartWith(resolve(o5));
    expect(existsSync(j5.artifacts.docx_path)).toBe(true);
    expect(existsSync(j5.artifacts.pdf_path)).toBe(true);
    expect(listFiles(s5).some((f) => /\.(docx|pdf)$/i.test(f))).toBe(false);

    // 6. docgov_audit_engineering_works
    const c6 = join(root, "cases", "c6_obras");
    const s6 = join(c6, "state");
    const o6 = join(c6, "output");
    await auditEngineeringWorks(buildEngInput(`${s6}/`));
    const j6 = JSON.parse(readFileSync(join(s6, "laudo_obras.json"), "utf-8"));
    expect(j6.artifacts.json_path).toStartWith(resolve(s6));
    expect(j6.artifacts.md_path).toStartWith(resolve(s6));
    expect(j6.artifacts.docx_path).toStartWith(resolve(o6));
    expect(j6.artifacts.pdf_path).toStartWith(resolve(o6));
    expect(existsSync(j6.artifacts.docx_path)).toBe(true);
    expect(existsSync(j6.artifacts.pdf_path)).toBe(true);
    expect(listFiles(s6).some((f) => /\.(docx|pdf)$/i.test(f))).toBe(false);
  }, 30000);
});
