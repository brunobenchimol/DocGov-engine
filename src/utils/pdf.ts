import { getDocumentProxy } from "unpdf";
import { sanitizeControlChars } from "./text.ts";
import { executeHeadlessOcr } from "../core/ocr.ts";
import type {
  DocumentForensicMeta,
  ExtractedPdfImageAsset,
  PdfExtractionResult,
  PdfLineItem,
  PdfOutlineEntry,
  PdfPageInfo,
  PdfPageInspectionDetail,
  PdfStructTreeHeading,
} from "../types/index.ts";
import { extractPdfForensicMeta } from "./pdf/forensic_meta.ts";
import {
  extractRelevantPdfImages,
  MAX_EXTRACTED_IMAGES_PER_DOC,
} from "./pdf/image_extractor.ts";
import { inspectPdfPagesDetailed } from "./pdf/page_inspector.ts";
import {
  buildTypographyMetaMap,
  computeWeightedMedianFontSize,
  enrichLineMetaWithCommonObjs,
  extractPdfOutlineSafe,
  reconstructLinesWithMetaFromTextItems,
  tryExtractStructTreeHeadings,
  type RawPdfTextItem,
  type ReconstructedLineWithMeta,
} from "./pdf/pdf_outline.ts";
import {
  createSyntheticPdfBuffer,
  fallbackExtractPagesFromBuffer,
} from "./pdf/stream_fallback.ts";

export { createSyntheticPdfBuffer, type RawPdfTextItem };

export interface ExtractPdfOptions {
  skipPageInspection?: boolean;
  skipImageExtraction?: boolean;
  skipForensicMeta?: boolean;
  maxImages?: number;
}

export function isPdfBuffer(buf: Buffer): boolean {
  if (!buf || buf.length < 5) return false;
  return (
    buf[0] === 0x25 && // %
    buf[1] === 0x50 && // P
    buf[2] === 0x44 && // D
    buf[3] === 0x46 && // F
    buf[4] === 0x2d // -
  );
}

export function formatPdfCoord(page: number, line: number): string {
  const pStr = String(page).padStart(3, "0");
  const lStr = String(line).padStart(4, "0");
  return `PAG_${pStr} | L${lStr}`;
}

export function formatPdfBracketCoord(page: number, line: number): string {
  return `[${formatPdfCoord(page, line)}]`;
}

/**
 * Reconstrução Espacial de Linhas e Colunas em PDF (Y-Axis Line Grouping v0.9.0 / v0.9.6):
 * Delegada a `reconstructLinesWithMetaFromTextItems` preservando assinatura pública.
 */
export function reconstructLinesFromTextItems(
  items: Array<any>,
  yTolerance: number = 2.5,
  colGapThreshold: number = 18
): string[] {
  return reconstructLinesWithMetaFromTextItems(
    items,
    yTolerance,
    colGapThreshold
  ).map((l) => l.text);
}

