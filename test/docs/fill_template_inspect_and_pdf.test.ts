import { describe, test, expect, afterAll } from "bun:test";
import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import {
  processDocument,
  buildDocxTemplate,
  formatFillDocxTemplateSyntheticResult,
  VERSION,
} from "../../src/index.ts";
import {
  createSampleRawDocx,
  createSuiteTempDir,
} from "../helpers/fixtures.ts";

describe("Testes Unitários: fill_docx_template (Auto-Inspeção Integrada e Exportação PDF)", () => {
  const { tempDir, cleanup } = createSuiteTempDir("fill_template_inspect_pdf");

  afterAll(() => {
    cleanup();
  });

  test("deve executar auto-inspeção integrada em fill_docx_template gerando inspecao_<stem>.json e mapa_estrutural_<stem>.md (sem radar Z1..Z14), retornando payload sintético < 1024b (v0.6.4)", async () => {
    const caseFolder = resolve(tempDir, "auto_inspect_case");
    const inputsDir = resolve(caseFolder, "inputs");
    const stateDir = resolve(caseFolder, "state");
    const outputDir = resolve(caseFolder, "output");
    mkdirSync(inputsDir, { recursive: true });
    mkdirSync(stateDir, { recursive: true });
    mkdirSync(outputDir, { recursive: true });

    const rawDocx = resolve(inputsDir, "modelo_etp.docx");
    const templateDocx = resolve(stateDir, "template_etp.docx");
    const manifestPath = resolve(stateDir, "slots_manifest.json");
    await createSampleRawDocx(rawDocx);

    writeFileSync(
      manifestPath,
      JSON.stringify(
        {
          slots: [
            { coord: "P3", tag: "{{estudo.necessidade}}" },
            { coord: "T0.R0.C1", tag: "{{metadados.unidade}}" },
          ],
        },
        null,
        2
      ),
      "utf-8"
    );

    await buildDocxTemplate(rawDocx, manifestPath, templateDocx);

    const stateJson = resolve(stateDir, "estado_caso.json");
    writeFileSync(
      stateJson,
      JSON.stringify(
        {
          estudo: { necessidade: "Necessidade validada e aprovada pelo órgão." },
          metadados: { unidade: "Coordenação de Tecnologia e Governança" },
        },
        null,
        2
      ),
      "utf-8"
    );

    const finalDocx = resolve(outputDir, "ETP_Final.docx");
    const result = await processDocument(templateDocx, stateJson, finalDocx);

    expect(result.success).toBe(true);
    expect(existsSync(finalDocx)).toBe(true);

    const expectedInspectionPath = resolve(stateDir, "inspecao_ETP_Final.json");
    const expectedAuditViewPath = resolve(stateDir, "mapa_estrutural_ETP_Final.md");

    expect(result.inspection_path).toBe(expectedInspectionPath);
    expect(result.structural_map_path).toBe(expectedAuditViewPath);
    expect(existsSync(expectedInspectionPath)).toBe(true);
    expect(existsSync(expectedAuditViewPath)).toBe(true);
    expect(existsSync(resolve(stateDir, "dossie_hotspots_ETP_Final.md"))).toBe(false);

    const auditViewContent = readFileSync(expectedAuditViewPath, "utf-8");
    expect(auditViewContent).toContain("ETP_Final.docx");
    expect(auditViewContent).toContain("Necessidade validada e aprovada pelo órgão.");
    expect(auditViewContent).toContain("Coordenação de Tecnologia e Governança");
    expect(auditViewContent).not.toContain("### 1.3. Radar Léxico das 14 Zonas de Impugnação");

    expect(result.next_step_hint).toContain("Documento compilado e mapa estrutural gerado automaticamente em");
    expect(result.next_step_hint).toContain("mapa_estrutural_ETP_Final.md");
    expect(result.next_step_hint).toContain("Próximo: acione o Auditor Externo lendo diretamente o mapa estrutural (dispensado rodar inspect_doc novamente).");

    const synthetic = formatFillDocxTemplateSyntheticResult(result);
    expect(synthetic.status).toBe("success");
    expect(synthetic.engine_version).toBe(VERSION);
    expect(synthetic.outputPath).toContain("ETP_Final.docx");
    expect(synthetic.inspection_path).toContain("inspecao_ETP_Final.json");
    expect(synthetic.structural_map_path).toContain("mapa_estrutural_ETP_Final.md");
    expect(synthetic.next_step_hint).toBe(result.next_step_hint);

    const payloadBytes = Buffer.byteLength(JSON.stringify(synthetic), "utf-8");
    expect(payloadBytes).toBeLessThan(1024);

    const finalDocxNoInspect = resolve(outputDir, "ETP_NoInspect.docx");
    const resultNoInspect = await processDocument(
      templateDocx,
      stateJson,
      finalDocxNoInspect,
      { autoInspect: false }
    );

    expect(resultNoInspect.success).toBe(true);
    expect(existsSync(finalDocxNoInspect)).toBe(true);
    expect(resultNoInspect.inspection_path).toBeUndefined();
    expect(resultNoInspect.structural_map_path).toBeUndefined();
    expect(existsSync(resolve(stateDir, "inspecao_ETP_NoInspect.json"))).toBe(false);
    expect(existsSync(resolve(stateDir, "mapa_estrutural_ETP_NoInspect.md"))).toBe(false);
    expect(resultNoInspect.next_step_hint).toContain("inspect_doc");

    const syntheticNoInspect = formatFillDocxTemplateSyntheticResult(resultNoInspect);
    expect(syntheticNoInspect.status).toBe("success");
    expect(syntheticNoInspect.engine_version).toBe(VERSION);
    expect(syntheticNoInspect.inspection_path).toBeUndefined();
    expect(syntheticNoInspect.structural_map_path).toBeUndefined();
    expect(Buffer.byteLength(JSON.stringify(syntheticNoInspect), "utf-8")).toBeLessThan(1024);
  });

  test("v0.9.5: fillDocxTemplate com outputFormat: 'pdf' e 'both' deve exportar PDF (%PDF-) e manter payload < 1024 bytes", async () => {
    const testCase = resolve(tempDir, "output_format_case");
    const inputDir = resolve(testCase, "inputs");
    const stateDir = resolve(testCase, "state");
    const outputDir = resolve(testCase, "output");
    mkdirSync(inputDir, { recursive: true });
    mkdirSync(stateDir, { recursive: true });
    mkdirSync(outputDir, { recursive: true });

    const sourceDocx = resolve(inputDir, "template_base.docx");
    await createSampleRawDocx(sourceDocx);

    const stateJson = resolve(stateDir, "estado.json");
    writeFileSync(
      stateJson,
      JSON.stringify({
        processo_id: "PROC-2026/01",
        objeto: { descricao: "Contratação de Solução de Infraestrutura" },
      }),
      "utf-8"
    );

    const finalDocx = resolve(outputDir, "Documento_Final.docx");
    const expectedPdf = resolve(outputDir, "Documento_Final.pdf");

    const resPdf = await processDocument(sourceDocx, stateJson, finalDocx, {
      outputFormat: "pdf",
      autoInspect: true,
    });

    expect(resPdf.success).toBe(true);
    expect(resPdf.pdf_path).toBe(expectedPdf);
    expect(existsSync(expectedPdf)).toBe(true);
    expect(readFileSync(expectedPdf).subarray(0, 5).toString("utf-8")).toBe("%PDF-");
    expect(resPdf.structural_map_path).toBeDefined();
    expect(existsSync(resPdf.structural_map_path!)).toBe(true);
    expect(existsSync(resolve(stateDir, "dossie_hotspots_Documento_Final.md"))).toBe(false);

    const syntheticPdf = formatFillDocxTemplateSyntheticResult(resPdf, testCase);
    expect(syntheticPdf.status).toBe("success");
    expect(syntheticPdf.pdf_path).toBe("output/Documento_Final.pdf");
    expect(Buffer.byteLength(JSON.stringify(syntheticPdf, null, 2), "utf-8")).toBeLessThan(1024);

    const bothDocx = resolve(outputDir, "Documento_Both.docx");
    const bothPdf = resolve(outputDir, "Documento_Both.pdf");

    const resBoth = await processDocument(sourceDocx, stateJson, bothDocx, {
      outputFormat: "both",
      autoInspect: true,
    });

    expect(resBoth.success).toBe(true);
    expect(existsSync(bothDocx)).toBe(true);
    expect(existsSync(bothPdf)).toBe(true);
    expect(resBoth.pdf_path).toBe(bothPdf);

    const syntheticBoth = formatFillDocxTemplateSyntheticResult(resBoth, testCase);
    expect(syntheticBoth.status).toBe("success");
    expect(syntheticBoth.outputPath).toBe("output/Documento_Both.docx");
    expect(syntheticBoth.pdf_path).toBe("output/Documento_Both.pdf");
    expect(Buffer.byteLength(JSON.stringify(syntheticBoth, null, 2), "utf-8")).toBeLessThan(1024);

    let threwInvalid = false;
    try {
      await processDocument(sourceDocx, stateJson, resolve(outputDir, "invalido.docx"), {
        outputFormat: "invalido" as any,
      });
    } catch (err: any) {
      threwInvalid = true;
      expect(err.message).toContain("Formato de saída inválido");
    }
    expect(threwInvalid).toBe(true);
  }, 60000);
});
