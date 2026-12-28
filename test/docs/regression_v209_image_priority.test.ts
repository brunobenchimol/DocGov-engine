import { afterAll, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { extractPdfPages } from "../../src/utils/pdf.ts";
import { MAX_EXTRACTED_IMAGES_PER_DOC } from "../../src/utils/pdf/image_extractor.ts";
import { inspectDoc } from "../../src/tools/inspect.ts";

const tempDirs: string[] = [];
function makeTmpDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterAll(() => {
  for (const d of tempDirs) {
    try {
      rmSync(d, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  }
});

function buildUniqueChartRgb(width: number, height: number, seed: number): Uint8Array {
  const buf = new Uint8Array(width * height * 3);
  buf.fill(255);
  // Linha horizontal colorida distinta por seed para garantir SHA-256 único
  const yBase = 20 + ((seed * 7) % (height - 40));
  const r = (seed * 37) % 180;
  const g = (seed * 73) % 180;
  const b = (seed * 19 + 40) % 200;
  for (let x = 20; x < width - 20; x++) {
    for (let dy = 0; dy < 3; dy++) {
      const idx = ((yBase + dy) * width + x) * 3;
      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
    }
  }
  // Marcador único no canto do miolo para diferenciar visualmente e por hash
  const mx = 30 + ((seed * 13) % (width - 60));
  for (let y = 30; y < 44; y++) {
    for (let x = mx; x < mx + 8; x++) {
      const idx = (y * width + x) * 3;
      buf[idx] = (r + seed) % 200;
      buf[idx + 1] = (g + seed * 3) % 200;
      buf[idx + 2] = (b + seed * 5) % 200;
    }
  }
  return buf;
}

function buildScanWithDarkInkRgb(width: number, height: number): Uint8Array {
  const buf = new Uint8Array(width * height * 3);
  buf.fill(248);
  // Linhas escuras no miolo central (15%..85%) para impedir descarte como moldura oca
  for (const yLine of [80, 120, 160, 200, 240]) {
    for (let x = 40; x < width - 40; x++) {
      for (let dy = 0; dy < 3; dy++) {
        const idx = ((yLine + dy) * width + x) * 3;
        buf[idx] = 35;
        buf[idx + 1] = 35;
        buf[idx + 2] = 40;
      }
    }
  }
  return buf;
}

async function buildPriorityTestPdf(options?: {
  embeddedCount?: number;
  includeRepeatedLogo?: boolean;
}): Promise<Buffer> {
  const embeddedCount = options?.embeddedCount ?? 22;
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  let repeatedLogoRef: ReturnType<typeof doc.context.register> | null = null;
  if (options?.includeRepeatedLogo) {
    const lw = 240;
    const lh = 190;
    const logoRgb = new Uint8Array(lw * lh * 3);
    logoRgb.fill(220);
    for (let y = 50; y < 140; y++) {
      for (let x = 50; x < 190; x++) {
        const idx = (y * lw + x) * 3;
        logoRgb[idx] = 15;
        logoRgb[idx + 1] = 90;
        logoRgb[idx + 2] = 150;
      }
    }
    repeatedLogoRef = doc.context.register(
      doc.context.flateStream(logoRgb, {
        Type: "XObject",
        Subtype: "Image",
        Width: lw,
        Height: lh,
        ColorSpace: "DeviceRGB",
        BitsPerComponent: 8,
      })
    );
  }

  // Págs. 1..embeddedCount: EMBEDDED_VISUAL_ASSET (coverage ~0.35, 260x200)
  for (let i = 1; i <= embeddedCount; i++) {
    const w = 260;
    const h = 200;
    const chartRef = doc.context.register(
      doc.context.flateStream(buildUniqueChartRgb(w, h, i), {
        Type: "XObject",
        Subtype: "Image",
        Width: w,
        Height: h,
        ColorSpace: "DeviceRGB",
        BitsPerComponent: 8,
      })
    );

    const page = doc.addPage([595, 842]);
    const xObjects: Record<string, any> = { ChartImg: chartRef };
    const extraDraw =
      repeatedLogoRef && i <= 3
        ? "\nq 240 0 0 190 320 40 cm /LogoRep Do Q"
        : "";
    if (repeatedLogoRef && i <= 3) {
      xObjects.LogoRep = repeatedLogoRef;
    }

    page.node.Resources()?.set(doc.context.obj("XObject") as any, doc.context.obj(xObjects));
    const text = `Figura ${i} - Analise tecnica de grafico embutido do ORGAO_CONTRATANTE.`;
    page.drawText(text, { x: 40, y: 800, size: 10, font, color: rgb(0, 0, 0) });

    // Cobertura ~35% (440 * 400 / 500990 ≈ 0.351) dentro de [0.18, 0.55)
    page.node.set(
      doc.context.obj("Contents") as any,
      doc.context.register(
        doc.context.flateStream(
          `q 440 0 0 400 70 280 cm /ChartImg Do Q${extraDraw}\nBT /F1 10 Tf 40 800 Td (${text}) Tj ET`
        )
      )
    );
  }

  // Pág. posterior (embeddedCount + 1): HYBRID_HEADER_SCAN_TRAP (coverage ~0.85)
  const scanW = 260;
  const scanH = 320;
  const scanRef = doc.context.register(
    doc.context.flateStream(buildScanWithDarkInkRgb(scanW, scanH), {
      Type: "XObject",
      Subtype: "Image",
      Width: scanW,
      Height: scanH,
      ColorSpace: "DeviceRGB",
      BitsPerComponent: 8,
    })
  );
  const scanPage = doc.addPage([595, 842]);
  scanPage.node.Resources()?.set(doc.context.obj("XObject") as any, doc.context.obj({ ScanImg: scanRef }));
  const headerText = "Cabecalho nativo digitalizado do ORGAO_CONTRATANTE.";
  scanPage.drawText(headerText, { x: 40, y: 810, size: 10, font, color: rgb(0, 0, 0) });
  // Cobertura ~84.5% (>= 0.75) -> HYBRID_HEADER_SCAN_TRAP
  scanPage.node.set(
    doc.context.obj("Contents") as any,
    doc.context.register(
      doc.context.flateStream(
        `q 550 0 0 770 22 25 cm /ScanImg Do Q\nBT /F1 10 Tf 40 810 Td (${headerText}) Tj ET`
      )
    )
  );

  return Buffer.from(await doc.save());
}

describe("v2.0.9 Regressão — Fila de Prioridade Multimodal antes do teto cap=20", () => {
  it("prioriza HYBRID_HEADER_SCAN_TRAP (Pág. 23) sobre 22 EMBEDDED_VISUAL_ASSET e mantém manifesto em ordem crescente de página", async () => {
    const pdfBuf = await buildPriorityTestPdf({ embeddedCount: 22 });

    const extraction = await extractPdfPages(pdfBuf);
    const extracted = extraction.extracted_images ?? [];
    expect(extracted.length).toBe(MAX_EXTRACTED_IMAGES_PER_DOC);
    expect(extracted.map((img) => img.page)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 23,
    ]);

    const p23 = extracted.find((img) => img.page === 23);
    expect(p23?.page_class).toBe("HYBRID_HEADER_SCAN_TRAP");
    expect(extracted.filter((img) => img.page <= 19).every((img) => img.page_class === "EMBEDDED_VISUAL_ASSET")).toBe(true);

    // Validação ponta-a-ponta via inspectDoc (materialização de extracted_images_manifest)
    const caseRoot = makeTmpDir("docgov-v209-prio-");
    const caseDir = join(caseRoot, "cases", "caso_prioridade_v209");
    const inputsDir = join(caseDir, "inputs");
    const stateDir = join(caseDir, "state");
    mkdirSync(inputsDir, { recursive: true });
    mkdirSync(stateDir, { recursive: true });

    const pdfPath = join(inputsDir, "edital_23_pags.pdf");
    const outJson = join(stateDir, "estrutura_edital_23_pags.json");
    writeFileSync(pdfPath, pdfBuf);

    const inspection = await inspectDoc(pdfPath, outJson, true);
    const manifest = inspection.extracted_images_manifest ?? [];
    expect(manifest.length).toBe(20);
    expect(manifest.map((m) => m.page)).toEqual([
      1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 23,
    ]);
    expect(manifest[19]?.page_class).toBe("HYBRID_HEADER_SCAN_TRAP");
    expect(manifest[19]?.asset_index).toBe(1);
    expect(manifest[19]?.asset_id).toBe("ASSET_IMG_01");
  });

  it("filtra imagem repetida em >= 3 páginas antes da fila de prioridade preservando skipped_decorative_images_count e a Pág. 23", async () => {
    const pdfBuf = await buildPriorityTestPdf({
      embeddedCount: 22,
      includeRepeatedLogo: true,
    });

    const extraction = await extractPdfPages(pdfBuf);
    const extracted = extraction.extracted_images ?? [];
    expect(extracted.length).toBe(20);
    expect(extracted.some((img) => img.page === 23 && img.page_class === "HYBRID_HEADER_SCAN_TRAP")).toBe(true);
    expect(extraction.skipped_decorative_images_count).toBeGreaterThanOrEqual(3);
  });
});