export async function extractPdfPages(
  buffer: Buffer,
  options?: ExtractPdfOptions
): Promise<PdfExtractionResult> {
  if (!isPdfBuffer(buffer)) {
    throw new Error(
      "Arquivo .pdf inválido: assinatura de Magic Bytes '%PDF-' não encontrada no cabeçalho."
    );
  }

  let rawPages: string[][] = [];
  let pagesMeta: ReconstructedLineWithMeta[][] = [];
  let pdfOutline: PdfOutlineEntry[] = [];
  let structTreeHeadings: PdfStructTreeHeading[] = [];
  let pdfProxy: any | null = null;
  let usedFallbackStream = false;
  const pageRefs: any[] = [];

  try {
    const uint8 = new Uint8Array(buffer);
    pdfProxy = await getDocumentProxy(uint8, { verbosity: 0 });
    const numPages = pdfProxy.numPages || 0;

    // Camada 1: outline/bookmarks nativos (1 única chamada fora do loop)
    pdfOutline = await extractPdfOutlineSafe(pdfProxy);
    let tryStructTree = pdfOutline.length < 3;
    let structProbeRetried = false;

    for (let p = 1; p <= numPages; p++) {
      const page = await pdfProxy.getPage(p);
      pageRefs.push(page);
      const textContent = await page.getTextContent();
      const lineMeta = reconstructLinesWithMetaFromTextItems(
        textContent.items as Array<any>
      );
      pagesMeta.push(lineMeta);
      rawPages.push(lineMeta.map((l) => l.text));

      // StructTree só é acionado quando outline < 3 e fail-soft
      if (tryStructTree) {
        const res = await tryExtractStructTreeHeadings(page, p);
        if (!res.supported) {
          const totalChars = lineMeta.reduce((acc, l) => acc + l.charCount, 0);
          if (p === 1 && numPages >= 2 && totalChars <= 50 && !structProbeRetried) {
            structProbeRetried = true;
          } else if (structProbeRetried && totalChars > 50) {
            tryStructTree = false;
          } else if (p > 1 || totalChars > 50 || numPages === 1) {
            tryStructTree = false;
          }
        } else if (res.headings.length > 0) {
          structTreeHeadings.push(...res.headings);
        }
      }
    }
  } catch {
    pdfProxy = null;
  }

  if (rawPages.length === 0) {
    rawPages = fallbackExtractPagesFromBuffer(buffer);
    pagesMeta = [];
    usedFallbackStream = true;
  }

  let pageInspectionSummary: PdfPageInspectionDetail[] | undefined;
  let scanned_pages_detected: number[] = [];
  let hybrid_scan_pages: number[] = [];
  let extractedImages: ExtractedPdfImageAsset[] | undefined;
  let skippedDecorativeImagesCount: number | undefined;
  let forensicMeta: DocumentForensicMeta | undefined;

  let excludedImageKeys: Set<string> | undefined;
  let excludedImageSignatures: Set<string> | undefined;

  try {
    if (!options?.skipPageInspection) {
      const inspection = await inspectPdfPagesDetailed({
        pdfProxy,
        rawPages,
        sourceBuffer: buffer,
        usedFallbackStream,
      });
      pageInspectionSummary = inspection.details;
      scanned_pages_detected = inspection.scanned_pages_detected;
      hybrid_scan_pages = inspection.hybrid_scan_pages;
      excludedImageKeys = inspection.excluded_image_keys;
      excludedImageSignatures = inspection.excluded_image_signatures;
      skippedDecorativeImagesCount = inspection.skipped_background_images_count || undefined;

      // Lookup oportunista em commonObjs (já populado por inspectPages, custo zero de getOperatorList)
      if (pdfProxy && pagesMeta.length === pageRefs.length) {
        for (let i = 0; i < pageRefs.length; i++) {
          enrichLineMetaWithCommonObjs(pageRefs[i], pagesMeta[i]);
        }
      }
    }

    if (!options?.skipImageExtraction && pageInspectionSummary) {
      const imgOut = await extractRelevantPdfImages({
        pdfProxy,
        pageDetails: pageInspectionSummary,
        maxImages: options?.maxImages ?? MAX_EXTRACTED_IMAGES_PER_DOC,
        excludedKeys: excludedImageKeys,
        excludedSignatures: excludedImageSignatures,
      });
      extractedImages = imgOut.extracted_images;
      skippedDecorativeImagesCount =
        (skippedDecorativeImagesCount ?? 0) + imgOut.skipped_decorative_images_count;
    }

    if (!options?.skipForensicMeta) {
      forensicMeta = await extractPdfForensicMeta({
        pdfProxy,
        sourceBuffer: buffer,
      });
    }
  } finally {
    try {
      await (pdfProxy?.loadingTask?.destroy?.() ?? pdfProxy?.destroy?.());
    } catch {
      // Ignore cleanup failure
    }
  }

  const pages: PdfPageInfo[] = [];
  const allLines: PdfLineItem[] = [];
  let globalLineCounter = 0;

  for (let i = 0; i < rawPages.length; i++) {
    const pageNumber = i + 1;
    const pageLines = rawPages[i] || [];
    const pageItems: PdfLineItem[] = [];

    for (const rawText of pageLines) {
      const subLines = rawText.split(/\r?\n/);
      for (const sub of subLines) {
        const text = sanitizeControlChars(sub).replace(/\s+/g, " ").trim();
        if (!text) continue;
        globalLineCounter++;
        const coord = formatPdfCoord(pageNumber, globalLineCounter);
        const bracket_coord = `[${coord}]`;

        const item: PdfLineItem = {
          page: pageNumber,
          line: globalLineCounter,
          coord,
          bracket_coord,
          text,
        };
        pageItems.push(item);
        allLines.push(item);
      }
    }

    if (options?.skipPageInspection) {
      const pageTotalChars = pageItems.reduce((acc, l) => acc + l.text.length, 0);
      if (pageTotalChars < 25) {
        scanned_pages_detected.push(pageNumber);
      }
    }

    pages.push({ pageNumber, lines: pageItems });
  }

  let ocrApplied = false;
  let ocrPagesApplied: number[] = [];

  if (scanned_pages_detected.length > 0 && !options?.skipPageInspection) {
    const ocrMap = await executeHeadlessOcr(buffer, scanned_pages_detected);

    for (const [pageNum, ocrLines] of ocrMap.entries()) {
      if (ocrLines && ocrLines.length > 0) {
        const targetPage = pages.find((p) => p.pageNumber === pageNum);
        if (!targetPage) continue;
        const addedItems: PdfLineItem[] = [];
        for (const rawLine of ocrLines) {
          for (const subLine of rawLine.split(/\r?\n/)) {
            const text = sanitizeControlChars(subLine).replace(/\s+/g, " ").trim();
            if (!text) continue;
            addedItems.push({
              page: pageNum,
              line: 0,
              coord: "",
              bracket_coord: "",
              text,
            });
          }
        }
        if (addedItems.length === 0) continue;
        ocrPagesApplied.push(pageNum);
        const existingChars = targetPage.lines.reduce(
          (acc, l) => acc + l.text.length,
          0
        );
        if (existingChars < 25) {
          targetPage.lines = addedItems;
        } else {
          targetPage.lines.push(...addedItems);
        }
      }
    }

    if (ocrPagesApplied.length > 0) {
      ocrApplied = true;
      // Reconstrói allLines preservando estritamente a ordem das páginas e coordenadas Lxxxx
      allLines.length = 0;
      globalLineCounter = 0;
      for (const pInfo of pages) {
        for (const item of pInfo.lines) {
          globalLineCounter++;
          item.line = globalLineCounter;
          item.coord = formatPdfCoord(pInfo.pageNumber, globalLineCounter);
          item.bracket_coord = `[${item.coord}]`;
          allLines.push(item);
        }
      }
    }
  }

  const bodyFontSize =
    pagesMeta.length > 0 ? computeWeightedMedianFontSize(pagesMeta) : undefined;
  const lineTypographyMeta =
    pagesMeta.length > 0 ? buildTypographyMetaMap(pages, pagesMeta) : undefined;

  return {
    pageCount: pages.length,
    lineCount: allLines.length,
    pages,
    lines: allLines,
    scanned_pages_detected,
    ...(hybrid_scan_pages.length > 0 ? { hybrid_scan_pages } : {}),
    ...(pageInspectionSummary ? { page_inspection_summary: pageInspectionSummary } : {}),
    ...(extractedImages && extractedImages.length > 0
      ? { extracted_images: extractedImages }
      : {}),
    ...(typeof skippedDecorativeImagesCount === "number"
      ? { skipped_decorative_images_count: skippedDecorativeImagesCount }
      : {}),
    ...(forensicMeta
      ? { forensic_meta: forensicMeta, pdf_forensic_meta: forensicMeta }
      : {}),
    ...(ocrApplied ? { ocr_applied: true, ocr_pages: ocrPagesApplied } : {}),
    ...(pdfOutline.length > 0 ? { pdf_outline: pdfOutline } : {}),
    ...(structTreeHeadings.length > 0
      ? { struct_tree_headings: structTreeHeadings }
      : {}),
    ...(lineTypographyMeta ? { line_typography_meta: lineTypographyMeta } : {}),
    ...(bodyFontSize !== undefined ? { body_font_size: bodyFontSize } : {}),
  };
}
