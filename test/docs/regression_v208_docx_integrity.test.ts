import { describe, expect, it } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import JSZip from "jszip";
import { inspectDocx } from "../../src/tools/inspect.ts";
import { bootstrapCase } from "../../src/tools/bootstrap.ts";
import { detectTableSubtablesAndCheckboxes } from "../../src/tools/inspect/subtable_checkbox_detector.ts";
import type { TableInfo } from "../../src/types/index.ts";

function makeSyntheticPng(width: number, height: number): Buffer {
  // Header PNG mínimo válido com dimensões IHDR e tamanho > 2048 B
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write("IHDR", 4, "ascii");
  ihdr.writeUInt32BE(width, 8);
  ihdr.writeUInt32BE(height, 12);
  ihdr[16] = 8; // bit depth
  ihdr[17] = 6; // RGBA
  const payload = Buffer.alloc(2600, width % 251);
  return Buffer.concat([sig, ihdr, payload]);
}

async function buildDocxWithNestedTableAndMedia(filePath: string): Promise<void> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );
  zip.file(
    "word/_rels/document.xml.rels",
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdImgBody" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/diagrama.png"/>
  <Relationship Id="rIdImgHdr" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/header_logo.png"/>
  <Relationship Id="rIdImgIcon" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/icone.png"/>
</Relationships>`
  );
  zip.file(
    "word/_rels/header1.xml.rels",
    `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdHdr1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/header_logo.png"/>
</Relationships>`
  );
  zip.file("word/media/diagrama.png", makeSyntheticPng(400, 300));
  zip.file("word/media/header_logo.png", makeSyntheticPng(350, 150));
  zip.file("word/media/icone.png", makeSyntheticPng(32, 32));
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>1.1 Objeto: Subscrição de software corporativo para o ORGAO_CONTRATANTE, com menção técnica a servidor, GB e referência documental ARP 99999/2025.</w:t></w:r></w:p>
    <w:tbl>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Requisito Pai</w:t></w:r></w:p></w:tc>
        <w:tc>
          <w:tbl>
            <w:tr>
              <w:tc><w:p><w:r><w:t>SubA</w:t></w:r></w:p></w:tc>
              <w:tc><w:p><w:r><w:t>Valor Interno 123</w:t></w:r></w:p></w:tc>
            </w:tr>
          </w:tbl>
        </w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Item 1 - Subscrição Software</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>GB</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>servidor</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Exige amostra?</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>☐ Sim</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>☐ Não</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
  </w:body>
</w:document>`
  );
  writeFileSync(filePath, await zip.generateAsync({ type: "nodebuffer" }));
}

describe("v2.0.8 Regressão Bugs E & F — Tabelas Aninhadas, Mídia DOCX, vMerge Checkboxes e isPostCompile", () => {
  it("E1+F1. Captura nestedTables e word/media/* relevante (ignora header/ícone), soma assets no bootstrap e gera 0 falsos alertas em isPostCompile=false", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "docgov_v208_ef_"));
    const caseDir = join(tmp, "cases", "caso_v208");
    const inputsDir = join(caseDir, "inputs");
    const docxPath = join(inputsDir, "etp_entrada.docx");
    try {
      const { mkdirSync } = await import("node:fs");
      mkdirSync(inputsDir, { recursive: true });
      await buildDocxWithNestedTableAndMedia(docxPath);

      const res = await inspectDocx(docxPath, resolve(caseDir, "state", "estrutura_etp_entrada.json"));

      // Tabela raiz NÃO foi achatada
      expect(res.tables.length).toBe(1);
      const parentCell = res.tables[0].rows[0].cells[1];
      expect(parentCell.text).toBe("");
      expect(parentCell.nestedTables?.length).toBe(1);
      expect(parentCell.nestedTables![0].rows[0].cells[1].text).toBe("Valor Interno 123");

      // Mapa estrutural exibe coordenada hierárquica e ponteiro de mídia
      const mapMd = readFileSync(res.structural_map_path!, "utf-8");
      expect(mapMd).toContain("T0.R0.C1 > NestedTbl#0.R0.C1");
      expect(mapMd).toContain("Valor Interno 123");
      expect(mapMd).toContain("ASSET_IMG_01");

      // Apenas diagrama.png extraído (header_logo e icone filtrados)
      expect(res.extracted_images_manifest?.length).toBe(1);
      expect(res.skipped_decorative_images_count).toBeGreaterThanOrEqual(2);
      expect(existsSync(join(caseDir, res.extracted_images_manifest![0].saved_path!))).toBe(true);

      // isPostCompile=false (default): zero falsos alertas de doador ou checkbox em branco
      const alertCodes = (res.post_compile_alerts || []).map((a) => a.code);
      expect(alertCodes).not.toContain("HARDWARE_DONOR_CONTAMINATION");
      expect(alertCodes).not.toContain("PARTIAL_ITEM_ROW_CONTAMINATION");
      expect(alertCodes).not.toContain("CONTRADICTORY_CHECKBOXES");

      // bootstrapCase soma assets de DOCX na Tabela 1 e TOTAL CONSOLIDADO
      await bootstrapCase(caseDir, [docxPath], { overwrite: true });
      const idxPath = join(caseDir, "state", "indice_mestre_caso.md");
      expect(existsSync(idxPath)).toBe(true);
      const idxMd = readFileSync(idxPath, "utf-8");
      expect(idxMd).toContain("1 assets");
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it("F2. Checkbox detector respeita fronteira de vMerge, mesma coluna física e rótulos opostos Sim/Não", () => {
    const tables: TableInfo[] = [
      {
        index: 0,
        rows: [
          {
            rowIndex: 0,
            cells: [
              { cellIndex: 0, physicalCellIndex: 0, text: "Pergunta A", rowSpan: "restart" },
              { cellIndex: 1, physicalCellIndex: 1, text: "☐ Sim" },
            ],
          },
          {
            rowIndex: 1,
            cells: [
              { cellIndex: 0, physicalCellIndex: 0, text: "Pergunta A", rowSpan: "continue" },
              { cellIndex: 1, physicalCellIndex: 1, text: "☐ Sim" }, // mesmo rótulo Sim — NÃO deve fundir!
            ],
          },
          {
            rowIndex: 2,
            cells: [
              { cellIndex: 0, physicalCellIndex: 0, text: "Pergunta B", rowSpan: "restart" },
              { cellIndex: 1, physicalCellIndex: 1, text: "☐ Sim" },
            ],
          },
          {
            rowIndex: 3,
            cells: [
              { cellIndex: 0, physicalCellIndex: 0, text: "Pergunta B", rowSpan: "continue" },
              { cellIndex: 1, physicalCellIndex: 1, text: "☐ Não" }, // par oposto mesma coluna — DEVE fundir!
            ],
          },
        ],
      },
    ];

    const { checkboxes } = detectTableSubtablesAndCheckboxes(tables);
    expect(checkboxes.length).toBe(3);
    expect(checkboxes[0].options.length).toBe(1);
    expect(checkboxes[1].options.length).toBe(1);
    expect(checkboxes[2].options.length).toBe(2);
    expect(checkboxes[2].options[0].label).toBe("Sim");
    expect(checkboxes[2].options[1].label).toBe("Não");
  });
});
