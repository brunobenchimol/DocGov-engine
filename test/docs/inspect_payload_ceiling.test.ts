import { afterAll, describe, test, expect } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildInspectHybridEnvelope } from "../../src/tools/inspect.ts";
import { attachTransientInspectMarkdown } from "../../src/tools/inspect/markdown_artifacts.ts";
import type { DocxInspectionResult } from "../../src/types/index.ts";

describe("Testes Unitários v2.0.6: Compactação Lei 2 Bimodal em inspect_doc (POINTER <= 1800/2048 B)", () => {
  const tempRoot = mkdtempSync(join(tmpdir(), "docgov_inspect_ceiling_"));

  afterAll(() => {
    if (existsSync(tempRoot)) rmSync(tempRoot, { recursive: true, force: true });
  });

  test("1. Deve compactar em POINTER <= 1800 B via buildInspectHybridEnvelope e podar docxPath com caminhos longos e template_match", async () => {
    // Simula caminho longo típico de caso dentro de diretório temporário portável (Lei 1)
    const caseBase = join(tempRoot, "cases", "orgao_a_rev2_id0015");
    const longFilePath = join(
      caseBase,
      "inputs",
      "ETP_AGU_14a9_minuta_padrao_contratacao.docx"
    );
    const longOutputPath = join(
      caseBase,
      "state",
      "estrutura_ETP_AGU_14a9_minuta_padrao_contratacao.json"
    );

    const mockInspection: DocxInspectionResult = {
      doc_type: "docx",
      page_count: 15,
      line_count: 420,
      tables: [
        {
          index: 0,
          rows: [
            { index: 0, cells: [{ text: "Item" }, { text: "Valor" }] },
            { index: 1, cells: [{ text: "Item 1" }, { text: "R$ 10.000,00" }] },
          ],
        },
      ],
      paragraphs: [{ index: 0, text: "Introdução" }, { index: 1, text: "Objeto" }],
      structural_map_path: join(caseBase, "state", "mapa_estrutural_ETP.md"),
      dossie_hotspots_path: join(caseBase, "state", "dossie_hotspots_ETP.md"),
      template_match: {
        status: "EXACT",
        similarity: 1.0,
        template_id: "ETP_AGU_SERVICOS_COMUNS_V14",
        adapted_manifest_path: join(caseBase, "state", "adapted_slots_manifest.json"),
        created_at: "2026-01-15T10:00:00.000Z",
        updated_at: "2026-03-20T14:30:00.000Z",
        age_days: 45,
        cache_date_status: "KNOWN",
        engine_version: "1.4.0",
        slots_count: 24,
      },
      toc_map: {
        sections: [
          { coord: "P001_L0001", title: "1. DO OBJETO DA CONTRATAÇÃO", suggested_target_slot: "SLOT_OBJETO" },
          { coord: "P003_L0045", title: "2. DA JUSTIFICATIVA DA NECESSIDADE", suggested_target_slot: "SLOT_JUSTIF" },
        ],
        form_fields: [
          { coord: "P005_L0080", title: "Valor Estimado Global", suggested_target_slot: "SLOT_VALOR" },
        ],
        tables: [
          { table_index: 0, rows: 2, cols: 2, headers: ["Item", "Valor"] },
        ],
      },
    };

    // Anexa markdown > 8 KB para forçar modo POINTER da Lei 2 Bimodal
    const hugeMd = "# Mapa Estrutural\n\n" + "Linha de estrutura detalhada do documento. ".repeat(300);
    attachTransientInspectMarkdown(mockInspection, hugeMd);
    const env = await buildInspectHybridEnvelope({
      filePath: longFilePath,
      outputPath: longOutputPath,
      inspection: mockInspection,
      deferWrite: true,
    });
    const synthetic = env.payload;
    const byteLength = Buffer.byteLength(env.json, "utf-8");

    expect(synthetic.delivery_mode).toBe("POINTER");
    expect(byteLength).toBeLessThanOrEqual(2048);
    expect(synthetic.filePath).toBeDefined();
    expect(synthetic.status).toBe("success");
    expect(synthetic.structural_map_path).toContain("mapa_estrutural_ETP.md");
    expect(synthetic.template_match?.status).toBe("EXACT");
    expect(synthetic.template_match?.template_id).toBe("ETP_AGU_SERVICOS_COMUNS_V14");
    expect(synthetic.template_match?.slots_count).toBe(24);
  });
});
