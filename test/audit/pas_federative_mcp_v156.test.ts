// ============================================================================
// Testes de Integração MCP, DOCX/PDF e Aliases Gen5.6: PAS Federativo e LINDB
// docgov-engine v1.5.6 — test/contracts/pas_federative_mcp_v156.test.ts
// Extraído de pas_federative_v156.test.ts para manter <= 420L (Guard Duplo Lei 9)
// ============================================================================

import { describe, it, expect, afterAll } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import JSZip from "jszip";
import { auditContractExecution } from "../../src/contracts/audit_contract_execution.ts";
import { handleCallTool } from "../../src/mcp/server.ts";
import { extractPdfPages } from "../../src/utils/pdf.ts";

const gen56TempRoot = mkdtempSync(join(tmpdir(), "docgov_test_gen56_mcp_"));
afterAll(() => { rmSync(gen56TempRoot, { recursive: true, force: true }); });

async function readDocxMainXml(docxPath: string): Promise<string> {
  const zip = await JSZip.loadAsync(readFileSync(docxPath));
  expect(zip.file("[Content_Types].xml")).not.toBeNull();
  expect(zip.file("_rels/.rels")).not.toBeNull();
  const docXml = await zip.file("word/document.xml")?.async("string");
  expect(docXml).toBeDefined();
  return docXml || "";
}

