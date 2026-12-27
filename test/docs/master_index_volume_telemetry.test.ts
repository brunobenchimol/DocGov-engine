import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { bootstrapCase } from "../../src/tools/bootstrap.ts";
import { MASTER_INDEX_MAX_BYTES } from "../../src/tools/bootstrap/master_index_sections.ts";
import { generateCaseMasterIndexMarkdown } from "../../src/tools/bootstrap/master_index_renderer.ts";
import { createSyntheticPdfBuffer } from "../../src/utils/pdf.ts";
import { createSuiteTempDir } from "../helpers/fixtures.ts";

describe("v2.0.7 — Telemetria Física de Volume em indice_mestre_caso.md (<= 16.384 B)", () => {
  const { tempDir, cleanup } = createSuiteTempDir("master_index_volume_telemetry");

  afterAll(() => {
    cleanup();
  });

  test("1. bootstrapCase preenche linhas MD exatas, est_tokens (bytes/3.0) e TOTAL CONSOLIDADO", async () => {
    const caseDir = resolve(tempDir, "caso_telemetria");
    const inputsDir = resolve(caseDir, "inputs");
    mkdirSync(inputsDir, { recursive: true });

    const pdfBuf = createSyntheticPdfBuffer([
      ["EDITAL DE PREGÃO Nº 01/2026 - ORGAO_CONTRATANTE", "1. Do Objeto", "Fornecimento de equipamentos."],
      ["2. Do Orçamento", "Quantidade: 5 | Valor Unitário: R$ 100,00 | Valor Total: R$ 500,00"],
    ]);
    writeFileSync(resolve(inputsDir, "edital.pdf"), pdfBuf);
    writeFileSync(
      resolve(inputsDir, "notas.md"),
      "# Notas Técnicas\n\n## 1. Resumo\nTexto de apoio para análise.\n",
      "utf-8"
    );

    const res = await bootstrapCase(caseDir);
    const md = readFileSync(res.indice_mestre_path!, "utf-8");

    expect(Buffer.byteLength(md, "utf8")).toBeLessThanOrEqual(MASTER_INDEX_MAX_BYTES);
    expect(md).toContain("**TOTAL CONSOLIDADO**");
    expect(md).toContain("MD:");
    expect(md).toContain("tok");

    // Valida exatidão contra o arquivo físico do PDF
    const pdfEntry = res.inspectedPdf![0];
    const refPath = pdfEntry.full_content_path || pdfEntry.structural_map_path!;
    const refText = readFileSync(refPath, "utf-8");
    const expectedLines = refText.replace(/\r\n?/g, "\n").trimEnd().split("\n").length;
    const expectedTokens = Math.ceil(Buffer.byteLength(refText, "utf8") / 3.0);

    expect(pdfEntry.full_content_line_count).toBe(expectedLines);
    expect(pdfEntry.est_tokens).toBe(expectedTokens);
    expect(md).toContain(`MD: ${expectedLines}L, ~${expectedTokens} tok`);
  });

  test("2. Tabela §1 consolida assets e páginas OCR por documento e no TOTAL CONSOLIDADO", () => {
    const md = generateCaseMasterIndexMarkdown("/tmp/caso_ocr_assets", [
      {
        fileName: "edital_scan.pdf",
        type: "pdf",
        status: "inspected",
        sizeBytes: 250000,
        volumeSummary: "10 pág., 400L",
        pageCount: 10,
        fullContentLineCount: 450,
        estTokens: 6000,
        assetsExtractedCount: 4,
        ocrApplied: true,
        ocrPages: [2, 3],
        activeZonesCount: 2,
        impugnationZones: {},
        pageSignals: [],
      },
      {
        fileName: "anexo.docx",
        type: "docx",
        status: "inspected",
        sizeBytes: 50000,
        volumeSummary: "120 parágrafo(s), 2 tabela(s)",
        fullContentLineCount: 150,
        estTokens: 2000,
        activeZonesCount: 1,
        impugnationZones: {},
        pageSignals: [],
      },
    ]);

    expect(Buffer.byteLength(md, "utf8")).toBeLessThanOrEqual(MASTER_INDEX_MAX_BYTES);
    expect(md).toContain("450L, ~6000 tok) · 4 assets · OCR: 2 pág.");
    expect(md).toContain("**TOTAL CONSOLIDADO** | 2 arq. | 300000 B | 10 pág. · 600L MD · ~8000 tok · 4 assets · 2 OCR pág.");
  });
});
