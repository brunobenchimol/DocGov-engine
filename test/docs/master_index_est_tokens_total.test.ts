import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import JSZip from "jszip";
import { bootstrapCase } from "../../src/tools/bootstrap.ts";
import {
  VISION_BASE_TOKENS,
  VISION_FALLBACK_TOKENS_UNKNOWN_DIMS,
  VISION_TOKENS_PER_TILE,
  estimateImageVisionTokens,
  estimateMediaTokensFromManifest,
} from "../../src/tools/bootstrap/bootstrap_metrics.ts";
import {
  MASTER_INDEX_MAX_BYTES,
  MATRIX_OFFLOAD_HIT_THRESHOLD,
} from "../../src/tools/bootstrap/master_index_sections.ts";
import { generateCaseMasterIndexWithOffload } from "../../src/tools/bootstrap/master_index_renderer.ts";
import { createSuiteTempDir } from "../helpers/fixtures.ts";

function createMinimalPng(width: number, height: number, padBytes = 2500): Buffer {
  // Cabeçalho PNG válido (assinatura + IHDR) preenchido acima de MIN_IMG_BYTES (2048 B)
  const buf = Buffer.alloc(Math.max(33, padBytes), 0x42);
  buf[0] = 0x89;
  buf[1] = 0x50;
  buf[2] = 0x4e;
  buf[3] = 0x47;
  buf[4] = 0x0d;
  buf[5] = 0x0a;
  buf[6] = 0x1a;
  buf[7] = 0x0a;
  buf.writeUInt32BE(13, 8);
  buf.write("IHDR", 12, "ascii");
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  buf[24] = 8;
  buf[25] = 2;
  return buf;
}