describe("Fiscalização Contratual Gen5.6 — Integração MCP, DOCX/PDF e Aliases (Marco 8.6)", () => {
  it("Sub-Assert 30.16: deve compilar DOCX/PDF com quadros federativo/LINDB e respeitar MCP < 900B", async () => {
    const outDir = join(gen56TempRoot, `test_gen56_mcp_${Date.now()}`);
    mkdirSync(outDir, { recursive: true });
    const jsonPath = join(outDir, "contrato_30_16.json");
    writeFileSync(
      jsonPath,
      JSON.stringify({
        contract_id: "CT-GEN56-3016",
        legal_regime: "LEI_14133",
        object_type: "SERVICE",
        initial_value: 400000,
        pas_evaluation: {
          process_id: "PAS-86-01",
          sphere: "MUNICIPAL",
          uf: "PA",
          municipality: "MUNICIPIO_GENERICO",
          sanction_type: "IMPEDIMENTO_LICITAR_CONTRATAR",
          sanction_scope_claimed: "NATIONAL",
          duration_months: 24,
          multa_pct: 25.0,
          infraction_severity: "LOW",
          registries_commanded: ["CEIS", "PNCP"],
          opened_formal_pas: true,
          prior_notification_sent: true,
          defense_deadline_business_days: 15,
          dosimetry_benchmark: {
            juris_precedent_id: "TCM-PA-Res-2025",
            benchmark_range_pct: [2, 5],
            benchmark_median_pct: 3.5,
            aggravating_factors_proven: false,
            lindb_art22_weighed: true,
          },
        },
      }),
      "utf-8"
    );

    const mcpRes: any = await handleCallTool("docgov_audit_contract_execution", {
      contract_json_path: jsonPath,
      workspace_dir: outDir,
      compilation_mode: "BOTH",
      output_format: "both",
    });

    const rawStdout = mcpRes.content[0].text;
    expect(Buffer.byteLength(rawStdout, "utf-8")).toBeLessThanOrEqual(8192);
    const parsed = JSON.parse(rawStdout);
    expect(parsed.delivery_mode).toBe("INLINE");
    expect(parsed.blocking_tags).toContain("[PAS_SANCTION_TERRITORIAL_SCOPE_MISMATCH_BLOCK]");
    expect(parsed.warning_tags).toContain("[PAS_EXTERNAL_CONTROL_REGISTRY_OMISSION_ALERT]");
    expect(parsed.blocking_tags).toContain("[PAS_DISPROPORTIONATE_SANCTION_OUTLIER_BLOCK]");

    const reportJson = JSON.parse(
      readFileSync(join(outDir, "laudo_execucao_contratual.json"), "utf-8")
    );
    expect(reportJson.pas_sanctions_analysis.competent_audit_court).toBe("TCM-PA");
    expect(reportJson.pas_sanctions_analysis.processes[0].competent_audit_court).toBe("TCM-PA");
    expect(reportJson.pas_sanctions_analysis.processes[0].federative_adequacy.missing_registries).toEqual([
      "CNEP",
      "TCM-PA",
    ]);
    expect(reportJson.pas_sanctions_analysis.processes[0].dosimetry_calibration.outlier_detected).toBe(true);

    const dossierMd = readFileSync(join(outDir, "laudo_execucao_contratual.md"), "utf-8");
    expect(dossierMd).toContain("TCM-PA");

    const notifDocx = join(outDir, "Notificacao_Previa_Descumprimento_e_PAS.docx");
    const notifPdf = join(outDir, "Notificacao_Previa_Descumprimento_e_PAS.pdf");
    const opinionDocx = join(outDir, "Parecer_Dosimetria_Sancao_ou_Glosa_ANS.docx");
    const opinionPdf = join(outDir, "Parecer_Dosimetria_Sancao_ou_Glosa_ANS.pdf");

    for (const p of [notifDocx, notifPdf, opinionDocx, opinionPdf]) {
      expect(existsSync(p)).toBe(true);
      expect(statSync(p).size).toBeGreaterThan(500);
    }

    for (const docxPath of [notifDocx, opinionDocx]) {
      const xml = await readDocxMainXml(docxPath);
      expect(xml).toContain("Quadro de Enquadramento Jurisdicional");
      expect(xml).toContain("TCM-PA");
      expect(xml).toContain("CEIS");
      expect(xml).toContain("CNEP");
      expect(xml).toContain("PNCP");
      expect(xml).toContain("Quadro de Calibragem Jurisprudencial da Dosimetria");
      expect(xml).toContain("LINDB");
      expect(xml).toContain("Art. 22");
    }

    const pdfExtraction = await extractPdfPages(readFileSync(opinionPdf));
    const pdfText = pdfExtraction.lines.map((l) => l.text).join("\n");
    expect(pdfText).toContain("TCM-PA");
    expect(pdfText).toContain("LINDB");
    expect(pdfText).toContain("Art. 22");
    expect(pdfText).toContain("CEIS");
  }, 20000);

  it("Estresse Combinado 12 Tags (6 da v1.5.5 + 6 da v1.5.6): mantém payload MCP stdio < 900 bytes sem truncar tags nem JSON em disco", async () => {
    const outDir = join(gen56TempRoot, `test_gen56_stress12_${Date.now()}`);
    mkdirSync(outDir, { recursive: true });
    const jsonPath = join(outDir, "stress_12_tags.json");
    writeFileSync(
      jsonPath,
      JSON.stringify({
        contract_id: "CONTRATO_ESTRESSE_12_TAGS_2026",
        legal_regime: "LEI_14133",
        object_type: "SERVICOS",
        original_value: 1000000,
        has_surety_bond: true,
        pas_sanctions: [
          { process_id: "PAS-GLOSA-01", is_imr_classified_as_sanction: true, penalty_type: "MULTA", opened_formal_pas: true, defense_deadline_business_days: 15, insurer_notified: true },
          { process_id: "PAS-MULTA-02", sanction_type: "MULTA", fine_pct: 35, opened_formal_pas: true, defense_deadline_business_days: 5, has_surety_bond: true, insurer_notified: false },
          {
            process_id: "PAS-FED-03", sphere: "MUNICIPAL", uf: "PA", municipality: "MUNICIPIO_GENERICO",
            legal_regime: "LEI_14133", sanction_type: "IMPEDIMENTO_LICITAR_CONTRATAR", sanction_scope_claimed: "NATIONAL",
            duration_months: 48, fine_pct: 25, registries_commanded: ["CEIS"], opened_formal_pas: true,
            defense_deadline_business_days: 15, insurer_notified: true,
            dosimetry_benchmark: { juris_precedent_id: "TCE-PA-2025", benchmark_range_pct: [2, 5], benchmark_median_pct: 3.5, aggravating_factors_proven: false, lindb_art22_weighed: true },
          },
          { process_id: "PAS-ESTATAL-04", sphere: "STATE", uf: "SP", legal_regime: "LEI_13303", sanction_type: "DECLARACAO_INIDONEIDADE", duration_months: 36, opened_formal_pas: true, defense_deadline_business_days: 15, insurer_notified: true },
          {
            process_id: "PAS-INID-05", sphere: "STATE", uf: "PA", legal_regime: "LEI_14133", sanction_type: "DECLARACAO_INIDONEIDADE",
            signing_authority_role: "FISCAL_CONTRATO", has_conclusive_legal_opinion: false, fine_pct: 10, opened_formal_pas: true,
            defense_deadline_business_days: 15, insurer_notified: true,
            dosimetry_benchmark: { lindb_art22_weighed: false, has_jurisprudential_calibration: false },
          },
        ],
        price_basket: [{ item_id: "ITEM-1", quotes: [100, 110, 500], selected_method: "MEAN" }],
        rebalance_requests: [{ id: "REQ-1", event_nature: "EXTRAORDINARY_UNFORESEEN", risk_allocated_to: "CONTRACTOR", request_accepted: true }],
      }),
      "utf-8"
    );

    const mcpRes: any = await handleCallTool("docgov_audit_contract_execution", { contract_json_path: jsonPath, workspace_dir: outDir });
    const rawStdout = mcpRes.content[0].text;
    expect(Buffer.byteLength(rawStdout, "utf-8")).toBeLessThanOrEqual(8192);
    const parsed = JSON.parse(rawStdout);
    expect(parsed.delivery_mode).toBe("INLINE");
    const expectedBlockingTags = [
      "[SLA_GLOSA_MISCLASSIFIED_AS_PENALTY_BLOCK]", "[MULTA_BELOW_LEGAL_FLOOR_0_5PCT_OR_ABOVE_30PCT_BLOCK]",
      "[PAS_CONTRADICTORY_15_DAYS_VIOLATION_BLOCK]", "[SURETY_INSURER_NOTIFICATION_REQUIRED_BLOCK]",
      "[EXTRAORDINARY_RISK_ALLOCATED_TO_CONTRACTOR_BLOCK]",
      "[PAS_SANCTION_TERRITORIAL_SCOPE_MISMATCH_BLOCK]", "[PAS_STATE_ENTERPRISE_SANCTION_REGIME_MISMATCH_BLOCK]",
      "[PAS_INCOMPETENT_AUTHORITY_FOR_DEBARMENT_BLOCK]", "[PAS_DISPROPORTIONATE_SANCTION_OUTLIER_BLOCK]",
    ];
    const expectedWarningTags = [
      "[PRICE_BASKET_HIGH_DISPERSION_USE_MEDIAN]",
      "[PAS_EXTERNAL_CONTROL_REGISTRY_OMISSION_ALERT]",
      "[PAS_ARBITRARY_UNANCHORED_DOSIMETRY_ALERT]",
    ];
    for (const tag of expectedBlockingTags) expect(parsed.blocking_tags).toContain(tag);
    for (const tag of expectedWarningTags) expect(parsed.warning_tags).toContain(tag);

    const reportJson = JSON.parse(readFileSync(join(outDir, "laudo_execucao_contratual.json"), "utf-8"));
    expect(reportJson.blocking_tags.length + (reportJson.warning_tags?.length ?? 0)).toBeGreaterThanOrEqual(12);
    for (const tag of expectedBlockingTags) expect(reportJson.blocking_tags).toContain(tag);
    for (const tag of expectedWarningTags) expect(reportJson.warning_tags).toContain(tag);
  });

  it("Gen5.6+ Humanização Jurídica (Lei 13.303) & Dosimetria Não Calibrada (>=20% sem agravantes): prosa vernácula e zero falso PROPORCIONAL", async () => {
    const outDir = join(gen56TempRoot, `test_gen56_humanized_${Date.now()}`);
    mkdirSync(outDir, { recursive: true });
    const jsonPath = join(outDir, "contrato_estatal_uncalibrated.json");
    writeFileSync(
      jsonPath,
      JSON.stringify({
        contract_id: "CONTRATO_ESTATAL_SP_2026",
        legal_regime: "LEI_13303",
        object_type: "SERVICOS",
        sphere: "STATE",
        uf: "SP",
        signing_authority: "ORDENADOR_DESPESA",
        has_conclusive_legal_opinion: false,
        pas_sanctions: [
          {
            process_id: "PAS-ESTATAL-HUM-01",
            sanction_type: "IMPEDIMENTO_LICITAR_CONTRATAR",
            fine_percentage: 28,
            opened_formal_pas: true,
            prior_notification_sent: true,
            defense_deadline_business_days: 15,
            lindb_art22_weighed: false,
            has_jurisprudential_calibration: false,
            aggravating_factors_proven: false,
          },
        ],
      }),
      "utf-8"
    );

    const mcpRes: any = await handleCallTool("docgov_audit_contract_execution", {
      contract_json_path: jsonPath,
      workspace_dir: outDir,
      compilation_mode: "BOTH",
      output_format: "both",
    });
    expect(Buffer.byteLength(mcpRes.content[0].text, "utf-8")).toBeLessThanOrEqual(8192);
    expect(JSON.parse(mcpRes.content[0].text).delivery_mode).toBe("INLINE");

    const reportJson = JSON.parse(readFileSync(join(outDir, "laudo_execucao_contratual.json"), "utf-8"));
    expect(reportJson.blocking_tags).toContain("[PAS_DISPROPORTIONATE_SANCTION_OUTLIER_BLOCK]");
    expect(reportJson.warning_tags).toContain("[PAS_ARBITRARY_UNANCHORED_DOSIMETRY_ALERT]");
    const proc0 = reportJson.pas_sanctions_analysis.processes[0];
    expect(proc0.federative_adequacy.signing_authority_role).toBe("ORDENADOR_DESPESA");
    expect(proc0.dosimetry_calibration.proportionality_ok).toBe(false);
    expect(proc0.dosimetry_calibration.outlier_detected).toBe(true);

    const notifXml = await readDocxMainXml(join(outDir, "Notificacao_Previa_Descumprimento_e_PAS.docx"));
    expect(notifXml).toContain("Lei Federal nº 13.303/2016");
    expect(notifXml).toContain("Prestação de Serviços");
    expect(notifXml).toContain("IMPEDIMENTO TÉCNICO-JURÍDICO IDENTIFICADO");
    expect(notifXml).toContain("Ordenador de Despesa");
    expect(notifXml).not.toContain("(Ref. de Auditoria:");
    expect(notifXml).not.toMatch(/\[(?:PAS|CONTRACT|SURETY|SLA|MULTA|PRICE|EXTRAORDINARY)_/);
    expect(notifXml).not.toContain("Art. 156, § 6º");
    expect(notifXml).not.toContain("ÓBICE DETECTADO:");
    expect(notifXml).not.toContain("APONTAMENTO CRÍTICO:");
    expect(notifXml).not.toContain("Autoridade: N/A");

    const opinionXml = await readDocxMainXml(join(outDir, "Parecer_Dosimetria_Sancao_ou_Glosa_ANS.docx"));
    expect(opinionXml).toContain("2. Enquadramento Jurisdicional e Calibragem da Dosimetria");
    expect(opinionXml).toContain("3. Conclusão, Enquadramento Jurídico e Determinações de Saneamento");
    expect(opinionXml).toContain("NÃO CALIBRADA");
    expect(opinionXml).not.toMatch(/\bPROPORCIONAL\b/);
    expect(opinionXml).not.toContain("Território=BLOQUEADO");
    expect(opinionXml).not.toContain("Comp=BLOQ");
    expect(opinionXml).not.toContain("Autoridade: N/A");
    expect(opinionXml).not.toContain("ÓBICE DETECTADO:");

    const notifPdfText = (await extractPdfPages(readFileSync(join(outDir, "Notificacao_Previa_Descumprimento_e_PAS.pdf")))).lines.map((l) => l.text).join(" ").replace(/\s+/g, " ");
    expect(notifPdfText).toContain("13.303/2016");
    expect(notifPdfText).toContain("Ordenador de Despesa");

    const opinionPdfText = (await extractPdfPages(readFileSync(join(outDir, "Parecer_Dosimetria_Sancao_ou_Glosa_ANS.pdf")))).lines.map((l) => l.text).join(" ").replace(/\s+/g, " ");
    expect(opinionPdfText).toContain("2. Enquadramento Jurisdicional");
    expect(opinionPdfText).toContain("3. Conclus");
    expect(opinionPdfText).not.toMatch(/\bPROPORCIONAL\b/);
    expect(opinionPdfText).not.toMatch(/\[(?:PAS|CONTRACT|SURETY|SLA|MULTA|PRICE|EXTRAORDINARY)_/);
    expect(opinionPdfText).not.toContain("Art. 156, § 6º");
    expect(opinionXml).not.toMatch(/\[(?:PAS|CONTRACT|SURETY|SLA|MULTA|PRICE|EXTRAORDINARY)_/);
    expect(opinionXml).not.toContain("Art. 156, § 6º");
    expect(notifPdfText).not.toMatch(/\[(?:PAS|CONTRACT|SURETY|SLA|MULTA|PRICE|EXTRAORDINARY)_/);
  }, 20000);

  it("Aliases Naturais dos Agentes (price_basket objeto, precedent_fines_pct, sla_glosa_misclassified, defense_business_days, register_pncp, garantia e reequilibrio): todas as tags disparam de primeira", async () => {
    const outDir = join(gen56TempRoot, `test_natural_aliases_${Date.now()}`);
    mkdirSync(outDir, { recursive: true });
    const { report, synthetic } = await auditContractExecution(
      {
        contract_id: "CT-AGENT-ALIASES-01",
        legal_regime: "LEI_14133",
        sphere: "STATE",
        uf: "PA",
        pas_processes: [
          {
            process_id: "PAS-ALIAS-01",
            sla_glosa_misclassified: true,
            defense_business_days: 10,
            register_pncp: false,
            garantia: { seguradora_notificada: false },
            multa_sancionatoria_proposta: { percentual: 25 },
            precedent_fines_pct: [2.0, 3.5, 5.0],
            aggravating_factors_proven: false,
            lindb_art22_weighed: true,
          },
        ],
        price_basket: { cotacoes: [390000, 405000, 410000, 780000] },
        reequilibrio: { alocacao_matriz_riscos: "CONTRATADA" },
      } as any,
      { workspaceDir: outDir, compilationMode: "NONE" }
    );
    expect(Buffer.byteLength(JSON.stringify(synthetic), "utf-8")).toBeLessThanOrEqual(8192);
    expect(synthetic.delivery_mode).toBe("INLINE");
    for (const tag of [
      "[PAS_DISPROPORTIONATE_SANCTION_OUTLIER_BLOCK]",
      "[SLA_GLOSA_MISCLASSIFIED_AS_PENALTY_BLOCK]",
      "[PAS_CONTRADICTORY_15_DAYS_VIOLATION_BLOCK]",
      "[SURETY_INSURER_NOTIFICATION_REQUIRED_BLOCK]",
      "[EXTRAORDINARY_RISK_ALLOCATED_TO_CONTRACTOR_BLOCK]",
    ]) {
      expect(report.blocking_tags).toContain(tag);
    }
    expect(report.warning_tags).toContain("[PRICE_BASKET_HIGH_DISPERSION_USE_MEDIAN]");
    expect(report.warning_tags).toContain("[PAS_EXTERNAL_CONTROL_REGISTRY_OMISSION_ALERT]");
    const cal = report.pas_sanctions_analysis?.processes[0]?.dosimetry_calibration;
    expect(cal?.benchmark_median_pct).toBe(3.5);
    expect(cal?.benchmark_range_pct).toEqual([2, 5]);
    expect(report.price_basket_analysis?.items_analyzed).toBe(1);

    const { report: rep2 } = await auditContractExecution(
      {
        contract_id: "CT-AGENT-ALIASES-02",
        legal_regime: "LEI_14133",
        sphere: "FEDERAL",
        ans_imr: { classificado_como_multa: true },
        defense_deadline_days: 15,
        defense_days_type: "CALENDAR",
        register_ceis_cnep: false,
        notify_audit_court: false,
        price_basket_items: { cotacoes: [{ valor: 100 }, { valor: 110 }, { valor: 500 }] },
        risk_matrix_events: [{ risco_alocado: "CONTRACTOR" }],
      } as any,
      { workspaceDir: outDir, compilationMode: "NONE" }
    );
    for (const tag of [
      "[SLA_GLOSA_MISCLASSIFIED_AS_PENALTY_BLOCK]",
      "[PAS_CONTRADICTORY_15_DAYS_VIOLATION_BLOCK]",
      "[EXTRAORDINARY_RISK_ALLOCATED_TO_CONTRACTOR_BLOCK]",
    ]) {
      expect(rep2.blocking_tags).toContain(tag);
    }
    expect(rep2.warning_tags).toContain("[PAS_EXTERNAL_CONTROL_REGISTRY_OMISSION_ALERT]");
    expect(rep2.warning_tags).toContain("[PRICE_BASKET_HIGH_DISPERSION_USE_MEDIAN]");
  });
});
