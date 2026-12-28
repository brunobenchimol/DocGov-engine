import { createHash } from "node:crypto";
import { extractImages, registerImageDecoders } from "unpdf";
import type {
  ExtractedPdfImageAsset,
  PdfPageClass,
  PdfPageInspectionDetail,
} from "../../types/index.ts";

export const MAX_EXTRACTED_IMAGES_PER_DOC = 20;

const ELIGIBLE_IMAGE_CLASSES = new Set<PdfPageClass>([
  "FULL_PAGE_SCAN",
  "HYBRID_HEADER_SCAN_TRAP",
  "EMBEDDED_VISUAL_ASSET",
]);

let imageDecodersInitialized = false;

export function ensurePdfImageDecodersRegistered(): void {
  if (imageDecodersInitialized) return;
  try {
    registerImageDecoders();
    imageDecodersInitialized = true;
  } catch {
    imageDecodersInitialized = true;
  }
}

export interface ImageExtractionOutput {
  extracted_images: ExtractedPdfImageAsset[];
  skipped_decorative_images_count: number;
}

interface CandidateAsset {
  page: number;
  page_class: PdfPageClass;
  coverage_pct: number;
  width: number;
  height: number;
  sha256: string;
  png_data: Buffer;
}

function getImageClassPriority(pageClass: PdfPageClass): number {
  if (
    pageClass === "FULL_PAGE_SCAN" ||
    pageClass === "HYBRID_HEADER_SCAN_TRAP"
  ) {
    return 0; // Tier 1: prioridade máxima
  }
  return 1; // Tier 2: EMBEDDED_VISUAL_ASSET
}

export async function extractRelevantPdfImages(params: {
  pdfProxy: any | null;
  pageDetails: PdfPageInspectionDetail[];
  maxImages?: number;
  excludedSha256s?: Set<string>;
}): Promise<ImageExtractionOutput> {
  const {
    pdfProxy,
    pageDetails,
    maxImages = MAX_EXTRACTED_IMAGES_PER_DOC,
    excludedSha256s,
  } = params;
  if (!pdfProxy || pageDetails.length === 0) {
    return { extracted_images: [], skipped_decorative_images_count: 0 };
  }

  const eligiblePages = pageDetails.filter((d) => ELIGIBLE_IMAGE_CLASSES.has(d.page_class));
  if (eligiblePages.length === 0) {
    return { extracted_images: [], skipped_decorative_images_count: 0 };
  }

  ensurePdfImageDecodersRegistered();

  let skippedDecorative = 0;
  const candidates: CandidateAsset[] = [];
  const distinctPagesBySha256 = new Map<string, Set<number>>();

  for (const detail of eligiblePages) {
    let rgbaImages: Array<{ data: Uint8Array; width: number; height: number; key: string | null }> = [];
    try {
      rgbaImages = await extractImages(pdfProxy, detail.page, { format: "rgba" });
    } catch {
      continue;
    }

    const canApplyBgShaFilter =
      detail.page_class !== "EMBEDDED_VISUAL_ASSET" &&
      Boolean(excludedSha256s && excludedSha256s.size > 0);

    const keepIndices: number[] = [];
    for (let idx = 0; idx < rgbaImages.length; idx++) {
      const img = rgbaImages[idx];
      if (!img?.data || img.data.length === 0) continue;
      const w = Number(img.width) || 0;
      const h = Number(img.height) || 0;
      if (w < 220 || h < 150 || w * h < 45000) {
        skippedDecorative++;
        continue;
      }
      if (canApplyBgShaFilter) {
        const rgbaSha = createHash("sha256").update(img.data).digest("hex");
        if (excludedSha256s!.has(rgbaSha)) {
          skippedDecorative++;
          continue;
        }
      }
      keepIndices.push(idx);
    }

    if (keepIndices.length === 0) continue;

    let pngImages: Array<{ data: Uint8Array; width: number; height: number }> = [];
    try {
      pngImages = await extractImages(pdfProxy, detail.page, { format: "png" });
    } catch {
      continue;
    }

    for (const idx of keepIndices) {
      const img = pngImages[idx];
      if (!img?.data || img.data.length === 0) continue;
      const w = Number(img.width) || 0;
      const h = Number(img.height) || 0;

      const buf = Buffer.from(img.data);
      const sha256 = createHash("sha256").update(buf).digest("hex");

      let pageSet = distinctPagesBySha256.get(sha256);
      if (!pageSet) {
        pageSet = new Set<number>();
        distinctPagesBySha256.set(sha256, pageSet);
      }
      pageSet.add(detail.page);

      candidates.push({
        page: detail.page,
        page_class: detail.page_class,
        coverage_pct: Math.round(detail.image_coverage * 100),
        width: w,
        height: h,
        sha256,
        png_data: buf,
      });
    }
  }

  const nonRepeatedCandidates: CandidateAsset[] = [];
  for (const cand of candidates) {
    const pagesCount = distinctPagesBySha256.get(cand.sha256)?.size ?? 0;
    if (pagesCount >= 3) {
      skippedDecorative++;
      continue;
    }
    nonRepeatedCandidates.push(cand);
  }

  // Fila de prioridade determinística antes do corte em maxImages:
  // Tier 1: FULL_PAGE_SCAN / HYBRID_HEADER_SCAN_TRAP (page ASC)
  // Tier 2: EMBEDDED_VISUAL_ASSET (page ASC)
  const prioritized = nonRepeatedCandidates.sort((a, b) => {
    const tierDiff =
      getImageClassPriority(a.page_class) - getImageClassPriority(b.page_class);
    if (tierDiff !== 0) return tierDiff;
    return a.page - b.page;
  });

  // Mantém o manifesto final ordenado por página (sort estável preserva ordem intra-página)
  const selected = prioritized
    .slice(0, maxImages)
    .sort((a, b) => a.page - b.page);

  const extracted_images: ExtractedPdfImageAsset[] = [];
  const perPageCounter = new Map<number, number>();

  for (const cand of selected) {
    const nextIdx = (perPageCounter.get(cand.page) || 0) + 1;
    perPageCounter.set(cand.page, nextIdx);

    extracted_images.push({
      page: cand.page,
      asset_index: nextIdx,
      asset_id: `ASSET_IMG_${String(nextIdx).padStart(2, "0")}`,
      page_class: cand.page_class,
      coverage_pct: cand.coverage_pct,
      width: cand.width,
      height: cand.height,
      sha256: cand.sha256,
      png_data: cand.png_data,
    });
  }

  return {
    extracted_images,
    skipped_decorative_images_count: skippedDecorative,
  };
}