async function createDocxWithEmbeddedPng(width: number, height: number): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`
  );
  zip.file(
    "word/_rels/document.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>
</Relationships>`
  );
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body><w:p><w:r><w:t>1. Objeto técnico com diagrama incorporado.</w:t></w:r></w:p><w:sectPr/></w:body>
</w:document>`
  );
  zip.file("word/media/image1.png", createMinimalPng(width, height));
  return await zip.generateAsync({ type: "nodebuffer" });
}

describe("v2.0.10 — est_tokens_total (Tile-512 texto + mídia) e legenda em indice_mestre_caso.md", () => {
  const { tempDir, cleanup } = createSuiteTempDir("master_index_est_tokens_total");

  afterAll(() => {
    cleanup();
  });

  test("1. Tile-512 calcula determinísticamente 0 imagens, gráficos, diagramas, scans A4 e fallback", () => {
    expect(estimateMediaTokensFromManifest(undefined)).toBe(0);
    expect(estimateMediaTokensFromManifest([])).toBe(0);

    // Pequeno 400x300 (1x1 = 1 tile)
    expect(estimateImageVisionTokens(400, 300)).toBe(VISION_BASE_TOKENS + VISION_TOKENS_PER_TILE);
    // Médio 800x500 (2x1 = 2 tiles)
    expect(estimateImageVisionTokens(800, 500)).toBe(425);
    // Diagrama 1280x720 (3x2 = 6 tiles)
    expect(estimateImageVisionTokens(1280, 720)).toBe(1105);
    // Scan A4 200 DPI e 300 DPI (ambos reescalados para 1109x1568 -> 3x4 = 12 tiles)
    expect(estimateImageVisionTokens(1654, 2339)).toBe(2125);
    expect(estimateImageVisionTokens(2480, 3508)).toBe(2125);

    // Fallback conservador quando cabeçalho não fornece dimensões legíveis
    expect(VISION_FALLBACK_TOKENS_UNKNOWN_DIMS).toBe(1105);
    expect(estimateImageVisionTokens(0, 0)).toBe(1105);
    expect(estimateImageVisionTokens(-100, 500)).toBe(1105);
    expect(estimateImageVisionTokens(Number.NaN, 500)).toBe(1105);
    expect(estimateImageVisionTokens(undefined, undefined)).toBe(1105);

    // Projeção Mix C de 29 assets (22 A4 + 5 diag 1280x720 + 2 gráf 800x500)
    const mixC = [
      ...Array.from({ length: 22 }, () => ({ width: 1654, height: 2339 })),
      ...Array.from({ length: 5 }, () => ({ width: 1280, height: 720 })),
      ...Array.from({ length: 2 }, () => ({ width: 800, height: 500 })),
    ];
    const mediaSum = estimateMediaTokensFromManifest(mixC);
    expect(mediaSum).toBe(53_125);
    expect(145_000 + mediaSum).toBe(198_125);
  });

  test("2. Tabela 1 soma PDF + DOCX preservando <N> assets, breakdown condicional e legenda <= 16.384 B", () => {
    const built = generateCaseMasterIndexWithOffload("/tmp/caso_est_total", [
      {
        fileName: "DOC_1.pdf",
        type: "pdf",
        status: "inspected",
        sizeBytes: 12_450_120,
        volumeSummary: "42 pág., 1820L",
        pageCount: 42,
        fullContentLineCount: 1940,
        estTokens: 19_900,
        estTokensMidia: 42_500,
        estTokensTotal: 62_400,
        assetsExtractedCount: 20,
        ocrApplied: true,
        ocrPages: [1, 2, 3, 4],
        activeZonesCount: 3,
        impugnationZones: {},
        pageSignals: [],
      },
      {
        fileName: "ETP.docx",
        type: "docx",
        status: "inspected",
        sizeBytes: 512_000,
        volumeSummary: "90 parágrafo(s), 2 tabela(s)",
        fullContentLineCount: 300,
        estTokens: 5_000,
        estTokensMidia: 1_105,
        estTokensTotal: 6_105,
        assetsExtractedCount: 1,
        activeZonesCount: 1,
        impugnationZones: {},
        pageSignals: [],
      },
      {
        fileName: "sem_midia.md",
        type: "md",
        status: "inspected",
        sizeBytes: 3_000,
        volumeSummary: "40L",
        fullContentLineCount: 40,
        estTokens: 1_000,
        activeZonesCount: 0,
        impugnationZones: {},
        pageSignals: [],
      },
    ]);

    const md = built.markdown;
    expect(Buffer.byteLength(md, "utf8")).toBeLessThanOrEqual(MASTER_INDEX_MAX_BYTES);
    expect(built.matrixOffloadMarkdown).toBeUndefined();
    expect(MATRIX_OFFLOAD_HIT_THRESHOLD).toBe(40);

    // Legenda de 5 linhas com os 5 artefatos de state/
    const legendLines = md.split("\n").filter((l) => l.startsWith("> **Guia dos artefatos") || l.startsWith("> - `"));
    expect(legendLines.length).toBe(5);
    expect(md).toContain("estrutura_<stem>.json");
    expect(md).toContain("mapa_estrutural_<stem>.md");
    expect(md).toContain("conteudo_integral_<stem>.md");
    expect(md).toContain("dossie_hotspots_<stem>.md");
    expect(md).toContain("matriz_zonas_caso.md");

    // Linhas com mídia exibem total + breakdown compacto (txt+img) e preservam <N> assets
    expect(md).toContain("MD: 1940L, ~62400 tok (19900 txt+42500 img)) · 20 assets · OCR: 4 pág.");
    expect(md).toContain("MD: 300L, ~6105 tok (5000 txt+1105 img)) · 1 assets");
    // Linha sem mídia não exibe breakdown
    expect(md).toContain("MD: 40L, ~1000 tok)");
    expect(md).not.toContain("1000 txt+");

    // TOTAL CONSOLIDADO soma texto + mídia e preserva 21 assets
    expect(md).toContain(
      "**TOTAL CONSOLIDADO** | 3 arq. | 12965120 B | 42 pág. · 2280L MD · ~69505 tok (25900 txt+43605 img) · 21 assets · 4 OCR pág."
    );
  });

  test("3. bootstrapCase propaga width/height de imagem DOCX até est_tokens_total na Tabela 1", async () => {
    const caseDir = resolve(tempDir, "caso_docx_midia");
    const inputsDir = resolve(caseDir, "inputs");
    mkdirSync(inputsDir, { recursive: true });
    writeFileSync(resolve(inputsDir, "etp_diagrama.docx"), await createDocxWithEmbeddedPng(1280, 720));

    const res = await bootstrapCase(caseDir);
    const docxEntry = res.inspectedDocx![0];
    expect(docxEntry.assets_extracted_count).toBe(1);
    expect(docxEntry.est_tokens_midia).toBe(1105);
    expect(docxEntry.est_tokens_total).toBe((docxEntry.est_tokens ?? 0) + 1105);

    const md = readFileSync(res.indice_mestre_path!, "utf-8");
    expect(Buffer.byteLength(md, "utf8")).toBeLessThanOrEqual(MASTER_INDEX_MAX_BYTES);
    expect(md).toContain(`~${docxEntry.est_tokens_total} tok (${docxEntry.est_tokens} txt+1105 img)`);
    expect(md).toContain("1 assets");
  });
});
