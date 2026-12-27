import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  bootstrapCase,
  createSyntheticPdfBuffer,
  formatBootstrapCaseSyntheticResult,
  inspectDocx,
} from "../../src/index.ts";
import { createSampleRawDocx, createSuiteTempDir } from "../helpers/fixtures.ts";

describe("v2.0.6 — Desacoplamento mapa_estrutural vs Radar Z1..Z14 & includeRadar", () => {
  const { tempDir, cleanup } = createSuiteTempDir("structural_map_split");

  afterAll(() => {
    cleanup();
  });

  test("1. inspectDocx (DOCX) com includeRadar: true gera mapa_estrutural puro + dossie_hotspots com Bloco 1.3", async () => {
    const caseDir = resolve(tempDir, "caso_docx_radar");
    mkdirSync(resolve(caseDir, "inputs"), { recursive: true });
    mkdirSync(resolve(caseDir, "state"), { recursive: true });
    const docxPath = resolve(caseDir, "inputs", "edital_docx.docx");
    const jsonPath = resolve(caseDir, "state", "estrutura_edital_docx.json");
    await createSampleRawDocx(docxPath);

    const res = await inspectDocx(docxPath, jsonPath, false, { includeRadar: true });
    expect(res.structural_map_path).toBeDefined();
    expect(res.dossie_hotspots_path).toBeDefined();
    expect(existsSync(res.structural_map_path!)).toBe(true);
    expect(existsSync(res.dossie_hotspots_path!)).toBe(true);

    const mapMd = readFileSync(res.structural_map_path!, "utf-8");
    const dossieMd = readFileSync(res.dossie_hotspots_path!, "utf-8");
    expect(mapMd).toContain("## Bloco 1: Mapa Cartográfico Estrutural");
    expect(mapMd).not.toContain("### 1.3. Radar Léxico das 14 Zonas de Impugnação");
    expect(dossieMd).toContain("### 1.3. Radar Léxico das 14 Zonas de Impugnação");
  });

  test("2. inspectDocx (PDF/DOCX) com includeRadar: false omite dossie_hotspots mas preserva impugnation_zones no JSON para --diff", async () => {
    const caseDir = resolve(tempDir, "caso_no_radar");
    mkdirSync(resolve(caseDir, "inputs"), { recursive: true });
    mkdirSync(resolve(caseDir, "state"), { recursive: true });
    const pdfPath = resolve(caseDir, "inputs", "edital_v1.pdf");
    const pdfV2Path = resolve(caseDir, "inputs", "edital_v2.pdf");
    const jsonPath = resolve(caseDir, "state", "estrutura_edital_v2.json");

    writeFileSync(
      pdfPath,
      createSyntheticPdfBuffer([["EDITAL", "1. OBJETO: Serviços comuns."]])
    );
    writeFileSync(
      pdfV2Path,
      createSyntheticPdfBuffer([
        ["EDITAL", "1. OBJETO: Serviços em lote único vedado consórcio com atestado."],
      ])
    );

    const res = await inspectDocx(pdfV2Path, jsonPath, true, {
      includeRadar: false,
      compareWithPath: pdfPath,
    });

    expect(res.structural_map_path).toBeDefined();
    expect(res.dossie_hotspots_path).toBeUndefined();
    expect(existsSync(resolve(caseDir, "state", "dossie_hotspots_edital_v2.md"))).toBe(false);
    expect(res.impugnation_zones).toBeDefined();
    expect(res.impugnation_zones!.Z1_AGRUPAMENTO_CONSORCIO_SUBCONTRATACAO.length).toBeGreaterThan(0);
    expect(res.diff_result?.zones_delta).toBeDefined();
  });

  test("3. bootstrapCase com includeRadar: false omite dossie_hotspots, seção 2 e matriz_zonas_caso.md, mas popula structural_map_path", async () => {
    const caseDir = resolve(tempDir, "caso_boot_no_radar");
    mkdirSync(resolve(caseDir, "inputs"), { recursive: true });
    const pdfPath = resolve(caseDir, "inputs", "edital_grande.pdf");
    const lines = Array.from(
      { length: 50 },
      (_, i) => `Cláusula ${i + 1}: lote único, vedado consórcio, atestado técnico e vistoria prévia.`
    );
    writeFileSync(pdfPath, createSyntheticPdfBuffer([lines]));

    const res = await bootstrapCase(caseDir, undefined, { includeRadar: false });
    expect(res.matrix_offload_path).toBeUndefined();
    expect(existsSync(resolve(caseDir, "state", "matriz_zonas_caso.md"))).toBe(false);
    expect(existsSync(resolve(caseDir, "state", "dossie_hotspots_edital_grande.md"))).toBe(false);
    expect(existsSync(resolve(caseDir, "state", "mapa_estrutural_edital_grande.md"))).toBe(true);

    const masterMd = readFileSync(res.indice_mestre_path!, "utf-8");
    expect(masterMd).not.toContain("## 2. Matriz Cruzada das 14 Zonas de Impugnação");
    expect(masterMd).toContain("state/mapa_estrutural_edital_grande.md");

    const synthetic = formatBootstrapCaseSyntheticResult(res, "cases/caso_boot_no_radar");
    expect(synthetic.pdf_inspected?.[0].structural_map_path).toBe(
      "state/mapa_estrutural_edital_grande.md"
    );
  });
});
