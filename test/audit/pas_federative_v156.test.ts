// ============================================================================
// Testes Unitários e Lockstep Gen5.6: PAS Federativo e Dosimetria LINDB Art. 22
// docgov-engine v1.5.6 — test/contracts/pas_federative_v156.test.ts
// Sub-Asserts 30.13 a 30.16 (Marco 8.6)
// ============================================================================

import { describe, it, expect } from "bun:test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { auditPasSanctionsAndGuarantees } from "../../src/contracts/pas_sanction_auditor.ts";
import { resolveCompetentAuditCourt } from "../../src/contracts/pas_federative_dosimetry.ts";
import {
  buildFederativeTableRows,
  describeBlockingTagLegalProse,
} from "../../src/contracts/contract_humanizer.ts";
import { auditContractExecution } from "../../src/contracts/audit_contract_execution.ts";

describe("Fiscalização Contratual Gen5.6 — PAS Federativo e Dosimetria LINDB (Marco 8.6)", () => {
  it("Sub-Assert 30.13a: deve bloquear impedimento Estadual/Municipal com alcance nacional ou > 36 meses", () => {
    const resScope = auditPasSanctionsAndGuarantees({
      contract_id: "CT-86-TERR-01",
      legal_regime: "LEI_14133",
      pas_evaluation: { sphere: "MUNICIPAL", uf: "PA", municipality: "MUNICIPIO_GENERICO", sanction_type: "IMPEDIMENTO_LICITAR_CONTRATAR", sanction_scope_claimed: "NATIONAL", duration_months: 24, opened_formal_pas: true, prior_notification_sent: true, defense_deadline_business_days: 15 },
    });
    expect(resScope.blocking_tags).toEqual(["[PAS_SANCTION_TERRITORIAL_SCOPE_MISMATCH_BLOCK]"]);
    expect(resScope.competent_audit_court).toBe("TCM-PA");
    expect(resScope.processes[0].federative_adequacy?.territorial_scope_ok).toBe(false);

    const resDuration = auditPasSanctionsAndGuarantees({
      legal_regime: "LEI_14133",
      pas_evaluation: { sphere: "STATE", uf: "MG", sanction_type: "IMPEDIMENTO_LICITAR_CONTRATAR", sanction_scope_claimed: "FEDERATIVE_ENTITY", duration_months: 48, opened_formal_pas: true, prior_notification_sent: true, defense_deadline_business_days: 15 },
    });
    expect(resDuration.blocking_tags).toEqual(["[PAS_SANCTION_TERRITORIAL_SCOPE_MISMATCH_BLOCK]"]);
    expect(resDuration.competent_audit_court).toBe("TCE-MG");

    const resOk = auditPasSanctionsAndGuarantees({
      legal_regime: "LEI_14133",
      pas_evaluation: { sphere: "STATE", uf: "PA", sanction_type: "IMPEDIMENTO_LICITAR_CONTRATAR", sanction_scope_claimed: "FEDERATIVE_ENTITY", duration_months: 24, opened_formal_pas: true, prior_notification_sent: true, defense_deadline_business_days: 15 },
    });
    expect(resOk.blocking_tags).toHaveLength(0);
    expect(resOk.processes[0].federative_adequacy?.territorial_scope_ok).toBe(true);
  });

  it("Sub-Assert 30.13b: deve aplicar regime estrito de Estatais (Lei 13.303 <= 24m sem inidoneidade)", () => {
    const resOver24 = auditPasSanctionsAndGuarantees({
      legal_regime: "LEI_13303",
      pas_evaluation: { sphere: "FEDERAL", sanction_type: "SUSPENSAO_TEMPORARIA", sanction_scope_claimed: "OWN_ENTITY", duration_months: 36, opened_formal_pas: true, prior_notification_sent: true, defense_deadline_business_days: 15 },
    });
    expect(resOver24.blocking_tags).toEqual(["[PAS_STATE_ENTERPRISE_SANCTION_REGIME_MISMATCH_BLOCK]"]);

    const resDebarment13303 = auditPasSanctionsAndGuarantees({
      legal_regime: "LEI_13303",
      pas_evaluation: { sphere: "STATE", uf: "PR", sanction_type: "DECLARACAO_INIDONEIDADE", duration_months: 24, opened_formal_pas: true, prior_notification_sent: true, defense_deadline_business_days: 15 },
    });
    expect(resDebarment13303.blocking_tags).toContain("[PAS_STATE_ENTERPRISE_SANCTION_REGIME_MISMATCH_BLOCK]");

    const resValid13303 = auditPasSanctionsAndGuarantees({
      legal_regime: "LEI_13303",
      pas_evaluation: { sphere: "FEDERAL", sanction_type: "SUSPENSAO_TEMPORARIA", sanction_scope_claimed: "OWN_ENTITY", duration_months: 18, opened_formal_pas: true, prior_notification_sent: true, defense_deadline_business_days: 15 },
    });
    expect(resValid13303.blocking_tags).toHaveLength(0);
    expect(resValid13303.processes[0].recommended_sanction).toBe("SUSPENSAO_TEMPORARIA_13303");
  });

  it("Sub-Assert 30.14a: deve bloquear declaração de inidoneidade por autoridade incompetente ou sem parecer jurídico", () => {
    const resIncompetent = auditPasSanctionsAndGuarantees({
      legal_regime: "LEI_14133",
      pas_evaluation: { sphere: "STATE", uf: "PA", sanction_type: "DECLARACAO_INIDONEIDADE", duration_months: 48, signing_authority_role: "FISCAL_CONTRATO", has_conclusive_legal_opinion: false, opened_formal_pas: true, prior_notification_sent: true, defense_deadline_business_days: 15 },
    });
    expect(resIncompetent.blocking_tags).toEqual(["[PAS_INCOMPETENT_AUTHORITY_FOR_DEBARMENT_BLOCK]"]);
    expect(resIncompetent.processes[0].federative_adequacy?.authority_competent_ok).toBe(false);
    expect(resIncompetent.processes[0].federative_adequacy?.conclusive_legal_opinion_ok).toBe(false);

    const resValid = auditPasSanctionsAndGuarantees({
      legal_regime: "LEI_14133",
      pas_evaluation: { sphere: "STATE", uf: "PA", sanction_type: "DECLARACAO_INIDONEIDADE", duration_months: 48, signing_authority_role: "SECRETARIO_ESTADUAL", has_conclusive_legal_opinion: true, registries_commanded: ["CEIS", "CNEP", "PNCP", "TCE-PA"], opened_formal_pas: true, prior_notification_sent: true, defense_deadline_business_days: 15 },
    });
    expect(resValid.blocking_tags).toHaveLength(0);
    expect(resValid.processes[0].federative_adequacy?.authority_competent_ok).toBe(true);
    expect(resValid.processes[0].federative_adequacy?.registries_ok).toBe(true);
  });

  it("Sub-Assert 30.14b: deve resolver cortes de contas federativas e alertar omissão em CEIS/CNEP/PNCP/TCE-TCM", () => {
    expect(resolveCompetentAuditCourt("FEDERAL")).toBe("TCU");
    expect(resolveCompetentAuditCourt("STATE", "DF")).toBe("TCDF");
    expect(resolveCompetentAuditCourt("STATE", "PA")).toBe("TCE-PA");
    expect(resolveCompetentAuditCourt("MUNICIPAL", "SP", "São Paulo")).toBe("TCM-SP");
    expect(resolveCompetentAuditCourt("MUNICIPAL", "RJ", "Rio de Janeiro")).toBe("TCM-RIO");
    expect(resolveCompetentAuditCourt("MUNICIPAL", "PA", "MUNICIPIO_GENERICO")).toBe("TCM-PA");
    expect(resolveCompetentAuditCourt("MUNICIPAL", "BA", "MUNICIPIO_GENERICO")).toBe("TCM-BA");
    expect(resolveCompetentAuditCourt("MUNICIPAL", "GO", "MUNICIPIO_GENERICO")).toBe("TCM-GO");
    expect(resolveCompetentAuditCourt("MUNICIPAL", "MG", "MUNICIPIO_GENERICO")).toBe("TCE-MG");
    expect(resolveCompetentAuditCourt("MUNICIPAL", "SP", "MUNICIPIO_GENERICO")).toBe("TCE-SP");

    const resOmission = auditPasSanctionsAndGuarantees({
      legal_regime: "LEI_14133",
      pas_evaluation: {
        sphere: "MUNICIPAL",
        uf: "PA",
        municipality: "MUNICIPIO_GENERICO",
        sanction_type: "IMPEDIMENTO_LICITAR_CONTRATAR",
        sanction_scope_claimed: "FEDERATIVE_ENTITY",
        duration_months: 12,
        registries_commanded: ["CEIS", "PNCP"],
        opened_formal_pas: true,
        prior_notification_sent: true,
        defense_deadline_business_days: 15,
      },
    });
    expect(resOmission.blocking_tags).toEqual(["[PAS_EXTERNAL_CONTROL_REGISTRY_OMISSION_ALERT]"]);
    expect(resOmission.processes[0].federative_adequacy?.missing_registries).toEqual(["CNEP", "TCM-PA"]);
  });

  it("Sub-Assert 30.15: deve detectar dosimetria arbitrária sem precedentes/LINDB e outlier desproporcional", () => {
    const resArbitrary = auditPasSanctionsAndGuarantees({
      legal_regime: "LEI_14133",
      pas_evaluation: {
        sphere: "STATE",
        uf: "CE",
        penalty_type: "MULTA",
        proposed_fine_pct: 12.0,
        opened_formal_pas: true,
        prior_notification_sent: true,
        defense_deadline_business_days: 15,
        dosimetry_evaluation: {
          benchmark_precedents: [],
          lindb_art22_weighed: false,
        },
      },
    });
    expect(resArbitrary.blocking_tags).toEqual(["[PAS_ARBITRARY_UNANCHORED_DOSIMETRY_ALERT]"]);

    const resOutlier = auditPasSanctionsAndGuarantees({
      legal_regime: "LEI_14133",
      pas_evaluation: {
        sphere: "STATE",
        uf: "PA",
        infraction_severity: "LOW",
        penalty_type: "MULTA",
        multa_pct: 25.0,
        opened_formal_pas: true,
        prior_notification_sent: true,
        defense_deadline_business_days: 15,
        dosimetry_benchmark: {
          juris_precedent_id: "Acórdão TCE-PA 101/2025",
          benchmark_range_pct: [2, 5],
          benchmark_median_pct: 3.5,
          is_primary_offender: true,
          concrete_damage_proven: false,
          aggravating_factors_proven: false,
          lindb_art22_weighed: true,
        },
      },
    });
    expect(resOutlier.blocking_tags).toEqual(["[PAS_DISPROPORTIONATE_SANCTION_OUTLIER_BLOCK]"]);
    expect(resOutlier.processes[0].dosimetry_calibration?.outlier_detected).toBe(true);
    expect(resOutlier.processes[0].dosimetry_calibration?.proportionality_ok).toBe(false);

    const resCalibratedOk = auditPasSanctionsAndGuarantees({
      legal_regime: "LEI_14133",
      pas_evaluation: {
        sphere: "STATE",
        uf: "PA",
        infraction_severity: "LOW",
        penalty_type: "MULTA",
        proposed_fine_pct: 4.0,
        opened_formal_pas: true,
        prior_notification_sent: true,
        defense_deadline_business_days: 15,
        dosimetry_benchmark: {
          juris_precedent_id: "Acórdão TCE-PA 101/2025",
          benchmark_range_pct: [2, 5],
          benchmark_median_pct: 3.5,
          is_primary_offender: true,
          concrete_damage_proven: false,
          aggravating_factors_proven: false,
          lindb_art22_weighed: true,
        },
      },
    });
    expect(resCalibratedOk.blocking_tags).toHaveLength(0);
    expect(resCalibratedOk.processes[0].dosimetry_calibration?.calibrated_with_precedents).toBe(true);
    expect(resCalibratedOk.processes[0].dosimetry_calibration?.proportionality_ok).toBe(true);
  });

  it("Bug B (v2.0.13): prazo 10d em LEI_13303 vs 15d em LEI_14133, zero tags em prosa e remissão Art. 156 § 6º", () => {
    const base = {
      contract_id: "CT-V2013-REG",
      penalty_type: "MULTA",
      proposed_fine_pct: 5.0,
      opened_formal_pas: true,
      prior_notification_sent: true,
    };

    const est10 = auditPasSanctionsAndGuarantees({ ...base, legal_regime: "LEI_13303", defense_deadline_business_days: 10 });
    expect(est10.blocking_tags).not.toContain("[PAS_CONTRADICTORY_15_DAYS_VIOLATION_BLOCK]");
    expect(est10.processes[0].contradictory_15_days_ok).toBe(true);

    const est9 = auditPasSanctionsAndGuarantees({ ...base, legal_regime: "LEI_13303", defense_deadline_business_days: 9 });
    expect(est9.blocking_tags).toContain("[PAS_CONTRADICTORY_15_DAYS_VIOLATION_BLOCK]");
    expect(est9.processes[0].justification).toContain("10 dias úteis");
    expect(est9.processes[0].justification).toContain("Lei 13.303/2016");

    const l1410 = auditPasSanctionsAndGuarantees({ ...base, legal_regime: "LEI_14133", defense_deadline_business_days: 10 });
    expect(l1410.blocking_tags).toContain("[PAS_CONTRADICTORY_15_DAYS_VIOLATION_BLOCK]");
    expect(l1410.processes[0].justification).toContain("15 dias úteis");

    const tags = [
      "[PAS_CONTRADICTORY_15_DAYS_VIOLATION_BLOCK]",
      "[PAS_STATE_ENTERPRISE_SANCTION_REGIME_MISMATCH_BLOCK]",
      "[PAS_SANCTION_TERRITORIAL_SCOPE_MISMATCH_BLOCK]",
      "[PAS_INCOMPETENT_AUTHORITY_FOR_DEBARMENT_BLOCK]",
      "[PAS_EXTERNAL_CONTROL_REGISTRY_OMISSION_ALERT]",
      "[PAS_ARBITRARY_UNANCHORED_DOSIMETRY_ALERT]",
      "[PAS_DISPROPORTIONATE_SANCTION_OUTLIER_BLOCK]",
      "[SURETY_INSURER_NOTIFICATION_REQUIRED_BLOCK]",
      "[SLA_GLOSA_MISCLASSIFIED_AS_PENALTY_BLOCK]",
      "[MULTA_BELOW_LEGAL_FLOOR_0_5PCT_OR_ABOVE_30PCT_BLOCK]",
      "[PRICE_BASKET_HIGH_DISPERSION_USE_MEDIAN]",
      "[EXTRAORDINARY_RISK_ALLOCATED_TO_CONTRACTOR_BLOCK]",
      "[CONTRACT_CUSTOM_UNKNOWN_TOKEN]",
    ];
    for (const tag of tags) {
      for (const is13303 of [true, false]) {
        const prose = describeBlockingTagLegalProse(tag, 1, is13303);
        expect(prose.body).not.toContain("(Ref. de Auditoria:");
        expect(prose.body).not.toMatch(/\[(?:PAS|CONTRACT|SURETY|SLA|MULTA|PRICE|EXTRAORDINARY)_/);
      }
    }
    const prose13303 = describeBlockingTagLegalProse("[PAS_CONTRADICTORY_15_DAYS_VIOLATION_BLOCK]", 1, true);
    expect(prose13303.body).toContain("10 (dez) dias úteis");
    expect(prose13303.body).not.toContain("15 (quinze) dias úteis");
  });

  it("Bug B (v2.0.13): Art. 156 § 6º só em INIDONEIDADE sob LEI_14133, cadastros NÃO_INFORMADO e MD Proporcional=PENDENTE", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "docgov_v2013_md_"));
    try {
      const jsonPath = join(tmp, "exec.json");
      writeFileSync(jsonPath, JSON.stringify({
        contract_id: "CT-V2013-ESTATAL",
        legal_regime: "LEI_13303",
        pas_sanctions: [{
          process_id: "PAS-E-10D",
          sphere: "STATE",
          uf: "SP",
          penalty_type: "MULTA",
          proposed_fine_pct: 5.0,
          opened_formal_pas: true,
          prior_notification_sent: true,
          defense_deadline_business_days: 10,
          has_conclusive_legal_opinion: false,
        }],
      }), "utf-8");

      const { report, synthetic } = await auditContractExecution(jsonPath, tmp);
      const rows = buildFederativeTableRows(report);
      expect(rows[0][3]).toContain("Parecer Jurídico: Ausente");
      expect(rows[0][3]).not.toContain("Art. 156, § 6º");
      expect(rows[0][4]).toContain("Não informado");
      expect(rows[0][4]).not.toContain("Comando de inscrição regular");

      const md = readFileSync(synthetic.dossier_md_path!, "utf-8");
      expect(md).toContain("Contraditório 10d=OK");
      expect(md).toContain("Cadastros=NÃO_INFORMADO");
      expect(md).toContain("Proporcional=PENDENTE");
      expect(md).not.toContain("Proporcional=OUTLIER");

      // LEI_14133 + MULTA sem parecer não cita Art. 156, § 6º; INIDONEIDADE cita
      const multa14133 = {
        ...report,
        legal_regime: "LEI_14133",
        pas_sanctions_analysis: {
          ...report.pas_sanctions_analysis,
          processes: [{
            ...report.pas_sanctions_analysis.processes[0],
            recommended_sanction: "MULTA",
            federative_adequacy: { ...report.pas_sanctions_analysis.processes[0].federative_adequacy!, legal_regime: "LEI_14133" },
          }],
        },
      };
      expect(buildFederativeTableRows(multa14133)[0][3]).not.toContain("Art. 156, § 6º");
      const inid14133 = {
        ...multa14133,
        pas_sanctions_analysis: {
          ...multa14133.pas_sanctions_analysis,
          processes: [{ ...multa14133.pas_sanctions_analysis.processes[0], recommended_sanction: "INIDONEIDADE" }],
        },
      };
      expect(buildFederativeTableRows(inid14133)[0][3]).toContain("Art. 156, § 6º");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
